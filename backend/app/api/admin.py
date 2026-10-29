import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from app.api.deps import CurrentUser, Db, permissions_for, require
from app.core.security import hash_password
from app.models import AuditLog, Permission, PermissionEffect, Role, User, UserPermission
from app.schemas import UserCreate, UserOut, UserPermissionUpdate
from app.services.audit import audit

router = APIRouter(tags=["Administración"])


@router.get("/permissions")
def list_permissions(db: Db, user=Depends(require("permissions.manage"))):
    return [
        {"id": p.id, "code": p.code, "description": p.description}
        for p in db.scalars(select(Permission).order_by(Permission.code))
    ]


@router.get("/roles")
def list_roles(db: Db, user: CurrentUser):
    return [
        {
            "id": r.id,
            "name": r.name,
            "description": r.description,
            "permissions": [p.code for p in r.permissions],
        }
        for r in db.scalars(
            select(Role).where(Role.business_id == user.business_id).order_by(Role.name)
        )
    ]


@router.get("/users", response_model=list[UserOut])
def list_users(db: Db, user=Depends(require("users.manage"))):
    users = db.scalars(
        select(User).where(User.business_id == user.business_id).order_by(User.full_name)
    ).all()
    return [
        UserOut.model_validate(item).model_copy(
            update={"permissions": sorted(permissions_for(item))}
        )
        for item in users
    ]


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(payload: UserCreate, db: Db, user=Depends(require("users.manage"))):
    if db.scalar(
        select(User).where(User.business_id == user.business_id, User.email == payload.email)
    ):
        raise HTTPException(409, "Ya existe un usuario con ese correo")
    roles = db.scalars(
        select(Role).where(Role.business_id == user.business_id, Role.id.in_(payload.role_ids))
    ).all()
    item = User(
        business_id=user.business_id,
        email=payload.email,
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        roles=list(roles),
    )
    db.add(item)
    db.flush()
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="user.created",
        entity_type="user",
        entity_id=str(item.id),
    )
    db.commit()
    db.refresh(item)
    return UserOut.model_validate(item).model_copy(
        update={"permissions": sorted(permissions_for(item))}
    )


@router.patch("/users/{user_id}/active", response_model=UserOut)
def set_user_active(
    user_id: uuid.UUID, active: bool, db: Db, user=Depends(require("users.manage"))
):
    item = db.scalar(select(User).where(User.id == user_id, User.business_id == user.business_id))
    if not item:
        raise HTTPException(404, "Usuario inexistente")
    if item.id == user.id and not active:
        raise HTTPException(409, "No puede desactivar su propio usuario")
    item.active = active
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="user.activated" if active else "user.deactivated",
        entity_type="user",
        entity_id=str(item.id),
    )
    db.commit()
    return UserOut.model_validate(item).model_copy(
        update={"permissions": sorted(permissions_for(item))}
    )


@router.put("/users/{user_id}/permissions", response_model=UserOut)
def set_user_permissions(
    user_id: uuid.UUID,
    payload: UserPermissionUpdate,
    db: Db,
    user=Depends(require("permissions.manage")),
):
    item = db.scalar(select(User).where(User.id == user_id, User.business_id == user.business_id))
    if not item:
        raise HTTPException(404, "Usuario inexistente")
    if set(payload.allow) & set(payload.deny):
        raise HTTPException(422, "Un permiso no puede permitirse y denegarse a la vez")
    requested = set(payload.allow) | set(payload.deny)
    permissions = {
        permission.code: permission
        for permission in db.scalars(select(Permission).where(Permission.code.in_(requested)))
    }
    if set(permissions) != requested:
        raise HTTPException(422, "Uno o más permisos no existen")
    item.permissions = [
        UserPermission(permission=permissions[code], effect=PermissionEffect.ALLOW)
        for code in payload.allow
    ] + [
        UserPermission(permission=permissions[code], effect=PermissionEffect.DENY)
        for code in payload.deny
    ]
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="user.permissions_changed",
        entity_type="user",
        entity_id=str(item.id),
        details={"allow": payload.allow, "deny": payload.deny},
    )
    db.commit()
    return UserOut.model_validate(item).model_copy(
        update={"permissions": sorted(permissions_for(item))}
    )


@router.get("/audit")
def audit_log(db: Db, user=Depends(require("audit.view")), page: int = 1, page_size: int = 50):
    rows = db.scalars(
        select(AuditLog)
        .where(AuditLog.business_id == user.business_id)
        .order_by(AuditLog.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(min(page_size, 200))
    ).all()
    return [
        {
            "id": r.id,
            "action": r.action,
            "entity_type": r.entity_type,
            "entity_id": r.entity_id,
            "details": r.details,
            "user_id": r.user_id,
            "created_at": r.created_at,
        }
        for r in rows
    ]
