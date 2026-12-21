"""allow closing shift products separately

Revision ID: 0014_partial_shift_closures
Revises: 0013_production_only_products
"""

from alembic import op
import sqlalchemy as sa


revision = "0014_partial_shift_closures"
down_revision = "0013_production_only_products"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    existing = {column["name"] for column in inspector.get_columns("inventory_shift_items")}
    with op.batch_alter_table("inventory_shift_items") as batch:
        if "status" not in existing:
            batch.add_column(sa.Column("status", sa.String(20), nullable=False, server_default="OPEN"))
        if "closed_at" not in existing:
            batch.add_column(sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True))
        if "closed_by_id" not in existing:
            batch.add_column(sa.Column("closed_by_id", sa.Uuid(), nullable=True))
            batch.create_foreign_key(
                "fk_shift_item_closed_by", "users", ["closed_by_id"], ["id"]
            )
        if "close_idempotency_key" not in existing:
            batch.add_column(sa.Column("close_idempotency_key", sa.String(120), nullable=True))
    op.execute(
        "UPDATE inventory_shift_items AS item SET "
        "status = 'CLOSED', closed_at = shift.closed_at, closed_by_id = shift.closed_by_id "
        "FROM inventory_shifts AS shift "
        "WHERE item.shift_id = shift.id AND shift.status = 'CLOSED'"
    )


def downgrade() -> None:
    with op.batch_alter_table("inventory_shift_items") as batch:
        batch.drop_constraint("fk_shift_item_closed_by", type_="foreignkey")
        batch.drop_column("close_idempotency_key")
        batch.drop_column("closed_by_id")
        batch.drop_column("closed_at")
        batch.drop_column("status")
