import argparse
import asyncio
import getpass
import sys
from collections.abc import Sequence

from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from src.config import settings
from src.models.account import Account, ResponsibilityScope, SystemRole
from src.models.employee import Employee
from src.schemas.auth import normalize_email_input
from src.seed import seed_database
from src.services.security import hash_password, validate_password_policy

_EMAIL_ADAPTER: TypeAdapter[EmailStr] = TypeAdapter(EmailStr)


class _CliError(Exception):
    """Ожидаемая ошибка валидации или конфликта в CLI."""


def _build_parser() -> argparse.ArgumentParser:
    """Создаёт парсер аргументов CLI."""
    parser = argparse.ArgumentParser(prog="python -m src.cli", description="Административные команды Vacation-planner")
    subparsers = parser.add_subparsers(dest="command", required=True)

    create_admin = subparsers.add_parser("create-admin", help="Создать активную учётную запись администратора")
    create_admin.add_argument("--email", required=True, help="Email учётной записи администратора")
    create_admin.add_argument(
        "--password",
        required=False,
        default=None,
        help="Пароль (8..128 символов); если не передан, запрашивается интерактивно",
    )
    create_admin.add_argument(
        "--employee-id",
        type=int,
        required=False,
        default=None,
        help="Опциональный ID активного сотрудника для привязки учётной записи",
    )

    seed_cmd = subparsers.add_parser("seed", help="Заполнить БД демонстрационными данными для разработки и тестирования")
    seed_cmd.add_argument(
        "--reset",
        action="store_true",
        help="Очистить таблицы (TRUNCATE CASCADE) перед заполнением",
    )
    seed_cmd.add_argument(
        "--year",
        type=int,
        required=False,
        default=None,
        help="Базовый год для календаря, начислений и заявок (по умолчанию текущий)",
    )
    return parser


def _normalize_and_validate_email(raw_email: str) -> str:
    """Нормализует и валидирует email для учётной записи."""
    normalized = normalize_email_input(raw_email)
    if len(normalized) > 255:
        raise _CliError("Email не должен превышать 255 символов")
    try:
        validated = _EMAIL_ADAPTER.validate_python(normalized)
    except ValidationError as exc:
        raise _CliError(f"Некорректный email: {raw_email!r}") from exc
    return normalize_email_input(str(validated))


def _resolve_password(raw_password: str | None) -> str:
    """Получает пароль из флага или интерактивного ввода и проверяет политику пароля."""
    if raw_password is None:
        first = getpass.getpass("Пароль: ")
        second = getpass.getpass("Повторите пароль: ")
        if first != second:
            raise _CliError("Введённые пароли не совпадают")
        password = first
    else:
        password = raw_password

    try:
        return validate_password_policy(password)
    except ValueError as exc:
        raise _CliError(str(exc)) from exc


async def _create_admin_account(
    *,
    email: str,
    password: str,
    employee_id: int | None,
) -> Account:
    """Создаёт активного администратора в БД с проверкой ограничений."""
    if employee_id is not None and employee_id < 1:
        raise _CliError("Параметр --employee-id должен быть положительным целым числом")

    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with session_factory() as session:
            if employee_id is not None:
                employee = (
                    await session.execute(select(Employee).where(Employee.id == employee_id).with_for_update())
                ).scalar_one_or_none()
                if employee is None:
                    raise _CliError(f"Сотрудник с id={employee_id} не найден")
                if not employee.is_active:
                    raise _CliError(f"Сотрудник id={employee_id} архивирован")

                existing_emp_account = (
                    await session.execute(select(Account.id).where(Account.employee_id == employee_id))
                ).scalar_one_or_none()
                if existing_emp_account is not None:
                    raise _CliError(f"У сотрудника id={employee_id} уже существует учётная запись")

            existing_email_account = (
                await session.execute(select(Account.id).where(func.lower(Account.email) == email))
            ).scalar_one_or_none()
            if existing_email_account is not None:
                raise _CliError(f"Учётная запись с email '{email}' уже существует")

            account = Account(
                employee_id=employee_id,
                email=email,
                password_hash=hash_password(password),
                system_role=SystemRole.ADMIN,
                is_active=True,
                responsibility_scope=ResponsibilityScope.ALL,
            )
            session.add(account)
            try:
                await session.commit()
            except IntegrityError as exc:
                await session.rollback()
                raise _CliError("Конфликт уникальности email или employee_id при создании учётной записи") from exc
            await session.refresh(account)
            return account
    finally:
        await engine.dispose()


async def async_main(argv: Sequence[str] | None = None) -> int:
    """Асинхронная точка входа CLI."""
    parser = _build_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)

    if args.command == "create-admin":
        try:
            normalized_email = _normalize_and_validate_email(args.email)
            password = _resolve_password(args.password)
            account = await _create_admin_account(
                email=normalized_email,
                password=password,
                employee_id=args.employee_id,
            )
        except _CliError as exc:
            print(f"Ошибка: {exc}", file=sys.stderr)
            return 1

        emp_info = f", employee_id={account.employee_id}" if account.employee_id is not None else ""
        print(
            f"Создана учётная запись администратора: id={account.id}, email={account.email}, "
            f"system_role={account.system_role.value}{emp_info}"
        )
        return 0

    if args.command == "seed":
        summary = await seed_database(reset=args.reset, year=args.year)
        print(
            f"БД заполнена (год {summary.year}): "
            f"ролей={summary.roles_count}, сотрудников={summary.employees_count}, "
            f"групп={summary.control_groups_count}, назначений={summary.assignments_count}, "
            f"заявок={summary.vacation_requests_count}, уведомлений={summary.notifications_count}, "
            f"кампаний={summary.campaigns_count}"
        )
        print("Учётные записи для входа:")
        for acc in summary.accounts:
            emp_note = f"employee_id={acc.employee_id}" if acc.employee_id is not None else "без сотрудника"
            print(f"  - {acc.system_role}: {acc.email} / {acc.password} ({emp_note})")
        return 0

    return 1


def main(argv: Sequence[str] | None = None) -> int:
    """Синхронная точка входа CLI."""
    return asyncio.run(async_main(argv))


if __name__ == "__main__":
    raise SystemExit(main())
