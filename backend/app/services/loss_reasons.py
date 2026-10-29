from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import LossReason


def active_loss_reason(db: Session, business_id, name: str | None) -> LossReason:
    normalized = (name or "").strip()
    if not normalized:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "El motivo es obligatorio")
    reason = db.scalar(
        select(LossReason).where(
            LossReason.business_id == business_id,
            LossReason.active.is_(True),
            func.lower(LossReason.name) == normalized.lower(),
        )
    )
    if not reason:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "El motivo de pérdida no existe o está desactivado",
        )
    return reason
