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
    ProductPresentation,
    ProductTransformation,
    ShiftStatus,
    StockMovement,
    User,
)
from app.schemas import ShiftAddItemsCreate, ShiftCloseCreate, ShiftOpenCreate, ShiftOpenItem
from app.services.audit import audit
from app.services.inventory import _locked_balance, _product, _quantity
from app.services.loss_reasons import active_loss_reason


def _movement_key(operation_key: str, action: str, item_id: uuid.UUID) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"stockapp:{operation_key}:{action}:{item_id}"))


def _shift_query(user: User, location_id: uuid.UUID | None = None):
    query = select(InventoryShift).options(
        selectinload(InventoryShift.items).selectinload(InventoryShiftItem.product).selectinload(Product.base_unit),
        selectinload(InventoryShift.items).selectinload(InventoryShiftItem.presentation),
    ).where(InventoryShift.business_id == user.business_id)
    if location_id:
        query = query.where(InventoryShift.location_id == location_id)
    return query


def get_shift(db: Session, *, user: User, shift_id: uuid.UUID, location_id: uuid.UUID | None = None) -> InventoryShift:
    shift = db.scalar(_shift_query(user, location_id).where(InventoryShift.id == shift_id))
    if not shift:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Turno inexistente")
    return shift


def list_shifts(
    db: Session, *, user: User, state: ShiftStatus | None = None, limit: int = 50, location_id: uuid.UUID | None = None
) -> list[InventoryShift]:
    query = _shift_query(user, location_id)
    if state:
        query = query.where(InventoryShift.status == state)
    return list(
        db.scalars(query.order_by(InventoryShift.opened_at.desc()).limit(min(limit, 200))).all()
    )


def _dispatch_items(
    db: Session,
    *,
    user: User,
    shift: InventoryShift,
    items: list[ShiftOpenItem],
    operation_key: str,
    observation: str | None,
    location_id: uuid.UUID | None = None,
) -> None:
    for item_payload in sorted(
        items,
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
        balance = _locked_balance(db, product, location_id)
        before = Decimal(balance.quantity)
        after = before - snapshot.base
        if after < 0:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"No hay stock suficiente de {product.name} para enviar a producción",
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
            dispatch_operation_key=operation_key,
        )
        db.add(line)
        db.flush()
        movement = StockMovement(
            business_id=user.business_id,
            location_id=location_id,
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
            observation=observation,
            reference=f"Turno: {shift.name}",
            idempotency_key=_movement_key(operation_key, "dispatch", line.id),
            shift_id=shift.id,
        )
        balance.quantity = after
        db.add(movement)


def _add_automatic_items(db: Session, *, user: User, shift: InventoryShift) -> int:
    products = list(
        db.scalars(
            select(Product).where(
                Product.business_id == user.business_id,
                Product.active.is_(True),
                Product.control_frequency == "SHIFT",
            ).order_by(Product.name)
        ).all()
    )
    for product in products:
        db.add(
            InventoryShiftItem(
                shift_id=shift.id,
                product_id=product.id,
                dispatched_original_quantity=Decimal("0"),
                presentation_name=product.base_unit.name,
                factor_used=Decimal("1"),
                dispatched_quantity=Decimal("0"),
                automatic_control=True,
            )
        )
    return len(products)


def open_shift(db: Session, *, user: User, payload: ShiftOpenCreate, location_id: uuid.UUID | None = None) -> InventoryShift:
    existing = db.scalar(
        _shift_query(user, location_id).where(InventoryShift.idempotency_key == payload.idempotency_key)
    )
    if existing:
        return existing

    shift = InventoryShift(
        business_id=user.business_id,
        location_id=location_id,
        name=payload.name.strip(),
        business_date=payload.business_date,
        opened_by_id=user.id,
        observation=payload.observation,
        idempotency_key=payload.idempotency_key,
        source="MANUAL",
    )
    db.add(shift)
    db.flush()
    _dispatch_items(
        db,
        user=user,
        shift=shift,
        items=payload.items,
        operation_key=payload.idempotency_key,
        observation=payload.observation,
        location_id=location_id,
    )
    automatic_count = _add_automatic_items(db, user=user, shift=shift)
    if not payload.items and not automatic_count:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Elegí al menos un producto o configurá productos automáticos",
        )
    if len(payload.items) + automatic_count > 100:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "El turno supera 100 productos")

    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="shift.opened",
        entity_type="inventory_shift",
        entity_id=str(shift.id),
        details={"name": shift.name, "items": len(payload.items) + automatic_count},
    )
    db.commit()
    db.expire(shift, ["items"])
    return get_shift(db, user=user, shift_id=shift.id, location_id=location_id)


def add_shift_items(
    db: Session,
    *,
    user: User,
    shift_id: uuid.UUID,
    payload: ShiftAddItemsCreate,
    location_id: uuid.UUID | None = None,
) -> InventoryShift:
    shift = db.scalar(
        _shift_query(user, location_id).where(InventoryShift.id == shift_id).with_for_update()
    )
    if not shift:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Turno inexistente")
    if shift.status == ShiftStatus.CLOSED:
        raise HTTPException(status.HTTP_409_CONFLICT, "El turno ya está cerrado")
    if any(item.dispatch_operation_key == payload.idempotency_key for item in shift.items):
        return shift

    _dispatch_items(
        db,
        user=user,
        shift=shift,
        items=payload.items,
        operation_key=payload.idempotency_key,
        observation=payload.observation,
        location_id=location_id,
    )
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="shift.items_added",
        entity_type="inventory_shift",
        entity_id=str(shift.id),
        details={"items": len(payload.items)},
    )
    db.commit()
    db.expire(shift, ["items"])
    return get_shift(db, user=user, shift_id=shift.id, location_id=location_id)


def close_shift(
    db: Session,
    *,
    user: User,
    shift_id: uuid.UUID,
    payload: ShiftCloseCreate,
    location_id: uuid.UUID | None = None,
) -> InventoryShift:
    shift = db.scalar(
        _shift_query(user, location_id).where(InventoryShift.id == shift_id).with_for_update()
    )
    if not shift:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Turno inexistente")
    if shift.status == ShiftStatus.CLOSED:
        if shift.close_idempotency_key == payload.idempotency_key:
            return shift
        raise HTTPException(status.HTTP_409_CONFLICT, "El turno ya está cerrado")

    provided = {item.shift_item_id: item for item in payload.items}
    existing = {item.id: item for item in shift.items}
    if not set(provided).issubset(existing):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Uno de los productos no pertenece a este turno",
        )
    selected = [existing[item_id] for item_id in provided]
    already_closed = [line for line in selected if line.status == "CLOSED"]
    if already_closed:
        if len(already_closed) == len(selected) and all(
            line.close_idempotency_key == payload.idempotency_key for line in already_closed
        ):
            return shift
        raise HTTPException(status.HTTP_409_CONFLICT, "Uno de los productos ya está cerrado")

    closed_at = datetime.now(UTC)
    for line in sorted(selected, key=lambda item: str(item.product_id)):
        close_item = provided[line.id]
        sales_breakdown = []
        sold_total = Decimal("0")
        for sale in close_item.sales:
            sale_form = db.scalar(
                select(ProductPresentation).where(
                    ProductPresentation.id == sale.presentation_id,
                    ProductPresentation.product_id == line.product_id,
                    ProductPresentation.use_for_sale.is_(True),
                    ProductPresentation.active.is_(True),
                )
            )
            if not sale_form:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    f"Una forma de venta no corresponde a {line.product.name}",
                )
            sale_total = Decimal(sale.quantity) * Decimal(sale_form.conversion_factor)
            sold_total += sale_total
            sales_breakdown.append(
                {
                    "presentation_id": str(sale_form.id),
                    "name": sale_form.name,
                    "quantity": str(sale.quantity),
                    "factor": str(sale_form.conversion_factor),
                    "base_quantity": str(sale_total),
                }
            )

        # Una venta puede consumir otros productos además del producto vendido.
        # Ejemplo: una porción de papa vendida consume 1 porción de papa; una
        # forma de matambre puede consumir también una porción de papa.
        sale_consumption: dict[uuid.UUID, Decimal] = {}
        for sale in close_item.sales:
            sale_form = db.get(ProductPresentation, sale.presentation_id)
            if not sale_form or not sale_form.consumption_rules:
                continue
            for rule in sale_form.consumption_rules:
                try:
                    consumed_product_id = uuid.UUID(str(rule["product_id"]))
                    rule_quantity = Decimal(str(rule["quantity"]))
                except (KeyError, TypeError, ValueError, ArithmeticError):
                    raise HTTPException(
                        status.HTTP_422_UNPROCESSABLE_ENTITY,
                        f"La configuración de consumo de {sale_form.name} es inválida",
                    )
                if rule_quantity <= 0 or consumed_product_id == line.product_id:
                    raise HTTPException(
                        status.HTTP_422_UNPROCESSABLE_ENTITY,
                        f"La configuración de consumo de {sale_form.name} es inválida",
                    )
                sale_consumption[consumed_product_id] = (
                    sale_consumption.get(consumed_product_id, Decimal("0"))
                    + Decimal(sale.quantity) * rule_quantity
                )

        consumption_breakdown = []
        for consumed_product_id, consumed_quantity in sale_consumption.items():
            consumed_product = _product(db, user.business_id, consumed_product_id)
            if not consumed_product.active:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    f"El producto consumido {consumed_product.name} está inactivo",
                )
            balance = _locked_balance(db, consumed_product, location_id)
            before = Decimal(balance.quantity)
            after = before - consumed_quantity
            if after < 0:
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    f"No hay stock suficiente de {consumed_product.name} para las ventas cargadas",
                )
            db.add(
                StockMovement(
                    business_id=user.business_id,
                    location_id=location_id,
                    product_id=consumed_product.id,
                    movement_type=MovementType.SHIFT_DISPATCH,
                    original_quantity=consumed_quantity,
                    presentation_name=consumed_product.base_unit.name,
                    factor_used=Decimal("1"),
                    base_quantity=-consumed_quantity,
                    stock_before=before,
                    stock_after=after,
                    user_id=user.id,
                    reason="Consumo por ventas",
                    observation=close_item.observation,
                    reference=f"Cierre de turno: {shift.name}",
                    idempotency_key=_movement_key(
                        payload.idempotency_key,
                        f"sale-consumption-{consumed_product.id}",
                        line.id,
                    ),
                    shift_id=shift.id,
                )
            )
            balance.quantity = after
            consumption_breakdown.append(
                {
                    "product_id": str(consumed_product.id),
                    "product_name": consumed_product.name,
                    "quantity": str(consumed_quantity),
                    "unit": consumed_product.base_unit.abbreviation,
                }
            )

        if line.automatic_control:
            direct_used = Decimal(close_item.used_quantity)
            used_total = direct_used + sold_total
            balance = _locked_balance(db, line.product, location_id)
            before = Decimal(balance.quantity)
            after = before - used_total
            if after < 0:
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    f"No hay stock suficiente de {line.product.name}",
                )
            if direct_used:
                sales_breakdown.insert(
                    0,
                    {
                        "presentation_id": None,
                        "name": "Individual",
                        "quantity": str(direct_used),
                        "factor": "1",
                        "base_quantity": str(direct_used),
                    },
                )
            if used_total:
                db.add(
                    StockMovement(
                        business_id=user.business_id,
                        location_id=location_id,
                        product_id=line.product_id,
                        movement_type=MovementType.SHIFT_DISPATCH,
                        original_quantity=used_total,
                        presentation_name=line.product.base_unit.name,
                        factor_used=Decimal("1"),
                        base_quantity=-used_total,
                        stock_before=before,
                        stock_after=after,
                        user_id=user.id,
                        reason="Venta o uso registrado al cerrar turno",
                        observation=close_item.observation,
                        reference=f"Cierre de turno: {shift.name}",
                        idempotency_key=_movement_key(
                            payload.idempotency_key, "automatic-use", line.id
                        ),
                        shift_id=shift.id,
                    )
                )
                balance.quantity = after
            line.dispatched_original_quantity = used_total
            line.dispatched_quantity = used_total
            line.remaining_quantity = Decimal("0")
            line.returned_quantity = Decimal("0")
            line.reusable_quantity = Decimal("0")
            line.loss_quantity = Decimal("0")
            line.consumed_quantity = used_total
            line.sales_breakdown = sales_breakdown or None
            line.consumption_breakdown = consumption_breakdown or None
            line.close_observation = close_item.observation
            line.status = "CLOSED"
            line.closed_at = closed_at
            line.closed_by_id = user.id
            line.close_idempotency_key = payload.idempotency_key
            continue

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
        if (
            line.output_product_id
            and close_item.actual_output_quantity is not None
            and Decimal(close_item.actual_output_quantity) > 0
            and remaining == dispatched
        ):
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"No se puede obtener {line.output_name} sin descontar {line.product.name}",
            )
        if sold_total > dispatched:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"Las ventas cargadas de {line.product.name} superan lo enviado al turno",
            )
        expected_remaining = dispatched - sold_total if sales_breakdown else None
        stock_difference = remaining - expected_remaining if expected_remaining is not None else None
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
        reuse_product = None
        reuse_destination = None
        selected_reuse_product_id = close_item.reuse_product_id or line.product.default_reuse_product_id
        if reusable and not selected_reuse_product_id:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"Elegí el producto que recibe la reutilización de {line.product.name}",
            )
        if reusable:
            reuse_product = _product(db, user.business_id, selected_reuse_product_id)
            if not reuse_product.active:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "El producto de reutilización está inactivo",
                )
            if reuse_product.id == line.product_id:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "Elegí un producto distinto para la reutilización",
                )
            if reuse_product.base_unit_id != line.product.base_unit_id:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "El producto de reutilización debe usar la misma unidad base",
                )
            reuse_destination = reuse_product.name
        if loss and not line.product.allow_loss:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"{line.product.name} no está configurado para registrar descartes",
            )
        loss_reason = None
        if loss:
            loss_reason = active_loss_reason(db, user.business_id, close_item.loss_reason).name

        balance = _locked_balance(db, line.product, location_id)
        before_return = Decimal(balance.quantity)
        return_before_loss = returned + loss
        after_return = before_return + return_before_loss
        if return_before_loss:
            db.add(
                StockMovement(
                    business_id=user.business_id,
                    location_id=location_id,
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
                    location_id=location_id,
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

        if reuse_product:
            reuse_balance = _locked_balance(db, reuse_product, location_id)
            reuse_before = Decimal(reuse_balance.quantity)
            reuse_after = reuse_before + reusable
            db.add(
                StockMovement(
                    business_id=user.business_id,
                    location_id=location_id,
                    product_id=reuse_product.id,
                    movement_type=MovementType.ENTRY,
                    original_quantity=reusable,
                    presentation_name=reuse_product.base_unit.name,
                    factor_used=Decimal("1"),
                    base_quantity=reusable,
                    stock_before=reuse_before,
                    stock_after=reuse_after,
                    user_id=user.id,
                    reason=f"Reutilización desde {line.product.name}",
                    observation=close_item.observation,
                    reference=f"Cierre de turno: {shift.name}",
                    idempotency_key=_movement_key(payload.idempotency_key, "reuse-output", line.id),
                    shift_id=shift.id,
                )
            )
            reuse_balance.quantity = reuse_after

        line.remaining_quantity = remaining
        line.returned_quantity = returned
        line.reusable_quantity = reusable
        line.reuse_product_id = reuse_product.id if reuse_product else None
        line.reuse_destination = reuse_destination
        line.loss_quantity = loss
        line.consumed_quantity = dispatched - remaining
        line.sales_breakdown = sales_breakdown or None
        line.consumption_breakdown = consumption_breakdown or None
        line.expected_remaining_quantity = expected_remaining
        line.stock_difference = stock_difference
        line.loss_reason = loss_reason
        line.close_observation = close_item.observation
        line.actual_output_quantity = close_item.actual_output_quantity
        line.status = "CLOSED"
        line.closed_at = closed_at
        line.closed_by_id = user.id
        line.close_idempotency_key = payload.idempotency_key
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
                    "reuse_product_id": str(reuse_product.id),
                    "quantity": str(reusable),
                    "destination": reuse_destination,
                },
            )
        if line.output_product_id and close_item.actual_output_quantity is not None:
            actual_output = Decimal(close_item.actual_output_quantity)
            if actual_output:
                output_product = _product(db, user.business_id, line.output_product_id)
                output_balance = _locked_balance(db, output_product, location_id)
                output_before = Decimal(output_balance.quantity)
                output_after = output_before + actual_output
                db.add(
                    StockMovement(
                        business_id=user.business_id,
                        location_id=location_id,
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

    pending = [item for item in shift.items if item.status != "CLOSED"]
    if not pending:
        shift.status = ShiftStatus.CLOSED
        shift.closed_at = closed_at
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
    else:
        audit(
            db,
            business_id=user.business_id,
            user_id=user.id,
            action="shift.items_closed",
            entity_type="inventory_shift",
            entity_id=str(shift.id),
            details={
                "closed_item_ids": [str(item.id) for item in selected],
                "pending_items": len(pending),
            },
        )
    db.commit()
    return get_shift(db, user=user, shift_id=shift.id, location_id=location_id)
