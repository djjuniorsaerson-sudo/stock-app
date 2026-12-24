"""add configurable sale consumption rules

Revision ID: 0017_sale_consumption_rules
Revises: 0016_product_control_frequency
"""

from alembic import op
import sqlalchemy as sa


revision = "0017_sale_consumption_rules"
down_revision = "0016_product_control_frequency"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    presentation_columns = {column["name"] for column in inspector.get_columns("product_presentations")}
    if "consumption_rules" not in presentation_columns:
        with op.batch_alter_table("product_presentations") as batch:
            batch.add_column(sa.Column("consumption_rules", sa.JSON(), nullable=True))
    shift_item_columns = {column["name"] for column in inspector.get_columns("inventory_shift_items")}
    if "consumption_breakdown" not in shift_item_columns:
        with op.batch_alter_table("inventory_shift_items") as batch:
            batch.add_column(sa.Column("consumption_breakdown", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_column("consumption_breakdown")
    with op.batch_alter_table("product_presentations") as batch:
        batch.drop_column("consumption_rules")
