"""ensure legacy stock and movements belong to the main location"""

from alembic import op
import sqlalchemy as sa

revision = "0022_backfill_location_stock"
down_revision = "0021_storage_locations"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    businesses = bind.execute(sa.text("SELECT id FROM businesses")).fetchall()
    for (business_id,) in businesses:
        location_id = bind.execute(sa.text("SELECT id FROM storage_locations WHERE business_id = :business_id ORDER BY created_at LIMIT 1"), {"business_id": business_id}).scalar()
        if not location_id:
            continue
        for table in ("stock_movements", "inventory_shifts", "physical_counts", "recipe_productions"):
            bind.execute(sa.text(f"UPDATE {table} SET location_id = :location_id WHERE business_id = :business_id AND location_id IS NULL"), {"location_id": location_id, "business_id": business_id})
        if bind.dialect.name == "postgresql":
            bind.execute(sa.text("INSERT INTO location_stock_balances (location_id, product_id, business_id, quantity, updated_at) SELECT :location_id, product_id, business_id, quantity, CURRENT_TIMESTAMP FROM stock_balances WHERE business_id = :business_id ON CONFLICT (location_id, product_id) DO NOTHING"), {"location_id": location_id, "business_id": business_id})
        else:
            bind.execute(sa.text("INSERT OR IGNORE INTO location_stock_balances (location_id, product_id, business_id, quantity, updated_at) SELECT :location_id, product_id, business_id, quantity, CURRENT_TIMESTAMP FROM stock_balances WHERE business_id = :business_id"), {"location_id": location_id, "business_id": business_id})


def downgrade() -> None:
    pass
