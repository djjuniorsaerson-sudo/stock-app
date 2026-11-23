import uuid


def test_loss_reasons_are_configurable_and_validated(auth_client, seeded):
    created = auth_client.post("/api/loss-reasons", json={"name": "Cocción excesiva"})
    assert created.status_code == 201
    assert created.json()["active"] is True

    active = auth_client.get("/api/loss-reasons?active_only=true")
    assert "Cocción excesiva" in [item["name"] for item in active.json()]

    product = auth_client.post(
        "/api/products",
        json={
            "internal_code": "POL-CAT",
            "name": "Pollo catálogo",
            "base_unit_id": str(seeded["unit"].id),
        },
    ).json()
    auth_client.post(
        "/api/entries",
        json={
            "product_id": product["id"],
            "quantity": "2",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    loss = auth_client.post(
        "/api/losses",
        json={
            "product_id": product["id"],
            "quantity": "1",
            "reason": "cocción excesiva",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    assert loss.status_code == 201
    assert loss.json()["reason"] == "Cocción excesiva"

    disabled = auth_client.put(
        f"/api/loss-reasons/{created.json()['id']}",
        json={"name": "Cocción excesiva", "active": False},
    )
    assert disabled.status_code == 200
    rejected = auth_client.post(
        "/api/losses",
        json={
            "product_id": product["id"],
            "quantity": "1",
            "reason": "Cocción excesiva",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    assert rejected.status_code == 422

    movements = auth_client.get("/api/movements").json()
    assert any(item["reason"] == "Cocción excesiva" for item in movements)


def test_categories_can_be_created_edited_and_deactivated(auth_client):
    created = auth_client.post(
        "/api/categories",
        json={"name": "Congelados", "description": "Productos de cámara"},
    )
    assert created.status_code == 201
    updated = auth_client.put(
        f"/api/categories/{created.json()['id']}",
        json={"name": "Congelados y fríos", "description": None, "active": False},
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Congelados y fríos"
    assert updated.json()["active"] is False


def test_units_can_be_created_edited_and_deactivated(auth_client):
    created = auth_client.post(
        "/api/units",
        json={
            "name": "bolsita",
            "abbreviation": "bolsa",
            "unit_type": "count",
            "decimal_places": 0,
        },
    )
    assert created.status_code == 201

    updated = auth_client.put(
        f"/api/units/{created.json()['id']}",
        json={
            "name": "bolsita cruda",
            "abbreviation": "bolsa",
            "unit_type": "count",
            "decimal_places": 0,
            "active": False,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "bolsita cruda"
    assert updated.json()["active"] is False


def test_product_can_store_presentations_transformations_and_handling_rules(auth_client, seeded):
    kilogram = auth_client.post(
        "/api/units",
        json={
            "name": "kilogramo",
            "abbreviation": "kg",
            "unit_type": "masa",
            "decimal_places": 3,
        },
    )
    assert kilogram.status_code == 201

    created = auth_client.post(
        "/api/products",
        json={
            "internal_code": "MAT-CRUDO",
            "name": "Matambre crudo",
            "base_unit_id": str(seeded["unit"].id),
            "allow_return_to_stock": True,
            "allow_reusable": True,
            "allow_loss": True,
            "presentations": [
                {
                    "name": "Caja de 10 bolsitas",
                    "conversion_factor": "10",
                    "use_for_entry": True,
                    "use_for_consumption": False,
                    "variable_quantity": False,
                }
            ],
            "transformations": [
                {
                    "name": "Cocción de matambre",
                    "output_name": "Matambre cocido",
                    "output_unit_id": kilogram.json()["id"],
                    "requires_actual_quantity": True,
                }
            ],
        },
    )
    assert created.status_code == 201
    assert created.json()["allow_reusable"] is True

    presentations = auth_client.get(
        f"/api/presentations?product_id={created.json()['id']}"
    )
    assert presentations.status_code == 200
    assert presentations.json()[0]["name"] == "Caja de 10 bolsitas"
    assert presentations.json()[0]["use_for_entry"] is True
    assert presentations.json()[0]["use_for_consumption"] is False

    transformations = auth_client.get(
        f"/api/product-transformations?product_id={created.json()['id']}"
    )
    assert transformations.status_code == 200
    assert transformations.json()[0]["output_name"] == "Matambre cocido"
    assert transformations.json()[0]["input_quantity"] == "1.000000"
    assert transformations.json()[0]["expected_output_quantity"] is None
    assert transformations.json()[0]["requires_actual_quantity"] is True
    output_product = next(
        item for item in auth_client.get("/api/products").json()
        if item["id"] == transformations.json()[0]["output_product_id"]
    )
    assert output_product["production_only"] is True
    rejected_entry = auth_client.post(
        "/api/entries",
        json={
            "product_id": output_product["id"],
            "quantity": "1",
            "idempotency_key": "production-only-entry-test",
        },
    )
    assert rejected_entry.status_code == 422


def test_product_can_be_edited_removed_and_restored_without_losing_it(auth_client, seeded):
    created = auth_client.post(
        "/api/products",
        json={
            "internal_code": "POL-EDIT",
            "name": "Pollo para editar",
            "base_unit_id": str(seeded["unit"].id),
        },
    )
    assert created.status_code == 201
    product_id = created.json()["id"]

    edited = auth_client.put(
        f"/api/products/{product_id}",
        json={
            "name": "Pollo entero",
            "minimum_stock": "12",
            "allow_reusable": True,
        },
    )
    assert edited.status_code == 200
    assert edited.json()["name"] == "Pollo entero"
    assert edited.json()["minimum_stock"] == "12"
    assert edited.json()["allow_reusable"] is True

    removed = auth_client.delete(f"/api/products/{product_id}")
    assert removed.status_code == 200
    assert removed.json()["active"] is False
    assert not any(item["id"] == product_id for item in auth_client.get("/api/products").json())
    assert any(
        item["id"] == product_id
        for item in auth_client.get("/api/products?include_inactive=true").json()
    )
    assert not any(item["product_id"] == product_id for item in auth_client.get("/api/stock").json())

    restored = auth_client.put(f"/api/products/{product_id}", json={"active": True})
    assert restored.status_code == 200
    assert restored.json()["active"] is True


def test_duplicate_product_code_returns_clear_conflict_instead_of_500(auth_client, seeded):
    payload = {
        "internal_code": "GAS-COLA",
        "name": "Gaseosa cola",
        "base_unit_id": str(seeded["unit"].id),
        "presentations": [
            {
                "name": "Pack de 6",
                "conversion_factor": "6",
                "use_for_entry": True,
                "use_for_consumption": True,
            },
            {
                "name": "Botella",
                "conversion_factor": "1",
                "use_for_entry": False,
                "use_for_consumption": False,
                "use_for_sale": True,
            },
        ],
    }
    created = auth_client.post("/api/products", json=payload)
    assert created.status_code == 201

    duplicate = auth_client.post("/api/products", json={**payload, "name": "Otra gaseosa"})
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"] == "Ya existe un producto con ese código"

    removed = auth_client.delete(f"/api/products/{created.json()['id']}")
    assert removed.status_code == 200
    inactive_duplicate = auth_client.post(
        "/api/products", json={**payload, "name": "Gaseosa recreada"}
    )
    assert inactive_duplicate.status_code == 409
    assert "Ver quitados" in inactive_duplicate.json()["detail"]
