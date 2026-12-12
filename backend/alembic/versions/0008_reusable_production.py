"""track reusable production leftovers

Revision ID: 0008_reusable_production
Revises: 0007_production_output_stock
"""

from alembic import op
import sqlalchemy as sa


revision = "0008_reusable_production"
down_revision = "0007_production_output_stock"
branch_labels = None
depends_on = None


def upgrade() -> None:
    existing_columns = {
        column["name"]
        for column in sa.inspect(op.get_bind()).get_columns("inventory_shift_items")
    }
    with op.batch_alter_table("inventory_shift_items") as batch:
        if "reusable_quantity" not in existing_columns:
            batch.add_column(sa.Column("reusable_quantity", sa.Numeric(20, 6), nullable=True))
        if "reuse_destination" not in existing_columns:
            batch.add_column(sa.Column("reuse_destination", sa.String(160), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_column("reuse_destination")
        batch.drop_column("reusable_quantity")
