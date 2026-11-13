from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api import admin, auth, catalogs, inventory, recipes, shifts
from app.api.deps import Db
from app.core.config import settings

app = FastAPI(
    title="StockApp API",
    version="1.0.0",
    description="API REST auditable para inventario gastronómico",
)

if settings.app_env == "development":
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

app.include_router(auth.router, prefix="/api")
app.include_router(admin.router, prefix="/api")
app.include_router(catalogs.router, prefix="/api")
app.include_router(inventory.router, prefix="/api")
app.include_router(shifts.router, prefix="/api")
app.include_router(recipes.router, prefix="/api")


@app.get("/api/health/live", tags=["Salud"])
def live():
    return {"status": "ok"}


@app.get("/api/health/ready", tags=["Salud"])
def ready(db: Db):
    db.execute(text("SELECT 1"))
    return {"status": "ready"}
