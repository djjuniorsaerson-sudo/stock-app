import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentLocation, Db, require
from app.schemas import (
    RecipeCreate,
    RecipeGroupCreate,
    RecipeGroupOut,
    RecipeOut,
    RecipeProduceCreate,
    RecipeProductionOut,
    RecipeUpdate,
)
from app.models import RecipeGroup
from app.services.recipes import create_recipe, delete_recipe, list_recipes, produce_recipe, update_recipe


router = APIRouter(prefix="/recipes", tags=["Recetario"])


@router.get("/groups", response_model=list[RecipeGroupOut])
def recipe_groups(db: Db, user=Depends(require("stock.view"))):
    return list(db.scalars(select(RecipeGroup).where(RecipeGroup.business_id == user.business_id, RecipeGroup.active.is_(True)).order_by(RecipeGroup.name)).all())


@router.post("/groups", response_model=RecipeGroupOut, status_code=201)
def new_recipe_group(payload: RecipeGroupCreate, db: Db, user=Depends(require("products.edit"))):
    group = RecipeGroup(business_id=user.business_id, name=payload.name.strip(), created_by_id=user.id)
    db.add(group)
    try:
        db.commit()
        db.refresh(group)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Ya existe un grupo con ese nombre")
    return group


@router.get("", response_model=list[RecipeOut])
def recipes(db: Db, user=Depends(require("stock.view")), include_inactive: bool = False):
    return list_recipes(db, user=user, include_inactive=include_inactive)


@router.post("", response_model=RecipeOut, status_code=201)
def new_recipe(payload: RecipeCreate, db: Db, user=Depends(require("products.edit"))):
    return create_recipe(db, user=user, payload=payload)


@router.put("/{recipe_id}", response_model=RecipeOut)
def edit_recipe(
    recipe_id: uuid.UUID,
    payload: RecipeUpdate,
    db: Db,
    user=Depends(require("products.edit")),
):
    return update_recipe(db, user=user, recipe_id=recipe_id, payload=payload)


@router.delete("/{recipe_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_recipe(
    recipe_id: uuid.UUID,
    db: Db,
    user=Depends(require("products.edit")),
):
    delete_recipe(db, user=user, recipe_id=recipe_id)


@router.post("/{recipe_id}/produce", response_model=RecipeProductionOut, status_code=201)
def produce(
    recipe_id: uuid.UUID,
    payload: RecipeProduceCreate,
    db: Db,
    location: CurrentLocation,
    user=Depends(require("shifts.create")),
):
    return produce_recipe(db, user=user, recipe_id=recipe_id, payload=payload, location_id=location.id)
