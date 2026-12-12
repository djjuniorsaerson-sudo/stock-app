"""store sales breakdown in production shift closing

Revision ID: 0012_shift_sales_breakdown
Revises: 0011_shift_additions
"""

from alembic import op
import sqlalchemy as sa


revision = "0012_shift_sales_breakdown"
down_revision = "0011_shift_additions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    presentation_columns = {
        column["name"]
        for column in sa.inspect(bind).get_columns("product_presentations")
    }
    with op.batch_alter_table("product_presentations") as batch:
        if "use_for_sale" not in presentation_columns:
            batch.add_column(sa.Column("use_for_sale", sa.Boolean(), nullable=False, server_default=sa.false()))
    shift_item_columns = {
        column["name"]
        for column in sa.inspect(bind).get_columns("inventory_shift_items")
    }
    with op.batch_alter_table("inventory_shift_items") as batch:
        if "sales_breakdown" not in shift_item_columns:
            batch.add_column(sa.Column("sales_breakdown", sa.JSON(), nullable=True))
        if "expected_remaining_quantity" not in shift_item_columns:
            batch.add_column(sa.Column("expected_remaining_quantity", sa.Numeric(20, 6), nullable=True))
        if "stock_difference" not in shift_item_columns:
            batch.add_column(sa.Column("stock_difference", sa.Numeric(20, 6), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_column("stock_difference")
        batch.drop_column("expected_remaining_quantity")
        batch.drop_column("sales_breakdown")
    with op.batch_alter_table("product_presentations") as batch:
        batch.drop_column("use_for_sale")
