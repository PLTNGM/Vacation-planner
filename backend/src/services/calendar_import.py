from dataclasses import dataclass
from datetime import UTC, date, datetime
from xml.etree.ElementTree import Element, ParseError

import defusedxml.ElementTree as DefusedET
from defusedxml import DefusedXmlException
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.calendar import CalendarDay, CalendarYear, DaySource, DayType, Holiday
from src.schemas.calendar import CalendarImportResponse


class CalendarXmlError(ValueError):
    """Ошибка разбора или структуры XML производственного календаря."""


@dataclass(frozen=True)
class ParsedCalendarDay:
    """Распарсенная запись дня-исключения из XML."""

    day_date: date
    day_type: DayType
    holiday_title: str | None
    transferred_from: date | None


@dataclass(frozen=True)
class ParsedCalendarXml:
    """Результат парсинга XML производственного календаря за год."""

    year: int
    xml_date: date | None
    lang: str | None
    country: str | None
    holiday_titles: list[str]
    days: list[ParsedCalendarDay]


def _parse_xml_date(raw_date: str | None) -> date | None:
    """Парсит атрибут date из корня XML (формат YYYY.MM.DD или YYYY-MM-DD)."""
    if raw_date is None or not raw_date.strip():
        return None
    normalized = raw_date.strip()
    for fmt in ("%Y.%m.%d", "%Y-%m-%d"):
        try:
            return datetime.strptime(normalized, fmt).date()
        except ValueError:
            continue
    raise CalendarXmlError(f"Некорректный формат атрибута date: {raw_date!r}")


def _parse_month_day(year: int, raw_value: str) -> date:
    """Парсит дату вида MM.DD в контексте указанного года."""
    parts = raw_value.strip().split(".")
    if len(parts) != 2:
        raise CalendarXmlError(f"Некорректный формат даты MM.DD: {raw_value!r}")
    try:
        month = int(parts[0])
        day = int(parts[1])
        return date(year, month, day)
    except ValueError as exc:
        raise CalendarXmlError(f"Несуществующая дата {raw_value!r} для {year} года") from exc


def _parse_holidays_section(root: Element) -> tuple[dict[str, str], list[str]]:
    """Извлекает справочник праздников из секции <holidays>."""
    holidays_by_id: dict[str, str] = {}
    unique_titles: dict[str, str] = {}

    holidays_el = root.find("holidays")
    if holidays_el is None:
        return holidays_by_id, []

    for item in holidays_el.findall("holiday"):
        local_id = (item.attrib.get("id") or "").strip()
        title = (item.attrib.get("title") or "").strip()
        if not local_id or not title:
            raise CalendarXmlError("Элемент <holiday> должен содержать непустые атрибуты id и title")
        holidays_by_id[local_id] = title
        unique_titles.setdefault(title.lower(), title)

    return holidays_by_id, list(unique_titles.values())


def _map_day_element(year: int, item: Element, holidays_by_id: dict[str, str]) -> ParsedCalendarDay:
    """Преобразует XML-элемент <day> в доменную запись исключения."""
    raw_d = item.attrib.get("d")
    if not raw_d:
        raise CalendarXmlError("Отсутствует обязательный атрибут d в <day>")
    day_date = _parse_month_day(year, raw_d)

    raw_t = item.attrib.get("t")
    raw_h = item.attrib.get("h")
    raw_f = item.attrib.get("f")

    transferred_from = _parse_month_day(year, raw_f) if raw_f else None
    if transferred_from == day_date:
        raise CalendarXmlError(f"Дата переноса f не может совпадать с d ({raw_d})")

    if raw_t == "1":
        if raw_h is not None:
            holiday_title = holidays_by_id.get(raw_h.strip())
            if holiday_title is None:
                raise CalendarXmlError(f"Ссылка на неизвестный праздник h={raw_h!r}")
            return ParsedCalendarDay(
                day_date=day_date,
                day_type=DayType.HOLIDAY,
                holiday_title=holiday_title,
                transferred_from=transferred_from,
            )
        return ParsedCalendarDay(
            day_date=day_date,
            day_type=DayType.DAY_OFF,
            holiday_title=None,
            transferred_from=transferred_from,
        )
    if raw_t == "2":
        if raw_h is not None:
            raise CalendarXmlError("Атрибут h допускается только при t='1'")
        return ParsedCalendarDay(
            day_date=day_date,
            day_type=DayType.SHORTENED,
            holiday_title=None,
            transferred_from=transferred_from,
        )
    if raw_t == "3":
        if raw_h is not None:
            raise CalendarXmlError("Атрибут h допускается только при t='1'")
        return ParsedCalendarDay(
            day_date=day_date,
            day_type=DayType.WORKING_DAY,
            holiday_title=None,
            transferred_from=transferred_from,
        )

    raise CalendarXmlError(f"Некорректный тип дня t={raw_t!r}")


def parse_calendar_xml(xml_bytes: bytes) -> ParsedCalendarXml:
    """Безопасно парсит XML формата xmlcalendar.ru через defusedxml."""
    try:
        root = DefusedET.fromstring(xml_bytes)
    except (DefusedXmlException, ParseError) as exc:
        raise CalendarXmlError(f"Ошибка разбора XML: {exc}") from exc

    if root.tag != "calendar":
        raise CalendarXmlError("Корневой элемент должен называться <calendar>")

    raw_year = root.attrib.get("year")
    if raw_year is None:
        raise CalendarXmlError("Отсутствует обязательный атрибут year в <calendar>")
    try:
        year = int(raw_year)
    except ValueError as exc:
        raise CalendarXmlError(f"Некорректный год: {raw_year!r}") from exc
    if not 1900 <= year <= 2100:
        raise CalendarXmlError("Год должен находиться в диапазоне 1900..2100")

    xml_date = _parse_xml_date(root.attrib.get("date"))
    lang = root.attrib.get("lang")
    raw_country = root.attrib.get("country")
    country = raw_country.strip().lower() if raw_country is not None else None

    holidays_by_id, holiday_titles = _parse_holidays_section(root)

    days: list[ParsedCalendarDay] = []
    days_el = root.find("days")
    if days_el is not None:
        for item in days_el.findall("day"):
            days.append(_map_day_element(year, item, holidays_by_id))

    return ParsedCalendarXml(
        year=year,
        xml_date=xml_date,
        lang=lang,
        country=country,
        holiday_titles=holiday_titles,
        days=days,
    )


async def _upsert_holidays(db: AsyncSession, titles: list[str]) -> dict[str, int]:
    """Сохраняет недостающие праздники и возвращает отображение lower(title) -> id."""
    if not titles:
        return {}

    lower_titles = [title.lower() for title in titles]
    existing = (await db.execute(select(Holiday).where(func.lower(Holiday.title).in_(lower_titles)))).scalars().all()
    holiday_ids: dict[str, int] = {item.title.lower(): item.id for item in existing}

    missing = [Holiday(title=title) for title in titles if title.lower() not in holiday_ids]
    if missing:
        db.add_all(missing)
        await db.flush()
        for item in missing:
            holiday_ids[item.title.lower()] = item.id

    return holiday_ids


async def import_calendar_xml(
    db: AsyncSession,
    xml_bytes: bytes,
    *,
    overwrite_manual: bool = False,
) -> CalendarImportResponse:
    """Импортирует производственный календарь за год в единой транзакции БД."""
    parsed = parse_calendar_xml(xml_bytes)

    year_stmt = (
        pg_insert(CalendarYear)
        .values(
            year=parsed.year,
            xml_date=parsed.xml_date,
            lang=parsed.lang,
            country=parsed.country,
            imported_at=func.now(),
        )
        .on_conflict_do_update(
            index_elements=[CalendarYear.year],
            set_={
                "xml_date": parsed.xml_date,
                "lang": parsed.lang,
                "country": parsed.country,
                "imported_at": func.now(),
            },
        )
        .returning(CalendarYear.imported_at)
    )
    imported_at = (await db.execute(year_stmt)).scalar_one()

    holiday_ids = await _upsert_holidays(db, parsed.holiday_titles)

    start_date = date(parsed.year, 1, 1)
    end_date = date(parsed.year, 12, 31)
    existing_days = (
        (await db.execute(select(CalendarDay).where(CalendarDay.day_date >= start_date, CalendarDay.day_date <= end_date)))
        .scalars()
        .all()
    )
    existing_by_date: dict[date, CalendarDay] = {day.day_date: day for day in existing_days}
    parsed_dates = {day.day_date for day in parsed.days}

    dates_to_delete = [
        day.day_date
        for day in existing_days
        if day.day_date not in parsed_dates and (overwrite_manual or day.source == DaySource.XML_IMPORT)
    ]
    deleted = 0
    if dates_to_delete:
        await db.execute(delete(CalendarDay).where(CalendarDay.day_date.in_(dates_to_delete)))
        deleted = len(dates_to_delete)

    created = 0
    updated = 0
    skipped_manual_dates: list[date] = []

    for parsed_day in parsed.days:
        holiday_id = holiday_ids[parsed_day.holiday_title.lower()] if parsed_day.holiday_title is not None else None
        existing = existing_by_date.get(parsed_day.day_date)

        if existing is None:
            db.add(
                CalendarDay(
                    day_date=parsed_day.day_date,
                    day_type=parsed_day.day_type,
                    holiday_id=holiday_id,
                    transferred_from=parsed_day.transferred_from,
                    source=DaySource.XML_IMPORT,
                )
            )
            created += 1
        elif not overwrite_manual and existing.source == DaySource.MANUAL:
            skipped_manual_dates.append(parsed_day.day_date)
        else:
            existing.day_type = parsed_day.day_type
            existing.holiday_id = holiday_id
            existing.transferred_from = parsed_day.transferred_from
            existing.source = DaySource.XML_IMPORT
            existing.note = None
            existing.updated_at = datetime.now(UTC)
            updated += 1

    await db.commit()

    return CalendarImportResponse(
        year=parsed.year,
        xml_date=parsed.xml_date,
        imported_at=imported_at,
        overwrite_manual=overwrite_manual,
        created=created,
        updated=updated,
        deleted=deleted,
        skipped_manual=len(skipped_manual_dates),
        skipped_manual_dates=sorted(skipped_manual_dates),
    )
