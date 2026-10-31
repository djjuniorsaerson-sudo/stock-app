import uuid
from datetime import UTC, datetime
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import (
    InventoryShift,
    InventoryShiftItem,
    MovementType,
    Product,
    ProductTransformation,
    ShiftStatus,
    StockMovement,
    User,
)
from app.schemas import ShiftCloseCreate, ShiftOpenCreate
from app.services.audit import audit
from app.services.inventory import _locked_balance, _product, _quantity
from app.services.loss_reasons import active_loss_reason


def _movement_key(operation_key: str, action: str, item_id: uuid.UUID) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"stockapp:{operation_key}:{action}:{item_id}"))


def _shift_query(user: User):
    return (
        select(InventoryShift)
        .options(
            selectinload(InventoryShift.items)
            .selectinload(InventoryShiftItem.product)
            .selectinload(Product.base_unit),
            selectinload(InventoryShift.items).selectinload(InventoryShiftItem.presentation),
        )
        .where(InventoryShift.business_id == user.business_id)
    )


def get_shift(db: Session, *, user: User, shift_id: uuid.UUID) -> InventoryShift:
    shift = db.scalar(_shift_query(user).where(InventoryShift.id == shift_id))
    if not shift:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Turno inexistente")
    return shift


def list_shifts(
    db: Session, *, user: User, state: ShiftStatus | None = None, limit: int = 50
) -> list[InventoryShift]:
    query = _shift_query(user)
    if state:
        query = query.where(InventoryShift.status == state)
    return list(
        db.scalars(query.order_by(InventoryShift.opened_at.desc()).limit(min(limit, 200))).all()
    )


def open_shift(db: Session, *, user: User, payload: ShiftOpenCreate) -> InventoryShift:
    existing = db.scalar(
        _shift_query(user).where(InventoryShift.idempotency_key == payload.idempotency_key)
    )
    if existing:
        return existing

    shift = InventoryShift(
        business_id=user.business_id,
        name=payload.name.strip(),
        business_date=payload.business_date,
        opened_by_id=user.id,
        observation=payload.observation,
        idempotency_key=payload.idempotency_key,
        source="MANUAL",
    )
    db.add(shift)
    db.flush()

    for item_payload in sorted(
        payload.items,
        key=lambda item: (str(item.product_id), str(item.presentation_id or "")),
    ):
        product = _product(db, user.business_id, item_payload.product_id)
        snapshot = _quantity(db, product, item_payload, usage="consumption")
        transformation = None
        expected_output = None
        if item_payload.transformation_id:
            transformation = db.get(ProductTransformation, item_payload.transformation_id)
            if (
                not transformation
                or transformation.business_id != user.business_id
                or transformation.source_product_id != product.id
                or not transformation.active
            ):
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    f"La transformación elegida no corresponde a {product.name}",
                )
            if transformation.expected_output_quantity is not None:
                expected_output = (
                    Decimal(transformation.expected_output_quantity)
                    * snapshot.base
                    / Decimal(transformation.input_quantity)
                )
        balance = _locked_balance(db, product)
        before = Decimal(balance.quantity)
        after = before - snapshot.base
        if after < 0:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"No hay stock suficiente de {product.name} para abrir el turno",
            )

        line = InventoryShiftItem(
            shift_id=shift.id,
            product_id=product.id,
            dispatched_original_quantity=snapshot.original,
            presentation_id=snapshot.presentation_id,
            presentation_name=snapshot.presentation_name or product.base_unit.name,
            factor_used=snapshot.factor,
            dispatched_quantity=snapshot.base,
            transformation_id=transformation.id if transformation else None,
            transformation_name=transformation.name if transformation else None,
            output_name=transformation.output_name if transformation else None,
            output_unit=transformation.output_unit.abbreviation if transformation else None,
            output_product_id=transformation.output_product_id if transformation else None,
            expected_output_quantity=expected_output,
            requires_actual_output=bool(transformation and transformation.requires_actual_quantity),
        )
        db.add(line)
        db.flush()
        movement = StockMovement(
            business_id=user.business_id,
            product_id=product.id,
            movement_type=MovementType.SHIFT_DISPATCH,
            original_quantity=snapshot.original,
            presentation_id=snapshot.presentation_id,
            presentation_name=line.presentation_name,
            factor_used=snapshot.factor,
            base_quantity=-snapshot.base,
            stock_before=before,
            stock_after=after,
            user_id=user.id,
            reason="Entrega a producción",
            observation=payload.observation,
            reference=f"Turno: {shift.name}",
            idempotency_key=_movement_key(payload.idempotency_key, "dispatch", line.id),
            shift_id=shift.id,
        )
        balance.quantity = after
        db.add(movement)

    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="shift.opened",
        entity_type="inventory_shift",
        entity_id=str(shift.id),
        details={"name": shift.name, "items": len(payload.items)},
    )
    db.commit()
    return get_shift(db, user=user, shift_id=shift.id)


def close_shift(
    db: Session,
    *,
    user: User,
    shift_id: uuid.UUID,
    payload: ShiftCloseCreate,
) -> InventoryShift:
    shift = db.scalar(
        _shift_query(user).where(InventoryShift.id == shift_id).with_for_update()
    )
    if not shift:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Turno inexistente")
    if shift.status == ShiftStatus.CLOSED:
        if shift.close_idempotency_key == payload.idempotency_key:
            return shift
        raise HTTPException(status.HTTP_409_CONFLICT, "El turno ya está cerrado")

    provided = {item.shift_item_id: item for item in payload.items}
    expected = {item.id for item in shift.items}
    if set(provided) != expected:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "El cierre debe incluir todos los productos del turno una sola vez",
        )

    for line in sorted(shift.items, key=lambda item: str(item.product_id)):
        close_item = provided[line.id]
        remaining = Decimal(close_item.remaining_quantity)
        reusable = Decimal(close_item.reusable_quantity)
        loss = Decimal(close_item.loss_quantity)
        dispatched = Decimal(line.dispatched_quantity)
        if remaining > dispatched:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"El sobrante de {line.product.name} supera lo enviado al turno",
            )
        if reusable + loss > remaining:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"La reutilización y la pérdida de {line.product.name} superan el sobrante",
            )
        if line.requires_actual_output and close_item.actual_output_quantity is None:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"Indicá cuánto se obtuvo de {line.output_name}",
            )
        returned = remaining - reusable - loss
        if returned and not line.product.allow_return_to_stock:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"{line.product.name} no está configurado para volver al stock",
            )
        if reusable and not line.product.allow_reusable:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"{line.product.name} no está configurado para reutilizarse",
            )
        reuse_destination = (close_item.reuse_destination or "").strip() or None
        if reusable and not reuse_destination:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"Indicá para qué se reutiliza {line.product.name}",
            )
        if loss and not line.product.allow_loss:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"{line.product.name} no está configurado para registrar descartes",
            )
        loss_reason = None
        if loss:
            loss_reason = active_loss_reason(db, user.business_id, close_item.loss_reason).name

        balance = _locked_balance(db, line.product)
        before_return = Decimal(balance.quantity)
        return_before_loss = returned + loss
        after_return = before_return + return_before_loss
        if return_before_loss:
            db.add(
                StockMovement(
                    business_id=user.business_id,
                    product_id=line.product_id,
                    movement_type=MovementType.SHIFT_RETURN,
                    original_quantity=return_before_loss,
                    presentation_name=line.product.base_unit.name,
                    factor_used=Decimal("1"),
                    base_quantity=return_before_loss,
                    stock_before=before_return,
                    stock_after=after_return,
                    user_id=user.id,
                    reason="Devolución desde producción",
                    observation=close_item.observation,
                    reference=f"Cierre de turno: {shift.name}",
                    idempotency_key=_movement_key(payload.idempotency_key, "return", line.id),
                    shift_id=shift.id,
                )
            )
            balance.quantity = after_return

        if loss:
            before_loss = Decimal(balance.quantity)
            after_loss = before_loss - loss
            db.add(
                StockMovement(
                    business_id=user.business_id,
                    product_id=line.product_id,
                    movement_type=MovementType.LOSS,
                    original_quantity=loss,
                    presentation_name=line.product.base_unit.name,
                    factor_used=Decimal("1"),
                    base_quantity=-loss,
                    stock_before=before_loss,
                    stock_after=after_loss,
                    user_id=user.id,
                    reason=loss_reason,
                    observation=close_item.observation,
                    reference=f"Cierre de turno: {shift.name}",
                    idempotency_key=_movement_key(payload.idempotency_key, "loss", line.id),
                    shift_id=shift.id,
                )
            )
            balance.quantity = after_loss

        line.remaining_quantity = remaining
        line.returned_quantity = returned
        line.reusable_quantity = reusable
        line.reuse_destination = reuse_destination
        line.loss_quantity = loss
        line.consumed_quantity = dispatched - remaining
        line.loss_reason = loss_reason
        line.close_observation = close_item.observation
        line.actual_output_quantity = close_item.actual_output_quantity
        if reusable:
            audit(
                db,
                business_id=user.business_id,
                user_id=user.id,
                action="shift.item.reused",
                entity_type="inventory_shift_item",
                entity_id=str(line.id),
                details={
                    "shift_id": str(shift.id),
                    "product_id": str(line.product_id),
                    "quantity": str(reusable),
                    "destination": reuse_destination,
                },
            )
        if line.output_product_id and close_item.actual_output_quantity is not None:
            actual_output = Decimal(close_item.actual_output_quantity)
            if actual_output:
                output_product = _product(db, user.business_id, line.output_product_id)
                output_balance = _locked_balance(db, output_product)
                output_before = Decimal(output_balance.quantity)
                output_after = output_before + actual_output
                db.add(
                    StockMovement(
                        business_id=user.business_id,
                        product_id=output_product.id,
                        movement_type=MovementType.ENTRY,
                        original_quantity=actual_output,
                        presentation_name=line.output_unit,
                        factor_used=Decimal("1"),
                        base_quantity=actual_output,
                        stock_before=output_before,
                        stock_after=output_after,
                        user_id=user.id,
                        reason="Resultado de producción",
                        observation=close_item.observation,
                        reference=f"Cierre de turno: {shift.name}",
                        idempotency_key=_movement_key(payload.idempotency_key, "output", line.id),
                        shift_id=shift.id,
                    )
                )
                output_balance.quantity = output_after

    shift.status = ShiftStatus.CLOSED
    shift.closed_at = datetime.now(UTC)
    shift.closed_by_id = user.id
    shift.close_observation = payload.observation
    shift.close_idempotency_key = payload.idempotency_key
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="shift.closed",
        entity_type="inventory_shift",
        entity_id=str(shift.id),
        details={
            "consumed": str(sum(Decimal(item.consumed_quantity or 0) for item in shift.items)),
            "returned": str(sum(Decimal(item.returned_quantity or 0) for item in shift.items)),
            "reused": str(sum(Decimal(item.reusable_quantity or 0) for item in shift.items)),
            "lost": str(sum(Decimal(item.loss_quantity or 0) for item in shift.items)),
        },
    )
    db.commit()
    return get_shift(db, user=user, shift_id=shift.id)
