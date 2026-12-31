import csv
import io
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, StreamingResponse
from openpyxl import Workbook
from sqlalchemy import func, or_, select

from app.api.deps import CurrentLocation, CurrentUser, Db, permissions_for, require
from app.models import Category, LocationStockBalance, MovementType, Product, StockBalance, StockMovement
from app.schemas import (
    CountCreate,
    CountOut,
    MovementCreate,
    MovementOut,
    ReversalCreate,
    StockRow,
    WeeklyControlCreate,
)
from app.services.audit import audit
from app.services.inventory import create_count, create_movement, create_weekly_control, reverse_movement
from app.services.loss_reasons import active_loss_reason
from app.services.movement_photos import photo_path, remove_photo, store_movement_photo

router = APIRouter(tags=["Inventario"])


@router.post("/entries", response_model=MovementOut, status_code=201)
def entry(payload: MovementCreate, db: Db, location: CurrentLocation, user=Depends(require("entries.create"))):
    return create_movement(db, user=user, kind=MovementType.ENTRY, payload=payload, location_id=location.id)


@router.post("/losses", response_model=MovementOut, status_code=201)
def loss(payload: MovementCreate, db: Db, location: CurrentLocation, user=Depends(require("losses.create"))):
    reason = active_loss_reason(db, user.business_id, payload.reason)
    payload.reason = reason.name
    return create_movement(db, user=user, kind=MovementType.LOSS, payload=payload, location_id=location.id)


@router.post("/weekly-controls", response_model=list[MovementOut], status_code=201)
def weekly_control(
    payload: WeeklyControlCreate,
    db: Db,
    location: CurrentLocation,
    user=Depends(require("shifts.close")),
):
    return create_weekly_control(db, user=user, payload=payload, location_id=location.id)


@router.post("/counts", response_model=CountOut, status_code=201)
def count(payload: CountCreate, db: Db, location: CurrentLocation, user=Depends(require("counts.create"))):
    result = create_count(db, user=user, payload=payload, location_id=location.id)
    return {
        "id": result.id,
        "expected_quantity": result.expected_quantity,
        "counted_quantity": result.counted_quantity,
        "difference": result.difference,
        "adjustment_movement_id": result.adjustment_movement_id,
    }


@router.get("/stock", response_model=list[StockRow])
def stock(
    db: Db,
    location: CurrentLocation,
    user=Depends(require("stock.view")),
    search: str | None = None,
    category_id: uuid.UUID | None = None,
    state: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
):
    last_move = (
        select(StockMovement.product_id, func.max(StockMovement.occurred_at).label("last_at"))
        .where(StockMovement.location_id == location.id)
        .group_by(StockMovement.product_id)
        .subquery()
    )
    query = (
        select(Product, LocationStockBalance.quantity, Category.name, last_move.c.last_at)
        .outerjoin(LocationStockBalance, (LocationStockBalance.product_id == Product.id) & (LocationStockBalance.location_id == location.id))
        .outerjoin(Category, Category.id == Product.category_id)
        .outerjoin(last_move, last_move.c.product_id == Product.id)
        .where(
            Product.business_id == user.business_id,
            Product.active.is_(True),
        )
    )
    if search:
        query = query.where(
            or_(Product.name.ilike(f"%{search}%"), Product.internal_code.ilike(f"%{search}%"))
        )
    if category_id:
        query = query.where(Product.category_id == category_id)
    query = query.order_by(Product.name).offset((page - 1) * page_size).limit(page_size)
    rows = []
    for product, quantity, category, last_at in db.execute(query):
        qty = quantity or 0
        current_state = (
            "Sin stock"
            if qty == 0
            else (
                "Stock bajo"
                if product.minimum_stock is not None and qty <= product.minimum_stock
                else "Normal"
            )
        )
        if state and current_state != state:
            continue
        rows.append(
            StockRow(
                product_id=product.id,
                code=product.internal_code,
                product=product.name,
                category=category,
                quantity=qty,
                unit=product.base_unit.abbreviation,
                minimum_stock=product.minimum_stock,
                status=current_state,
                last_movement_at=last_at,
            )
        )
    return rows


def movement_query(user, *, location_id=None, product_id=None, movement_type=None, date_from=None, date_to=None):
    query = select(StockMovement).where(StockMovement.business_id == user.business_id)
    if location_id:
        query = query.where(StockMovement.location_id == location_id)
    if product_id:
        query = query.where(StockMovement.product_id == product_id)
    if movement_type:
        query = query.where(StockMovement.movement_type == movement_type)
    if date_from:
        query = query.where(StockMovement.occurred_at >= date_from)
    if date_to:
        query = query.where(StockMovement.occurred_at <= date_to)
    return query.order_by(StockMovement.occurred_at.desc())


@router.get("/movements", response_model=list[MovementOut])
def movements(
    db: Db,
    location: CurrentLocation,
    user=Depends(require("movements.view")),
    product_id: uuid.UUID | None = None,
    movement_type: MovementType | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
):
    query = movement_query(
        user,
        location_id=location.id, product_id=product_id,
        movement_type=movement_type,
        date_from=date_from,
        date_to=date_to,
    )
    return db.scalars(query.offset((page - 1) * page_size).limit(page_size)).all()


@router.post("/movements/{movement_id}/reversal", response_model=MovementOut, status_code=201)
def reversal(
    movement_id: uuid.UUID,
    payload: ReversalCreate,
    db: Db,
    location: CurrentLocation,
    user=Depends(require("reversals.create")),
):
    return reverse_movement(db, user=user, movement_id=movement_id, location_id=location.id, **payload.model_dump())


@router.post("/movements/{movement_id}/photo", status_code=201)
async def attach_movement_photo(
    movement_id: uuid.UUID,
    db: Db,
    location: CurrentLocation,
    user: CurrentUser,
    photo: UploadFile = File(...),
):
    movement = db.scalar(
        select(StockMovement).where(
            StockMovement.id == movement_id,
            StockMovement.business_id == user.business_id,
            StockMovement.location_id == location.id,
        )
    )
    if not movement:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Movimiento no encontrado")
    if movement.movement_type not in {MovementType.ENTRY, MovementType.LOSS}:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Este movimiento no admite fotos")
    if movement.user_id != user.id and "audit.view" not in permissions_for(user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No puede adjuntar una foto a este movimiento")
    if movement.photo_storage_key:
        raise HTTPException(status.HTTP_409_CONFLICT, "El movimiento ya tiene una foto")

    storage_key, content_type, original_name = await store_movement_photo(photo)
    try:
        movement.photo_storage_key = storage_key
        movement.photo_content_type = content_type
        movement.photo_original_name = original_name
        audit(
            db,
            business_id=user.business_id,
            user_id=user.id,
            action="inventory.photo_attached",
            entity_type="stock_movement",
            entity_id=str(movement.id),
            details={"content_type": content_type},
        )
        db.commit()
    except Exception:
        db.rollback()
        remove_photo(storage_key)
        raise
    return {"movement_id": movement.id, "has_photo": True}


@router.get("/movements/{movement_id}/photo")
def movement_photo(
    movement_id: uuid.UUID,
    db: Db,
    location: CurrentLocation,
    user=Depends(require("movements.view")),
):
    movement = db.scalar(
        select(StockMovement).where(
            StockMovement.id == movement_id,
            StockMovement.business_id == user.business_id,
            StockMovement.location_id == location.id,
        )
    )
    if not movement or not movement.photo_storage_key:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Foto no encontrada")
    path = photo_path(movement.photo_storage_key)
    if not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "El archivo de la foto no está disponible")
    return FileResponse(
        path,
        media_type=movement.photo_content_type or "application/octet-stream",
        filename=movement.photo_original_name or path.name,
        content_disposition_type="inline",
    )


def _export_rows(db, user, location):
    return db.scalars(movement_query(user, location_id=location.id)).all()


@router.get("/exports/movements.csv")
def export_csv(db: Db, location: CurrentLocation, user=Depends(require("stock.export"))):
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "fecha",
            "producto_id",
            "tipo",
            "cantidad_original",
            "presentacion",
            "factor",
            "cantidad_base",
            "stock_anterior",
            "stock_posterior",
            "usuario_id",
            "motivo",
            "observacion",
            "referencia",
        ]
    )
    for m in _export_rows(db, user, location):
        writer.writerow(
            [
                m.occurred_at.isoformat(),
                m.product_id,
                m.movement_type.value,
                m.original_quantity,
                m.presentation_name,
                m.factor_used,
                m.base_quantity,
                m.stock_before,
                m.stock_after,
                m.user_id,
                m.reason,
                m.observation,
                m.reference,
            ]
        )
    audit(db, business_id=user.business_id, user_id=user.id, action="export.movements_csv")
    db.commit()
    data = ("\ufeff" + output.getvalue()).encode("utf-8")
    return StreamingResponse(
        iter([data]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=movimientos.csv"},
    )


@router.get("/exports/movements.xlsx")
def export_xlsx(db: Db, location: CurrentLocation, user=Depends(require("stock.export"))):
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Movimientos"
    sheet.append(
        [
            "Fecha",
            "Producto",
            "Tipo",
            "Cantidad original",
            "Presentación",
            "Factor",
            "Cantidad base",
            "Stock anterior",
            "Stock posterior",
            "Usuario",
            "Motivo",
            "Observación",
            "Referencia",
        ]
    )
    for m in _export_rows(db, user, location):
        sheet.append(
            [
                m.occurred_at.replace(tzinfo=None),
                str(m.product_id),
                m.movement_type.value,
                float(m.original_quantity),
                m.presentation_name,
                float(m.factor_used),
                float(m.base_quantity),
                float(m.stock_before),
                float(m.stock_after),
                str(m.user_id),
                m.reason,
                m.observation,
                m.reference,
            ]
        )
    stream = io.BytesIO()
    workbook.save(stream)
    stream.seek(0)
    audit(db, business_id=user.business_id, user_id=user.id, action="export.movements_xlsx")
    db.commit()
    return StreamingResponse(
        stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=movimientos.xlsx"},
    )
