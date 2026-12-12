"""add recipes and recipe production

Revision ID: 0010_recipes
Revises: 0009_reuse_destination_product
"""

from alembic import op
import sqlalchemy as sa


revision = "0010_recipes"
down_revision = "0009_reuse_destination_product"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TYPE movementtype ADD VALUE IF NOT EXISTS 'RECIPE_CONSUMPTION'")
        op.execute("ALTER TYPE movementtype ADD VALUE IF NOT EXISTS 'RECIPE_PRODUCTION'")

    inspector = sa.inspect(bind)
    if not inspector.has_table("recipes"):
        op.create_table(
            "recipes",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("business_id", sa.Uuid(), sa.ForeignKey("businesses.id"), nullable=False),
            sa.Column("name", sa.String(160), nullable=False),
            sa.Column("output_product_id", sa.Uuid(), sa.ForeignKey("products.id"), nullable=False),
            sa.Column("output_quantity", sa.Numeric(20, 6), nullable=False),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("created_by_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("business_id", "name"),
        )
        op.create_index("ix_recipes_business_id", "recipes", ["business_id"])
        op.create_index("ix_recipes_output_product_id", "recipes", ["output_product_id"])
    inspector = sa.inspect(bind)
    if not inspector.has_table("recipe_ingredients"):
        op.create_table(
            "recipe_ingredients",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("recipe_id", sa.Uuid(), sa.ForeignKey("recipes.id"), nullable=False),
            sa.Column("product_id", sa.Uuid(), sa.ForeignKey("products.id"), nullable=False),
            sa.Column("quantity", sa.Numeric(20, 6), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("recipe_id", "product_id"),
        )
        op.create_index("ix_recipe_ingredients_recipe_id", "recipe_ingredients", ["recipe_id"])
        op.create_index("ix_recipe_ingredients_product_id", "recipe_ingredients", ["product_id"])
    inspector = sa.inspect(bind)
    if not inspector.has_table("recipe_productions"):
        op.create_table(
            "recipe_productions",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("business_id", sa.Uuid(), sa.ForeignKey("businesses.id"), nullable=False),
            sa.Column("recipe_id", sa.Uuid(), sa.ForeignKey("recipes.id"), nullable=False),
            sa.Column("recipe_name", sa.String(160), nullable=False),
            sa.Column("output_product_id", sa.Uuid(), sa.ForeignKey("products.id"), nullable=False),
            sa.Column("batches", sa.Numeric(20, 6), nullable=False),
            sa.Column("output_quantity", sa.Numeric(20, 6), nullable=False),
            sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("observation", sa.Text(), nullable=True),
            sa.Column("idempotency_key", sa.String(120), nullable=False),
            sa.UniqueConstraint("business_id", "idempotency_key"),
        )
        op.create_index("ix_recipe_productions_business_id", "recipe_productions", ["business_id"])
        op.create_index("ix_recipe_productions_recipe_id", "recipe_productions", ["recipe_id"])


def downgrade() -> None:
    op.drop_table("recipe_productions")
    op.drop_table("recipe_ingredients")
    op.drop_table("recipes")
