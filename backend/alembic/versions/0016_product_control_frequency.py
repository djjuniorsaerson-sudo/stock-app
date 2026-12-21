"""add configurable product control frequency

Revision ID: 0016_product_control_frequency
Revises: 0015_automatic_shift_products
"""

from alembic import op
import sqlalchemy as sa


revision = "0016_product_control_frequency"
down_revision = "0015_automatic_shift_products"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {column["name"] for column in inspector.get_columns("products")}
    if "control_frequency" not in columns:
        with op.batch_alter_table("products") as batch:
            batch.add_column(
                sa.Column(
                    "control_frequency",
                    sa.String(length=20),
                    nullable=False,
                    server_default="MANUAL",
                )
            )
        op.execute(
            "UPDATE products SET control_frequency = 'SHIFT' WHERE auto_add_to_shift = true"
        )
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TYPE movementtype ADD VALUE IF NOT EXISTS 'WEEKLY_USAGE'")


def downgrade() -> None:
    with op.batch_alter_table("products") as batch:
        batch.drop_column("control_frequency")
