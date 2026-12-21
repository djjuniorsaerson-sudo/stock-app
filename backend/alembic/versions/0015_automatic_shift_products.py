"""add products that are controlled automatically in every shift

Revision ID: 0015_automatic_shift_products
Revises: 0014_partial_shift_closures
"""

from alembic import op
import sqlalchemy as sa


revision = "0015_automatic_shift_products"
down_revision = "0014_partial_shift_closures"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    product_columns = {column["name"] for column in inspector.get_columns("products")}
    if "auto_add_to_shift" not in product_columns:
        with op.batch_alter_table("products") as batch:
            batch.add_column(
                sa.Column(
                    "auto_add_to_shift", sa.Boolean(), nullable=False, server_default=sa.false()
                )
            )
    item_columns = {
        column["name"] for column in inspector.get_columns("inventory_shift_items")
    }
    if "automatic_control" not in item_columns:
        with op.batch_alter_table("inventory_shift_items") as batch:
            batch.add_column(
                sa.Column(
                    "automatic_control", sa.Boolean(), nullable=False, server_default=sa.false()
                )
            )


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_column("automatic_control")
    with op.batch_alter_table("products") as batch:
        batch.drop_column("auto_add_to_shift")
