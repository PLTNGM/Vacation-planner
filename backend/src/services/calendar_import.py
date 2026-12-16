import re
from dataclasses import dataclass
from datetime import UTC, date, datetime
from xml.etree.ElementTree import Element, ParseError

import defusedxml.ElementTree as DefusedET
from defusedxml import DefusedXmlException
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.calendar import MAX_YEAR, MIN_YEAR, CalendarDay, CalendarYear, DaySource, DayType, Holiday
from src.schemas.calendar import CalendarImportResponse
from src.schemas.errors import ValidationErrorItem, validation_error_item
from src.services.notifications import reconcile_collision_notifications

_XML_DATE_RE = re.compile(r"\d{4}(?:\.\d{2}\.\d{2}|-\d{2}-\d{2})")
_YEAR_RE = re.compile(r"-?\d+")
_MONTH_DAY_RE = re.compile(r"\d{2}\.\d{2}")
_NON_HOLIDAY_DAY_TYPE: dict[str, DayType] = {
    "2": DayType.SHORTENED,
    "3": DayType.WORKING_DAY,
}


@dataclass(frozen=True)
class XmlValidationIssue:
    """Единичная ошибка структуры или содержимого XML при импорте календаря."""

    loc: tuple[str | int, ...]
    msg: str
    error_type: str = "value_error"

    def to_dict(self) -> ValidationErrorItem:
        """Преобразует ошибку в элемент стандартного ответа FastAPI detail."""
        return validation_error_item(self.loc, self.msg, self.error_type)


class CalendarXmlError(ValueError):
    """Ошибка разбора или валидации XML производственного календаря."""

    def __init__(self, issues: list[XmlValidationIssue]) -> None:
        self.issues = issues
        super().__init__("; ".join(issue.msg for issue in issues))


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


def _parse_xml_date(raw_date: str | None, issues: list[XmlValidationIssue]) -> date | None:
    """Парсит атрибут date из корня XML (формат YYYY.MM.DD или YYYY-MM-DD)."""
    if raw_date is None:
        return None
    normalized = raw_date.strip()
    if _XML_DATE_RE.fullmatch(normalized):
        for fmt in ("%Y.%m.%d", "%Y-%m-%d"):
            try:
                return datetime.strptime(normalized, fmt).date()
            except ValueError:
                continue
    issues.append(
        XmlValidationIssue(
            loc=("body", "file", "calendar", "@date"),
            msg=f"Некорректный формат атрибута date: {raw_date!r} (ожидается YYYY.MM.DD или YYYY-MM-DD)",
        )
    )
    return None


def _parse_root_attributes(
    root: Element,
    expected_year: int | None,
    issues: list[XmlValidationIssue],
) -> tuple[int | None, date | None, str | None, str | None]:
    """Валидирует и извлекает атрибуты корневого элемента <calendar>."""
    year: int | None = None
    raw_year = root.attrib.get("year")
    if raw_year is None or not raw_year.strip():
        issues.append(
            XmlValidationIssue(
                loc=("body", "file", "calendar", "@year"),
                msg="Отсутствует обязательный атрибут year в <calendar>",
            )
        )
    else:
        normalized_year = raw_year.strip()
        if not _YEAR_RE.fullmatch(normalized_year):
            issues.append(
                XmlValidationIssue(
                    loc=("body", "file", "calendar", "@year"),
                    msg=f"Некорректный год: {raw_year!r}",
                )
            )
        else:
            parsed_year = int(normalized_year)
            if not MIN_YEAR <= parsed_year <= MAX_YEAR:
                issues.append(
                    XmlValidationIssue(
                        loc=("body", "file", "calendar", "@year"),
                        msg=f"Год должен находиться в диапазоне {MIN_YEAR}..{MAX_YEAR}",
                    )
                )
            else:
                year = parsed_year
                if expected_year is not None and year != expected_year:
                    issues.append(
                        XmlValidationIssue(
                            loc=("body", "file", "calendar", "@year"),
                            msg=f"Год в XML ({year}) не совпадает с ожидаемым expected_year ({expected_year})",
                        )
                    )

    xml_date = _parse_xml_date(root.attrib.get("date"), issues)

    raw_lang = root.attrib.get("lang")
    lang = raw_lang.strip() if raw_lang is not None else None
    if lang is not None and len(lang) > 10:
        issues.append(
            XmlValidationIssue(
                loc=("body", "file", "calendar", "@lang"),
                msg="Атрибут lang не должен превышать 10 символов",
            )
        )

    raw_country = root.attrib.get("country")
    country: str | None = None
    if raw_country is not None:
        country = raw_country.strip().lower()
        if country != "ru":
            issues.append(
                XmlValidationIssue(
                    loc=("body", "file", "calendar", "@country"),
                    msg=f"Недопустимая страна {raw_country!r}: поддерживается только country='ru'",
                )
            )

    return year, xml_date, lang, country


def _parse_month_day(
    year: int,
    raw_value: str | None,
    *,
    loc: tuple[str | int, ...],
    issues: list[XmlValidationIssue],
) -> date | None:
    """Парсит дату вида MM.DD в контексте указанного года и фиксирует ошибку при нарушении."""
    if raw_value is None or not raw_value.strip():
        issues.append(XmlValidationIssue(loc=loc, msg="Отсутствует или пустая дата формата MM.DD"))
        return None
    normalized = raw_value.strip()
    if not _MONTH_DAY_RE.fullmatch(normalized):
        issues.append(XmlValidationIssue(loc=loc, msg=f"Некорректный формат даты MM.DD: {raw_value!r}"))
        return None
    month_str, day_str = normalized.split(".")
    try:
        return date(year, int(month_str), int(day_str))
    except ValueError:
        issues.append(XmlValidationIssue(loc=loc, msg=f"Несуществующая дата {raw_value!r} для {year} года"))
        return None


def _parse_holidays_section(root: Element, issues: list[XmlValidationIssue]) -> tuple[dict[str, str], list[str]]:
    """Извлекает и валидирует справочник праздников из секции <holidays>."""
    holidays_by_id: dict[str, str] = {}
    unique_titles: dict[str, str] = {}

    holidays_el = root.find("holidays")
    if holidays_el is None:
        return holidays_by_id, []

    for idx, item in enumerate(holidays_el.findall("holiday")):
        local_id = (item.attrib.get("id") or "").strip()
        title = (item.attrib.get("title") or "").strip()

        if not local_id:
            issues.append(
                XmlValidationIssue(
                    loc=("body", "file", "holidays", idx, "@id"),
                    msg="Атрибут id в <holiday> должен быть непустым",
                )
            )
        elif local_id in holidays_by_id:
            issues.append(
                XmlValidationIssue(
                    loc=("body", "file", "holidays", idx, "@id"),
                    msg=f"Дублирующийся id праздника в файле: {local_id!r}",
                )
            )

        if not title:
            issues.append(
                XmlValidationIssue(
                    loc=("body", "file", "holidays", idx, "@title"),
                    msg="Атрибут title в <holiday> должен быть непустым",
                )
            )
        elif len(title) > 255:
            issues.append(
                XmlValidationIssue(
                    loc=("body", "file", "holidays", idx, "@title"),
                    msg="Название праздника title не должно превышать 255 символов",
                )
            )
        else:
            lower_title = title.lower()
            if lower_title in unique_titles:
                issues.append(
                    XmlValidationIssue(
                        loc=("body", "file", "holidays", idx, "@title"),
                        msg=f"Дублирующееся название праздника в файле (без учёта регистра): {title!r}",
                    )
                )
            else:
                unique_titles[lower_title] = title

        if local_id and title:
            holidays_by_id.setdefault(local_id, title)

    return holidays_by_id, list(unique_titles.values())


def _parse_days_section(
    root: Element,
    validation_year: int,
    holidays_by_id: dict[str, str],
    issues: list[XmlValidationIssue],
) -> list[ParsedCalendarDay]:
    """Валидирует секцию <days> за один проход и возвращает распарсенные дни-исключения."""
    days_el = root.find("days")
    if days_el is None:
        return []

    days: list[ParsedCalendarDay] = []
    seen_dates: set[date] = set()

    for idx, item in enumerate(days_el.findall("day")):
        day_date = _parse_month_day(
            validation_year,
            item.attrib.get("d"),
            loc=("body", "file", "days", idx, "@d"),
            issues=issues,
        )
        if day_date is not None:
            if day_date in seen_dates:
                issues.append(
                    XmlValidationIssue(
                        loc=("body", "file", "days", idx, "@d"),
                        msg=f"Дублирующаяся дата дня в файле: {item.attrib.get('d')!r}",
                    )
                )
            else:
                seen_dates.add(day_date)

        raw_t = item.attrib.get("t")
        normalized_t = raw_t.strip() if raw_t is not None else None
        if normalized_t not in {"1", "2", "3"}:
            issues.append(
                XmlValidationIssue(
                    loc=("body", "file", "days", idx, "@t"),
                    msg=f"Некорректный тип дня t={raw_t!r} (допустимы '1', '2', '3')",
                )
            )

        has_h = "h" in item.attrib
        raw_h = item.attrib.get("h")
        holiday_title: str | None = None
        if has_h:
            normalized_h = (raw_h or "").strip()
            if normalized_t in {"2", "3"}:
                issues.append(
                    XmlValidationIssue(
                        loc=("body", "file", "days", idx, "@h"),
                        msg="Атрибут h допускается только при t='1'",
                    )
                )
            else:
                holiday_title = holidays_by_id.get(normalized_h) if normalized_h else None
                if holiday_title is None:
                    issues.append(
                        XmlValidationIssue(
                            loc=("body", "file", "days", idx, "@h"),
                            msg=f"Ссылка на неизвестный праздник h={raw_h!r}",
                        )
                    )

        transferred_from: date | None = None
        if "f" in item.attrib:
            transferred_from = _parse_month_day(
                validation_year,
                item.attrib.get("f"),
                loc=("body", "file", "days", idx, "@f"),
                issues=issues,
            )
            if transferred_from is not None and day_date is not None and transferred_from == day_date:
                issues.append(
                    XmlValidationIssue(
                        loc=("body", "file", "days", idx, "@f"),
                        msg=f"Дата переноса f не может совпадать с d ({item.attrib.get('d')!r})",
                    )
                )

        if day_date is not None and normalized_t in {"1", "2", "3"}:
            if normalized_t == "1":
                day_type = DayType.HOLIDAY if has_h else DayType.DAY_OFF
            else:
                day_type = _NON_HOLIDAY_DAY_TYPE[normalized_t]
            days.append(
                ParsedCalendarDay(
                    day_date=day_date,
                    day_type=day_type,
                    holiday_title=holiday_title if day_type == DayType.HOLIDAY else None,
                    transferred_from=transferred_from,
                )
            )

    return days


def parse_calendar_xml(xml_bytes: bytes, *, expected_year: int | None = None) -> ParsedCalendarXml:
    """Безопасно парсит и валидирует XML формата xmlcalendar.ru за один проход через defusedxml."""
    try:
        root = DefusedET.fromstring(
            xml_bytes,
            forbid_dtd=True,
            forbid_entities=True,
            forbid_external=True,
        )
    except (DefusedXmlException, ParseError, UnicodeDecodeError) as exc:
        raise CalendarXmlError(
            [XmlValidationIssue(loc=("body", "file"), msg=f"Ошибка разбора XML: {exc}", error_type="xml_parse_error")]
        ) from exc

    if root.tag != "calendar":
        raise CalendarXmlError([XmlValidationIssue(loc=("body", "file"), msg="Корневой элемент должен называться <calendar>")])

    issues: list[XmlValidationIssue] = []
    year, xml_date, lang, country = _parse_root_attributes(root, expected_year, issues)
    holidays_by_id, holiday_titles = _parse_holidays_section(root, issues)
    validation_year = year if year is not None else 2024
    days = _parse_days_section(root, validation_year, holidays_by_id, issues)

    if issues or year is None:
        raise CalendarXmlError(issues)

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


async def _persist_calendar_import(
    db: AsyncSession,
    parsed: ParsedCalendarXml,
    *,
    overwrite_manual: bool,
) -> CalendarImportResponse:
    """Выполняет транзакционное сохранение распарсенного календаря в БД."""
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

    await reconcile_collision_notifications(db)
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


async def import_calendar_xml(
    db: AsyncSession,
    xml_bytes: bytes,
    *,
    overwrite_manual: bool = False,
    expected_year: int | None = None,
) -> CalendarImportResponse:
    """Импортирует производственный календарь за год в единой транзакции БД."""
    parsed = parse_calendar_xml(xml_bytes, expected_year=expected_year)
    try:
        return await _persist_calendar_import(db, parsed, overwrite_manual=overwrite_manual)
    except Exception:
        await db.rollback()
        raise
