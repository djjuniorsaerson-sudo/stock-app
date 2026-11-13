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
    StockBalance,
    StockMovement,
    User,
)
from app.schemas import CountCreate, MovementCreate
from app.services.audit import audit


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


def _locked_balance(db: Session, product: Product) -> StockBalance:
    balance = db.scalar(
        select(StockBalance).where(StockBalance.product_id == product.id).with_for_update()
    )
    if balance:
        return balance
    db.add(
        StockBalance(product_id=product.id, business_id=product.business_id, quantity=Decimal("0"))
    )
    db.flush()
    return db.scalar(
        select(StockBalance).where(StockBalance.product_id == product.id).with_for_update()
    )


def create_movement(
    db: Session, *, user: User, kind: MovementType, payload: MovementCreate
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
    balance = _locked_balance(db, product)
    before = Decimal(balance.quantity)
    signed = -snapshot.base if kind == MovementType.LOSS else snapshot.base
    after = before + signed
    if after < 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "La operación dejaría stock negativo")
    movement = StockMovement(
        business_id=user.business_id,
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


def create_count(db: Session, *, user: User, payload: CountCreate) -> PhysicalCount:
    product = _product(db, user.business_id, payload.product_id)
    balance = _locked_balance(db, product)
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
    balance = _locked_balance(db, product)
    before = Decimal(balance.quantity)
    delta = -Decimal(original.base_quantity)
    after = before + delta
    if after < 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "La reversión dejaría stock negativo")
    reversal = StockMovement(
        business_id=user.business_id,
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
