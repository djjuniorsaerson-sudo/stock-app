import uuid

from fastapi import APIRouter, Depends, Query

from app.api.deps import Db, require
from app.models import ShiftStatus
from app.schemas import ShiftAddItemsCreate, ShiftCloseCreate, ShiftOpenCreate, ShiftOut
from app.services.shifts import add_shift_items, close_shift, get_shift, list_shifts, open_shift

router = APIRouter(prefix="/shifts", tags=["Turnos de inventario"])


@router.get("", response_model=list[ShiftOut])
def shifts(
    db: Db,
    user=Depends(require("shifts.view")),
    state: ShiftStatus | None = None,
    limit: int = Query(50, ge=1, le=200),
):
    return list_shifts(db, user=user, state=state, limit=limit)


@router.get("/{shift_id}", response_model=ShiftOut)
def shift_detail(shift_id: uuid.UUID, db: Db, user=Depends(require("shifts.view"))):
    return get_shift(db, user=user, shift_id=shift_id)


@router.post("", response_model=ShiftOut, status_code=201)
def create_shift(
    payload: ShiftOpenCreate,
    db: Db,
    user=Depends(require("shifts.create")),
):
    return open_shift(db, user=user, payload=payload)


@router.post("/{shift_id}/items", response_model=ShiftOut, status_code=201)
def add_items_to_shift(
    shift_id: uuid.UUID,
    payload: ShiftAddItemsCreate,
    db: Db,
    user=Depends(require("shifts.create")),
):
    return add_shift_items(db, user=user, shift_id=shift_id, payload=payload)


@router.post("/{shift_id}/close", response_model=ShiftOut)
def finish_shift(
    shift_id: uuid.UUID,
    payload: ShiftCloseCreate,
    db: Db,
    user=Depends(require("shifts.close")),
):
    return close_shift(db, user=user, shift_id=shift_id, payload=payload)
