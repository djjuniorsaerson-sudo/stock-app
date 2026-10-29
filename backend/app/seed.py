from sqlalchemy import select

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models import Business, Category, LossReason, MeasurementUnit, Permission, Role, User

PERMISSIONS = {
    "stock.view": "Consultar stock",
    "stock.export": "Exportar stock y movimientos",
    "entries.create": "Registrar entradas",
    "losses.create": "Registrar pérdidas",
    "loss_reasons.manage": "Administrar motivos de pérdida",
    "movements.view": "Consultar historial",
    "counts.create": "Registrar conteos",
    "products.create": "Crear productos",
    "products.edit": "Modificar productos",
    "categories.manage": "Administrar categorías",
    "units.manage": "Administrar unidades",
    "presentations.manage": "Administrar presentaciones",
    "users.manage": "Administrar usuarios",
    "permissions.manage": "Administrar permisos",
    "reversals.create": "Crear reversiones",
    "audit.view": "Consultar auditoría",
    "shifts.view": "Consultar turnos de inventario",
    "shifts.create": "Abrir turnos y enviar mercadería",
    "shifts.close": "Cerrar turnos y conciliar mercadería",
}
ROLE_PERMISSIONS = {
    "PROPIETARIO": set(PERMISSIONS),
    "ENCARGADO": {
        "stock.view",
        "entries.create",
        "losses.create",
        "movements.view",
        "counts.create",
        "products.create",
        "products.edit",
        "presentations.manage",
        "shifts.view",
        "shifts.create",
        "shifts.close",
    },
    "TRABAJADOR": {"stock.view", "entries.create", "losses.create", "shifts.view", "shifts.create", "shifts.close"},
    "CONSULTA": {"stock.view", "movements.view", "shifts.view"},
}
UNITS = [
    ("unidad", "u", "unidad", 0),
    ("kilogramo", "kg", "masa", 3),
    ("gramo", "g", "masa", 0),
    ("litro", "l", "volumen", 3),
    ("mililitro", "ml", "volumen", 0),
]
CATEGORIES = [
    "Carnes",
    "Verdulería",
    "Fiambrería",
    "Bebidas",
    "Descartables",
    "Limpieza",
    "Ingredientes",
]
LOSS_REASONS = [
    "Vencimiento",
    "Producto seco",
    "Rotura",
    "Derrame",
    "Mal estado",
    "Error de manipulación",
    "Diferencia de conteo",
    "Otro",
]


def run():
    with SessionLocal() as db:
        business = db.scalar(select(Business).limit(1))
        if not business:
            business = Business(name=settings.business_name)
            db.add(business)
            db.flush()
        permissions = {}
        for code, description in PERMISSIONS.items():
            item = db.scalar(select(Permission).where(Permission.code == code))
            if not item:
                item = Permission(code=code, description=description)
                db.add(item)
                db.flush()
            permissions[code] = item
        roles = {}
        for name, codes in ROLE_PERMISSIONS.items():
            role = db.scalar(select(Role).where(Role.business_id == business.id, Role.name == name))
            if not role:
                role = Role(business_id=business.id, name=name, description=f"Rol {name.lower()}")
                db.add(role)
            role.permissions = [permissions[code] for code in codes]
            roles[name] = role
        for name, abbr, unit_type, decimals in UNITS:
            if not db.scalar(
                select(MeasurementUnit).where(
                    MeasurementUnit.business_id == business.id, MeasurementUnit.name == name
                )
            ):
                db.add(
                    MeasurementUnit(
                        business_id=business.id,
                        name=name,
                        abbreviation=abbr,
                        unit_type=unit_type,
                        decimal_places=decimals,
                    )
                )
        for name in CATEGORIES:
            if not db.scalar(
                select(Category).where(Category.business_id == business.id, Category.name == name)
            ):
                db.add(Category(business_id=business.id, name=name))
        for name in LOSS_REASONS:
            if not db.scalar(
                select(LossReason).where(
                    LossReason.business_id == business.id, LossReason.name == name
                )
            ):
                db.add(LossReason(business_id=business.id, name=name))
        db.flush()
        owner = db.scalar(
            select(User).where(
                User.business_id == business.id, User.email == settings.owner_email.lower()
            )
        )
        if not owner:
            owner = User(
                business_id=business.id,
                email=settings.owner_email.lower(),
                full_name=settings.owner_name,
                password_hash=hash_password(settings.owner_password),
                roles=[roles["PROPIETARIO"]],
            )
            db.add(owner)
        db.commit()


if __name__ == "__main__":
    run()
