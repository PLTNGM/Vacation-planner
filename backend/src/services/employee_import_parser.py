import csv
import math
import re
import zipfile
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from io import BytesIO, StringIO
from pathlib import Path
from typing import Literal, TypedDict
from xml.etree.ElementTree import ParseError

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.utils.exceptions import InvalidFileException
from pydantic import EmailStr, TypeAdapter, ValidationError

from src.services.vacation_schedule_xlsx import XLSX_MEDIA_TYPE

CSV_MEDIA_TYPE = "text/csv; charset=utf-8"
TEMPLATE_FILENAME = "employees-import-template.xlsx"
TEMPLATE_SHEET_NAME = "Сотрудники"

MAX_IMPORT_FILE_SIZE_BYTES = 5_242_880
MAX_IMPORT_DATA_ROWS = 10_000
MAX_XLSX_ENTRIES = 1000
MAX_XLSX_UNCOMPRESSED_BYTES = 52_428_800
MAX_XLSX_COMPRESSION_RATIO = 100.0
_TEMPLATE_TEXT_FORMAT_ROWS = 201
_MAX_DUPLICATE_ROWS_IN_MSG = 10

ProtocolRowStatus = Literal["created", "updated", "unchanged", "skipped", "error"]
CanonicalField = Literal[
    "tab_number",
    "last_name",
    "first_name",
    "middle_name",
    "email",
    "department",
    "position",
    "annual_vacation_days",
]

CANONICAL_HEADERS: tuple[str, ...] = (
    "Табельный номер",
    "Фамилия",
    "Имя",
    "Отчество",
    "Рабочий e-mail",
    "Подразделение",
    "Должность",
    "Годовая норма отпуска, дней",
)

PROTOCOL_HEADERS: tuple[str, ...] = (
    "Строка",
    "Статус",
    "Табельный номер",
    "Фамилия",
    "Имя",
    "Отчество",
    "Рабочий e-mail",
    "Сообщение",
)

_HEADER_TO_FIELD: dict[str, CanonicalField] = {
    "табельный номер": "tab_number",
    "фамилия": "last_name",
    "имя": "first_name",
    "отчество": "middle_name",
    "рабочий e-mail": "email",
    "e-mail": "email",
    "email": "email",
    "подразделение": "department",
    "должность": "position",
    "годовая норма отпуска, дней": "annual_vacation_days",
}

_REQUIRED_FIELDS: tuple[CanonicalField, ...] = ("last_name", "first_name", "email")
FIELD_LABELS: dict[CanonicalField, str] = {
    "tab_number": "Табельный номер",
    "last_name": "Фамилия",
    "first_name": "Имя",
    "middle_name": "Отчество",
    "email": "Рабочий e-mail",
    "department": "Подразделение",
    "position": "Должность",
    "annual_vacation_days": "Годовая норма отпуска, дней",
}

_MAX_LENGTHS: dict[CanonicalField, int] = {
    "tab_number": 50,
    "last_name": 100,
    "first_name": 100,
    "middle_name": 100,
    "email": 255,
    "department": 150,
    "position": 150,
}

_EXCEL_ERROR_VALUES: frozenset[str] = frozenset(
    {
        "#NULL!",
        "#DIV/0!",
        "#VALUE!",
        "#REF!",
        "#NAME?",
        "#NUM!",
        "#N/A",
        "#GETTING_DATA",
        "#SPILL!",
        "#CALC!",
    }
)
_FORMULA_INJECTION_PREFIXES: tuple[str, ...] = ("=", "+", "-", "@", "\t", "\r")
_ALLOWED_EXTENSIONS: frozenset[str] = frozenset({".xlsx", ".csv"})
_INT_STR_RE = re.compile(r"[+-]?\d+")
_EMAIL_ADAPTER: TypeAdapter[EmailStr] = TypeAdapter(EmailStr)

_HEADER_FONT = Font(bold=True)
_HEADER_FILL = PatternFill(fill_type="solid", start_color="D9E1F2", end_color="D9E1F2")
_HEADER_ALIGNMENT = Alignment(horizontal="left", vertical="center", wrap_text=True)
_TEMPLATE_COLUMN_WIDTHS: tuple[int, ...] = (18, 22, 18, 22, 28, 26, 26, 28)


class EmployeeImportFileError(ValueError):
    """Ошибка формата, структуры или лимитов входного файла импорта (HTTP 422)."""

    def __init__(self, detail: str) -> None:
        self.detail = detail
        super().__init__(detail)


class ParsedEmployeeRow(TypedDict):
    """Распарсенная строка входного файла, сохраняемая в employee_imports.parsed_rows."""

    row: int
    tab_number: str | None
    last_name: str | None
    first_name: str | None
    middle_name: str | None
    email: str | None
    department: str | None
    position: str | None
    annual_vacation_days: int | None
    parse_errors: list[str]


class ProtocolRow(TypedDict):
    """Итоговая строка протокола, сохраняемая в employee_imports.protocol_rows."""

    row: int
    status: ProtocolRowStatus
    tab_number: str | None
    last_name: str | None
    first_name: str | None
    middle_name: str | None
    email: str | None
    message: str


@dataclass(frozen=True, slots=True)
class ParsedEmployeeImportFile:
    """Результат разбора и предварительной валидации входного файла .xlsx/.csv."""

    file_name: str
    file_size: int
    ignored_columns: list[str]
    rows: list[ParsedEmployeeRow]


def format_partial_full_name(
    last_name: str | None,
    first_name: str | None,
    middle_name: str | None,
) -> str:
    """Собирает отображаемое ФИО из доступных непустых частей либо пустую строку."""
    return " ".join(part for part in (last_name, first_name, middle_name) if part)


def sanitize_import_filename(raw_name: str | None, fallback_ext: str) -> str:
    """Очищает имя загруженного файла от путей и ограничивает его длиной колонки 255 символов."""
    cleaned = (raw_name or "").replace("\\", "/").strip()
    basename = Path(cleaned).name.strip() if cleaned else ""
    if not basename:
        return f"employees-import{fallback_ext}"
    if len(basename) <= 255:
        return basename
    return basename[:255]


def _normalize_cell_text(raw: str) -> str:
    """Заменяет неразрывные пробелы и обрезает ведущие/хвостовые пробелы."""
    return raw.replace("\u00a0", " ").strip()


def _normalize_header_display(raw: object) -> str:
    """Очищает заголовок колонки для отображения в ignored_columns."""
    if raw is None:
        return ""
    return str(raw).replace("\ufeff", "").replace("\u00a0", " ").strip()


def _normalize_header_key(raw: object) -> str:
    """Нормализует имя заголовка по правилам спецификации для сопоставления с полями."""
    return " ".join(_normalize_header_display(raw).split()).lower()


def _is_excel_error(value: str) -> bool:
    """Проверяет, является ли строковое значение кодом ошибки Excel (#REF!, #N/A и т. д.)."""
    return value.strip().upper() in _EXCEL_ERROR_VALUES


def _is_empty_cell(value: object) -> bool:
    """Возвращает True, если ячейка пуста (None или строка из одних пробелов)."""
    if value is None:
        return True
    if isinstance(value, str):
        return _normalize_cell_text(value) == ""
    return False


def _validate_xlsx_zip_safety(raw_bytes: bytes) -> None:
    """Проверяет .xlsx ZIP-архив на повреждение и признаки zip-bomb до открытия openpyxl."""
    try:
        with zipfile.ZipFile(BytesIO(raw_bytes), mode="r") as archive:
            infos = archive.infolist()
            if len(infos) > MAX_XLSX_ENTRIES:
                raise EmployeeImportFileError(f"Архив .xlsx содержит слишком много записей ({len(infos)} > {MAX_XLSX_ENTRIES})")
            total_uncompressed = 0
            for info in infos:
                if info.file_size < 0:
                    raise EmployeeImportFileError("Повреждённый .xlsx-файл: некорректный размер записи в архиве")
                total_uncompressed += info.file_size
                if total_uncompressed > MAX_XLSX_UNCOMPRESSED_BYTES:
                    raise EmployeeImportFileError("Распакованный размер .xlsx-файла превышает допустимый лимит 50 МБ")
                if info.file_size > 0:
                    if info.compress_size <= 0:
                        raise EmployeeImportFileError("Подозрительный коэффициент сжатия внутри .xlsx-архива")
                    ratio = info.file_size / info.compress_size
                    if ratio > MAX_XLSX_COMPRESSION_RATIO:
                        raise EmployeeImportFileError(
                            f"Коэффициент сжатия файла в .xlsx превышает лимит {int(MAX_XLSX_COMPRESSION_RATIO)}"
                        )
    except EmployeeImportFileError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, OSError, ValueError) as exc:
        raise EmployeeImportFileError("Некорректный или повреждённый .xlsx-файл") from exc


def _decode_csv_bytes(raw_bytes: bytes) -> str:
    """Декодирует CSV из UTF-8 (включая BOM) с fallback на CP1251."""
    try:
        return raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            return raw_bytes.decode("cp1251")
        except UnicodeDecodeError as exc:
            raise EmployeeImportFileError("Не удалось определить кодировку CSV (поддерживаются UTF-8 и CP1251)") from exc


def _detect_csv_delimiter(text: str) -> str:
    """Определяет разделитель CSV (';' или ',') по первой непустой строке вне кавычек."""
    first_non_empty = ""
    for line in text.splitlines():
        if line.strip():
            first_non_empty = line
            break
    semicolons = 0
    commas = 0
    in_quotes = False
    for ch in first_non_empty:
        if ch == '"':
            in_quotes = not in_quotes
        elif not in_quotes:
            if ch == ";":
                semicolons += 1
            elif ch == ",":
                commas += 1
    if commas > semicolons:
        return ","
    return ";"


def _map_headers(header_row: Sequence[object]) -> tuple[dict[int, CanonicalField], list[str]]:
    """Сопоставляет заголовки первой строки каноническим полям и возвращает лишние колонки."""
    if not header_row or all(_normalize_header_key(cell) == "" for cell in header_row):
        raise EmployeeImportFileError("В первой строке файла отсутствуют заголовки колонок")

    field_by_col: dict[int, CanonicalField] = {}
    seen_fields: dict[CanonicalField, str] = {}
    ignored_columns: list[str] = []

    for col_idx, raw_header in enumerate(header_row):
        display_name = _normalize_header_display(raw_header)
        key = _normalize_header_key(raw_header)
        if not key:
            continue
        field = _HEADER_TO_FIELD.get(key)
        if field is None:
            ignored_columns.append(display_name)
            continue
        if field in seen_fields:
            raise EmployeeImportFileError(
                f"Несколько колонок соответствуют полю «{FIELD_LABELS[field]}»: {seen_fields[field]!r} и {display_name!r}"
            )
        seen_fields[field] = display_name
        field_by_col[col_idx] = field

    missing = [FIELD_LABELS[field] for field in _REQUIRED_FIELDS if field not in seen_fields]
    if missing:
        raise EmployeeImportFileError(f"Отсутствуют обязательные колонки: {', '.join(missing)}")

    return field_by_col, ignored_columns


def _parse_tab_number(value: object, errors: list[str]) -> str | None:
    """Разбирает и валидирует табельный номер (числа без .0, bool/дробные отклоняются)."""
    if value is None:
        return None
    if isinstance(value, bool):
        errors.append("Табельный номер не может быть логическим значением")
        return None
    if isinstance(value, int):
        result = str(value)
    elif isinstance(value, float):
        if math.isnan(value) or math.isinf(value) or not value.is_integer():
            errors.append(f"Табельный номер должен быть строкой или целым числом, получено {value!r}")
            return None
        result = str(int(value))
    elif isinstance(value, str):
        result = _normalize_cell_text(value)
        if not result:
            return None
        if _is_excel_error(result):
            errors.append(f"Ошибка Excel в колонке «Табельный номер»: {result}")
            return None
    else:
        errors.append(f"Некорректное значение в колонке «Табельный номер»: {value!r}")
        return None

    if len(result) > _MAX_LENGTHS["tab_number"]:
        errors.append(f"Табельный номер превышает {_MAX_LENGTHS['tab_number']} символов")
        return None
    return result


def _parse_text_field(
    value: object,
    field: CanonicalField,
    errors: list[str],
    *,
    required: bool,
) -> str | None:
    """Разбирает и валидирует строковое поле сотрудника с проверкой Excel-ошибок и длины."""
    label = FIELD_LABELS[field]
    if value is None:
        if required:
            errors.append(f"Не заполнено обязательное поле «{label}»")
        return None
    if isinstance(value, bool):
        errors.append(f"Некорректное логическое значение в колонке «{label}»")
        return None
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            errors.append(f"Некорректное числовое значение в колонке «{label}»")
            return None
        raw_text = str(int(value)) if value.is_integer() else str(value)
    elif isinstance(value, int):
        raw_text = str(value)
    elif isinstance(value, str):
        raw_text = _normalize_cell_text(value)
    else:
        errors.append(f"Некорректный тип значения в колонке «{label}»: {value!r}")
        return None

    if not raw_text:
        if required:
            errors.append(f"Не заполнено обязательное поле «{label}»")
        return None
    if _is_excel_error(raw_text):
        errors.append(f"Ошибка Excel в колонке «{label}»: {raw_text}")
        return None

    max_len = _MAX_LENGTHS[field]
    if len(raw_text) > max_len:
        errors.append(f"Поле «{label}» превышает {max_len} символов")
        return None
    return raw_text


def _parse_email(value: object, errors: list[str]) -> str | None:
    """Разбирает и валидирует обязательный рабочий e-mail в нижнем регистре."""
    if value is None:
        errors.append("Не заполнено обязательное поле «Рабочий e-mail»")
        return None
    if not isinstance(value, str):
        errors.append(f"Некорректный рабочий e-mail: {value!r}")
        return None

    normalized = _normalize_cell_text(value).lower()
    if not normalized:
        errors.append("Не заполнено обязательное поле «Рабочий e-mail»")
        return None
    if _is_excel_error(normalized):
        errors.append(f"Ошибка Excel в колонке «Рабочий e-mail»: {normalized}")
        return None
    if len(normalized) > _MAX_LENGTHS["email"]:
        errors.append(f"Поле «Рабочий e-mail» превышает {_MAX_LENGTHS['email']} символов")
        return None

    try:
        validated = str(_EMAIL_ADAPTER.validate_python(normalized)).lower()
    except ValidationError:
        errors.append(f"Некорректный рабочий e-mail: {normalized!r}")
        return None
    if len(validated) > _MAX_LENGTHS["email"]:
        errors.append(f"Поле «Рабочий e-mail» превышает {_MAX_LENGTHS['email']} символов")
        return None
    return validated


def _parse_annual_vacation_days(value: object, errors: list[str]) -> int | None:
    """Разбирает и валидирует годовую норму отпуска (строго целое 0..366)."""
    if value is None:
        return None
    if isinstance(value, bool):
        errors.append("Годовая норма отпуска не может быть логическим значением")
        return None
    if isinstance(value, int):
        parsed = value
    elif isinstance(value, float):
        if math.isnan(value) or math.isinf(value) or not value.is_integer():
            errors.append(f"Годовая норма отпуска должна быть целым числом, получено {value!r}")
            return None
        parsed = int(value)
    elif isinstance(value, str):
        text = _normalize_cell_text(value)
        if not text:
            return None
        if _is_excel_error(text):
            errors.append(f"Ошибка Excel в колонке «Годовая норма отпуска, дней»: {text}")
            return None
        if not _INT_STR_RE.fullmatch(text):
            errors.append(f"Годовая норма отпуска должна быть целым числом, получено {text!r}")
            return None
        parsed = int(text)
    else:
        errors.append(f"Некорректное значение в колонке «Годовая норма отпуска, дней»: {value!r}")
        return None

    if not 0 <= parsed <= 366:
        errors.append(f"Годовая норма отпуска должна быть в диапазоне 0..366, получено {parsed}")
        return None
    return parsed


def _parse_data_row(row_num: int, raw_row: Sequence[object], field_by_col: dict[int, CanonicalField]) -> ParsedEmployeeRow | None:
    """Преобразует сырую строку файла в ParsedEmployeeRow либо возвращает None для полностью пустой строки."""
    values_by_field: dict[CanonicalField, object] = {}
    has_non_empty = False
    for col_idx, field in field_by_col.items():
        cell_value = raw_row[col_idx] if col_idx < len(raw_row) else None
        values_by_field[field] = cell_value
        if not _is_empty_cell(cell_value):
            has_non_empty = True

    if not has_non_empty:
        return None

    errors: list[str] = []
    tab_number = _parse_tab_number(values_by_field.get("tab_number"), errors)
    last_name = _parse_text_field(values_by_field.get("last_name"), "last_name", errors, required=True)
    first_name = _parse_text_field(values_by_field.get("first_name"), "first_name", errors, required=True)
    middle_name = _parse_text_field(values_by_field.get("middle_name"), "middle_name", errors, required=False)
    email = _parse_email(values_by_field.get("email"), errors)
    department = _parse_text_field(values_by_field.get("department"), "department", errors, required=False)
    position = _parse_text_field(values_by_field.get("position"), "position", errors, required=False)
    annual_vacation_days = _parse_annual_vacation_days(values_by_field.get("annual_vacation_days"), errors)

    return ParsedEmployeeRow(
        row=row_num,
        tab_number=tab_number,
        last_name=last_name,
        first_name=first_name,
        middle_name=middle_name,
        email=email,
        department=department,
        position=position,
        annual_vacation_days=annual_vacation_days,
        parse_errors=errors,
    )


def _format_duplicate_row_numbers(row_numbers: Sequence[int]) -> str:
    """Форматирует список номеров строк с дублями с ограничением длины перечня."""
    if len(row_numbers) <= _MAX_DUPLICATE_ROWS_IN_MSG:
        return ", ".join(str(num) for num in row_numbers)
    head = ", ".join(str(num) for num in row_numbers[:_MAX_DUPLICATE_ROWS_IN_MSG])
    return f"{head} и ещё {len(row_numbers) - _MAX_DUPLICATE_ROWS_IN_MSG}"


def _mark_in_file_duplicates(rows: list[ParsedEmployeeRow]) -> None:
    """Помечает ошибкой все строки файла, участвующие в дублях tab_number или email (LOWER)."""
    tab_indices: dict[str, list[int]] = defaultdict(list)
    email_indices: dict[str, list[int]] = defaultdict(list)

    for idx, item in enumerate(rows):
        if item["tab_number"] is not None:
            tab_indices[item["tab_number"].lower()].append(idx)
        if item["email"] is not None:
            email_indices[item["email"].lower()].append(idx)

    for indices in tab_indices.values():
        if len(indices) > 1:
            row_nums = [rows[idx]["row"] for idx in indices]
            rows_label = _format_duplicate_row_numbers(row_nums)
            for idx in indices:
                tab_val = rows[idx]["tab_number"]
                rows[idx]["parse_errors"].append(f"Дублируется табельный номер {tab_val!r} внутри файла (строки: {rows_label})")

    for indices in email_indices.values():
        if len(indices) > 1:
            row_nums = [rows[idx]["row"] for idx in indices]
            rows_label = _format_duplicate_row_numbers(row_nums)
            for idx in indices:
                email_val = rows[idx]["email"]
                rows[idx]["parse_errors"].append(f"Дублируется рабочий e-mail {email_val!r} внутри файла (строки: {rows_label})")


def _read_xlsx_rows(raw_bytes: bytes) -> tuple[list[str], list[ParsedEmployeeRow]]:
    """Читает первый лист .xlsx в read_only/data_only режиме с проверкой zip-bomb и лимита строк."""
    _validate_xlsx_zip_safety(raw_bytes)
    try:
        wb = openpyxl.load_workbook(BytesIO(raw_bytes), read_only=True, data_only=True)
    except (InvalidFileException, zipfile.BadZipFile, KeyError, ValueError, EOFError, OSError, ParseError) as exc:
        raise EmployeeImportFileError("Некорректный или повреждённый .xlsx-файл") from exc

    try:
        if not wb.sheetnames:
            raise EmployeeImportFileError("Книга .xlsx не содержит ни одного листа")
        ws = wb[wb.sheetnames[0]]
        row_iter = ws.iter_rows(values_only=True)
        try:
            header_row = next(row_iter)
        except StopIteration as exc:
            raise EmployeeImportFileError("Файл импорта пуст") from exc

        field_by_col, ignored_columns = _map_headers(header_row)
        rows: list[ParsedEmployeeRow] = []
        for row_num, raw_row in enumerate(row_iter, start=2):
            parsed = _parse_data_row(row_num, raw_row, field_by_col)
            if parsed is None:
                continue
            if len(rows) >= MAX_IMPORT_DATA_ROWS:
                raise EmployeeImportFileError(f"Количество непустых строк данных превышает лимит {MAX_IMPORT_DATA_ROWS}")
            rows.append(parsed)
    except EmployeeImportFileError:
        raise
    except (zipfile.BadZipFile, KeyError, ValueError, EOFError, OSError, ParseError) as exc:
        raise EmployeeImportFileError("Не удалось прочитать содержимое .xlsx-файла") from exc
    finally:
        wb.close()

    return ignored_columns, rows


def _read_csv_rows(raw_bytes: bytes) -> tuple[list[str], list[ParsedEmployeeRow]]:
    """Читает .csv (UTF-8/UTF-8-SIG/CP1251, разделитель ';' или ',') с сохранением 1-based номеров строк."""
    text = _decode_csv_bytes(raw_bytes)
    delimiter = _detect_csv_delimiter(text)
    reader = csv.reader(StringIO(text, newline=""), delimiter=delimiter)

    try:
        header_row = next(reader)
    except StopIteration as exc:
        raise EmployeeImportFileError("Файл импорта пуст") from exc
    except csv.Error as exc:
        raise EmployeeImportFileError(f"Ошибка формата CSV: {exc}") from exc

    field_by_col, ignored_columns = _map_headers(header_row)
    rows: list[ParsedEmployeeRow] = []
    while True:
        row_num = reader.line_num + 1
        try:
            raw_row = next(reader)
        except StopIteration:
            break
        except csv.Error as exc:
            raise EmployeeImportFileError(f"Ошибка формата CSV в строке {row_num}: {exc}") from exc
        parsed = _parse_data_row(row_num, raw_row, field_by_col)
        if parsed is None:
            continue
        if len(rows) >= MAX_IMPORT_DATA_ROWS:
            raise EmployeeImportFileError(f"Количество непустых строк данных превышает лимит {MAX_IMPORT_DATA_ROWS}")
        rows.append(parsed)

    return ignored_columns, rows


def parse_employee_import_file(raw_filename: str | None, raw_bytes: bytes) -> ParsedEmployeeImportFile:
    """Разбирает загруженный .xlsx или .csv файл и проверяет формат, лимиты и дубли внутри файла."""
    ext = Path((raw_filename or "").strip()).suffix.lower()
    if ext not in _ALLOWED_EXTENSIONS:
        raise EmployeeImportFileError("Поддерживаются только файлы с расширением .xlsx или .csv")

    if not raw_bytes:
        raise EmployeeImportFileError("Загруженный файл пуст")

    file_name = sanitize_import_filename(raw_filename, ext)
    if ext == ".xlsx":
        ignored_columns, rows = _read_xlsx_rows(raw_bytes)
    else:
        ignored_columns, rows = _read_csv_rows(raw_bytes)

    if not rows:
        raise EmployeeImportFileError("В файле отсутствуют непустые строки с данными сотрудников")

    _mark_in_file_duplicates(rows)
    return ParsedEmployeeImportFile(
        file_name=file_name,
        file_size=len(raw_bytes),
        ignored_columns=ignored_columns,
        rows=rows,
    )


def build_employee_import_template_xlsx() -> bytes:
    """Генерирует серверный шаблон .xlsx с 8 каноническими колонками и форматом '@' для табельного номера."""
    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = TEMPLATE_SHEET_NAME
    ws.append(list(CANONICAL_HEADERS))
    ws.row_dimensions[1].height = 28

    for col_idx, width in enumerate(_TEMPLATE_COLUMN_WIDTHS, start=1):
        col_letter = get_column_letter(col_idx)
        ws.column_dimensions[col_letter].width = width
        header_cell = ws.cell(row=1, column=col_idx)
        header_cell.font = _HEADER_FONT
        header_cell.fill = _HEADER_FILL
        header_cell.alignment = _HEADER_ALIGNMENT

    ws.column_dimensions["A"].number_format = "@"
    for row_idx in range(1, _TEMPLATE_TEXT_FORMAT_ROWS + 1):
        ws.cell(row=row_idx, column=1).number_format = "@"

    ws.freeze_panes = "A2"
    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def escape_csv_formula(value: str) -> str:
    """Экранирует ведущим апострофом строковые значения, опасные для формульной инъекции в Excel."""
    if value and value[0] in _FORMULA_INJECTION_PREFIXES:
        return "'" + value
    return value


def render_protocol_csv(protocol_rows: Sequence[ProtocolRow]) -> bytes:
    """Формирует CSV-протокол импорта (UTF-8 BOM, разделитель ';', CRLF, защита от formula injection)."""
    buffer = StringIO(newline="")
    writer = csv.writer(buffer, delimiter=";", lineterminator="\r\n")
    writer.writerow(PROTOCOL_HEADERS)
    for item in sorted(protocol_rows, key=lambda r: r["row"]):
        writer.writerow(
            [
                item["row"],
                escape_csv_formula(item["status"]),
                escape_csv_formula(item["tab_number"] or ""),
                escape_csv_formula(item["last_name"] or ""),
                escape_csv_formula(item["first_name"] or ""),
                escape_csv_formula(item["middle_name"] or ""),
                escape_csv_formula(item["email"] or ""),
                escape_csv_formula(item["message"]),
            ]
        )
    return ("\ufeff" + buffer.getvalue()).encode("utf-8")


__all__ = [
    "CANONICAL_HEADERS",
    "CSV_MEDIA_TYPE",
    "FIELD_LABELS",
    "MAX_IMPORT_DATA_ROWS",
    "MAX_IMPORT_FILE_SIZE_BYTES",
    "MAX_XLSX_COMPRESSION_RATIO",
    "MAX_XLSX_ENTRIES",
    "MAX_XLSX_UNCOMPRESSED_BYTES",
    "PROTOCOL_HEADERS",
    "TEMPLATE_FILENAME",
    "TEMPLATE_SHEET_NAME",
    "XLSX_MEDIA_TYPE",
    "CanonicalField",
    "EmployeeImportFileError",
    "ParsedEmployeeImportFile",
    "ParsedEmployeeRow",
    "ProtocolRow",
    "ProtocolRowStatus",
    "build_employee_import_template_xlsx",
    "escape_csv_formula",
    "format_partial_full_name",
    "parse_employee_import_file",
    "render_protocol_csv",
    "sanitize_import_filename",
]
