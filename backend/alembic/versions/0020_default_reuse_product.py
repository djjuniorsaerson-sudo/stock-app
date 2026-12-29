"""add default product for reusable leftovers

Revision ID: 0020_default_reuse_product
Revises: 0019_recipe_groups_catalog
"""

from alembic import op
import sqlalchemy as sa


revision = "0020_default_reuse_product"
down_revision = "0019_recipe_groups_catalog"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = {column["name"] for column in sa.inspect(bind).get_columns("products")}
    if "default_reuse_product_id" not in columns:
        with op.batch_alter_table("products") as batch:
            batch.add_column(sa.Column("default_reuse_product_id", sa.Uuid(), nullable=True))
            batch.create_foreign_key("fk_products_default_reuse_product", "products", ["default_reuse_product_id"], ["id"])


def downgrade() -> None:
    with op.batch_alter_table("products") as batch:
        batch.drop_constraint("fk_products_default_reuse_product", type_="foreignkey")
        batch.drop_column("default_reuse_product_id")
