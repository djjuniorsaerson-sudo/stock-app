import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile, status

from app.core.config import settings

IMAGE_FORMATS = {
    "jpeg": (".jpg", "image/jpeg"),
    "png": (".png", "image/png"),
    "webp": (".webp", "image/webp"),
}


def _detect_image(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


async def store_movement_photo(file: UploadFile) -> tuple[str, str, str | None]:
    data = await file.read(settings.movement_photo_max_bytes + 1)
    if not data:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "La foto está vacía")
    if len(data) > settings.movement_photo_max_bytes:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "La foto supera el límite de 8 MB")

    image_format = _detect_image(data)
    if image_format is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Formato no válido. Usá una imagen JPG, PNG o WebP",
        )

    extension, content_type = IMAGE_FORMATS[image_format]
    storage_key = f"{uuid.uuid4().hex}{extension}"
    root = Path(settings.movement_photos_dir)
    root.mkdir(parents=True, exist_ok=True)
    (root / storage_key).write_bytes(data)
    original_name = Path(file.filename).name[:255] if file.filename else None
    return storage_key, content_type, original_name


def photo_path(storage_key: str) -> Path:
    root = Path(settings.movement_photos_dir).resolve()
    target = (root / storage_key).resolve()
    if not target.is_relative_to(root):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Foto no encontrada")
    return target


def remove_photo(storage_key: str) -> None:
    path = photo_path(storage_key)
    path.unlink(missing_ok=True)
