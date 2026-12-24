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


def test_sale_form_consumes_configured_product(auth_client, seeded):
    potatoes = auth_client.post(
        "/api/products",
        json={
            "internal_code": "PAPA-CONSUMO",
            "name": "Porciones de papa",
            "base_unit_id": str(seeded["unit"].id),
        },
    ).json()
    auth_client.post(
        "/api/entries",
        json={
            "product_id": potatoes["id"],
            "quantity": "36",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    matambre = auth_client.post(
        "/api/products",
        json={
            "internal_code": "MAT-CONSUMO",
            "name": "Matambre para vender",
            "base_unit_id": str(seeded["unit"].id),
            "presentations": [
                {
                    "name": "Matambre para 1",
                    "conversion_factor": "1",
                    "use_for_sale": True,
                    "consumption_rules": [
                        {"product_id": potatoes["id"], "quantity": "1"}
                    ],
                }
            ],
        },
    ).json()
    sale_form = auth_client.get(f"/api/presentations?product_id={matambre['id']}").json()[0]
    assert sale_form["consumption_rules"][0]["product_id"] == potatoes["id"]
    auth_client.post(
        "/api/entries",
        json={
            "product_id": matambre["id"],
            "quantity": "10",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    opened = auth_client.post(
        "/api/shifts",
        json={
            "name": "Turno ventas",
            "business_date": date.today().isoformat(),
            "idempotency_key": str(uuid.uuid4()),
            "items": [{"product_id": matambre["id"], "quantity": "10"}],
        },
    ).json()
    line = opened["items"][0]
    closed = auth_client.post(
        f"/api/shifts/{opened['id']}/close",
        json={
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "shift_item_id": line["id"],
                    "remaining_quantity": "0",
                    "sales": [{"presentation_id": sale_form["id"], "quantity": "10"}],
                }
            ],
        },
    )
    assert closed.status_code == 200, closed.text
    closed_item = closed.json()["items"][0]
    assert closed_item["consumption_breakdown"][0]["quantity"] == "10"
    stock = {
        row["product_id"]: row["quantity"] for row in auth_client.get("/api/stock").json()
    }
    assert stock[potatoes["id"]] == "26.000000"


def test_shift_products_can_be_closed_separately(auth_client, seeded):
    chicken, _ = setup_chicken_stock(auth_client, seeded)
    potatoes = auth_client.post(
        "/api/products",
        json={
            "internal_code": "PAPA-TURNO",
            "name": "Papa para turno",
            "base_unit_id": str(seeded["unit"].id),
        },
    ).json()
    auth_client.post(
        "/api/entries",
        json={
            "product_id": potatoes["id"],
            "quantity": "20",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    opened = auth_client.post(
        "/api/shifts",
        json={
            "name": "Turno parcial",
            "business_date": date.today().isoformat(),
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {"product_id": chicken["id"], "quantity": "5"},
                {"product_id": potatoes["id"], "quantity": "10"},
            ],
        },
    ).json()
    chicken_line = next(item for item in opened["items"] if item["product_id"] == chicken["id"])
    potato_line = next(item for item in opened["items"] if item["product_id"] == potatoes["id"])
    assert chicken_line["status"] == "OPEN"
    assert potato_line["status"] == "OPEN"

    first_key = str(uuid.uuid4())
    first_payload = {
        "idempotency_key": first_key,
        "items": [{"shift_item_id": chicken_line["id"], "remaining_quantity": "2"}],
    }
    partially_closed = auth_client.post(
        f"/api/shifts/{opened['id']}/close", json=first_payload
    )
    assert partially_closed.status_code == 200
    partial = partially_closed.json()
    assert partial["status"] == "OPEN"
    assert next(item for item in partial["items"] if item["id"] == chicken_line["id"])["status"] == "CLOSED"
    assert next(item for item in partial["items"] if item["id"] == potato_line["id"])["status"] == "OPEN"

    repeated = auth_client.post(f"/api/shifts/{opened['id']}/close", json=first_payload)
    assert repeated.status_code == 200

    final = auth_client.post(
        f"/api/shifts/{opened['id']}/close",
        json={
            "idempotency_key": str(uuid.uuid4()),
            "items": [{"shift_item_id": potato_line["id"], "remaining_quantity": "4"}],
        },
    )
    assert final.status_code == 200
    assert final.json()["status"] == "CLOSED"
    assert all(item["status"] == "CLOSED" for item in final.json()["items"])


def test_automatic_product_is_added_and_deducted_only_when_shift_closes(
    auth_client, seeded
):
    soda = auth_client.post(
        "/api/products",
        json={
            "internal_code": "GAS-AUTO",
            "name": "Gaseosa automática",
            "base_unit_id": str(seeded["unit"].id),
            "auto_add_to_shift": True,
        },
    ).json()
    auth_client.post(
        "/api/entries",
        json={
            "product_id": soda["id"],
            "quantity": "30",
            "idempotency_key": str(uuid.uuid4()),
        },
    )

    opened = auth_client.post(
        "/api/shifts",
        json={
            "name": "Turno con automáticos",
            "business_date": date.today().isoformat(),
            "idempotency_key": str(uuid.uuid4()),
            "items": [],
        },
    )
    assert opened.status_code == 201
    automatic = opened.json()["items"][0]
    assert automatic["product_id"] == soda["id"]
    assert automatic["automatic_control"] is True
    assert Decimal(automatic["dispatched_quantity"]) == Decimal("0")
    assert Decimal(auth_client.get("/api/stock").json()[0]["quantity"]) == Decimal("30")

    closed = auth_client.post(
        f"/api/shifts/{opened.json()['id']}/close",
        json={
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "shift_item_id": automatic["id"],
                    "remaining_quantity": "0",
                    "used_quantity": "7",
                }
            ],
        },
    )
    assert closed.status_code == 200
    item = closed.json()["items"][0]
    assert Decimal(item["consumed_quantity"]) == Decimal("7")
    assert Decimal(item["dispatched_quantity"]) == Decimal("7")
    assert Decimal(auth_client.get("/api/stock").json()[0]["quantity"]) == Decimal("23")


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


def test_reusable_product_becomes_stock_of_its_destination(auth_client, seeded):
    product, _ = setup_chicken_stock(auth_client, seeded)
    reuse_product = auth_client.post(
        "/api/products",
        json={
            "internal_code": "PIC-POLLO",
            "name": "Picadillo de pollo",
            "base_unit_id": str(seeded["unit"].id),
        },
    ).json()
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
                    "reuse_product_id": reuse_product["id"],
                }
            ],
        },
    )

    assert closed.status_code == 200
    item = closed.json()["items"][0]
    assert Decimal(item["returned_quantity"]) == Decimal("0")
    assert Decimal(item["reusable_quantity"]) == Decimal("2")
    assert item["reuse_product_id"] == reuse_product["id"]
    assert item["reuse_destination"] == "Picadillo de pollo"
    source_stock = next(
        row for row in auth_client.get("/api/stock").json()
        if row["product_id"] == product["id"]
    )
    destination_stock = next(
        row for row in auth_client.get("/api/stock").json()
        if row["product_id"] == reuse_product["id"]
    )
    assert Decimal(source_stock["quantity"]) == Decimal("85")
    assert Decimal(destination_stock["quantity"]) == Decimal("2")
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


def test_more_products_can_be_added_to_open_shift_once(auth_client, seeded):
    product, _ = setup_chicken_stock(auth_client, seeded)
    opened = auth_client.post(
        "/api/shifts",
        json={
            "name": "Turno tarde",
            "business_date": date.today().isoformat(),
            "idempotency_key": str(uuid.uuid4()),
            "items": [{"product_id": product["id"], "quantity": "5"}],
        },
    ).json()
    add_key = str(uuid.uuid4())
    payload = {
        "idempotency_key": add_key,
        "observation": "Se necesitó más pollo",
        "items": [{"product_id": product["id"], "quantity": "2"}],
    }

    added = auth_client.post(f"/api/shifts/{opened['id']}/items", json=payload)
    assert added.status_code == 201
    assert len(added.json()["items"]) == 2
    assert sum(
        Decimal(item["dispatched_quantity"]) for item in added.json()["items"]
    ) == Decimal("7")
    assert Decimal(auth_client.get("/api/stock").json()[0]["quantity"]) == Decimal("83")

    repeated = auth_client.post(f"/api/shifts/{opened['id']}/items", json=payload)
    assert repeated.status_code == 201
    assert len(repeated.json()["items"]) == 2
    assert Decimal(auth_client.get("/api/stock").json()[0]["quantity"]) == Decimal("83")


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
                    "output_sales_forms": [
                        {"name": "Para 1", "conversion_factor": "0.25"},
                        {"name": "Para 2", "conversion_factor": "0.45"},
                        {"name": "Para 4", "conversion_factor": "0.85"},
                    ],
                }
            ],
        },
    ).json()
    transformation = auth_client.get(
        f"/api/product-transformations?product_id={product['id']}"
    ).json()[0]
    output_forms = auth_client.get(
        f"/api/presentations?product_id={transformation['output_product_id']}"
    ).json()
    assert {item["name"] for item in output_forms} == {"Para 1", "Para 2", "Para 4"}
    assert all(item["use_for_sale"] for item in output_forms)
    assert all(not item["use_for_entry"] and not item["use_for_consumption"] for item in output_forms)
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
    raw_stock = next(
        row for row in auth_client.get("/api/stock").json()
        if row["product_id"] == product["id"]
    )
    assert Decimal(raw_stock["quantity"]) == Decimal("80")

    invalid = auth_client.post(
        f"/api/shifts/{opened['id']}/close",
        json={
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "shift_item_id": item["id"],
                    "remaining_quantity": "20",
                    "actual_output_quantity": "22.5",
                }
            ],
        },
    )
    assert invalid.status_code == 422
    assert "sin descontar Matambre crudo" in invalid.json()["detail"]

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
    raw_stock = next(
        row for row in auth_client.get("/api/stock").json()
        if row["product_id"] == product["id"]
    )
    assert Decimal(raw_stock["quantity"]) == Decimal("80")
    output_stock = next(
        row for row in auth_client.get("/api/stock").json()
        if row["product_id"] == transformation["output_product_id"]
    )
    assert Decimal(output_stock["quantity"]) == Decimal("22.5")


def test_shift_close_calculates_sales_and_expected_remaining(auth_client, seeded):
    product = auth_client.post(
        "/api/products",
        json={
            "internal_code": "MAT-COCIDO-VENTA",
            "name": "Matambre cocido para venta",
            "base_unit_id": str(seeded["unit"].id),
            "presentations": [
                {"name": "Para 1", "conversion_factor": "0.25", "use_for_entry": False, "use_for_consumption": False, "use_for_sale": True},
                {"name": "Para 2", "conversion_factor": "0.45", "use_for_entry": False, "use_for_consumption": False, "use_for_sale": True},
                {"name": "Para 4", "conversion_factor": "0.85", "use_for_entry": False, "use_for_consumption": False, "use_for_sale": True},
            ],
        },
    ).json()
    forms = {
        item["name"]: item
        for item in auth_client.get(f"/api/presentations?product_id={product['id']}").json()
    }
    auth_client.post(
        "/api/entries",
        json={
            "product_id": product["id"],
            "quantity": "23",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    opened = auth_client.post(
        "/api/shifts",
        json={
            "name": "Venta matambre",
            "business_date": date.today().isoformat(),
            "idempotency_key": str(uuid.uuid4()),
            "items": [{"product_id": product["id"], "quantity": "23"}],
        },
    ).json()

    closed = auth_client.post(
        f"/api/shifts/{opened['id']}/close",
        json={
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "shift_item_id": opened["items"][0]["id"],
                    "remaining_quantity": "12.65",
                    "sales": [
                        {"presentation_id": forms["Para 1"]["id"], "quantity": "10"},
                        {"presentation_id": forms["Para 2"]["id"], "quantity": "8"},
                        {"presentation_id": forms["Para 4"]["id"], "quantity": "5"},
                    ],
                }
            ],
        },
    )

    assert closed.status_code == 200
    item = closed.json()["items"][0]
    assert Decimal(item["expected_remaining_quantity"]) == Decimal("12.65")
    assert Decimal(item["stock_difference"]) == Decimal("0")
    assert sum(Decimal(sale["base_quantity"]) for sale in item["sales_breakdown"]) == Decimal("10.35")


def test_shift_close_calculates_matambre_sales_in_grams_exactly(auth_client, seeded):
    gram = auth_client.post(
        "/api/units",
        json={
            "name": "gramo prueba matambre",
            "abbreviation": "g-test",
            "unit_type": "peso",
            "decimal_places": 0,
        },
    ).json()
    product = auth_client.post(
        "/api/products",
        json={
            "internal_code": "MAT-COCIDO-GRAMOS",
            "name": "Matambre cocido en gramos",
            "base_unit_id": gram["id"],
            "presentations": [
                {"name": "Para 1", "conversion_factor": "250", "use_for_entry": False, "use_for_consumption": False, "use_for_sale": True},
                {"name": "Para 2", "conversion_factor": "450", "use_for_entry": False, "use_for_consumption": False, "use_for_sale": True},
                {"name": "Para 4", "conversion_factor": "850", "use_for_entry": False, "use_for_consumption": False, "use_for_sale": True},
            ],
        },
    ).json()
    forms = {
        item["name"]: item
        for item in auth_client.get(f"/api/presentations?product_id={product['id']}").json()
    }
    auth_client.post(
        "/api/entries",
        json={
            "product_id": product["id"],
            "quantity": "5000",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    opened = auth_client.post(
        "/api/shifts",
        json={
            "name": "Venta matambre en gramos",
            "business_date": date.today().isoformat(),
            "idempotency_key": str(uuid.uuid4()),
            "items": [{"product_id": product["id"], "quantity": "5000"}],
        },
    ).json()

    closed = auth_client.post(
        f"/api/shifts/{opened['id']}/close",
        json={
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "shift_item_id": opened["items"][0]["id"],
                    "remaining_quantity": "2300",
                    "sales": [
                        {"presentation_id": forms["Para 1"]["id"], "quantity": "2"},
                        {"presentation_id": forms["Para 2"]["id"], "quantity": "3"},
                        {"presentation_id": forms["Para 4"]["id"], "quantity": "1"},
                    ],
                }
            ],
        },
    )

    assert closed.status_code == 200
    item = closed.json()["items"][0]
    assert Decimal(item["expected_remaining_quantity"]) == Decimal("2300")
    assert Decimal(item["stock_difference"]) == Decimal("0")
    assert sum(Decimal(sale["base_quantity"]) for sale in item["sales_breakdown"]) == Decimal("2700")
