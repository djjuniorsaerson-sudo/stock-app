import uuid
from decimal import Decimal

from app.models import AuditLog, StockMovement


def create_chicken(auth_client, seeded):
    product = auth_client.post(
        "/api/products",
        json={
            "internal_code": "POL-001",
            "name": "Pollo",
            "base_unit_id": str(seeded["unit"].id),
            "minimum_stock": "10",
        },
    )
    assert product.status_code == 201
    presentation = auth_client.post(
        "/api/presentations",
        json={"product_id": product.json()["id"], "name": "Cajón", "conversion_factor": "9"},
    )
    assert presentation.status_code == 201
    return product.json(), presentation.json()


def test_mandatory_chicken_flow_and_idempotency(auth_client, seeded, db):
    product, presentation = create_chicken(auth_client, seeded)
    key = str(uuid.uuid4())
    payload = {
        "product_id": product["id"],
        "presentation_id": presentation["id"],
        "quantity": "10",
        "reference": "FAC-1",
        "idempotency_key": key,
    }
    entry = auth_client.post("/api/entries", json=payload)
    assert entry.status_code == 201
    assert entry.json()["base_quantity"] == "90.000000"
    assert entry.json()["stock_before"] == "0.000000"
    assert entry.json()["stock_after"] == "90.000000"
    repeated = auth_client.post("/api/entries", json=payload)
    assert repeated.json()["id"] == entry.json()["id"]
    loss = auth_client.post(
        "/api/losses",
        json={
            "product_id": product["id"],
            "quantity": "2",
            "reason": "Producto seco",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    assert loss.status_code == 201
    assert loss.json()["stock_before"] == "90.000000"
    assert loss.json()["stock_after"] == "88.000000"
    stock = auth_client.get("/api/stock").json()[0]
    assert stock["quantity"] == "88.000000"
    moves = auth_client.get("/api/movements").json()
    assert len(moves) == 2
    assert all(move["user_id"] == str(seeded["user"].id) for move in moves)
    assert db.query(StockMovement).count() == 2
    assert db.query(AuditLog).filter(AuditLog.action.like("inventory.%")).count() == 2


def test_reject_negative_stock(auth_client, seeded):
    product, _ = create_chicken(auth_client, seeded)
    response = auth_client.post(
        "/api/losses",
        json={
            "product_id": product["id"],
            "quantity": "1",
            "reason": "Rotura",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    assert response.status_code == 409


def test_weekly_control_separates_normal_usage_from_loss(auth_client, seeded):
    product = auth_client.post(
        "/api/products",
        json={
            "internal_code": "DESC-001",
            "name": "Bandeja descartable",
            "base_unit_id": str(seeded["unit"].id),
            "control_frequency": "WEEKLY",
        },
    ).json()
    auth_client.post(
        "/api/entries",
        json={
            "product_id": product["id"],
            "quantity": "100",
            "idempotency_key": str(uuid.uuid4()),
        },
    )

    response = auth_client.post(
        "/api/weekly-controls",
        json={
            "items": [
                {
                    "product_id": product["id"],
                    "used_quantity": "30",
                    "loss_quantity": "2",
                    "loss_reason": "Rotura",
                }
            ],
            "idempotency_key": str(uuid.uuid4()),
        },
    )

    assert response.status_code == 201
    assert {move["movement_type"] for move in response.json()} == {"WEEKLY_USAGE", "LOSS"}
    assert {move["stock_after"] for move in response.json()} == {"70.000000", "68.000000"}
    stock = auth_client.get("/api/stock").json()[0]
    assert stock["quantity"] == "68.000000"


def test_presentations_can_be_filtered_by_product(auth_client, seeded):
    product, presentation = create_chicken(auth_client, seeded)
    response = auth_client.get(f"/api/presentations?product_id={product['id']}")
    assert response.status_code == 200
    assert len(response.json()) == 1
    assert response.json()[0]["id"] == presentation["id"]
    assert response.json()[0]["conversion_factor"] == "9.000000"


def test_two_halves_discount_one_whole_unit_exactly(auth_client, seeded):
    product, _ = create_chicken(auth_client, seeded)
    half = auth_client.post(
        "/api/presentations",
        json={
            "product_id": product["id"],
            "name": "Mitad",
            "conversion_factor": "0.5",
        },
    ).json()
    auth_client.post(
        "/api/entries",
        json={
            "product_id": product["id"],
            "quantity": "10",
            "idempotency_key": str(uuid.uuid4()),
        },
    )

    first_half = auth_client.post(
        "/api/losses",
        json={
            "product_id": product["id"],
            "presentation_id": half["id"],
            "quantity": "1",
            "reason": "Otro",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    second_half = auth_client.post(
        "/api/losses",
        json={
            "product_id": product["id"],
            "presentation_id": half["id"],
            "quantity": "1",
            "reason": "Otro",
            "idempotency_key": str(uuid.uuid4()),
        },
    )

    assert first_half.status_code == 201
    assert first_half.json()["stock_after"] == "9.500000"
    assert second_half.status_code == 201
    assert second_half.json()["stock_after"] == "9.000000"


def test_everyday_products_keep_exact_stock_with_their_presentations(auth_client, seeded):
    kilogram = auth_client.post(
        "/api/units",
        json={"name": "kilogramo", "abbreviation": "kg", "unit_type": "peso", "decimal_places": 3},
    ).json()
    liter = auth_client.post(
        "/api/units",
        json={"name": "litro", "abbreviation": "l", "unit_type": "volumen", "decimal_places": 3},
    ).json()

    products = [
        ("PAP-001", "Papa", kilogram["id"], "Caja de 15 kg", "15", "Bolsa de 2,5 kg", "2.5", "1", "12.5"),
        ("EMP-001", "Empanada árabe", str(seeded["unit"].id), "Docena", "12", "Unidad", "1", "3", "35"),
        ("ACE-001", "Aceite para fritura", liter["id"], "Bidón de 20 l", "20", "Litro", "1", "2", "39"),
        ("BAN-001", "Bandeja descartable", str(seeded["unit"].id), "Bulto de 100", "100", "Unidad", "1", "1", "93"),
    ]

    expected = {}
    for code, name, unit_id, entry_name, entry_factor, loss_name, loss_factor, entry_qty, expected_qty in products:
        product = auth_client.post(
            "/api/products",
            json={
                "internal_code": code,
                "name": name,
                "base_unit_id": unit_id,
                "presentations": [
                    {"name": entry_name, "conversion_factor": entry_factor},
                    {"name": loss_name, "conversion_factor": loss_factor},
                ],
            },
        ).json()
        presentations = {
            item["name"]: item
            for item in auth_client.get(f"/api/presentations?product_id={product['id']}").json()
        }
        entry = auth_client.post(
            "/api/entries",
            json={
                "product_id": product["id"],
                "presentation_id": presentations[entry_name]["id"],
                "quantity": entry_qty,
                "idempotency_key": str(uuid.uuid4()),
            },
        )
        assert entry.status_code == 201
        loss_quantity = "7" if code == "BAN-001" else "1"
        loss = auth_client.post(
            "/api/losses",
            json={
                "product_id": product["id"],
                "presentation_id": presentations[loss_name]["id"],
                "quantity": loss_quantity,
                "reason": "Otro",
                "idempotency_key": str(uuid.uuid4()),
            },
        )
        assert loss.status_code == 201
        expected[product["id"]] = Decimal(expected_qty)

    stock = {row["product_id"]: Decimal(row["quantity"]) for row in auth_client.get("/api/stock").json()}
    assert {product_id: stock[product_id] for product_id in expected} == expected


def test_product_can_be_created_with_presentations(auth_client, seeded):
    response = auth_client.post(
        "/api/products",
        json={
            "internal_code": "POLLO-10",
            "name": "Pollo",
            "base_unit_id": str(seeded["unit"].id),
            "presentations": [
                {"name": "Cajón", "code": "CAJ-10", "conversion_factor": "10"},
            ],
        },
    )
    assert response.status_code == 201

    presentations = auth_client.get(
        f"/api/presentations?product_id={response.json()['id']}"
    )
    assert presentations.status_code == 200
    assert presentations.json()[0]["name"] == "Cajón"
    assert presentations.json()[0]["conversion_factor"] == "10.000000"


def test_physical_count_adjustment_and_reversal(auth_client, seeded):
    product, presentation = create_chicken(auth_client, seeded)
    entry = auth_client.post(
        "/api/entries",
        json={
            "product_id": product["id"],
            "presentation_id": presentation["id"],
            "quantity": "10",
            "idempotency_key": str(uuid.uuid4()),
        },
    ).json()
    preview = auth_client.post(
        "/api/counts",
        json={
            "product_id": product["id"],
            "counted_quantity": "88",
            "observation": "Conteo de cierre",
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    assert preview.status_code == 409
    count = auth_client.post(
        "/api/counts",
        json={
            "product_id": product["id"],
            "counted_quantity": "88",
            "observation": "Conteo de cierre",
            "confirm_adjustment": True,
            "idempotency_key": str(uuid.uuid4()),
        },
    )
    assert count.status_code == 201 and count.json()["difference"] == "-2.000000"
    reversal = auth_client.post(
        f"/api/movements/{entry['id']}/reversal",
        json={"reason": "Comprobante anulado", "idempotency_key": str(uuid.uuid4())},
    )
    assert reversal.status_code == 409  # restar 90 sobre saldo 88 produciría negativo


def test_exports(auth_client, seeded):
    create_chicken(auth_client, seeded)
    assert auth_client.get("/api/exports/movements.csv").status_code == 200
    response = auth_client.get("/api/exports/movements.xlsx")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/vnd.openxmlformats")


def test_entry_can_store_and_read_photo(auth_client, seeded, monkeypatch, tmp_path):
    from app.core.config import settings

    monkeypatch.setattr(settings, "movement_photos_dir", str(tmp_path))
    product, _ = create_chicken(auth_client, seeded)
    entry = auth_client.post(
        "/api/entries",
        json={
            "product_id": product["id"],
            "quantity": "2",
            "idempotency_key": str(uuid.uuid4()),
        },
    ).json()
    image = b"\x89PNG\r\n\x1a\n" + b"stockapp-test-image"
    upload = auth_client.post(
        f"/api/movements/{entry['id']}/photo",
        files={"photo": ("entrada.png", image, "image/png")},
    )
    assert upload.status_code == 201
    assert upload.json()["has_photo"] is True

    movements = auth_client.get("/api/movements").json()
    assert movements[0]["has_photo"] is True
    downloaded = auth_client.get(f"/api/movements/{entry['id']}/photo")
    assert downloaded.status_code == 200
    assert downloaded.content == image
