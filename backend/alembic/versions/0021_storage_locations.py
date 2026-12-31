"""add independent freezer and refrigerator locations"""

from alembic import op
import sqlalchemy as sa

revision = "0021_storage_locations"
down_revision = "0020_default_reuse_product"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "storage_locations" not in tables:
        op.create_table(
            "storage_locations",
            sa.Column("id", sa.Uuid(), nullable=False),
            sa.Column("business_id", sa.Uuid(), nullable=False),
            sa.Column("name", sa.String(length=120), nullable=False),
            sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["business_id"], ["businesses.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("business_id", "name"),
        )
        op.create_index("ix_storage_locations_business_id", "storage_locations", ["business_id"])

    # Every existing business receives one location so old data keeps working.
    rows = bind.execute(sa.text("SELECT id FROM businesses")).fetchall()
    import uuid
    from datetime import datetime, timezone
    for (business_id,) in rows:
        existing = bind.execute(sa.text("SELECT id FROM storage_locations WHERE business_id = :business_id ORDER BY created_at LIMIT 1"), {"business_id": business_id}).first()
        if not existing:
            bind.execute(sa.text("INSERT INTO storage_locations (id, business_id, name, active, created_at) VALUES (:id, :business_id, :name, true, :created_at)"), {"id": str(uuid.uuid4()), "business_id": business_id, "name": "Depósito principal", "created_at": datetime.now(timezone.utc)})

    for table in ("stock_movements", "inventory_shifts", "physical_counts", "recipe_productions"):
        columns = {column["name"] for column in sa.inspect(bind).get_columns(table)}
        if "location_id" not in columns:
            with op.batch_alter_table(table) as batch:
                batch.add_column(sa.Column("location_id", sa.Uuid(), nullable=True))
                batch.create_foreign_key(f"fk_{table}_location", "storage_locations", ["location_id"], ["id"])
                batch.create_index(f"ix_{table}_location_id", ["location_id"])
        op.execute(sa.text(f"UPDATE {table} SET location_id = (SELECT id FROM storage_locations WHERE storage_locations.business_id = {table}.business_id ORDER BY created_at LIMIT 1) WHERE location_id IS NULL"))

    if "location_stock_balances" not in tables:
        op.create_table(
            "location_stock_balances",
            sa.Column("location_id", sa.Uuid(), nullable=False),
            sa.Column("product_id", sa.Uuid(), nullable=False),
            sa.Column("business_id", sa.Uuid(), nullable=False),
            sa.Column("quantity", sa.Numeric(20, 6), nullable=False, server_default="0"),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["location_id"], ["storage_locations.id"]),
            sa.ForeignKeyConstraint(["product_id"], ["products.id"]),
            sa.ForeignKeyConstraint(["business_id"], ["businesses.id"]),
            sa.PrimaryKeyConstraint("location_id", "product_id"),
        )
        op.create_index("ix_location_stock_balances_business_id", "location_stock_balances", ["business_id"])
        op.execute(sa.text("INSERT INTO location_stock_balances (location_id, product_id, business_id, quantity, updated_at) SELECT l.id, sb.product_id, sb.business_id, sb.quantity, CURRENT_TIMESTAMP FROM stock_balances sb JOIN storage_locations l ON l.business_id = sb.business_id WHERE sb.quantity <> 0"))


def downgrade() -> None:
    op.drop_index("ix_location_stock_balances_business_id", table_name="location_stock_balances")
    op.drop_table("location_stock_balances")
    for table in ("recipe_productions", "physical_counts", "inventory_shifts", "stock_movements"):
        with op.batch_alter_table(table) as batch:
            batch.drop_index(f"ix_{table}_location_id")
            batch.drop_constraint(f"fk_{table}_location", type_="foreignkey")
            batch.drop_column("location_id")
    op.drop_index("ix_storage_locations_business_id", table_name="storage_locations")
    op.drop_table("storage_locations")
