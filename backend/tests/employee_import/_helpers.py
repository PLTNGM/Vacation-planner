from collections.abc import Sequence
from io import BytesIO
from typing import Any
from zipfile import ZIP_DEFLATED, ZipFile

import openpyxl

CANONICAL_HEADERS: Sequence[str] = (
    "Табельный номер",
    "Фамилия",
    "Имя",
    "Отчество",
    "Рабочий e-mail",
    "Подразделение",
    "Должность",
    "Годовая норма отпуска, дней",
)


def build_xlsx_bytes(
    rows: Sequence[Sequence[Any]],
    *,
    sheet_name: str = "Сотрудники",
    extra_sheets: dict[str, Sequence[Sequence[Any]]] | None = None,
) -> bytes:
    """Формирует бинарный .xlsx-файл из переданных строк (первая строка — заголовок)."""
    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = sheet_name
    for row in rows:
        ws.append(list(row))
    if extra_sheets:
        for name, sheet_rows in extra_sheets.items():
            extra_ws = wb.create_sheet(title=name)
            for row in sheet_rows:
                extra_ws.append(list(row))
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_csv_bytes(
    rows: Sequence[Sequence[str]],
    *,
    delimiter: str = ";",
    encoding: str = "utf-8",
    newline: str = "\r\n",
) -> bytes:
    """Формирует бинарный .csv-файл в указанной кодировке и с нужным разделителем."""
    import csv
    from io import StringIO

    buf = StringIO(newline="")
    writer = csv.writer(buf, delimiter=delimiter, lineterminator=newline)
    for row in rows:
        writer.writerow(row)
    return buf.getvalue().encode(encoding)


def build_zip_bomb_xlsx(
    *,
    entries: int = 1,
    uncompressed_bytes_per_entry: int = 1_000_000,
) -> bytes:
    """Формирует ZIP-архив с расширением .xlsx для проверки защиты от zip-bomb."""
    buf = BytesIO()
    payload = b"0" * uncompressed_bytes_per_entry
    with ZipFile(buf, mode="w", compression=ZIP_DEFLATED, compresslevel=9) as zf:
        for idx in range(entries):
            zf.writestr(f"xl/entry_{idx}.xml", payload)
    return buf.getvalue()
