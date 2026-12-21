import os
import subprocess
import sys
from pathlib import Path

import pytest
from httpx import AsyncClient

from src.models.account import SystemRole
from tests.conftest import BACKEND_DIR, TEST_DATABASE_URL, AuthClientFactory


def _run_cli(*args: str) -> subprocess.CompletedProcess[str]:
    """Запускает CLI `python -m src.cli ...` в изолированном подпроцессе на тестовой БД."""
    env = os.environ.copy()
    env["DATABASE_URL"] = TEST_DATABASE_URL
    return subprocess.run(
        [sys.executable, "-m", "src.cli", *args],
        cwd=Path(BACKEND_DIR),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


async def test_cli_create_admin_technical_and_login(anon_client: AsyncClient) -> None:
    """CLI create-admin создаёт технического администратора, способного войти через /auth/login."""
    _ = anon_client
    result = _run_cli("create-admin", "--email", "  RootAdmin@Company.RU ", "--password", "SuperSecret123!")
    assert result.returncode == 0, result.stderr
    assert "rootadmin@company.ru" in result.stdout

    login_resp = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "rootadmin@company.ru", "password": "SuperSecret123!"},
    )
    assert login_resp.status_code == 200
    body = login_resp.json()
    assert body["account"]["system_role"] == "admin"
    assert body["account"]["employee_id"] is None
    assert body["account"]["email"] == "rootadmin@company.ru"
    assert body["account"]["responsibility_scope"] == "all"
    assert body["account"]["scope_department_id"] is None
    assert body["account"]["scope_group_ids"] == []


async def test_cli_create_admin_with_employee_and_conflicts(
    client: AsyncClient,
    anon_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """CLI create-admin поддерживает --employee-id и возвращает ненулевой код при ошибках."""
    emp_resp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Орлов", "first_name": "Дмитрий", "email": "d.orlov@company.ru"},
    )
    assert emp_resp.status_code == 201
    emp_id = emp_resp.json()["id"]

    ok_res = _run_cli(
        "create-admin",
        "--email",
        "d.orlov@company.ru",
        "--password",
        "AdminPass123!",
        "--employee-id",
        str(emp_id),
    )
    assert ok_res.returncode == 0, ok_res.stderr

    login_resp = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "d.orlov@company.ru", "password": "AdminPass123!"},
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["account"]["employee_id"] == emp_id
    assert login_resp.json()["account"]["employee_full_name"] == "Орлов Дмитрий"

    # Дубликат email -> ошибка
    dup_email = _run_cli("create-admin", "--email", "D.ORLOV@company.ru", "--password", "AdminPass123!")
    assert dup_email.returncode != 0
    assert dup_email.stderr.strip() != ""

    # Дубликат employee_id -> ошибка
    dup_emp = _run_cli(
        "create-admin",
        "--email",
        "other-admin@company.ru",
        "--password",
        "AdminPass123!",
        "--employee-id",
        str(emp_id),
    )
    assert dup_emp.returncode != 0
    assert dup_emp.stderr.strip() != ""

    # Несуществующий employee_id -> ошибка
    missing_emp = _run_cli(
        "create-admin",
        "--email",
        "noemp@company.ru",
        "--password",
        "AdminPass123!",
        "--employee-id",
        "999999",
    )
    assert missing_emp.returncode != 0
    assert missing_emp.stderr.strip() != ""

    # Архивный employee_id -> ошибка
    _, archived_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert archived_acc.employee_id is not None
    # Создадим ещё одного архивного сотрудника без учётной записи
    arch_emp_resp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Архивов", "first_name": "Пётр", "email": "arch@company.ru"},
    )
    arch_emp_id = arch_emp_resp.json()["id"]
    assert (await client.delete(f"/api/v1/employees/{arch_emp_id}")).status_code == 204
    arch_res = _run_cli(
        "create-admin",
        "--email",
        "arch-admin@company.ru",
        "--password",
        "AdminPass123!",
        "--employee-id",
        str(arch_emp_id),
    )
    assert arch_res.returncode != 0
    assert arch_res.stderr.strip() != ""

    # Невалидный email и политика пароля
    assert _run_cli("create-admin", "--email", "bad-email", "--password", "AdminPass123!").returncode != 0
    assert _run_cli("create-admin", "--email", "ok@company.ru", "--password", "short").returncode != 0
    assert _run_cli("create-admin", "--email", "ok@company.ru", "--password", "        ").returncode != 0
    assert _run_cli("create-admin", "--email", "ok@company.ru", "--password", "a" * 129).returncode != 0


async def test_cli_create_admin_interactive_getpass(
    anon_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """CLI create-admin запрашивает пароль через getpass с подтверждением, если --password не передан."""
    from src import cli

    _ = anon_client
    monkeypatch.setattr("src.cli.settings.database_url", TEST_DATABASE_URL)

    mismatch_inputs = iter(["Secret123!", "Different123!"])
    monkeypatch.setattr("getpass.getpass", lambda _prompt="": next(mismatch_inputs))
    mismatch_code = await cli.async_main(["create-admin", "--email", "interactive@company.ru"])
    assert mismatch_code != 0
    assert "не совпадают" in capsys.readouterr().err.lower()

    matching_inputs = iter(["Secret123!", "Secret123!"])
    monkeypatch.setattr("getpass.getpass", lambda _prompt="": next(matching_inputs))
    ok_code = await cli.async_main(["create-admin", "--email", "interactive@company.ru"])
    assert ok_code == 0

    login_resp = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "interactive@company.ru", "password": "Secret123!"},
    )
    assert login_resp.status_code == 200
