from datetime import UTC, datetime
from typing import Annotated, Callable

from fastapi import Cookie, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.security import token_digest
from app.models import PermissionEffect, Session as UserSession, User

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


def require(permission: str) -> Callable:
    def dependency(user: CurrentUser) -> User:
        if permission not in permissions_for(user):
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Falta el permiso {permission}")
        return user

    return dependency
