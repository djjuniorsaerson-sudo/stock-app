import uuid

from fastapi import APIRouter, Depends, status

from app.api.deps import Db, require
from app.schemas import (
    RecipeCreate,
    RecipeOut,
    RecipeProduceCreate,
    RecipeProductionOut,
    RecipeUpdate,
)
from app.services.recipes import create_recipe, delete_recipe, list_recipes, produce_recipe, update_recipe


router = APIRouter(prefix="/recipes", tags=["Recetario"])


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
    user=Depends(require("shifts.create")),
):
    return produce_recipe(db, user=user, recipe_id=recipe_id, payload=payload)
