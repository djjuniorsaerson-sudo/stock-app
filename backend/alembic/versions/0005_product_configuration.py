"""Agrega configuración operativa y transformaciones de productos."""

import sqlalchemy as sa
from alembic import op

from app.models import ProductTransformation

revision = "0005_product_configuration"
down_revision = "0004_multiple_product_forms_per_shift"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    product_columns = {
        column["name"] for column in sa.inspect(bind).get_columns("products")
    }
    with op.batch_alter_table("products") as batch:
        if "allow_return_to_stock" not in product_columns:
            batch.add_column(
                sa.Column("allow_return_to_stock", sa.Boolean(), nullable=False, server_default=sa.true())
            )
        if "allow_reusable" not in product_columns:
            batch.add_column(
                sa.Column("allow_reusable", sa.Boolean(), nullable=False, server_default=sa.false())
            )
        if "allow_loss" not in product_columns:
            batch.add_column(
                sa.Column("allow_loss", sa.Boolean(), nullable=False, server_default=sa.true())
            )

    presentation_columns = {
        column["name"] for column in sa.inspect(bind).get_columns("product_presentations")
    }
    with op.batch_alter_table("product_presentations") as batch:
        if "use_for_entry" not in presentation_columns:
            batch.add_column(
                sa.Column("use_for_entry", sa.Boolean(), nullable=False, server_default=sa.true())
            )
        if "use_for_consumption" not in presentation_columns:
            batch.add_column(
                sa.Column("use_for_consumption", sa.Boolean(), nullable=False, server_default=sa.true())
            )
        if "variable_quantity" not in presentation_columns:
            batch.add_column(
                sa.Column("variable_quantity", sa.Boolean(), nullable=False, server_default=sa.false())
            )

    ProductTransformation.__table__.create(bind, checkfirst=True)


def downgrade():
    bind = op.get_bind()
    ProductTransformation.__table__.drop(bind, checkfirst=True)
    with op.batch_alter_table("product_presentations") as batch:
        batch.drop_column("variable_quantity")
        batch.drop_column("use_for_consumption")
        batch.drop_column("use_for_entry")
    with op.batch_alter_table("products") as batch:
        batch.drop_column("allow_loss")
        batch.drop_column("allow_reusable")
        batch.drop_column("allow_return_to_stock")
