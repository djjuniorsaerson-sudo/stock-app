import re
import unicodedata
import uuid
from datetime import UTC, datetime
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models import (
    MovementType,
    MeasurementUnit,
    Product,
    Recipe,
    RecipeIngredient,
    RecipeProduction,
    StockMovement,
    User,
)
from app.schemas import RecipeCreate, RecipeProduceCreate, RecipeUpdate
from app.services.audit import audit
from app.services.inventory import _locked_balance, _product


def _recipe_query(user: User):
    return (
        select(Recipe)
        .options(
            selectinload(Recipe.output_product).selectinload(Product.base_unit),
            selectinload(Recipe.ingredients)
            .selectinload(RecipeIngredient.product)
            .selectinload(Product.base_unit),
        )
        .where(Recipe.business_id == user.business_id)
    )


def get_recipe(db: Session, *, user: User, recipe_id: uuid.UUID) -> Recipe:
    recipe = db.scalar(_recipe_query(user).where(Recipe.id == recipe_id))
    if not recipe:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Receta inexistente")
    return recipe


def list_recipes(db: Session, *, user: User, include_inactive: bool = False) -> list[Recipe]:
    query = _recipe_query(user)
    if not include_inactive:
        query = query.where(Recipe.active.is_(True))
    return list(db.scalars(query.order_by(Recipe.name)).all())


def _validated_products(
    db: Session,
    user: User,
    output_product_id: uuid.UUID,
    payload: RecipeCreate | RecipeUpdate,
):
    output = _product(db, user.business_id, output_product_id)
    if output.id in {item.product_id for item in payload.ingredients}:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "El producto terminado no puede ser también un ingrediente",
        )
    ingredients = {
        item.product_id: _product(db, user.business_id, item.product_id)
        for item in payload.ingredients
    }
    return output, ingredients


def _product_code(db: Session, user: User, name: str) -> str:
    normalized = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    stem = re.sub(r"[^A-Z0-9]+", "-", normalized.upper()).strip("-") or "PRODUCTO"
    base = f"REC-{stem}"[:50]
    code = base
    suffix = 2
    while db.scalar(
        select(Product.id).where(
            Product.business_id == user.business_id,
            Product.internal_code == code,
        )
    ):
        ending = f"-{suffix}"
        code = f"{base[:50 - len(ending)]}{ending}"
        suffix += 1
    return code


def _create_output_product(db: Session, user: User, payload: RecipeCreate) -> Product:
    data = payload.new_output_product
    if not data:
        return _product(db, user.business_id, payload.output_product_id)
    unit = db.scalar(
        select(MeasurementUnit).where(
            MeasurementUnit.id == data.base_unit_id,
            MeasurementUnit.business_id == user.business_id,
            MeasurementUnit.active.is_(True),
        )
    )
    if not unit:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unidad de producto inválida")
    existing = db.scalar(
        select(Product).where(
            Product.business_id == user.business_id,
            Product.active.is_(True),
            Product.name.ilike(data.name.strip()),
        )
    )
    if existing:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Ya existe un producto con ese nombre. Elegilo de la lista.",
        )
    product = Product(
        business_id=user.business_id,
        internal_code=_product_code(db, user, data.name),
        name=data.name.strip(),
        description=f"Producto terminado creado desde el recetario: {payload.name.strip()}.",
        base_unit_id=unit.id,
        allow_return_to_stock=True,
        allow_reusable=True,
        allow_loss=True,
        production_only=True,
        created_by_id=user.id,
    )
    db.add(product)
    db.flush()
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="product.created",
        entity_type="product",
        entity_id=str(product.id),
        details={"created_from_recipe": payload.name.strip()},
    )
    return product


def create_recipe(db: Session, *, user: User, payload: RecipeCreate) -> Recipe:
    output = _create_output_product(db, user, payload)
    _validated_products(db, user, output.id, payload)
    recipe = Recipe(
        business_id=user.business_id,
        name=payload.name.strip(),
        group_name=payload.group_name.strip() if payload.group_name else None,
        output_product_id=output.id,
        output_quantity=payload.output_quantity,
        notes=payload.notes.strip() if payload.notes else None,
        created_by_id=user.id,
    )
    recipe.ingredients = [
        RecipeIngredient(product_id=item.product_id, quantity=item.quantity)
        for item in payload.ingredients
    ]
    db.add(recipe)
    try:
        db.flush()
        audit(
            db,
            business_id=user.business_id,
            user_id=user.id,
            action="recipe.created",
            entity_type="recipe",
            entity_id=str(recipe.id),
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya existe una receta con ese nombre")
    return get_recipe(db, user=user, recipe_id=recipe.id)


def update_recipe(
    db: Session, *, user: User, recipe_id: uuid.UUID, payload: RecipeUpdate
) -> Recipe:
    recipe = get_recipe(db, user=user, recipe_id=recipe_id)
    _validated_products(db, user, payload.output_product_id, payload)
    recipe.name = payload.name.strip()
    recipe.group_name = payload.group_name.strip() if payload.group_name else None
    recipe.output_product_id = payload.output_product_id
    recipe.output_quantity = payload.output_quantity
    recipe.notes = payload.notes.strip() if payload.notes else None
    recipe.active = payload.active
    # Vaciar primero evita que SQLite/PostgreSQL choque con la restricción
    # única al reemplazar ingredientes por otros nuevos en la misma receta.
    recipe.ingredients.clear()
    db.flush()
    recipe.ingredients = [
        RecipeIngredient(product_id=item.product_id, quantity=item.quantity)
        for item in payload.ingredients
    ]
    try:
        audit(
            db,
            business_id=user.business_id,
            user_id=user.id,
            action="recipe.updated",
            entity_type="recipe",
            entity_id=str(recipe.id),
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya existe una receta con ese nombre")
    return get_recipe(db, user=user, recipe_id=recipe.id)


def delete_recipe(db: Session, *, user: User, recipe_id: uuid.UUID) -> None:
    recipe = get_recipe(db, user=user, recipe_id=recipe_id)
    recipe.active = False
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="recipe.archived",
        entity_type="recipe",
        entity_id=str(recipe.id),
    )
    db.commit()


def produce_recipe(
    db: Session,
    *,
    user: User,
    recipe_id: uuid.UUID,
    payload: RecipeProduceCreate,
    location_id: uuid.UUID | None = None,
) -> RecipeProduction:
    existing = db.scalar(
        select(RecipeProduction).where(
            RecipeProduction.business_id == user.business_id,
            RecipeProduction.idempotency_key == payload.idempotency_key,
        )
    )
    if existing:
        return existing

    recipe = get_recipe(db, user=user, recipe_id=recipe_id)
    if not recipe.active:
        raise HTTPException(status.HTTP_409_CONFLICT, "La receta está inactiva")
    if payload.quantity_to_produce is not None:
        output_quantity = Decimal(payload.quantity_to_produce)
        batches = output_quantity / Decimal(recipe.output_quantity)
    else:
        batches = Decimal(payload.batches)
        output_quantity = Decimal(recipe.output_quantity) * batches
    products = {recipe.output_product.id: recipe.output_product}
    products.update({item.product.id: item.product for item in recipe.ingredients})
    balances = {
        product_id: _locked_balance(db, products[product_id], location_id)
        for product_id in sorted(products, key=str)
    }
    estimated_requirements = {
        item.product_id: Decimal(item.quantity) * batches for item in recipe.ingredients
    }
    ingredient_ids = set(estimated_requirements)
    supplied_requirements = {
        item.product_id: Decimal(item.quantity) for item in payload.ingredient_quantities
    }
    unknown_ingredients = set(supplied_requirements) - ingredient_ids
    if unknown_ingredients:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "La cantidad real contiene un producto que no pertenece a la receta",
        )
    requirements = {
        product_id: supplied_requirements.get(product_id, estimated)
        for product_id, estimated in estimated_requirements.items()
    }
    shortages = [
        f"{products[product_id].name}: hay {balances[product_id].quantity} y necesitás {required}"
        for product_id, required in requirements.items()
        if Decimal(balances[product_id].quantity) < required
    ]
    if shortages:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Stock insuficiente. " + "; ".join(shortages),
        )

    occurred_at = datetime.now(UTC)
    production = RecipeProduction(
        business_id=user.business_id,
        location_id=location_id,
        recipe_id=recipe.id,
        recipe_name=recipe.name,
        output_product_id=recipe.output_product_id,
        batches=batches,
        output_quantity=output_quantity,
        user_id=user.id,
        occurred_at=occurred_at,
        observation=payload.observation,
        idempotency_key=payload.idempotency_key,
    )
    db.add(production)
    db.flush()

    for item in recipe.ingredients:
        required = requirements[item.product_id]
        balance = balances[item.product_id]
        before = Decimal(balance.quantity)
        after = before - required
        db.add(
            StockMovement(
                business_id=user.business_id,
                location_id=location_id,
                product_id=item.product_id,
                movement_type=MovementType.RECIPE_CONSUMPTION,
                original_quantity=required,
                presentation_name=item.product.base_unit.name,
                factor_used=Decimal("1"),
                base_quantity=-required,
                stock_before=before,
                stock_after=after,
                user_id=user.id,
                occurred_at=occurred_at,
                reason=f"Receta: {recipe.name}",
                observation=payload.observation,
                reference=f"Producción {production.id}",
                idempotency_key=str(
                    uuid.uuid5(uuid.NAMESPACE_URL, f"stockapp:{payload.idempotency_key}:ingredient:{item.id}")
                ),
            )
        )
        balance.quantity = after

    output_balance = balances[recipe.output_product_id]
    output_before = Decimal(output_balance.quantity)
    output_after = output_before + production.output_quantity
    db.add(
        StockMovement(
            business_id=user.business_id,
            location_id=location_id,
            product_id=recipe.output_product_id,
            movement_type=MovementType.RECIPE_PRODUCTION,
            original_quantity=production.output_quantity,
            presentation_name=recipe.output_product.base_unit.name,
            factor_used=Decimal("1"),
            base_quantity=production.output_quantity,
            stock_before=output_before,
            stock_after=output_after,
            user_id=user.id,
            occurred_at=occurred_at,
            reason=f"Producción de receta: {recipe.name}",
            observation=payload.observation,
            reference=f"Producción {production.id}",
            idempotency_key=str(
                uuid.uuid5(uuid.NAMESPACE_URL, f"stockapp:{payload.idempotency_key}:output")
            ),
        )
    )
    output_balance.quantity = output_after
    audit(
        db,
        business_id=user.business_id,
        user_id=user.id,
        action="recipe.produced",
        entity_type="recipe_production",
        entity_id=str(production.id),
        details={"recipe_id": str(recipe.id), "batches": str(batches)},
    )
    db.commit()
    db.refresh(production)
    return production
