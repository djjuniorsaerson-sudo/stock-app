"""mark products generated only through production

Revision ID: 0013_production_only_products
Revises: 0012_shift_sales_breakdown
"""

from alembic import op
import sqlalchemy as sa


revision = "0013_production_only_products"
down_revision = "0012_shift_sales_breakdown"
branch_labels = None
depends_on = None


def upgrade() -> None:
    existing_columns = {
        column["name"] for column in sa.inspect(op.get_bind()).get_columns("products")
    }
    if "production_only" not in existing_columns:
        with op.batch_alter_table("products") as batch:
            batch.add_column(
                sa.Column("production_only", sa.Boolean(), nullable=False, server_default=sa.false())
            )
    op.execute(
        "UPDATE products SET production_only = TRUE "
        "WHERE id IN (SELECT output_product_id FROM product_transformations "
        "WHERE output_product_id IS NOT NULL)"
    )


def downgrade() -> None:
    with op.batch_alter_table("products") as batch:
        batch.drop_column("production_only")
