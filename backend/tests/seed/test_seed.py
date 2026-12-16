from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.seed import seed_database
from tests.conftest import TEST_DATABASE_URL


async def test_seed_database_populates_and_is_idempotent(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Повторный запуск сидера без reset идемпотентен и не дублирует записи."""
    del db_session_factory
    first = await seed_database(database_url=TEST_DATABASE_URL, year=2026)

    assert first.year == 2026
    assert first.roles_count == 7
    assert first.employees_count == 11
    assert first.control_groups_count == 4
    assert first.assignments_count == 20
    assert first.vacation_requests_count == 6
    assert first.notifications_count == 4
    assert len(first.accounts) == 4

    second = await seed_database(database_url=TEST_DATABASE_URL, year=2026)
    assert second.roles_count == first.roles_count
    assert second.employees_count == first.employees_count
    assert second.control_groups_count == first.control_groups_count
    assert second.assignments_count == first.assignments_count
    assert second.vacation_requests_count == first.vacation_requests_count
    assert second.notifications_count == first.notifications_count


async def test_seed_database_reset_recreates_data(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Флаг reset=True очищает таблицы и заново создаёт эталонные данные."""
    del db_session_factory
    await seed_database(database_url=TEST_DATABASE_URL, year=2026)
    reseeded = await seed_database(reset=True, database_url=TEST_DATABASE_URL, year=2026)

    assert reseeded.roles_count == 7
    assert reseeded.employees_count == 11
    assert reseeded.control_groups_count == 4
    assert reseeded.assignments_count == 20
    assert reseeded.vacation_requests_count == 6
    assert reseeded.notifications_count == 4
    assert len(reseeded.accounts) == 4
