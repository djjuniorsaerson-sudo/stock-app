"""add recipe group catalog

Revision ID: 0019_recipe_groups_catalog
Revises: 0018_recipe_groups
"""

from alembic import op
import sqlalchemy as sa


revision = "0019_recipe_groups_catalog"
down_revision = "0018_recipe_groups"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "recipe_groups",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("business_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_by_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["business_id"], ["businesses.id"]),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("business_id", "name"),
    )
    op.create_index("ix_recipe_groups_business_id", "recipe_groups", ["business_id"])


def downgrade() -> None:
    op.drop_index("ix_recipe_groups_business_id", table_name="recipe_groups")
    op.drop_table("recipe_groups")
