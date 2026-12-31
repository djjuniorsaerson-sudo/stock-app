import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models import MovementType, ShiftStatus


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=12, max_length=128)


class UserOut(ORMModel):
    id: uuid.UUID
    email: str
    full_name: str
    active: bool
    last_login_at: datetime | None
    permissions: list[str] = []


class NamedCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=500)


class LocationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class LocationUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    active: bool


class LocationOut(ORMModel):
    id: uuid.UUID
    name: str
    active: bool


class CategoryOut(ORMModel):
    id: uuid.UUID
    name: str
    description: str | None
    active: bool


class CategoryUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=500)
    active: bool


class LossReasonCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class LossReasonUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    active: bool


class LossReasonOut(ORMModel):
    id: uuid.UUID
    name: str
    active: bool


class UnitCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    abbreviation: str = Field(min_length=1, max_length=20)
    unit_type: str = Field(min_length=1, max_length=40)
    decimal_places: int = Field(ge=0, le=6)


class UnitUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    abbreviation: str = Field(min_length=1, max_length=20)
    unit_type: str = Field(min_length=1, max_length=40)
    decimal_places: int = Field(ge=0, le=6)
    active: bool


class UnitOut(ORMModel):
    id: uuid.UUID
    name: str
    abbreviation: str
    unit_type: str
    decimal_places: int
    active: bool


class ProductCreate(BaseModel):
    internal_code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    category_id: uuid.UUID | None = None
    base_unit_id: uuid.UUID
    minimum_stock: Decimal | None = Field(default=None, ge=0)
    allow_return_to_stock: bool = True
    allow_reusable: bool = False
    reuse_product_name: str | None = Field(default=None, min_length=2, max_length=160)
    allow_loss: bool = True
    auto_add_to_shift: bool = False
    control_frequency: str = Field(default="MANUAL", pattern="^(MANUAL|SHIFT|WEEKLY)$")
    presentations: list["InitialPresentationCreate"] = Field(default_factory=list, max_length=20)
    transformations: list["InitialTransformationCreate"] = Field(default_factory=list, max_length=20)


class ProductUpdate(BaseModel):
    internal_code: str | None = Field(default=None, min_length=1, max_length=50)
    name: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    category_id: uuid.UUID | None = None
    minimum_stock: Decimal | None = Field(default=None, ge=0)
    allow_return_to_stock: bool | None = None
    allow_reusable: bool | None = None
    default_reuse_product_id: uuid.UUID | None = None
    allow_loss: bool | None = None
    auto_add_to_shift: bool | None = None
    control_frequency: str | None = Field(default=None, pattern="^(MANUAL|SHIFT|WEEKLY)$")
    active: bool | None = None


class InitialPresentationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    code: str | None = Field(default=None, max_length=50)
    conversion_factor: Decimal = Field(gt=0)
    use_for_entry: bool = True
    use_for_consumption: bool = True
    use_for_sale: bool = False
    variable_quantity: bool = False
    consumption_rules: list["PresentationConsumptionCreate"] = Field(default_factory=list, max_length=20)


class PresentationConsumptionCreate(BaseModel):
    product_id: uuid.UUID
    quantity: Decimal = Field(gt=0)


class OutputSaleFormCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    conversion_factor: Decimal = Field(gt=0)


class InitialTransformationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    input_quantity: Decimal = Field(default=Decimal("1"), gt=0)
    output_name: str = Field(min_length=1, max_length=160)
    output_unit_id: uuid.UUID
    expected_output_quantity: Decimal | None = Field(default=None, gt=0)
    requires_actual_quantity: bool = True
    output_sales_forms: list[OutputSaleFormCreate] = Field(default_factory=list, max_length=20)


class ProductOut(ORMModel):
    id: uuid.UUID
    internal_code: str
    name: str
    description: str | None
    category_id: uuid.UUID | None
    base_unit_id: uuid.UUID
    minimum_stock: Decimal | None
    allow_return_to_stock: bool
    allow_reusable: bool
    default_reuse_product_id: uuid.UUID | None
    allow_loss: bool
    production_only: bool
    auto_add_to_shift: bool
    control_frequency: str
    active: bool


class PresentationCreate(BaseModel):
    product_id: uuid.UUID
    name: str = Field(min_length=1, max_length=100)
    code: str | None = Field(default=None, max_length=50)
    conversion_factor: Decimal = Field(gt=0)
    use_for_entry: bool = True
    use_for_consumption: bool = True
    use_for_sale: bool = False
    variable_quantity: bool = False
    consumption_rules: list[PresentationConsumptionCreate] = Field(default_factory=list, max_length=20)


class PresentationUpdate(BaseModel):
    consumption_rules: list[PresentationConsumptionCreate] = Field(default_factory=list, max_length=20)


class PresentationOut(ORMModel):
    id: uuid.UUID
    product_id: uuid.UUID
    name: str
    code: str | None
    conversion_factor: Decimal
    use_for_entry: bool
    use_for_consumption: bool
    use_for_sale: bool
    variable_quantity: bool
    consumption_rules: list[dict] | None
    active: bool


class TransformationCreate(InitialTransformationCreate):
    product_id: uuid.UUID


class TransformationOut(ORMModel):
    id: uuid.UUID
    source_product_id: uuid.UUID
    name: str
    input_quantity: Decimal
    output_name: str
    output_unit_id: uuid.UUID
    output_product_id: uuid.UUID | None
    expected_output_quantity: Decimal | None
    requires_actual_quantity: bool
    active: bool


class RecipeIngredientCreate(BaseModel):
    product_id: uuid.UUID
    quantity: Decimal = Field(gt=0)


class RecipeGroupCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)


class RecipeGroupOut(ORMModel):
    id: uuid.UUID
    name: str
    active: bool


class RecipeOutputProductCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    base_unit_id: uuid.UUID


class RecipeCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    group_name: str | None = Field(default=None, max_length=100)
    output_product_id: uuid.UUID | None = None
    new_output_product: RecipeOutputProductCreate | None = None
    output_quantity: Decimal = Field(gt=0)
    notes: str | None = Field(default=None, max_length=2000)
    ingredients: list[RecipeIngredientCreate] = Field(min_length=1, max_length=50)

    @model_validator(mode="after")
    def exactly_one_output_product(self):
        if bool(self.output_product_id) == bool(self.new_output_product):
            raise ValueError("Elegí un producto terminado o creá uno nuevo")
        return self

    @field_validator("ingredients")
    @classmethod
    def unique_ingredients(cls, value: list[RecipeIngredientCreate]):
        product_ids = [item.product_id for item in value]
        if len(product_ids) != len(set(product_ids)):
            raise ValueError("No se puede repetir un ingrediente")
        return value


class RecipeUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    group_name: str | None = Field(default=None, max_length=100)
    output_product_id: uuid.UUID
    output_quantity: Decimal = Field(gt=0)
    notes: str | None = Field(default=None, max_length=2000)
    ingredients: list[RecipeIngredientCreate] = Field(min_length=1, max_length=50)
    active: bool = True

    @field_validator("ingredients")
    @classmethod
    def unique_ingredients(cls, value: list[RecipeIngredientCreate]):
        product_ids = [item.product_id for item in value]
        if len(product_ids) != len(set(product_ids)):
            raise ValueError("No se puede repetir un ingrediente")
        return value


class RecipeIngredientOut(ORMModel):
    id: uuid.UUID
    product_id: uuid.UUID
    product_name: str
    quantity: Decimal
    unit: str


class RecipeOut(ORMModel):
    id: uuid.UUID
    name: str
    group_name: str | None
    output_product_id: uuid.UUID
    output_product_name: str
    output_quantity: Decimal
    output_unit: str
    notes: str | None
    active: bool
    ingredients: list[RecipeIngredientOut]


class RecipeIngredientUsage(BaseModel):
    product_id: uuid.UUID
    quantity: Decimal = Field(gt=0)


class RecipeProduceCreate(BaseModel):
    quantity_to_produce: Decimal | None = Field(default=None, gt=0)
    batches: Decimal | None = Field(default=None, gt=0)
    ingredient_quantities: list[RecipeIngredientUsage] = Field(default_factory=list, max_length=50)
    observation: str | None = Field(default=None, max_length=2000)
    idempotency_key: str = Field(min_length=8, max_length=120)

    @model_validator(mode="after")
    def production_quantity_or_legacy_batches(self):
        if bool(self.quantity_to_produce) == bool(self.batches):
            raise ValueError("Indicá cuánto vas a producir")
        product_ids = [item.product_id for item in self.ingredient_quantities]
        if len(product_ids) != len(set(product_ids)):
            raise ValueError("No se puede repetir un ingrediente")
        return self


class RecipeProductionOut(ORMModel):
    id: uuid.UUID
    recipe_id: uuid.UUID
    recipe_name: str
    output_product_id: uuid.UUID
    batches: Decimal
    output_quantity: Decimal
    user_id: uuid.UUID
    occurred_at: datetime
    observation: str | None


class MovementCreate(BaseModel):
    product_id: uuid.UUID
    presentation_id: uuid.UUID | None = None
    quantity: Decimal = Field(gt=0)
    occurred_at: datetime | None = None
    reason: str | None = Field(default=None, max_length=200)
    observation: str | None = Field(default=None, max_length=2000)
    reference: str | None = Field(default=None, max_length=160)
    idempotency_key: str = Field(min_length=8, max_length=120)


class CountCreate(BaseModel):
    product_id: uuid.UUID
    counted_quantity: Decimal = Field(ge=0)
    observation: str | None = Field(default=None, max_length=2000)
    confirm_adjustment: bool = False
    idempotency_key: str = Field(min_length=8, max_length=120)


class CountOut(BaseModel):
    id: uuid.UUID
    expected_quantity: Decimal
    counted_quantity: Decimal
    difference: Decimal
    adjustment_movement_id: uuid.UUID | None


class ReversalCreate(BaseModel):
    reason: str = Field(min_length=3, max_length=200)
    observation: str | None = Field(default=None, max_length=2000)
    idempotency_key: str = Field(min_length=8, max_length=120)


class MovementOut(ORMModel):
    id: uuid.UUID
    product_id: uuid.UUID
    movement_type: MovementType
    original_quantity: Decimal
    presentation_id: uuid.UUID | None
    presentation_name: str | None
    factor_used: Decimal
    base_quantity: Decimal
    stock_before: Decimal
    stock_after: Decimal
    user_id: uuid.UUID
    occurred_at: datetime
    reason: str | None
    observation: str | None
    reference: str | None
    related_movement_id: uuid.UUID | None
    status: str
    has_photo: bool = False
    shift_id: uuid.UUID | None = None
    location_id: uuid.UUID | None = None


class WeeklyControlItem(BaseModel):
    product_id: uuid.UUID
    used_quantity: Decimal = Field(default=Decimal("0"), ge=0)
    loss_quantity: Decimal = Field(default=Decimal("0"), ge=0)
    loss_reason: str | None = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def validate_quantities(self):
        if not self.used_quantity and not self.loss_quantity:
            raise ValueError("Indicá cuánto se usó o cuánto se perdió")
        if self.loss_quantity and not (self.loss_reason or "").strip():
            raise ValueError("Elegí el motivo de la pérdida")
        return self


class WeeklyControlCreate(BaseModel):
    items: list[WeeklyControlItem] = Field(min_length=1, max_length=100)
    observation: str | None = Field(default=None, max_length=2000)
    idempotency_key: str = Field(min_length=8, max_length=120)

    @field_validator("items")
    @classmethod
    def unique_products(cls, value: list[WeeklyControlItem]):
        product_ids = [item.product_id for item in value]
        if len(product_ids) != len(set(product_ids)):
            raise ValueError("No se puede repetir un producto")
        return value


class ShiftOpenItem(BaseModel):
    product_id: uuid.UUID
    presentation_id: uuid.UUID | None = None
    transformation_id: uuid.UUID | None = None
    quantity: Decimal = Field(gt=0)


class ShiftOpenCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    business_date: date
    observation: str | None = Field(default=None, max_length=2000)
    items: list[ShiftOpenItem] = Field(default_factory=list, max_length=100)
    idempotency_key: str = Field(min_length=8, max_length=120)

    @field_validator("items")
    @classmethod
    def unique_product_forms(cls, value: list[ShiftOpenItem]):
        forms = [(item.product_id, item.presentation_id) for item in value]
        if len(forms) != len(set(forms)):
            raise ValueError("No se puede repetir la misma forma de un producto dentro del turno")
        return value


class ShiftAddItemsCreate(BaseModel):
    items: list[ShiftOpenItem] = Field(min_length=1, max_length=100)
    observation: str | None = Field(default=None, max_length=2000)
    idempotency_key: str = Field(min_length=8, max_length=120)

    @field_validator("items")
    @classmethod
    def unique_product_forms(cls, value: list[ShiftOpenItem]):
        forms = [(item.product_id, item.presentation_id) for item in value]
        if len(forms) != len(set(forms)):
            raise ValueError("No se puede repetir la misma forma dentro del envío")
        return value


class ShiftSaleCreate(BaseModel):
    presentation_id: uuid.UUID
    quantity: Decimal = Field(gt=0)


class ShiftCloseItem(BaseModel):
    shift_item_id: uuid.UUID
    remaining_quantity: Decimal = Field(ge=0)
    reusable_quantity: Decimal = Field(default=Decimal("0"), ge=0)
    reuse_product_id: uuid.UUID | None = None
    reuse_destination: str | None = Field(default=None, max_length=160)
    loss_quantity: Decimal = Field(default=Decimal("0"), ge=0)
    loss_reason: str | None = Field(default=None, max_length=200)
    observation: str | None = Field(default=None, max_length=2000)
    actual_output_quantity: Decimal | None = Field(default=None, ge=0)
    used_quantity: Decimal = Field(default=Decimal("0"), ge=0)
    sales: list[ShiftSaleCreate] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def reject_non_finite_quantities(self):
        for field_name in (
            "remaining_quantity",
            "reusable_quantity",
            "loss_quantity",
            "actual_output_quantity",
            "used_quantity",
        ):
            value = getattr(self, field_name)
            if value is not None and not value.is_finite():
                raise ValueError("Las cantidades deben ser números válidos")
        return self

    @field_validator("sales")
    @classmethod
    def unique_sales_forms(cls, value: list[ShiftSaleCreate]):
        presentation_ids = [item.presentation_id for item in value]
        if len(presentation_ids) != len(set(presentation_ids)):
            raise ValueError("No se puede repetir una forma de venta")
        return value


class ShiftCloseCreate(BaseModel):
    items: list[ShiftCloseItem] = Field(min_length=1, max_length=100)
    observation: str | None = Field(default=None, max_length=2000)
    idempotency_key: str = Field(min_length=8, max_length=120)

    @field_validator("items")
    @classmethod
    def unique_shift_items(cls, value: list[ShiftCloseItem]):
        item_ids = [item.shift_item_id for item in value]
        if len(item_ids) != len(set(item_ids)):
            raise ValueError("No se puede repetir un producto en el cierre")
        return value


class ShiftItemOut(ORMModel):
    id: uuid.UUID
    product_id: uuid.UUID
    product_name: str
    unit: str
    dispatched_original_quantity: Decimal
    presentation_id: uuid.UUID | None
    presentation_name: str
    factor_used: Decimal
    dispatched_quantity: Decimal
    transformation_id: uuid.UUID | None
    transformation_name: str | None
    output_name: str | None
    output_unit: str | None
    output_product_id: uuid.UUID | None
    expected_output_quantity: Decimal | None
    actual_output_quantity: Decimal | None
    requires_actual_output: bool
    remaining_quantity: Decimal | None
    returned_quantity: Decimal | None
    reusable_quantity: Decimal | None
    reuse_product_id: uuid.UUID | None
    reuse_destination: str | None
    loss_quantity: Decimal | None
    consumed_quantity: Decimal | None
    sales_breakdown: list[dict] | None
    consumption_breakdown: list[dict] | None
    expected_remaining_quantity: Decimal | None
    stock_difference: Decimal | None
    loss_reason: str | None
    close_observation: str | None
    status: str
    closed_at: datetime | None
    closed_by_id: uuid.UUID | None
    automatic_control: bool


class ShiftOut(ORMModel):
    id: uuid.UUID
    name: str
    business_date: date
    status: ShiftStatus
    opened_at: datetime
    closed_at: datetime | None
    opened_by_id: uuid.UUID
    closed_by_id: uuid.UUID | None
    observation: str | None
    close_observation: str | None
    source: str
    external_reference: str | None
    location_id: uuid.UUID | None
    items: list[ShiftItemOut]


class StockRow(BaseModel):
    product_id: uuid.UUID
    code: str
    product: str
    category: str | None
    quantity: Decimal
    unit: str
    minimum_stock: Decimal | None
    status: str
    last_movement_at: datetime | None


class UserCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=160)
    password: str = Field(min_length=12, max_length=128)
    role_ids: list[uuid.UUID] = []

    @field_validator("email")
    @classmethod
    def lower_email(cls, value: EmailStr):
        return str(value).lower()


class UserPermissionUpdate(BaseModel):
    allow: list[str] = []
    deny: list[str] = []
