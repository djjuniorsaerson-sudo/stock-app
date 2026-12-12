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
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    transformation_columns = {
        column["name"] for column in inspector.get_columns("product_transformations")
    }
    transformation_foreign_keys = inspector.get_foreign_keys("product_transformations")
    with op.batch_alter_table("product_transformations") as batch:
        if "output_product_id" not in transformation_columns:
            batch.add_column(sa.Column("output_product_id", sa.Uuid(), nullable=True))
        if not any(
            key.get("constrained_columns") == ["output_product_id"]
            for key in transformation_foreign_keys
        ):
            batch.create_foreign_key(
                "fk_transformation_output_product",
                "products",
                ["output_product_id"],
                ["id"],
            )

    inspector = sa.inspect(bind)
    shift_item_columns = {
        column["name"] for column in inspector.get_columns("inventory_shift_items")
    }
    shift_item_foreign_keys = inspector.get_foreign_keys("inventory_shift_items")
    with op.batch_alter_table("inventory_shift_items") as batch:
        if "output_product_id" not in shift_item_columns:
            batch.add_column(sa.Column("output_product_id", sa.Uuid(), nullable=True))
        if not any(
            key.get("constrained_columns") == ["output_product_id"]
            for key in shift_item_foreign_keys
        ):
            batch.create_foreign_key(
                "fk_shift_item_output_product",
                "products",
                ["output_product_id"],
                ["id"],
            )


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_constraint("fk_shift_item_output_product", type_="foreignkey")
        batch.drop_column("output_product_id")
    with op.batch_alter_table("product_transformations") as batch:
        batch.drop_constraint("fk_transformation_output_product", type_="foreignkey")
        batch.drop_column("output_product_id")
