from collections.abc import Sequence
from typing import TypedDict


class ValidationErrorItem(TypedDict):
    """Элемент стандартного ответа FastAPI 422 Unprocessable Entity."""

    loc: list[str | int]
    msg: str
    type: str


def validation_error_item(
    loc: Sequence[str | int],
    msg: str,
    error_type: str = "value_error",
) -> ValidationErrorItem:
    """Формирует элемент ошибки валидации в стандартном формате FastAPI 422."""
    return {"loc": list(loc), "msg": msg, "type": error_type}
