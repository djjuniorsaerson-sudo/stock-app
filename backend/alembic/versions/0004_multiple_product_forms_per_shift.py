"""Permite enviar un producto en distintas formas dentro del mismo turno."""

import sqlalchemy as sa
from alembic import op

revision = "0004_multiple_product_forms_per_shift"
down_revision = "0003_inventory_shifts"
branch_labels = None
depends_on = None


def _product_constraint():
    inspector = sa.inspect(op.get_bind())
    return next(
        (
            constraint
            for constraint in inspector.get_unique_constraints("inventory_shift_items")
            if constraint.get("column_names") == ["shift_id", "product_id"]
        ),
        None,
    )


def upgrade():
    constraint = _product_constraint()
    if constraint:
        naming_convention = {
            "uq": "uq_%(table_name)s_%(column_0_name)s_%(column_1_name)s",
        }
        constraint_name = (
            constraint.get("name")
            or "uq_inventory_shift_items_shift_id_product_id"
        )
        with op.batch_alter_table(
            "inventory_shift_items", naming_convention=naming_convention
        ) as batch:
            batch.drop_constraint(constraint_name, type_="unique")


def downgrade():
    if not _product_constraint():
        with op.batch_alter_table("inventory_shift_items") as batch:
            batch.create_unique_constraint(
                "uq_inventory_shift_items_shift_product",
                ["shift_id", "product_id"],
            )
