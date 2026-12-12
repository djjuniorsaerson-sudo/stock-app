"""store the stock product created by reuse

Revision ID: 0009_reuse_destination_product
Revises: 0008_reusable_production
"""

from alembic import op
import sqlalchemy as sa


revision = "0009_reuse_destination_product"
down_revision = "0008_reusable_production"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    existing_columns = {
        column["name"] for column in inspector.get_columns("inventory_shift_items")
    }
    existing_foreign_keys = inspector.get_foreign_keys("inventory_shift_items")
    with op.batch_alter_table("inventory_shift_items") as batch:
        if "reuse_product_id" not in existing_columns:
            batch.add_column(sa.Column("reuse_product_id", sa.Uuid(), nullable=True))
        if not any(
            key.get("constrained_columns") == ["reuse_product_id"]
            for key in existing_foreign_keys
        ):
            batch.create_foreign_key(
                "fk_inventory_shift_items_reuse_product",
                "products",
                ["reuse_product_id"],
                ["id"],
            )


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_constraint("fk_inventory_shift_items_reuse_product", type_="foreignkey")
        batch.drop_column("reuse_product_id")
