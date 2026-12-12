"""store production transformation results

Revision ID: 0006_production_results
Revises: 0005_product_configuration
"""

from alembic import op
import sqlalchemy as sa


revision = "0006_production_results"
down_revision = "0005_product_configuration"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    existing_columns = {column["name"] for column in inspector.get_columns("inventory_shift_items")}
    existing_foreign_keys = inspector.get_foreign_keys("inventory_shift_items")
    columns = [
        sa.Column("transformation_id", sa.Uuid(), nullable=True),
        sa.Column("transformation_name", sa.String(length=120), nullable=True),
        sa.Column("output_name", sa.String(length=160), nullable=True),
        sa.Column("output_unit", sa.String(length=20), nullable=True),
        sa.Column("expected_output_quantity", sa.Numeric(20, 6), nullable=True),
        sa.Column("actual_output_quantity", sa.Numeric(20, 6), nullable=True),
        sa.Column("requires_actual_output", sa.Boolean(), nullable=False, server_default=sa.false()),
    ]
    with op.batch_alter_table("inventory_shift_items") as batch:
        for column in columns:
            if column.name not in existing_columns:
                batch.add_column(column)
        if not any(
            key.get("constrained_columns") == ["transformation_id"]
            for key in existing_foreign_keys
        ):
            batch.create_foreign_key(
                "fk_shift_item_transformation",
                "product_transformations",
                ["transformation_id"],
                ["id"],
            )
        batch.alter_column("requires_actual_output", server_default=None)


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_constraint("fk_shift_item_transformation", type_="foreignkey")
        batch.drop_column("requires_actual_output")
        batch.drop_column("actual_output_quantity")
        batch.drop_column("expected_output_quantity")
        batch.drop_column("output_unit")
        batch.drop_column("output_name")
        batch.drop_column("transformation_name")
        batch.drop_column("transformation_id")
