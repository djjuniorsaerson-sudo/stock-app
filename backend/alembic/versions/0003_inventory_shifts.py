"""Agrega turnos manuales de inventario."""

import sqlalchemy as sa
from alembic import op

from app.models import InventoryShift, InventoryShiftItem

revision = "0003_inventory_shifts"
down_revision = "0002_movement_photos"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("inventory_shifts"):
        InventoryShift.__table__.create(bind, checkfirst=True)
    inspector = sa.inspect(bind)
    if not inspector.has_table("inventory_shift_items"):
        InventoryShiftItem.__table__.create(bind, checkfirst=True)
    columns = {column["name"] for column in inspector.get_columns("stock_movements")}
    if "shift_id" not in columns:
        op.add_column("stock_movements", sa.Column("shift_id", sa.Uuid(), nullable=True))
        op.create_index("ix_stock_movements_shift_id", "stock_movements", ["shift_id"])
        if bind.dialect.name == "postgresql":
            op.create_foreign_key(
                "fk_stock_movements_shift_id",
                "stock_movements",
                "inventory_shifts",
                ["shift_id"],
                ["id"],
            )


def downgrade():
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {column["name"] for column in inspector.get_columns("stock_movements")}
    if "shift_id" in columns:
        if bind.dialect.name == "postgresql":
            op.drop_constraint("fk_stock_movements_shift_id", "stock_movements", type_="foreignkey")
        op.drop_index("ix_stock_movements_shift_id", table_name="stock_movements")
        op.drop_column("stock_movements", "shift_id")
    InventoryShiftItem.__table__.drop(bind, checkfirst=True)
    InventoryShift.__table__.drop(bind, checkfirst=True)
