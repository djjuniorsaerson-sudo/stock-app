from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import select, update

from app.api.deps import CurrentUser, Db, permissions_for
from app.core.config import settings
from app.core.security import (
    expires_at,
    hash_password,
    new_session_token,
    token_digest,
    verify_password,
)
from app.models import Session as UserSession, User
from app.schemas import LoginIn, PasswordChange, UserOut
from app.services.audit import audit

router = APIRouter(prefix="/auth", tags=["Autenticación"])


@router.post("/login", response_model=UserOut)
def login(payload: LoginIn, request: Request, response: Response, db: Db):
    user = db.scalar(select(User).where(User.email == payload.email.lower()))
    now = datetime.now(UTC)
    if not user or not user.active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Credenciales inválidas")
    if user.locked_until and user.locked_until > now:
        raise HTTPException(status.HTTP_423_LOCKED, "Usuario bloqueado temporalmente")
    if not verify_password(payload.password, user.password_hash):
        user.failed_login_attempts += 1
        if user.failed_login_attempts >= settings.login_max_attempts:
            user.locked_until = now + timedelta(minutes=settings.login_lock_minutes)
        audit(
            db,
            business_id=user.business_id,
            user_id=user.id,
            action="auth.login_failed",
            ip_address=request.client.host if request.client else None,
        )
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Credenciales inválidas")
    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    token, csrf = new_session_token(), new_session_token()
    db.add(
        UserSession(
            user_id=user.id,
            token_hash=token_digest(token),
            csrf_hash=token_digest(csrf),
            expires_at=expires_at(),
            ip_address=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent", "")[:300],
        )
    )
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="auth.login",
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    response.set_cookie(
        settings.session_cookie_name,
        token,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="strict",
        max_age=settings.session_ttl_hours * 3600,
        path="/",
    )
    response.set_cookie(
        settings.csrf_cookie_name,
        csrf,
        httponly=False,
        secure=settings.session_cookie_secure,
        samesite="strict",
        max_age=settings.session_ttl_hours * 3600,
        path="/",
    )
    return UserOut.model_validate(user).model_copy(
        update={"permissions": sorted(permissions_for(user))}
    )


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser):
    return UserOut.model_validate(user).model_copy(
        update={"permissions": sorted(permissions_for(user))}
    )


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, user: CurrentUser, db: Db):
    token = request.cookies.get(settings.session_cookie_name)
    db.execute(
        update(UserSession)
        .where(UserSession.token_hash == token_digest(token))
        .values(revoked_at=datetime.now(UTC))
    )
    audit(db, business_id=user.business_id, user_id=user.id, action="auth.logout")
    db.commit()
    response.delete_cookie(settings.session_cookie_name, path="/")
    response.delete_cookie(settings.csrf_cookie_name, path="/")


@router.post("/change-password", status_code=204)
def change_password(payload: PasswordChange, user: CurrentUser, db: Db):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "La contraseña actual es incorrecta")
    user.password_hash = hash_password(payload.new_password)
    db.execute(
        update(UserSession)
        .where(UserSession.user_id == user.id)
        .values(revoked_at=datetime.now(UTC))
    )
    audit(db, business_id=user.business_id, user_id=user.id, action="auth.password_changed")
    db.commit()
