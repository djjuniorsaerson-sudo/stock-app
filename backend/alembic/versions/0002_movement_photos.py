"""Agrega evidencia fotográfica opcional a los movimientos."""

import sqlalchemy as sa
from alembic import op

revision = "0002_movement_photos"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def _column_names() -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns("stock_movements")}


def upgrade():
    existing = _column_names()
    if "photo_storage_key" not in existing:
        op.add_column("stock_movements", sa.Column("photo_storage_key", sa.String(120)))
    if "photo_content_type" not in existing:
        op.add_column("stock_movements", sa.Column("photo_content_type", sa.String(50)))
    if "photo_original_name" not in existing:
        op.add_column("stock_movements", sa.Column("photo_original_name", sa.String(255)))


def downgrade():
    existing = _column_names()
    if "photo_original_name" in existing:
        op.drop_column("stock_movements", "photo_original_name")
    if "photo_content_type" in existing:
        op.drop_column("stock_movements", "photo_content_type")
    if "photo_storage_key" in existing:
        op.drop_column("stock_movements", "photo_storage_key")
