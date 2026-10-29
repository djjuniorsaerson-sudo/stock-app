from app.models import Session


def test_login_session_and_logout(client, db):
    bad = client.post(
        "/api/auth/login", json={"email": "owner@example.com", "password": "incorrecta"}
    )
    assert bad.status_code == 401
    login = client.post(
        "/api/auth/login", json={"email": "owner@example.com", "password": "Password123!"}
    )
    assert login.status_code == 200
    assert login.cookies.get("stockapp_session")
    assert login.json()["permissions"]
    csrf = client.cookies.get("stockapp_csrf")
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    logout = client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf})
    assert logout.status_code == 204
    assert db.query(Session).filter(Session.revoked_at.is_not(None)).count() == 1


def test_mutation_requires_csrf(client):
    client.post("/api/auth/login", json={"email": "owner@example.com", "password": "Password123!"})
    response = client.post("/api/categories", json={"name": "Carnes"})
    assert response.status_code == 403


def test_inactive_user_cannot_login(client, db, seeded):
    seeded["user"].active = False
    db.commit()
    assert (
        client.post(
            "/api/auth/login", json={"email": "owner@example.com", "password": "Password123!"}
        ).status_code
        == 401
    )
