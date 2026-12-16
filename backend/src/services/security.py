import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

from src.config import settings
from src.models.account import SystemRole

PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_LENGTH = 128
JWT_ALGORITHM = "HS256"

_password_hasher = PasswordHash((Argon2Hasher(),))


def hash_password(password: str) -> str:
    """Хэширует пароль алгоритмом Argon2id."""
    return _password_hasher.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Проверяет соответствие открытого пароля сохранённому Argon2id-хэшу."""
    return _password_hasher.verify(plain_password, password_hash)


def validate_password_policy(password: str) -> str:
    """Проверяет политику пароля (8..128 символов, не только пробелы) без обрезки пробелов."""
    if len(password) < PASSWORD_MIN_LENGTH or len(password) > PASSWORD_MAX_LENGTH:
        raise ValueError(f"Пароль должен содержать от {PASSWORD_MIN_LENGTH} до {PASSWORD_MAX_LENGTH} символов")
    if password.strip() == "":
        raise ValueError("Пароль не может состоять только из пробельных символов")
    return password


def hash_token(raw_token: str) -> str:
    """Вычисляет SHA-256 hex-хэш opaque-токена."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_refresh_token() -> str:
    """Генерирует криптостойкий opaque refresh-токен."""
    return secrets.token_urlsafe(48)


def generate_invite_token() -> str:
    """Генерирует криптостойкий одноразовый invite-токен."""
    return secrets.token_urlsafe(32)


def create_access_token(
    account_id: int,
    system_role: SystemRole,
    *,
    expires_delta: timedelta | None = None,
) -> tuple[str, int]:
    """Выпускает JWT access_token (HS256) и возвращает пару (token, expires_in_seconds)."""
    delta = expires_delta if expires_delta is not None else timedelta(minutes=settings.access_token_expire_minutes)
    now = datetime.now(UTC)
    exp = now + delta
    payload: dict[str, Any] = {
        "sub": str(account_id),
        "role": system_role.value,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "jti": str(uuid.uuid4()),
    }
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm=JWT_ALGORITHM)
    return token, max(1, int(delta.total_seconds()))


def decode_access_token(token: str) -> int | None:
    """Проверяет подпись, срок и claims access_token; возвращает account_id или None."""
    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[JWT_ALGORITHM],
            options={"require": ["sub", "role", "type", "exp", "iat", "jti"]},
        )
    except jwt.PyJWTError:
        return None

    if payload.get("type") != "access":
        return None
    role = payload.get("role")
    if not isinstance(role, str):
        return None
    try:
        SystemRole(role)
    except ValueError:
        return None
    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub.isdigit():
        return None
    account_id = int(sub)
    return account_id if account_id >= 1 else None
