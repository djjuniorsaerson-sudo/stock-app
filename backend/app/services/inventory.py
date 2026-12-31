import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    MovementType,
    PhysicalCount,
    Product,
    ProductPresentation,
    LocationStockBalance,
    StorageLocation,
    StockBalance,
    StockMovement,
    User,
)
from app.schemas import CountCreate, MovementCreate, WeeklyControlCreate
from app.services.audit import audit
from app.services.loss_reasons import active_loss_reason


@dataclass(frozen=True)
class QuantitySnapshot:
    original: Decimal
    factor: Decimal
    base: Decimal
    presentation_id: uuid.UUID | None
    presentation_name: str | None


def _product(db: Session, business_id: uuid.UUID, product_id: uuid.UUID) -> Product:
    product = db.scalar(
        select(Product).where(Product.id == product_id, Product.business_id == business_id)
    )
    if not product or not product.active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Producto inexistente o inactivo")
    return product


def _quantity(
    db: Session,
    product: Product,
    payload: MovementCreate,
    *,
    usage: str | None = None,
) -> QuantitySnapshot:
    factor = Decimal("1")
    presentation_name = product.base_unit.name
    if payload.presentation_id:
        presentation = db.scalar(
            select(ProductPresentation).where(
                ProductPresentation.id == payload.presentation_id,
                ProductPresentation.product_id == product.id,
                ProductPresentation.active.is_(True),
            )
        )
        if not presentation:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Presentación inválida")
        if usage == "entry" and not presentation.use_for_entry:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "Esta presentación no está habilitada para ingresos",
            )
        if usage == "consumption" and not presentation.use_for_consumption:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "Esta presentación no está habilitada para uso, producción o descarte",
            )
        factor = Decimal(presentation.conversion_factor)
        presentation_name = presentation.name
    base = Decimal(payload.quantity) * factor
    return QuantitySnapshot(
        Decimal(payload.quantity), factor, base, payload.presentation_id, presentation_name
    )


def _locked_balance(db: Session, product: Product, location_id: uuid.UUID | None = None):
    model = LocationStockBalance if location_id else StockBalance
    filters = [model.product_id == product.id]
    if location_id:
        filters.append(model.location_id == location_id)
    balance = db.scalar(select(model).where(*filters).with_for_update())
    if balance:
        return balance
    if location_id:
        legacy = db.scalar(select(StockBalance).where(StockBalance.product_id == product.id))
        location = db.get(StorageLocation, location_id)
        initial_quantity = Decimal(legacy.quantity) if legacy and location and location.name == "Depósito principal" else Decimal("0")
        balance = LocationStockBalance(location_id=location_id, product_id=product.id, business_id=product.business_id, quantity=initial_quantity)
    else:
        balance = StockBalance(product_id=product.id, business_id=product.business_id, quantity=Decimal("0"))
    db.add(balance)
    db.flush()
    return db.scalar(select(model).where(*filters).with_for_update())


def create_movement(
    db: Session, *, user: User, kind: MovementType, payload: MovementCreate, location_id: uuid.UUID | None = None
) -> StockMovement:
    existing = db.scalar(
        select(StockMovement).where(
            StockMovement.business_id == user.business_id,
            StockMovement.idempotency_key == payload.idempotency_key,
        )
    )
    if existing:
        return existing
    product = _product(db, user.business_id, payload.product_id)
    if kind == MovementType.ENTRY and product.production_only:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Este producto se genera mediante producción y no admite entradas manuales",
        )
    if kind == MovementType.LOSS and not product.allow_loss:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Este producto no está habilitado para registrar descartes",
        )
    snapshot = _quantity(
        db,
        product,
        payload,
        usage="entry" if kind == MovementType.ENTRY else "consumption",
    )
    balance = _locked_balance(db, product, location_id)
    before = Decimal(balance.quantity)
    signed = -snapshot.base if kind == MovementType.LOSS else snapshot.base
    after = before + signed
    if after < 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "La operación dejaría stock negativo")
    movement = StockMovement(
        business_id=user.business_id,
        location_id=location_id,
        product_id=product.id,
        movement_type=kind,
        original_quantity=snapshot.original,
        presentation_id=snapshot.presentation_id,
        presentation_name=snapshot.presentation_name,
        factor_used=snapshot.factor,
        base_quantity=signed,
        stock_before=before,
        stock_after=after,
        user_id=user.id,
        occurred_at=payload.occurred_at or datetime.now(UTC),
        reason=payload.reason,
        observation=payload.observation,
        reference=payload.reference,
        idempotency_key=payload.idempotency_key,
    )
    balance.quantity = after
    db.add(movement)
    db.flush()
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action=f"inventory.{kind.value.lower()}",
        entity_type="stock_movement",
        entity_id=str(movement.id),
        details={"product_id": str(product.id), "quantity": str(signed)},
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        duplicate = db.scalar(
            select(StockMovement).where(
                StockMovement.business_id == user.business_id,
                StockMovement.idempotency_key == payload.idempotency_key,
            )
        )
        if duplicate:
            return duplicate
        raise
    db.refresh(movement)
    return movement


def create_weekly_control(
    db: Session, *, user: User, payload: WeeklyControlCreate, location_id: uuid.UUID | None = None
) -> list[StockMovement]:
    keys = [
        f"{payload.idempotency_key}:{item.product_id}:{kind}"
        for item in payload.items
        for kind, quantity in (("used", item.used_quantity), ("loss", item.loss_quantity))
        if quantity
    ]
    existing = list(
        db.scalars(
            select(StockMovement).where(
                StockMovement.business_id == user.business_id,
                StockMovement.idempotency_key.in_(keys),
            )
        ).all()
    )
    existing_by_key = {movement.idempotency_key: movement for movement in existing}
    if len(existing) == len(keys):
        return [existing_by_key[key] for key in keys]

    movements: list[StockMovement] = []
    occurred_at = datetime.now(UTC)
    for item in payload.items:
        product = _product(db, user.business_id, item.product_id)
        if product.control_frequency != "WEEKLY":
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"{product.name} no está configurado para control semanal",
            )
        if item.loss_quantity and not product.allow_loss:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"{product.name} no admite pérdidas",
            )

        loss_reason = None
        if item.loss_quantity:
            loss_reason = active_loss_reason(db, user.business_id, item.loss_reason).name

        balance = _locked_balance(db, product, location_id)
        before = Decimal(balance.quantity)
        total = Decimal(item.used_quantity) + Decimal(item.loss_quantity)
        if total > before:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"No hay stock suficiente de {product.name}",
            )

        for kind, quantity, reason in (
            (MovementType.WEEKLY_USAGE, Decimal(item.used_quantity), "Consumo semanal"),
            (MovementType.LOSS, Decimal(item.loss_quantity), loss_reason),
        ):
            if not quantity:
                continue
            movement_key = f"{payload.idempotency_key}:{product.id}:{'loss' if kind == MovementType.LOSS else 'used'}"
            if movement_key in existing_by_key:
                movements.append(existing_by_key[movement_key])
                continue
            movement_before = Decimal(balance.quantity)
            movement_after = movement_before - quantity
            movement = StockMovement(
                business_id=user.business_id,
                location_id=location_id,
                product_id=product.id,
                movement_type=kind,
                original_quantity=quantity,
                presentation_name=product.base_unit.name,
                factor_used=Decimal("1"),
                base_quantity=-quantity,
                stock_before=movement_before,
                stock_after=movement_after,
                user_id=user.id,
                occurred_at=occurred_at,
                reason=reason,
                observation=payload.observation,
                reference="Control semanal",
                idempotency_key=movement_key,
            )
            balance.quantity = movement_after
            db.add(movement)
            movements.append(movement)

    db.flush()
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="inventory.weekly_control",
        entity_type="stock_movement",
        details={"products": len(payload.items), "movements": len(movements)},
    )
    db.commit()
    for movement in movements:
        db.refresh(movement)
    return movements


def create_count(db: Session, *, user: User, payload: CountCreate, location_id: uuid.UUID | None = None) -> PhysicalCount:
    product = _product(db, user.business_id, payload.product_id)
    balance = _locked_balance(db, product, location_id)
    expected = Decimal(balance.quantity)
    counted = Decimal(payload.counted_quantity)
    difference = counted - expected
    if difference and not payload.confirm_adjustment:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail={
                "message": "El conteo presenta una diferencia que requiere confirmación",
                "expected": str(expected),
                "counted": str(counted),
                "difference": str(difference),
            },
        )
    if difference and not (payload.observation or "").strip():
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "La observación es obligatoria si hay diferencia"
        )
    count = PhysicalCount(
        business_id=user.business_id,
        location_id=location_id,
        product_id=product.id,
        expected_quantity=expected,
        counted_quantity=counted,
        difference=difference,
        observation=payload.observation,
        user_id=user.id,
    )
    db.add(count)
    db.flush()
    if difference:
        movement = StockMovement(
            business_id=user.business_id,
            location_id=location_id,
            product_id=product.id,
            movement_type=MovementType.ADJUSTMENT,
            original_quantity=abs(difference),
            presentation_name=product.base_unit.name,
            factor_used=Decimal("1"),
            base_quantity=difference,
            stock_before=expected,
            stock_after=counted,
            user_id=user.id,
            reason="Diferencia de conteo",
            observation=payload.observation,
            idempotency_key=payload.idempotency_key,
        )
        db.add(movement)
        db.flush()
        count.adjustment_movement_id = movement.id
        balance.quantity = counted
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="inventory.physical_count",
        entity_type="physical_count",
        entity_id=str(count.id),
        details={"difference": str(difference)},
    )
    db.commit()
    db.refresh(count)
    return count


def reverse_movement(
    db: Session,
    *,
    user: User,
    movement_id: uuid.UUID,
    reason: str,
    observation: str | None,
    idempotency_key: str,
    location_id: uuid.UUID | None = None,
) -> StockMovement:
    duplicate = db.scalar(
        select(StockMovement).where(
            StockMovement.business_id == user.business_id,
            StockMovement.idempotency_key == idempotency_key,
        )
    )
    if duplicate:
        return duplicate
    original = db.scalar(
        select(StockMovement).where(
            StockMovement.id == movement_id,
            StockMovement.business_id == user.business_id,
        )
    )
    if not original:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Movimiento inexistente")
    if original.shift_id:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Los movimientos de un turno no se revierten por separado",
        )
    if original.movement_type in {MovementType.REVERSAL, MovementType.PHYSICAL_COUNT}:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Este movimiento no puede revertirse"
        )
    already = db.scalar(
        select(StockMovement).where(StockMovement.related_movement_id == original.id)
    )
    if already:
        raise HTTPException(status.HTTP_409_CONFLICT, "El movimiento ya fue revertido")
    product = _product(db, user.business_id, original.product_id)
    balance = _locked_balance(db, product, location_id)
    before = Decimal(balance.quantity)
    delta = -Decimal(original.base_quantity)
    after = before + delta
    if after < 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "La reversión dejaría stock negativo")
    reversal = StockMovement(
        business_id=user.business_id,
        location_id=location_id,
        product_id=original.product_id,
        movement_type=MovementType.REVERSAL,
        original_quantity=abs(original.original_quantity),
        presentation_id=original.presentation_id,
        presentation_name=original.presentation_name,
        factor_used=original.factor_used,
        base_quantity=delta,
        stock_before=before,
        stock_after=after,
        user_id=user.id,
        reason=reason,
        observation=observation,
        related_movement_id=original.id,
        idempotency_key=idempotency_key,
    )
    balance.quantity = after
    db.add(reversal)
    db.flush()
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="inventory.reversal",
        entity_type="stock_movement",
        entity_id=str(reversal.id),
        details={"related_movement_id": str(original.id)},
    )
    db.commit()
    db.refresh(reversal)
    return reversal
