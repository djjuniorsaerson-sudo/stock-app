import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentUser, Db, require
from app.models import (
    Category,
    LossReason,
    MeasurementUnit,
    Product,
    ProductPresentation,
    ProductTransformation,
    InventoryShift,
    StorageLocation,
)
from app.schemas import (
    CategoryOut,
    CategoryUpdate,
    LossReasonCreate,
    LossReasonOut,
    LossReasonUpdate,
    NamedCreate,
    PresentationCreate,
    PresentationOut,
    PresentationUpdate,
    ProductCreate,
    ProductOut,
    ProductUpdate,
    TransformationCreate,
    TransformationOut,
    UnitCreate,
    UnitOut,
    UnitUpdate,
    LocationCreate,
    LocationOut,
    LocationUpdate,
)
from app.services.audit import audit

router = APIRouter(tags=["Catálogos"])


@router.get("/locations", response_model=list[LocationOut])
def locations(db: Db, user: CurrentUser, include_inactive: bool = False):
    query = select(StorageLocation).where(StorageLocation.business_id == user.business_id)
    if not include_inactive:
        query = query.where(StorageLocation.active.is_(True))
    return db.scalars(query.order_by(StorageLocation.created_at)).all()


@router.post("/locations", response_model=LocationOut, status_code=201)
def create_location(payload: LocationCreate, db: Db, user=Depends(require("units.manage"))):
    item = StorageLocation(business_id=user.business_id, name=payload.name.strip())
    db.add(item)
    audit(db, business_id=user.business_id, user_id=user.id, action="location.created", entity_type="storage_location", entity_id=str(item.id))
    _commit_unique(db, "Ya existe una ubicación con ese nombre")
    return item


@router.put("/locations/{location_id}", response_model=LocationOut)
def update_location(location_id: uuid.UUID, payload: LocationUpdate, db: Db, user=Depends(require("units.manage"))):
    item = db.scalar(select(StorageLocation).where(StorageLocation.id == location_id, StorageLocation.business_id == user.business_id))
    if not item:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ubicación inexistente")
    if not payload.active and db.scalar(select(func.count(InventoryShift.id)).where(InventoryShift.location_id == item.id, InventoryShift.status == "OPEN")):
        raise HTTPException(status.HTTP_409_CONFLICT, "No se puede desactivar una ubicación con un turno abierto")
    item.name = payload.name.strip()
    item.active = payload.active
    audit(db, business_id=user.business_id, user_id=user.id, action="location.updated", entity_type="storage_location", entity_id=str(item.id), details={"active": item.active})
    _commit_unique(db, "Ya existe una ubicación con ese nombre")
    return item


def _get_or_create_output_product(db: Db, *, user, source: Product, name: str, unit_id: uuid.UUID) -> Product:
    existing = db.scalar(
        select(Product).where(
            Product.business_id == user.business_id,
            Product.base_unit_id == unit_id,
            func.lower(Product.name) == name.strip().lower(),
        )
    )
    if existing:
        existing.production_only = True
        return existing
    base_code = f"{source.internal_code[:38]}-PROD"
    code = base_code
    suffix = 2
    while db.scalar(
        select(Product.id).where(
            Product.business_id == user.business_id,
            Product.internal_code == code,
        )
    ):
        code = f"{base_code[:45]}-{suffix}"
        suffix += 1
    output = Product(
        business_id=user.business_id,
        internal_code=code,
        name=name.strip(),
        description=f"Resultado de producción de {source.name}.",
        category_id=source.category_id,
        base_unit_id=unit_id,
        created_by_id=user.id,
        allow_return_to_stock=True,
        allow_reusable=True,
        allow_loss=True,
        production_only=True,
    )
    db.add(output)
    _flush_unique(db, "No se pudo crear el producto resultante porque su código ya existe")
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="product.created",
        entity_type="product",
        entity_id=str(output.id),
        details={"created_as_production_result_of": str(source.id)},
    )
    return output


def _configure_output_sales_forms(db: Db, *, user, output: Product, forms) -> None:
    normalized = [form.name.strip().casefold() for form in forms]
    if len(normalized) != len(set(normalized)):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "No se puede repetir una forma de venta del producto resultante",
        )
    existing = {
        item.name.strip().casefold(): item
        for item in db.scalars(
            select(ProductPresentation).where(ProductPresentation.product_id == output.id)
        ).all()
    }
    for form in forms:
        key = form.name.strip().casefold()
        item = existing.get(key)
        if item:
            item.conversion_factor = form.conversion_factor
            item.use_for_sale = True
            item.active = True
        else:
            item = ProductPresentation(
                product_id=output.id,
                name=form.name.strip(),
                conversion_factor=form.conversion_factor,
                use_for_entry=False,
                use_for_consumption=False,
                use_for_sale=True,
                variable_quantity=False,
                created_by_id=user.id,
            )
            db.add(item)
            _flush_unique(db, "Ya existe una forma con ese nombre para el producto resultante")
        audit(
            db,
            business_id=user.business_id,
            user_id=user.id,
            action="presentation.configured_for_sale",
            entity_type="product_presentation",
            entity_id=str(item.id),
            details={"output_product_id": str(output.id)},
        )


def _commit_unique(db: Db, message: str):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, message)


def _flush_unique(db: Db, message: str):
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, message)


@router.get("/categories", response_model=list[CategoryOut])
def categories(db: Db, user: CurrentUser):
    return db.scalars(
        select(Category).where(Category.business_id == user.business_id).order_by(Category.name)
    ).all()


@router.post("/categories", response_model=CategoryOut, status_code=201)
def create_category(payload: NamedCreate, db: Db, user=Depends(require("categories.manage"))):
    item = Category(
        id=uuid.uuid4(),
        business_id=user.business_id,
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
    )
    db.add(item)
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="category.created",
        entity_type="category",
        entity_id=str(item.id),
    )
    _commit_unique(db, "Ya existe una categoría con ese nombre")
    return item


@router.put("/categories/{category_id}", response_model=CategoryOut)
def update_category(
    category_id: uuid.UUID,
    payload: CategoryUpdate,
    db: Db,
    user=Depends(require("categories.manage")),
):
    item = db.scalar(
        select(Category).where(
            Category.id == category_id,
            Category.business_id == user.business_id,
        )
    )
    if not item:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Categoría inexistente")
    item.name = payload.name.strip()
    item.description = payload.description.strip() if payload.description else None
    item.active = payload.active
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="category.updated",
        entity_type="category",
        entity_id=str(item.id),
        details={"active": item.active},
    )
    _commit_unique(db, "Ya existe una categoría con ese nombre")
    return item


@router.get("/loss-reasons", response_model=list[LossReasonOut])
def loss_reasons(db: Db, user: CurrentUser, active_only: bool = False):
    query = select(LossReason).where(LossReason.business_id == user.business_id)
    if active_only:
        query = query.where(LossReason.active.is_(True))
    return db.scalars(query.order_by(LossReason.name)).all()


@router.post("/loss-reasons", response_model=LossReasonOut, status_code=201)
def create_loss_reason(
    payload: LossReasonCreate,
    db: Db,
    user=Depends(require("loss_reasons.manage")),
):
    item = LossReason(id=uuid.uuid4(), business_id=user.business_id, name=payload.name.strip())
    db.add(item)
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="loss_reason.created",
        entity_type="loss_reason",
        entity_id=str(item.id),
    )
    _commit_unique(db, "Ya existe un motivo de pérdida con ese nombre")
    return item


@router.put("/loss-reasons/{reason_id}", response_model=LossReasonOut)
def update_loss_reason(
    reason_id: uuid.UUID,
    payload: LossReasonUpdate,
    db: Db,
    user=Depends(require("loss_reasons.manage")),
):
    item = db.scalar(
        select(LossReason).where(
            LossReason.id == reason_id,
            LossReason.business_id == user.business_id,
        )
    )
    if not item:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Motivo de pérdida inexistente")
    previous_name = item.name
    item.name = payload.name.strip()
    item.active = payload.active
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="loss_reason.updated",
        entity_type="loss_reason",
        entity_id=str(item.id),
        details={"previous_name": previous_name, "active": item.active},
    )
    _commit_unique(db, "Ya existe un motivo de pérdida con ese nombre")
    return item


@router.get("/units", response_model=list[UnitOut])
def units(db: Db, user: CurrentUser):
    return db.scalars(
        select(MeasurementUnit)
        .where(MeasurementUnit.business_id == user.business_id)
        .order_by(MeasurementUnit.name)
    ).all()


@router.post("/units", response_model=UnitOut, status_code=201)
def create_unit(payload: UnitCreate, db: Db, user=Depends(require("units.manage"))):
    item = MeasurementUnit(business_id=user.business_id, **payload.model_dump())
    db.add(item)
    db.flush()
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="unit.created",
        entity_type="measurement_unit",
        entity_id=str(item.id),
    )
    _commit_unique(db, "Ya existe una unidad con ese nombre o abreviatura")
    return item


@router.put("/units/{unit_id}", response_model=UnitOut)
def update_unit(
    unit_id: uuid.UUID,
    payload: UnitUpdate,
    db: Db,
    user=Depends(require("units.manage")),
):
    item = db.scalar(
        select(MeasurementUnit).where(
            MeasurementUnit.id == unit_id,
            MeasurementUnit.business_id == user.business_id,
        )
    )
    if not item:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unidad inexistente")

    previous = {
        "name": item.name,
        "abbreviation": item.abbreviation,
        "unit_type": item.unit_type,
        "decimal_places": item.decimal_places,
        "active": item.active,
    }
    item.name = payload.name.strip()
    item.abbreviation = payload.abbreviation.strip()
    item.unit_type = payload.unit_type.strip()
    item.decimal_places = payload.decimal_places
    item.active = payload.active
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="unit.updated",
        entity_type="measurement_unit",
        entity_id=str(item.id),
        details={"before": previous, "active": item.active},
    )
    _commit_unique(db, "Ya existe una unidad con ese nombre o abreviatura")
    return item


@router.get("/products", response_model=list[ProductOut])
def products(db: Db, user: CurrentUser, include_inactive: bool = False):
    query = select(Product).where(Product.business_id == user.business_id)
    if not include_inactive:
        query = query.where(Product.active.is_(True))
    return db.scalars(query.order_by(Product.name)).all()


@router.post("/products", response_model=ProductOut, status_code=201)
def create_product(payload: ProductCreate, db: Db, user=Depends(require("products.create"))):
    unit = db.scalar(
        select(MeasurementUnit).where(
            MeasurementUnit.id == payload.base_unit_id,
            MeasurementUnit.business_id == user.business_id,
            MeasurementUnit.active.is_(True),
        )
    )
    if not unit:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unidad base inválida")
    if payload.category_id and not db.scalar(
        select(Category.id).where(
            Category.id == payload.category_id,
            Category.business_id == user.business_id,
            Category.active.is_(True),
        )
    ):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Categoría inválida")
    existing_code = db.scalar(
        select(Product).where(
            Product.business_id == user.business_id,
            Product.internal_code == payload.internal_code.strip(),
        )
    )
    if existing_code:
        detail = "Ya existe un producto con ese código"
        if not existing_code.active:
            detail += ". Podés recuperarlo desde «Ver quitados»"
        raise HTTPException(status.HTTP_409_CONFLICT, detail)
    normalized_names = [presentation.name.strip().casefold() for presentation in payload.presentations]
    if len(normalized_names) != len(set(normalized_names)):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "No se puede repetir el nombre de una presentación",
        )
    transformation_names = [item.name.strip().casefold() for item in payload.transformations]
    if len(transformation_names) != len(set(transformation_names)):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "No se puede repetir el nombre de una transformación",
        )
    output_unit_ids = {item.output_unit_id for item in payload.transformations}
    if output_unit_ids:
        valid_unit_ids = set(
            db.scalars(
                select(MeasurementUnit.id).where(
                    MeasurementUnit.id.in_(output_unit_ids),
                    MeasurementUnit.business_id == user.business_id,
                    MeasurementUnit.active.is_(True),
                )
            ).all()
        )
        if valid_unit_ids != output_unit_ids:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "La unidad de resultado de una transformación es inválida",
            )

    product_data = payload.model_dump(exclude={"presentations", "transformations", "reuse_product_name"})
    frequency = "SHIFT" if payload.auto_add_to_shift and payload.control_frequency == "MANUAL" else payload.control_frequency
    product_data["control_frequency"] = frequency
    product_data["auto_add_to_shift"] = frequency == "SHIFT"
    product_data["internal_code"] = payload.internal_code.strip()
    product_data["name"] = payload.name.strip()
    item = Product(business_id=user.business_id, created_by_id=user.id, **product_data)
    db.add(item)
    _flush_unique(db, "Ya existe un producto con ese código")
    if payload.reuse_product_name:
        if not payload.allow_reusable:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Marcá que el producto puede reutilizarse")
        if payload.reuse_product_name.strip().casefold() == item.name.strip().casefold():
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "El producto reutilizado debe tener otro nombre")
        reuse_product = _get_or_create_output_product(
            db, user=user, source=item, name=payload.reuse_product_name, unit_id=item.base_unit_id
        )
        item.default_reuse_product_id = reuse_product.id
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="product.created",
        entity_type="product",
        entity_id=str(item.id),
    )
    for presentation_data in payload.presentations:
        consumption_product_ids = {rule.product_id for rule in presentation_data.consumption_rules}
        if item.id in consumption_product_ids:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "Una forma de venta no puede consumir el mismo producto que vende",
            )
        if consumption_product_ids:
            valid_consumption_ids = set(
                db.scalars(
                    select(Product.id).where(
                        Product.id.in_(consumption_product_ids),
                        Product.business_id == user.business_id,
                        Product.active.is_(True),
                    )
                ).all()
            )
            if valid_consumption_ids != consumption_product_ids:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "Uno de los productos consumidos es inválido",
                )
        presentation = ProductPresentation(
            product_id=item.id,
            created_by_id=user.id,
            **presentation_data.model_dump(exclude={"consumption_rules"}),
            consumption_rules=[rule.model_dump(mode="json") for rule in presentation_data.consumption_rules] or None,
        )
        db.add(presentation)
        _flush_unique(db, "Ya existe una forma con ese nombre para este producto")
        audit(
            db,
            business_id=user.business_id,
            user_id=user.id,
            action="presentation.created",
            entity_type="product_presentation",
            entity_id=str(presentation.id),
        )
    for transformation_data in payload.transformations:
        output_product = _get_or_create_output_product(
            db,
            user=user,
            source=item,
            name=transformation_data.output_name,
            unit_id=transformation_data.output_unit_id,
        )
        transformation = ProductTransformation(
            business_id=user.business_id,
            source_product_id=item.id,
            created_by_id=user.id,
            output_product_id=output_product.id,
            **transformation_data.model_dump(exclude={"output_sales_forms"}),
        )
        db.add(transformation)
        _flush_unique(db, "Ya existe una transformación con ese nombre")
        audit(
            db,
            business_id=user.business_id,
            user_id=user.id,
            action="transformation.created",
            entity_type="product_transformation",
            entity_id=str(transformation.id),
        )
        _configure_output_sales_forms(
            db,
            user=user,
            output=output_product,
            forms=transformation_data.output_sales_forms,
        )
    _commit_unique(db, "Ya existe un producto con ese código")
    return item


@router.put("/products/{product_id}", response_model=ProductOut)
def update_product(
    product_id: uuid.UUID,
    payload: ProductUpdate,
    db: Db,
    user=Depends(require("products.edit")),
):
    item = db.scalar(
        select(Product).where(
            Product.id == product_id,
            Product.business_id == user.business_id,
        )
    )
    if not item:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Producto inexistente")

    changes = payload.model_dump(exclude_unset=True)
    if "control_frequency" in changes:
        changes["auto_add_to_shift"] = changes["control_frequency"] == "SHIFT"
    elif "auto_add_to_shift" in changes:
        changes["control_frequency"] = "SHIFT" if changes["auto_add_to_shift"] else "MANUAL"
    if "category_id" in changes and changes["category_id"] is not None:
        category_exists = db.scalar(
            select(Category.id).where(
                Category.id == changes["category_id"],
                Category.business_id == user.business_id,
            )
        )
        if not category_exists:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Categoría inválida")

    if "internal_code" in changes and changes["internal_code"] is not None:
        changes["internal_code"] = changes["internal_code"].strip()
    if "name" in changes and changes["name"] is not None:
        changes["name"] = changes["name"].strip()
    if "description" in changes and changes["description"] is not None:
        changes["description"] = changes["description"].strip() or None

    previous = {
        "internal_code": item.internal_code,
        "name": item.name,
        "category_id": str(item.category_id) if item.category_id else None,
        "minimum_stock": str(item.minimum_stock) if item.minimum_stock is not None else None,
        "active": item.active,
    }
    for field, value in changes.items():
        setattr(item, field, value)

    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="product.updated",
        entity_type="product",
        entity_id=str(item.id),
        details={"before": previous, "changed_fields": sorted(changes)},
    )
    _commit_unique(db, "Ya existe un producto con ese código")
    return item


@router.delete("/products/{product_id}", response_model=ProductOut)
def remove_product(
    product_id: uuid.UUID,
    db: Db,
    user=Depends(require("products.edit")),
):
    item = db.scalar(
        select(Product).where(
            Product.id == product_id,
            Product.business_id == user.business_id,
        )
    )
    if not item:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Producto inexistente")

    item.active = False
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="product.deactivated",
        entity_type="product",
        entity_id=str(item.id),
        details={"name": item.name},
    )
    db.commit()
    db.refresh(item)
    return item


@router.get("/presentations", response_model=list[PresentationOut])
def presentations(db: Db, user: CurrentUser, product_id: uuid.UUID | None = None):
    query = select(ProductPresentation).join(Product).where(Product.business_id == user.business_id)
    if product_id:
        query = query.where(ProductPresentation.product_id == product_id)
    return db.scalars(query.order_by(ProductPresentation.name)).all()


@router.post("/presentations", response_model=PresentationOut, status_code=201)
def create_presentation(
    payload: PresentationCreate, db: Db, user=Depends(require("presentations.manage"))
):
    source_product = db.scalar(
        select(Product).where(
            Product.id == payload.product_id, Product.business_id == user.business_id
        )
    )
    if not source_product:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Producto inválido")
    item = ProductPresentation(
        created_by_id=user.id,
        **payload.model_dump(exclude={"consumption_rules"}),
        consumption_rules=[rule.model_dump(mode="json") for rule in payload.consumption_rules] or None,
    )
    db.add(item)
    db.flush()
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="presentation.created",
        entity_type="product_presentation",
        entity_id=str(item.id),
    )
    _commit_unique(db, "Ya existe una presentación con ese nombre para el producto")
    return item


@router.put("/presentations/{presentation_id}", response_model=PresentationOut)
def update_presentation(
    presentation_id: uuid.UUID,
    payload: PresentationUpdate,
    db: Db,
    user=Depends(require("presentations.manage")),
):
    item = db.scalar(
        select(ProductPresentation)
        .join(Product)
        .where(ProductPresentation.id == presentation_id, Product.business_id == user.business_id)
    )
    if not item:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Forma de venta inexistente")
    valid_products = set(
        db.scalars(
            select(Product.id).where(
                Product.id.in_([rule.product_id for rule in payload.consumption_rules]),
                Product.business_id == user.business_id,
                Product.active.is_(True),
            )
        ).all()
    )
    if len(valid_products) != len({rule.product_id for rule in payload.consumption_rules}):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Uno de los productos consumidos es inválido")
    if any(rule.product_id == item.product_id for rule in payload.consumption_rules):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Una forma de venta no puede consumir el mismo producto que vende",
        )
    item.consumption_rules = [rule.model_dump(mode="json") for rule in payload.consumption_rules] or None
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="presentation.consumption_rules_updated",
        entity_type="product_presentation",
        entity_id=str(item.id),
    )
    db.commit()
    db.refresh(item)
    return item


@router.get("/product-transformations", response_model=list[TransformationOut])
def product_transformations(db: Db, user: CurrentUser, product_id: uuid.UUID | None = None):
    query = select(ProductTransformation).where(
        ProductTransformation.business_id == user.business_id
    )
    if product_id:
        query = query.where(ProductTransformation.source_product_id == product_id)
    return db.scalars(query.order_by(ProductTransformation.name)).all()


@router.post("/product-transformations", response_model=TransformationOut, status_code=201)
def create_product_transformation(
    payload: TransformationCreate, db: Db, user=Depends(require("products.edit"))
):
    source_product = db.scalar(
        select(Product).where(
            Product.id == payload.product_id,
            Product.business_id == user.business_id,
        )
    )
    if not source_product:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Producto inválido")
    if not db.scalar(
        select(MeasurementUnit).where(
            MeasurementUnit.id == payload.output_unit_id,
            MeasurementUnit.business_id == user.business_id,
            MeasurementUnit.active.is_(True),
        )
    ):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unidad de resultado inválida")
    data = payload.model_dump(exclude={"product_id", "output_sales_forms"})
    output_product = _get_or_create_output_product(
        db,
        user=user,
        source=source_product,
        name=payload.output_name,
        unit_id=payload.output_unit_id,
    )
    item = ProductTransformation(
        business_id=user.business_id,
        source_product_id=payload.product_id,
        created_by_id=user.id,
        output_product_id=output_product.id,
        **data,
    )
    db.add(item)
    db.flush()
    _configure_output_sales_forms(
        db,
        user=user,
        output=output_product,
        forms=payload.output_sales_forms,
    )
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="transformation.created",
        entity_type="product_transformation",
        entity_id=str(item.id),
    )
    _commit_unique(db, "Ya existe una transformación con ese nombre para el producto")
    return item
