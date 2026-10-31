import uuid
from datetime import date
from decimal import Decimal


def setup_chicken_stock(auth_client, seeded):
    product = auth_client.post(
        "/api/products",
        json={
            "internal_code": "POL-TURNO",
            "name": "Pollo para turno",
            "base_unit_id": str(seeded["unit"].id),
            "presentations": [{"name": "Cajón", "conversion_factor": "9"}],
        },
    ).json()
    presentation = auth_client.get(
        f"/api/presentations?product_id={product['id']}"
    ).json()[0]
    auth_client.post(
        "/api/entries",
        json={
            "product_id": product["id"],
            "presentation_id": presentation["id"],
            "quantity": "10",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    return product, presentation


def test_shift_dispatch_return_loss_and_consumption(auth_client, seeded):
    product, presentation = setup_chicken_stock(auth_client, seeded)
    open_key = str(uuid.uuid4())
    opening_payload = {
        "name": "Turno mañana",
        "business_date": date.today().isoformat(),
        "idempotency_key": open_key,
        "items": [
            {
                "product_id": product["id"],
                "presentation_id": presentation["id"],
                "quantity": "4",
            }
        ],
    }
    opened = auth_client.post("/api/shifts", json=opening_payload)
    assert opened.status_code == 201
    shift = opened.json()
    assert shift["status"] == "OPEN"
    assert shift["items"][0]["dispatched_quantity"] == "36.000000"
    assert auth_client.get("/api/stock").json()[0]["quantity"] == "54.000000"

    repeated_open = auth_client.post("/api/shifts", json=opening_payload)
    assert repeated_open.status_code == 201
    assert repeated_open.json()["id"] == shift["id"]
    assert auth_client.get("/api/stock").json()[0]["quantity"] == "54.000000"

    close_key = str(uuid.uuid4())
    closing_payload = {
        "idempotency_key": close_key,
        "observation": "Cierre controlado",
        "items": [
            {
                "shift_item_id": shift["items"][0]["id"],
                "remaining_quantity": "10",
                "loss_quantity": "2",
                "loss_reason": "Producto seco",
            }
        ],
    }
    closed = auth_client.post(f"/api/shifts/{shift['id']}/close", json=closing_payload)
    assert closed.status_code == 200
    closed_item = closed.json()["items"][0]
    assert closed.json()["status"] == "CLOSED"
    assert closed_item["consumed_quantity"] == "26.000000"
    assert Decimal(closed_item["remaining_quantity"]) == Decimal("10")
    assert Decimal(closed_item["returned_quantity"]) == Decimal("8")
    assert Decimal(closed_item["loss_quantity"]) == Decimal("2")
    assert auth_client.get("/api/stock").json()[0]["quantity"] == "62.000000"

    repeated_close = auth_client.post(
        f"/api/shifts/{shift['id']}/close", json=closing_payload
    )
    assert repeated_close.status_code == 200
    assert auth_client.get("/api/stock").json()[0]["quantity"] == "62.000000"

    movements = auth_client.get("/api/movements?page_size=20").json()
    types = [movement["movement_type"] for movement in movements]
    assert types.count("ENTRY") == 1
    assert types.count("SHIFT_DISPATCH") == 1
    assert types.count("SHIFT_RETURN") == 1
    assert types.count("LOSS") == 1


def test_shift_close_rejects_remaining_above_dispatched(auth_client, seeded):
    product, _ = setup_chicken_stock(auth_client, seeded)
    opened = auth_client.post(
        "/api/shifts",
        json={
            "name": "Turno noche",
            "business_date": date.today().isoformat(),
            "idempotency_key": str(uuid.uuid4()),
            "items": [{"product_id": product["id"], "quantity": "5"}],
        },
    ).json()
    response = auth_client.post(
        f"/api/shifts/{opened['id']}/close",
        json={
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "shift_item_id": opened["items"][0]["id"],
                    "remaining_quantity": "6",
                }
            ],
        },
    )
    assert response.status_code == 422


def test_reusable_product_returns_to_stock_for_next_shift(auth_client, seeded):
    product, _ = setup_chicken_stock(auth_client, seeded)
    updated = auth_client.put(
        f"/api/products/{product['id']}",
        json={"allow_return_to_stock": False, "allow_reusable": True},
    )
    assert updated.status_code == 200

    opened = auth_client.post(
        "/api/shifts",
        json={
            "name": "Turno tarde",
            "business_date": date.today().isoformat(),
            "idempotency_key": str(uuid.uuid4()),
            "items": [{"product_id": product["id"], "quantity": "5"}],
        },
    ).json()
    closed = auth_client.post(
        f"/api/shifts/{opened['id']}/close",
        json={
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "shift_item_id": opened["items"][0]["id"],
                    "remaining_quantity": "2",
                    "reusable_quantity": "2",
                    "reuse_destination": "Picadillo para empanadas",
                }
            ],
        },
    )

    assert closed.status_code == 200
    item = closed.json()["items"][0]
    assert Decimal(item["returned_quantity"]) == Decimal("0")
    assert Decimal(item["reusable_quantity"]) == Decimal("2")
    assert item["reuse_destination"] == "Picadillo para empanadas"
    stock = next(
        row for row in auth_client.get("/api/stock").json()
        if row["product_id"] == product["id"]
    )
    assert Decimal(stock["quantity"]) == Decimal("85")
    assert not any(
        movement["movement_type"] == "SHIFT_RETURN"
        for movement in auth_client.get("/api/movements?page_size=20").json()
    )


def test_shift_accepts_whole_and_half_units_of_same_product(auth_client, seeded):
    product = auth_client.post(
        "/api/products",
        json={
            "internal_code": "POL-FRACCION",
            "name": "Pollo entero y mitades",
            "base_unit_id": str(seeded["unit"].id),
            "presentations": [{"name": "Mitad", "conversion_factor": "0.5"}],
        },
    ).json()
    half = auth_client.get(
        f"/api/presentations?product_id={product['id']}"
    ).json()[0]
    auth_client.post(
        "/api/entries",
        json={
            "product_id": product["id"],
            "quantity": "9",
            "idempotency_key": str(uuid.uuid4()),
        },
    )

    payload = {
        "name": "Producción pollo",
        "business_date": date.today().isoformat(),
        "idempotency_key": str(uuid.uuid4()),
        "items": [
            {"product_id": product["id"], "quantity": "3"},
            {
                "product_id": product["id"],
                "presentation_id": half["id"],
                "quantity": "4",
            },
        ],
    }
    opened = auth_client.post("/api/shifts", json=payload)

    assert opened.status_code == 201
    items = opened.json()["items"]
    assert len(items) == 2
    assert sum(Decimal(item["dispatched_quantity"]) for item in items) == Decimal("5")
    stock = next(
        item for item in auth_client.get("/api/stock").json()
        if item["product_id"] == product["id"]
    )
    assert Decimal(stock["quantity"]) == Decimal("4")


def test_shift_rejects_repeated_product_form(auth_client, seeded):
    product, _ = setup_chicken_stock(auth_client, seeded)
    response = auth_client.post(
        "/api/shifts",
        json={
            "name": "Forma repetida",
            "business_date": date.today().isoformat(),
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {"product_id": product["id"], "quantity": "2"},
                {"product_id": product["id"], "quantity": "1"},
            ],
        },
    )
    assert response.status_code == 422


def test_shift_records_actual_transformation_result(auth_client, seeded):
    product = auth_client.post(
        "/api/products",
        json={
            "internal_code": "MAT-PROD",
            "name": "Matambre crudo",
            "base_unit_id": str(seeded["unit"].id),
            "transformations": [
                {
                    "name": "Cocción",
                    "input_quantity": "20",
                    "output_name": "Matambre cocido",
                    "output_unit_id": str(seeded["unit"].id),
                    "expected_output_quantity": "23",
                    "requires_actual_quantity": True,
                }
            ],
        },
    ).json()
    transformation = auth_client.get(
        f"/api/product-transformations?product_id={product['id']}"
    ).json()[0]
    auth_client.post(
        "/api/entries",
        json={
            "product_id": product["id"],
            "quantity": "100",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    opened = auth_client.post(
        "/api/shifts",
        json={
            "name": "Producción matambre",
            "business_date": date.today().isoformat(),
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "product_id": product["id"],
                    "transformation_id": transformation["id"],
                    "quantity": "20",
                }
            ],
        },
    ).json()
    item = opened["items"][0]
    assert item["output_name"] == "Matambre cocido"
    assert Decimal(item["expected_output_quantity"]) == Decimal("23")

    closed = auth_client.post(
        f"/api/shifts/{opened['id']}/close",
        json={
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "shift_item_id": item["id"],
                    "remaining_quantity": "0",
                    "actual_output_quantity": "22.5",
                }
            ],
        },
    )
    assert closed.status_code == 200
    assert Decimal(closed.json()["items"][0]["actual_output_quantity"]) == Decimal("22.5")
    output_stock = next(
        row for row in auth_client.get("/api/stock").json()
        if row["product_id"] == transformation["output_product_id"]
    )
    assert Decimal(output_stock["quantity"]) == Decimal("22.5")
