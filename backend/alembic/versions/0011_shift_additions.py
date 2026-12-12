"""track additions to open shifts

Revision ID: 0011_shift_additions
Revises: 0010_recipes
"""

from alembic import op
import sqlalchemy as sa


revision = "0011_shift_additions"
down_revision = "0010_recipes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    existing_columns = {
        column["name"] for column in inspector.get_columns("inventory_shift_items")
    }
    existing_indexes = {
        index.get("name") for index in inspector.get_indexes("inventory_shift_items")
    }
    with op.batch_alter_table("inventory_shift_items") as batch:
        if "dispatch_operation_key" not in existing_columns:
            batch.add_column(sa.Column("dispatch_operation_key", sa.String(120), nullable=True))
        if "ix_inventory_shift_items_dispatch_operation_key" not in existing_indexes:
            batch.create_index("ix_inventory_shift_items_dispatch_operation_key", ["dispatch_operation_key"])


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_index("ix_inventory_shift_items_dispatch_operation_key")
        batch.drop_column("dispatch_operation_key")
