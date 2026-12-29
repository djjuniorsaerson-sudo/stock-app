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


def test_recipe_can_create_and_fill_its_finished_product(auth_client, seeded):
    filling = create_product(auth_client, seeded, "PIC-003", "Picadillo para empanadas")
    add_stock(auth_client, filling["id"], 3)

    created = auth_client.post(
        "/api/recipes",
        json={
            "name": "Empanadas de pollo",
            "new_output_product": {
                "name": "Empanada de pollo",
                "base_unit_id": str(seeded["unit"].id),
            },
            "output_quantity": "36",
            "ingredients": [{"product_id": filling["id"], "quantity": "1"}],
        },
    )
    assert created.status_code == 201
    recipe = created.json()
    output = next(
        item for item in auth_client.get("/api/products").json()
        if item["id"] == recipe["output_product_id"]
    )
    assert output["name"] == "Empanada de pollo"
    assert output["production_only"] is True

    produced = auth_client.post(
        f"/api/recipes/{recipe['id']}/produce",
        json={"batches": "2", "idempotency_key": str(uuid.uuid4())},
    )
    assert produced.status_code == 201
    assert Decimal(produced.json()["output_quantity"]) == Decimal("72")
    stock = {
        row["product_id"]: Decimal(row["quantity"])
        for row in auth_client.get("/api/stock").json()
    }
    assert stock[filling["id"]] == Decimal("1")
    assert stock[output["id"]] == Decimal("72")


def test_recipe_scales_to_requested_quantity_and_accepts_real_usage(auth_client, seeded):
    meat = create_product(auth_client, seeded, "CAR-EMP", "Carne para empanadas")
    empanadas = create_product(auth_client, seeded, "EMP-VAR", "Empanada de carne")
    add_stock(auth_client, meat["id"], 20)
    recipe = auth_client.post(
        "/api/recipes",
        json={
            "name": "Empanadas de carne variables",
            "output_product_id": empanadas["id"],
            "output_quantity": "300",
            "ingredients": [{"product_id": meat["id"], "quantity": "10"}],
        },
    ).json()

    produced = auth_client.post(
        f"/api/recipes/{recipe['id']}/produce",
        json={
            "quantity_to_produce": "100",
            "ingredient_quantities": [{"product_id": meat["id"], "quantity": "3.5"}],
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    assert produced.status_code == 201
    assert Decimal(produced.json()["output_quantity"]) == Decimal("100")
    stock = {
        row["product_id"]: Decimal(row["quantity"])
        for row in auth_client.get("/api/stock").json()
    }
    assert stock[meat["id"]] == Decimal("16.5")
    assert stock[empanadas["id"]] == Decimal("100")


def test_recipe_group_can_be_edited_and_archived(auth_client, seeded):
    filling = create_product(auth_client, seeded, "PIC-GRUPO", "Relleno agrupado")
    output = create_product(auth_client, seeded, "EMP-GRUPO", "Empanada agrupada")
    payload = {
        "name": "Receta agrupada",
        "group_name": "Empanadas",
        "output_product_id": output["id"],
        "output_quantity": "12",
        "ingredients": [{"product_id": filling["id"], "quantity": "1"}],
    }
    created = auth_client.post("/api/recipes", json=payload)
    assert created.status_code == 201
    recipe = created.json()
    assert recipe["group_name"] == "Empanadas"

    updated = auth_client.put(
        f"/api/recipes/{recipe['id']}",
        json={**payload, "name": "Receta agrupada editada", "group_name": "Carnes"},
    )
    assert updated.status_code == 200
    assert updated.json()["group_name"] == "Carnes"

    removed = auth_client.delete(f"/api/recipes/{recipe['id']}")
    assert removed.status_code == 204
    assert all(row["id"] != recipe["id"] for row in auth_client.get("/api/recipes").json())
