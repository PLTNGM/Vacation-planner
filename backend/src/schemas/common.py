from typing import Literal

EntityStatusFilter = Literal["active", "archived", "all"]


def normalize_optional_text(value: object) -> object:
    """Обрезает пробелы в строке и преобразует пустую строку в None."""
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value
