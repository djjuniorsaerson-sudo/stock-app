import uuid
from decimal import Decimal


def create_product(auth_client, seeded, code, name):
    response = auth_client.post(
        "/api/products",
        json={
            "internal_code": code,
            "name": name,
            "base_unit_id": str(seeded["unit"].id),
        },
    )
    assert response.status_code == 201
    return response.json()


def add_stock(auth_client, product_id, quantity):
    response = auth_client.post(
        "/api/entries",
        json={
            "product_id": product_id,
            "quantity": str(quantity),
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    assert response.status_code == 201


def test_recipe_production_discounts_ingredients_and_adds_output(auth_client, seeded):
    filling = create_product(auth_client, seeded, "PIC-001", "Picadillo de pollo")
    lids = create_product(auth_client, seeded, "TAP-001", "Tapa de empanada")
    empanadas = create_product(auth_client, seeded, "EMP-001", "Empanada de pollo")
    add_stock(auth_client, filling["id"], 10)
    add_stock(auth_client, lids["id"], 120)

    recipe = auth_client.post(
        "/api/recipes",
        json={
            "name": "Docena de empanadas de pollo",
            "output_product_id": empanadas["id"],
            "output_quantity": "12",
            "ingredients": [
                {"product_id": filling["id"], "quantity": "1"},
                {"product_id": lids["id"], "quantity": "12"},
            ],
        },
    )
    assert recipe.status_code == 201

    key = str(uuid.uuid4())
    payload = {"batches": "2", "idempotency_key": key}
    produced = auth_client.post(f"/api/recipes/{recipe.json()['id']}/produce", json=payload)
    assert produced.status_code == 201
    assert Decimal(produced.json()["output_quantity"]) == Decimal("24")

    repeated = auth_client.post(f"/api/recipes/{recipe.json()['id']}/produce", json=payload)
    assert repeated.status_code == 201
    assert repeated.json()["id"] == produced.json()["id"]

    stock = {
        row["product_id"]: Decimal(row["quantity"])
        for row in auth_client.get("/api/stock").json()
    }
    assert stock[filling["id"]] == Decimal("8")
    assert stock[lids["id"]] == Decimal("96")
    assert stock[empanadas["id"]] == Decimal("24")

    movement_types = [
        row["movement_type"] for row in auth_client.get("/api/movements?page_size=50").json()
    ]
    assert movement_types.count("RECIPE_CONSUMPTION") == 2
    assert movement_types.count("RECIPE_PRODUCTION") == 1


def test_recipe_production_rejects_shortage_without_changing_stock(auth_client, seeded):
    filling = create_product(auth_client, seeded, "PIC-002", "Picadillo escaso")
    empanadas = create_product(auth_client, seeded, "EMP-002", "Empanada especial")
    add_stock(auth_client, filling["id"], 1)
    recipe = auth_client.post(
        "/api/recipes",
        json={
            "name": "Empanadas especiales",
            "output_product_id": empanadas["id"],
            "output_quantity": "12",
            "ingredients": [{"product_id": filling["id"], "quantity": "2"}],
        },
    ).json()

    response = auth_client.post(
        f"/api/recipes/{recipe['id']}/produce",
        json={"batches": "1", "idempotency_key": str(uuid.uuid4())},
    )
    assert response.status_code == 409
    stock = {
        row["product_id"]: Decimal(row["quantity"])
        for row in auth_client.get("/api/stock").json()
    }
    assert stock[filling["id"]] == Decimal("1")
    assert stock[empanadas["id"]] == Decimal("0")
