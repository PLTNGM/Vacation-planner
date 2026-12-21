import asyncio
import os
import sys
from collections.abc import Sequence
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from src.models.account import Account
from src.models.planning_campaign import CampaignEventType, CampaignStatus, PlanningCampaign
from src.seed import seed_database
from tests.conftest import BACKEND_DIR, TEST_DATABASE_URL


async def _load_seed_admin_id(db_session_factory: async_sessionmaker[AsyncSession]) -> int:
    """Возвращает id эталонной учётной записи admin@vacation.local."""
    async with db_session_factory() as session:
        return (await session.execute(select(Account.id).where(Account.email == "admin@vacation.local"))).scalar_one()


async def _load_campaigns_with_events(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> Sequence[PlanningCampaign]:
    """Загружает все кампании планирования с событиями, отсортированные по году."""
    async with db_session_factory() as session:
        return (
            (
                await session.execute(
                    select(PlanningCampaign).options(selectinload(PlanningCampaign.events)).order_by(PlanningCampaign.year.asc())
                )
            )
            .scalars()
            .all()
        )


async def test_seed_database_populates_and_is_idempotent(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Повторный запуск сидера без reset идемпотентен и не дублирует записи."""
    first = await seed_database(database_url=TEST_DATABASE_URL, year=2026)

    assert first.year == 2026
    assert first.roles_count == 7
    assert first.employees_count == 11
    assert first.control_groups_count == 4
    assert first.assignments_count == 20
    assert first.vacation_requests_count == 6
    assert first.notifications_count == 4
    assert first.campaigns_count == 2
    assert len(first.accounts) == 4

    admin_id = await _load_seed_admin_id(db_session_factory)
    campaigns = await _load_campaigns_with_events(db_session_factory)

    assert [c.year for c in campaigns] == [2025, 2026]

    done_campaign, active_campaign = campaigns
    assert done_campaign.status == CampaignStatus.DONE
    assert done_campaign.intake_start_date == date(2024, 10, 1)
    assert done_campaign.intake_end_date == date(2024, 10, 31)
    assert done_campaign.approval_start_date == date(2024, 11, 1)
    assert done_campaign.approval_end_date == date(2024, 11, 15)
    assert done_campaign.min_continuous_days == 14
    assert done_campaign.max_periods == 3
    assert done_campaign.responsible_account_id == admin_id
    assert done_campaign.published_at is not None
    assert done_campaign.completed_at is not None
    assert done_campaign.completed_at >= done_campaign.published_at
    assert {e.event_type for e in done_campaign.events} == {
        CampaignEventType.CREATED,
        CampaignEventType.PUBLISHED,
        CampaignEventType.COMPLETED,
    }
    assert all(e.actor_account_id == admin_id for e in done_campaign.events)

    assert active_campaign.status == CampaignStatus.ACTIVE
    assert active_campaign.intake_start_date == date(2025, 10, 1)
    assert active_campaign.intake_end_date == date(2025, 10, 31)
    assert active_campaign.approval_start_date == date(2025, 11, 1)
    assert active_campaign.approval_end_date == date(2025, 11, 15)
    assert active_campaign.min_continuous_days == 14
    assert active_campaign.max_periods == 3
    assert active_campaign.responsible_account_id == admin_id
    assert active_campaign.published_at is not None
    assert active_campaign.completed_at is None
    assert {e.event_type for e in active_campaign.events} == {
        CampaignEventType.CREATED,
        CampaignEventType.PUBLISHED,
    }
    assert all(e.actor_account_id == admin_id for e in active_campaign.events)

    second = await seed_database(database_url=TEST_DATABASE_URL, year=2026)
    assert second.roles_count == first.roles_count
    assert second.employees_count == first.employees_count
    assert second.control_groups_count == first.control_groups_count
    assert second.assignments_count == first.assignments_count
    assert second.vacation_requests_count == first.vacation_requests_count
    assert second.notifications_count == first.notifications_count
    assert second.campaigns_count == first.campaigns_count

    campaigns_after_second = await _load_campaigns_with_events(db_session_factory)
    assert [(c.year, c.status, len(c.events)) for c in campaigns_after_second] == [
        (2025, CampaignStatus.DONE, 3),
        (2026, CampaignStatus.ACTIVE, 2),
    ]


async def test_seed_database_reset_recreates_data(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Флаг reset=True очищает таблицы и заново создаёт эталонные данные."""
    await seed_database(database_url=TEST_DATABASE_URL, year=2026)

    # Год target_year + 1 (2027) свободен для создания черновика, а reset=True очищает его
    admin_id = await _load_seed_admin_id(db_session_factory)
    async with db_session_factory() as session:
        session.add(
            PlanningCampaign(
                year=2027,
                status=CampaignStatus.DRAFT,
                intake_start_date=date(2026, 10, 1),
                intake_end_date=date(2026, 10, 31),
                approval_start_date=date(2026, 11, 1),
                approval_end_date=date(2026, 11, 15),
                responsible_account_id=admin_id,
            )
        )
        await session.commit()

    reseeded = await seed_database(reset=True, database_url=TEST_DATABASE_URL, year=2026)

    assert reseeded.roles_count == 7
    assert reseeded.employees_count == 11
    assert reseeded.control_groups_count == 4
    assert reseeded.assignments_count == 20
    assert reseeded.vacation_requests_count == 6
    assert reseeded.notifications_count == 4
    assert reseeded.campaigns_count == 2
    assert len(reseeded.accounts) == 4

    reseeded_campaigns = await _load_campaigns_with_events(db_session_factory)
    assert [(c.year, c.status, len(c.events)) for c in reseeded_campaigns] == [
        (2025, CampaignStatus.DONE, 3),
        (2026, CampaignStatus.ACTIVE, 2),
    ]


async def test_seed_database_preserves_existing_active_campaign_on_different_year(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Повторный запуск без reset с другим year не создаёт вторую active-кампанию и не конфликтует по году."""
    first = await seed_database(database_url=TEST_DATABASE_URL, year=2026)
    assert first.campaigns_count == 2

    next_year = await seed_database(database_url=TEST_DATABASE_URL, year=2027)
    assert next_year.campaigns_count == 2

    admin_id = await _load_seed_admin_id(db_session_factory)
    async with db_session_factory() as session:
        session.add(
            PlanningCampaign(
                year=2028,
                status=CampaignStatus.DRAFT,
                intake_start_date=date(2027, 10, 1),
                intake_end_date=date(2027, 10, 31),
                approval_start_date=date(2027, 11, 1),
                approval_end_date=date(2027, 11, 15),
                responsible_account_id=admin_id,
            )
        )
        await session.commit()

    future_year = await seed_database(database_url=TEST_DATABASE_URL, year=2028)
    assert future_year.campaigns_count == 4

    campaigns = await _load_campaigns_with_events(db_session_factory)
    assert [(c.year, c.status) for c in campaigns] == [
        (2025, CampaignStatus.DONE),
        (2026, CampaignStatus.ACTIVE),
        (2027, CampaignStatus.DONE),
        (2028, CampaignStatus.DRAFT),
    ]


async def test_cli_seed_outputs_campaigns_count(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Команда CLI seed выводит количество созданных кампаний планирования."""
    del db_session_factory
    env = os.environ.copy()
    env["DATABASE_URL"] = TEST_DATABASE_URL
    env["PYTHONIOENCODING"] = "utf-8"
    proc = await asyncio.create_subprocess_exec(
        sys.executable,
        "-m",
        "src.cli",
        "seed",
        "--year",
        "2026",
        cwd=BACKEND_DIR,
        env=env,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout_bytes, stderr_bytes = await proc.communicate()
    stdout = stdout_bytes.decode()
    stderr = stderr_bytes.decode()
    assert proc.returncode == 0, stderr
    assert "уведомлений=4, кампаний=2" in stdout
