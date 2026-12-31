import enum
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def now_utc() -> datetime:
    return datetime.now(UTC)


class MovementType(str, enum.Enum):
    INITIAL = "INITIAL"
    ENTRY = "ENTRY"
    LOSS = "LOSS"
    PHYSICAL_COUNT = "PHYSICAL_COUNT"
    ADJUSTMENT = "ADJUSTMENT"
    REVERSAL = "REVERSAL"
    SHIFT_DISPATCH = "SHIFT_DISPATCH"
    SHIFT_RETURN = "SHIFT_RETURN"
    RECIPE_CONSUMPTION = "RECIPE_CONSUMPTION"
    RECIPE_PRODUCTION = "RECIPE_PRODUCTION"
    WEEKLY_USAGE = "WEEKLY_USAGE"


class ShiftStatus(str, enum.Enum):
    OPEN = "OPEN"
    CLOSED = "CLOSED"


class PermissionEffect(str, enum.Enum):
    ALLOW = "ALLOW"
    DENY = "DENY"


class Business(Base):
    __tablename__ = "businesses"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(160))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class StorageLocation(Base):
    __tablename__ = "storage_locations"
    __table_args__ = (UniqueConstraint("business_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class Role(Base):
    __tablename__ = "roles"
    __table_args__ = (UniqueConstraint("business_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    name: Mapped[str] = mapped_column(String(60))
    description: Mapped[str | None] = mapped_column(Text)
    permissions: Mapped[list["Permission"]] = relationship(secondary="role_permissions")


class Permission(Base):
    __tablename__ = "permissions"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(80), unique=True)
    description: Mapped[str] = mapped_column(String(200))


class RolePermission(Base):
    __tablename__ = "role_permissions"
    role_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("roles.id"), primary_key=True)
    permission_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("permissions.id"), primary_key=True)


class UserRole(Base):
    __tablename__ = "user_roles"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    role_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("roles.id"), primary_key=True)


class UserPermission(Base):
    __tablename__ = "user_permissions"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    permission_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("permissions.id"), primary_key=True)
    effect: Mapped[PermissionEffect] = mapped_column(
        Enum(PermissionEffect), default=PermissionEffect.ALLOW
    )
    permission: Mapped[Permission] = relationship()


class User(Base):
    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("business_id", "email"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    email: Mapped[str] = mapped_column(String(254))
    full_name: Mapped[str] = mapped_column(String(160))
    password_hash: Mapped[str] = mapped_column(String(255))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    failed_login_attempts: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now_utc, onupdate=now_utc
    )
    roles: Mapped[list[Role]] = relationship(secondary="user_roles")
    permissions: Mapped[list[UserPermission]] = relationship(cascade="all, delete-orphan")


class Session(Base):
    __tablename__ = "sessions"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    csrf_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    ip_address: Mapped[str | None] = mapped_column(String(64))
    user_agent: Mapped[str | None] = mapped_column(String(300))
    user: Mapped[User] = relationship()


class Category(Base):
    __tablename__ = "categories"
    __table_args__ = (UniqueConstraint("business_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str | None] = mapped_column(Text)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class MeasurementUnit(Base):
    __tablename__ = "measurement_units"
    __table_args__ = (
        UniqueConstraint("business_id", "name"),
        UniqueConstraint("business_id", "abbreviation"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    abbreviation: Mapped[str] = mapped_column(String(20))
    unit_type: Mapped[str] = mapped_column(String(40))
    decimal_places: Mapped[int] = mapped_column(Integer, default=0)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (UniqueConstraint("business_id", "internal_code"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    internal_code: Mapped[str] = mapped_column(String(50))
    name: Mapped[str] = mapped_column(String(160), index=True)
    description: Mapped[str | None] = mapped_column(Text)
    category_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("categories.id"))
    base_unit_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("measurement_units.id"))
    minimum_stock: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    allow_return_to_stock: Mapped[bool] = mapped_column(Boolean, default=True)
    allow_reusable: Mapped[bool] = mapped_column(Boolean, default=False)
    default_reuse_product_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("products.id"))
    allow_loss: Mapped[bool] = mapped_column(Boolean, default=True)
    production_only: Mapped[bool] = mapped_column(Boolean, default=False)
    auto_add_to_shift: Mapped[bool] = mapped_column(Boolean, default=False)
    control_frequency: Mapped[str] = mapped_column(String(20), default="MANUAL")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now_utc, onupdate=now_utc
    )
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    category: Mapped[Category | None] = relationship()
    base_unit: Mapped[MeasurementUnit] = relationship()
    presentations: Mapped[list["ProductPresentation"]] = relationship(back_populates="product")
    transformations: Mapped[list["ProductTransformation"]] = relationship(
        back_populates="source_product",
        foreign_keys="ProductTransformation.source_product_id",
        cascade="all, delete-orphan",
    )


class ProductPresentation(Base):
    __tablename__ = "product_presentations"
    __table_args__ = (UniqueConstraint("product_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    code: Mapped[str | None] = mapped_column(String(50))
    conversion_factor: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    use_for_entry: Mapped[bool] = mapped_column(Boolean, default=True)
    use_for_consumption: Mapped[bool] = mapped_column(Boolean, default=True)
    use_for_sale: Mapped[bool] = mapped_column(Boolean, default=False)
    variable_quantity: Mapped[bool] = mapped_column(Boolean, default=False)
    consumption_rules: Mapped[list[dict] | None] = mapped_column(JSON)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    product: Mapped[Product] = relationship(back_populates="presentations")


class ProductTransformation(Base):
    __tablename__ = "product_transformations"
    __table_args__ = (UniqueConstraint("source_product_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    source_product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    input_quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    output_name: Mapped[str] = mapped_column(String(160))
    output_unit_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("measurement_units.id"))
    output_product_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("products.id"))
    expected_output_quantity: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    requires_actual_quantity: Mapped[bool] = mapped_column(Boolean, default=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    source_product: Mapped[Product] = relationship(
        back_populates="transformations", foreign_keys=[source_product_id]
    )
    output_unit: Mapped[MeasurementUnit] = relationship()
    output_product: Mapped[Product | None] = relationship(foreign_keys=[output_product_id])


class Recipe(Base):
    __tablename__ = "recipes"
    __table_args__ = (UniqueConstraint("business_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    group_name: Mapped[str | None] = mapped_column(String(100))
    output_product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"), index=True)
    output_quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    notes: Mapped[str | None] = mapped_column(Text)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc, onupdate=now_utc)
    output_product: Mapped[Product] = relationship(foreign_keys=[output_product_id])
    ingredients: Mapped[list["RecipeIngredient"]] = relationship(
        back_populates="recipe", cascade="all, delete-orphan", order_by="RecipeIngredient.created_at"
    )

    @property
    def output_product_name(self) -> str:
        return self.output_product.name

    @property
    def output_unit(self) -> str:
        return self.output_product.base_unit.abbreviation


class RecipeGroup(Base):
    __tablename__ = "recipe_groups"
    __table_args__ = (UniqueConstraint("business_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class RecipeIngredient(Base):
    __tablename__ = "recipe_ingredients"
    __table_args__ = (UniqueConstraint("recipe_id", "product_id"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    recipe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("recipes.id"), index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"), index=True)
    quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    recipe: Mapped[Recipe] = relationship(back_populates="ingredients")
    product: Mapped[Product] = relationship()

    @property
    def product_name(self) -> str:
        return self.product.name

    @property
    def unit(self) -> str:
        return self.product.base_unit.abbreviation


class RecipeProduction(Base):
    __tablename__ = "recipe_productions"
    __table_args__ = (UniqueConstraint("business_id", "idempotency_key"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("storage_locations.id"), index=True)
    recipe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("recipes.id"), index=True)
    recipe_name: Mapped[str] = mapped_column(String(160))
    output_product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"))
    batches: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    output_quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    observation: Mapped[str | None] = mapped_column(Text)
    idempotency_key: Mapped[str] = mapped_column(String(120))


class StockBalance(Base):
    __tablename__ = "stock_balances"
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"), primary_key=True)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6), default=Decimal("0"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now_utc, onupdate=now_utc
    )
    product: Mapped[Product] = relationship(foreign_keys=[product_id])


class LocationStockBalance(Base):
    __tablename__ = "location_stock_balances"
    __table_args__ = (UniqueConstraint("location_id", "product_id"),)
    location_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("storage_locations.id"), primary_key=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"), primary_key=True)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6), default=Decimal("0"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc, onupdate=now_utc)
    product: Mapped[Product] = relationship(foreign_keys=[product_id])
    location: Mapped[StorageLocation] = relationship()


class LossReason(Base):
    __tablename__ = "loss_reasons"
    __table_args__ = (UniqueConstraint("business_id", "name"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    name: Mapped[str] = mapped_column(String(100))
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class StockMovement(Base):
    __tablename__ = "stock_movements"
    __table_args__ = (
        UniqueConstraint("business_id", "idempotency_key"),
        Index("ix_movements_business_date", "business_id", "occurred_at"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("storage_locations.id"), index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"), index=True)
    movement_type: Mapped[MovementType] = mapped_column(Enum(MovementType), index=True)
    original_quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    presentation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("product_presentations.id")
    )
    presentation_name: Mapped[str | None] = mapped_column(String(100))
    factor_used: Mapped[Decimal] = mapped_column(Numeric(20, 6), default=Decimal("1"))
    base_quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    stock_before: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    stock_after: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    reason: Mapped[str | None] = mapped_column(String(200))
    observation: Mapped[str | None] = mapped_column(Text)
    reference: Mapped[str | None] = mapped_column(String(160))
    related_movement_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("stock_movements.id"), unique=True
    )
    idempotency_key: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(30), default="CONFIRMED")
    photo_storage_key: Mapped[str | None] = mapped_column(String(120))
    photo_content_type: Mapped[str | None] = mapped_column(String(50))
    photo_original_name: Mapped[str | None] = mapped_column(String(255))
    shift_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("inventory_shifts.id"), index=True)
    product: Mapped[Product] = relationship(foreign_keys=[product_id])
    user: Mapped[User] = relationship()
    presentation: Mapped[ProductPresentation | None] = relationship()
    location: Mapped[StorageLocation | None] = relationship()

    @property
    def has_photo(self) -> bool:
        return self.photo_storage_key is not None


class InventoryShift(Base):
    __tablename__ = "inventory_shifts"
    __table_args__ = (
        UniqueConstraint("business_id", "idempotency_key"),
        Index("ix_inventory_shifts_business_date", "business_id", "business_date"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), index=True)
    location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("storage_locations.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    business_date: Mapped[date] = mapped_column()
    status: Mapped[ShiftStatus] = mapped_column(Enum(ShiftStatus), default=ShiftStatus.OPEN)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    opened_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    closed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    observation: Mapped[str | None] = mapped_column(Text)
    close_observation: Mapped[str | None] = mapped_column(Text)
    idempotency_key: Mapped[str] = mapped_column(String(120))
    close_idempotency_key: Mapped[str | None] = mapped_column(String(120))
    source: Mapped[str] = mapped_column(String(30), default="MANUAL")
    external_reference: Mapped[str | None] = mapped_column(String(200))
    items: Mapped[list["InventoryShiftItem"]] = relationship(
        back_populates="shift", cascade="all, delete-orphan", order_by="InventoryShiftItem.created_at"
    )
    location: Mapped[StorageLocation | None] = relationship()


class InventoryShiftItem(Base):
    __tablename__ = "inventory_shift_items"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    shift_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("inventory_shifts.id"), index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"), index=True)
    dispatched_original_quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    presentation_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("product_presentations.id"))
    presentation_name: Mapped[str] = mapped_column(String(100))
    factor_used: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    dispatched_quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    dispatch_operation_key: Mapped[str | None] = mapped_column(String(120), index=True)
    transformation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("product_transformations.id")
    )
    transformation_name: Mapped[str | None] = mapped_column(String(120))
    output_name: Mapped[str | None] = mapped_column(String(160))
    output_unit: Mapped[str | None] = mapped_column(String(20))
    output_product_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("products.id"))
    expected_output_quantity: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    actual_output_quantity: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    requires_actual_output: Mapped[bool] = mapped_column(Boolean, default=False)
    remaining_quantity: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    returned_quantity: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    reusable_quantity: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    reuse_product_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("products.id"))
    reuse_destination: Mapped[str | None] = mapped_column(String(160))
    loss_quantity: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    consumed_quantity: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    sales_breakdown: Mapped[list[dict] | None] = mapped_column(JSON)
    consumption_breakdown: Mapped[list[dict] | None] = mapped_column(JSON)
    expected_remaining_quantity: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    stock_difference: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    loss_reason: Mapped[str | None] = mapped_column(String(200))
    close_observation: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="OPEN")
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    close_idempotency_key: Mapped[str | None] = mapped_column(String(120))
    automatic_control: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    shift: Mapped[InventoryShift] = relationship(back_populates="items")
    product: Mapped[Product] = relationship(foreign_keys=[product_id])
    presentation: Mapped[ProductPresentation | None] = relationship()
    transformation: Mapped[ProductTransformation | None] = relationship()
    output_product: Mapped[Product | None] = relationship(foreign_keys=[output_product_id])

    @property
    def product_name(self) -> str:
        return self.product.name

    @property
    def unit(self) -> str:
        return self.product.base_unit.abbreviation


class PhysicalCount(Base):
    __tablename__ = "physical_counts"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("storage_locations.id"), index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id"), index=True)
    expected_quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    counted_quantity: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    difference: Mapped[Decimal] = mapped_column(Numeric(20, 6))
    observation: Mapped[str | None] = mapped_column(Text)
    counted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    adjustment_movement_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("stock_movements.id")
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (Index("ix_audit_business_date", "business_id", "created_at"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(100), index=True)
    entity_type: Mapped[str | None] = mapped_column(String(80))
    entity_id: Mapped[str | None] = mapped_column(String(80))
    details: Mapped[str | None] = mapped_column(Text)
    ip_address: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
