import os

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["SESSION_COOKIE_SECURE"] = "false"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import hash_password
from app.main import app
from app.models import Business, LossReason, MeasurementUnit, Permission, Role, User


@pytest.fixture()
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    with Session() as session:
        yield session
    Base.metadata.drop_all(engine)


@pytest.fixture()
def seeded(db):
    business = Business(name="Prueba")
    db.add(business)
    db.flush()
    codes = [
        "stock.view",
        "stock.export",
        "entries.create",
        "losses.create",
        "loss_reasons.manage",
        "movements.view",
        "counts.create",
        "products.create",
        "products.edit",
        "categories.manage",
        "units.manage",
        "presentations.manage",
        "users.manage",
        "permissions.manage",
        "reversals.create",
        "audit.view",
        "shifts.view",
        "shifts.create",
        "shifts.close",
    ]
    permissions = [Permission(code=code, description=code) for code in codes]
    role = Role(business_id=business.id, name="PROPIETARIO", permissions=permissions)
    unit = MeasurementUnit(
        business_id=business.id,
        name="unidad",
        abbreviation="u",
        unit_type="unidad",
        decimal_places=0,
    )
    user = User(
        business_id=business.id,
        email="owner@example.com",
        full_name="Propietario",
        password_hash=hash_password("Password123!"),
        roles=[role],
    )
    reasons = [
        LossReason(business_id=business.id, name=name)
        for name in ["Producto seco", "Rotura", "Otro"]
    ]
    db.add_all([role, unit, user, *reasons])
    db.commit()
    return {"business": business, "unit": unit, "user": user}


@pytest.fixture()
def client(db, seeded):
    def override():
        yield db

    app.dependency_overrides[get_db] = override
    with TestClient(app) as value:
        yield value
    app.dependency_overrides.clear()


@pytest.fixture()
def auth_client(client):
    response = client.post(
        "/api/auth/login", json={"email": "owner@example.com", "password": "Password123!"}
    )
    assert response.status_code == 200
    csrf = client.cookies.get("stockapp_csrf")
    client.headers.update({"X-CSRF-Token": csrf})
    return client
