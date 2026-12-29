"""add recipe groups

Revision ID: 0018_recipe_groups
Revises: 0017_sale_consumption_rules
"""

from alembic import op
import sqlalchemy as sa


revision = "0018_recipe_groups"
down_revision = "0017_sale_consumption_rules"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = {column["name"] for column in sa.inspect(bind).get_columns("recipes")}
    if "group_name" not in columns:
        with op.batch_alter_table("recipes") as batch:
            batch.add_column(sa.Column("group_name", sa.String(length=100), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("recipes") as batch:
        batch.drop_column("group_name")
