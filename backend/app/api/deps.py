from datetime import UTC, datetime
from typing import Annotated, Callable

from fastapi import Cookie, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.security import token_digest
from app.models import PermissionEffect, Session as UserSession, StorageLocation, User

Db = Annotated[Session, Depends(get_db)]


def permissions_for(user: User) -> set[str]:
    values = {permission.code for role in user.roles for permission in role.permissions}
    for override in user.permissions:
        code = override.permission.code
        if override.effect == PermissionEffect.DENY:
            values.discard(code)
        else:
            values.add(code)
    return values


def current_user(
    request: Request,
    db: Db,
    session_token: Annotated[str | None, Cookie(alias=settings.session_cookie_name)] = None,
) -> User:
    if not session_token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Debe iniciar sesión")
    session = db.scalar(
        select(UserSession).where(UserSession.token_hash == token_digest(session_token))
    )
    now = datetime.now(UTC)
    expiry = (
        session.expires_at
        if session and session.expires_at.tzinfo
        else (session.expires_at.replace(tzinfo=UTC) if session else None)
    )
    if not session or session.revoked_at or expiry < now or not session.user.active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "La sesión no es válida")
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        csrf = request.headers.get("X-CSRF-Token")
        cookie_csrf = request.cookies.get(settings.csrf_cookie_name)
        if not csrf or csrf != cookie_csrf or token_digest(csrf) != session.csrf_hash:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Token CSRF inválido")
    session.last_seen_at = now
    return session.user


CurrentUser = Annotated[User, Depends(current_user)]


def current_location(request: Request, db: Db, user: CurrentUser) -> StorageLocation:
    requested = request.headers.get("X-Location-ID")
    query = select(StorageLocation).where(
        StorageLocation.business_id == user.business_id,
        StorageLocation.active.is_(True),
    )
    if requested:
        try:
            import uuid
            location_id = uuid.UUID(requested)
        except ValueError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "La ubicación elegida no es válida")
        query = query.where(StorageLocation.id == location_id)
    location = db.scalar(query.order_by(StorageLocation.created_at))
    if not location:
        # Keeps old development databases usable; migrations create this explicitly in production.
        location = StorageLocation(business_id=user.business_id, name="Depósito principal")
        db.add(location)
        db.commit()
        db.refresh(location)
    if not location:
        raise HTTPException(status.HTTP_409_CONFLICT, "No hay una ubicación activa configurada")
    return location


CurrentLocation = Annotated[StorageLocation, Depends(current_location)]


def require(permission: str) -> Callable:
    def dependency(user: CurrentUser) -> User:
        if permission not in permissions_for(user):
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Falta el permiso {permission}")
        return user

    return dependency
