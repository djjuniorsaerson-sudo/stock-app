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
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.add_column(sa.Column("dispatch_operation_key", sa.String(120), nullable=True))
        batch.create_index("ix_inventory_shift_items_dispatch_operation_key", ["dispatch_operation_key"])


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_index("ix_inventory_shift_items_dispatch_operation_key")
        batch.drop_column("dispatch_operation_key")
