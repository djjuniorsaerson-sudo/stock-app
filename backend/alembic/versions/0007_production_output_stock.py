"""link production results to stock products

Revision ID: 0007_production_output_stock
Revises: 0006_production_results
"""

from alembic import op
import sqlalchemy as sa


revision = "0007_production_output_stock"
down_revision = "0006_production_results"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("product_transformations") as batch:
        batch.add_column(sa.Column("output_product_id", sa.Uuid(), nullable=True))
        batch.create_foreign_key(
            "fk_transformation_output_product", "products", ["output_product_id"], ["id"]
        )
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.add_column(sa.Column("output_product_id", sa.Uuid(), nullable=True))
        batch.create_foreign_key(
            "fk_shift_item_output_product", "products", ["output_product_id"], ["id"]
        )


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_constraint("fk_shift_item_output_product", type_="foreignkey")
        batch.drop_column("output_product_id")
    with op.batch_alter_table("product_transformations") as batch:
        batch.drop_constraint("fk_transformation_output_product", type_="foreignkey")
        batch.drop_column("output_product_id")
