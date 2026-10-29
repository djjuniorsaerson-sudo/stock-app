from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"
    app_name: str = "StockApp"
    app_secret_key: str = Field(default="development-only-change-me-please-32chars")
    database_url: str = "sqlite:///./stockapp.db"
    owner_email: str = "propietario@example.com"
    owner_name: str = "Propietario"
    owner_password: str = "CambiarAhora123!"
    business_name: str = "Mi comercio"
    session_ttl_hours: int = 12
    session_cookie_secure: bool = False
    session_cookie_name: str = "stockapp_session"
    csrf_cookie_name: str = "stockapp_csrf"
    login_max_attempts: int = 5
    login_lock_minutes: int = 15
    timezone: str = "America/Buenos_Aires"
    movement_photos_dir: str = "./data/movement-photos"
    movement_photo_max_bytes: int = 8 * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
