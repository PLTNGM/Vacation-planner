from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
import pytest
from fastapi import APIRouter, Depends, FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.auth import get_current_account, require_role
from src.config import settings
from src.db import get_db
from src.models.account import Account, RefreshToken, SystemRole
from src.services.security import create_access_token, hash_password, hash_token
from tests.conftest import AuthClientFactory


async def test_settings_auth_defaults() -> None:
    """Настройки приложения содержат параметры JWT и TTL по умолчанию."""
    assert len(settings.jwt_secret_key) >= 32
    assert settings.access_token_expire_minutes == 15
    assert settings.refresh_token_expire_days == 30
    assert settings.invite_token_expire_hours == 168


async def test_login_and_me_for_employee(
    anon_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """Успешный вход возвращает токены и профиль, доступный через GET /api/v1/auth/me."""
    me_unauth = await anon_client.get("/api/v1/auth/me")
    assert me_unauth.status_code == 401
    assert me_unauth.headers.get("www-authenticate") == "Bearer"

    me_admin = await client.get("/api/v1/auth/me")
    assert me_admin.status_code == 200
    admin_body = me_admin.json()
    assert admin_body["system_role"] == "admin"
    assert admin_body["employee_id"] is None
    assert admin_body["employee_full_name"] is None
    assert admin_body["is_active"] is True

    # Создаём сотрудника через API и привязанную учётную запись с паролем, содержащим пробелы по краям
    emp_resp = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Смирнов",
            "first_name": "Алексей",
            "middle_name": "Петрович",
            "email": "a.smirnov@company.ru",
        },
    )
    assert emp_resp.status_code == 201
    emp_id = emp_resp.json()["id"]

    password_with_spaces = "  PassWithSpaces123!  "
    _, emp_account = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email="a.smirnov@company.ru",
        password=password_with_spaces,
        employee_id=emp_id,
    )
    assert emp_account.last_login_at is None

    # Вход с пробелами и верхним регистром в email, но точным паролем с пробелами
    login_resp = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "  A.Smirnov@Company.RU ", "password": password_with_spaces},
    )
    assert login_resp.status_code == 200
    token_data = login_resp.json()
    assert token_data["token_type"] == "bearer"
    assert token_data["expires_in"] == settings.access_token_expire_minutes * 60
    assert len(token_data["access_token"]) > 20
    assert len(token_data["refresh_token"]) > 20
    assert token_data["account"]["id"] == emp_account.id
    assert token_data["account"]["employee_id"] == emp_id
    assert token_data["account"]["employee_full_name"] == "Смирнов Алексей Петрович"
    assert token_data["account"]["email"] == "a.smirnov@company.ru"
    assert token_data["account"]["system_role"] == "employee"
    assert token_data["account"]["is_active"] is True
    assert token_data["account"]["last_login_at"] is not None

    # Проверяем полученный access_token на /api/v1/auth/me
    me_emp = await anon_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token_data['access_token']}"},
    )
    assert me_emp.status_code == 200
    assert me_emp.json()["employee_full_name"] == "Смирнов Алексей Петрович"
    assert me_emp.json()["last_login_at"] is not None


async def test_login_invalid_credentials_and_inactive_states(
    anon_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """Логин возвращает 401 при неверных данных и 403 при блокировке УЗ или архивации сотрудника."""
    # Несуществующий email -> 401
    missing_resp = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "missing@company.ru", "password": "Secret123!"},
    )
    assert missing_resp.status_code == 401

    # Неверный пароль и пароль, отличающийся только пробелами -> 401
    _, active_acc = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        email="mgr@company.ru",
        password="Secret123!",
        create_employee=True,
    )
    wrong_pw = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "mgr@company.ru", "password": " Secret123! "},
    )
    assert wrong_pw.status_code == 401

    # Заблокированная УЗ -> 403 при верном пароле, 401 при неверном
    await auth_client_factory(
        system_role=SystemRole.ADMIN,
        email="blocked-admin@company.ru",
        password="Secret123!",
        is_active=False,
    )
    blocked_wrong = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "blocked-admin@company.ru", "password": "WrongPassword"},
    )
    assert blocked_wrong.status_code == 401

    blocked_ok = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "blocked-admin@company.ru", "password": "Secret123!"},
    )
    assert blocked_ok.status_code == 403

    # Архивация сотрудника -> 403 при логине его учётной записи
    assert active_acc.employee_id is not None
    archive_resp = await client.delete(f"/api/v1/employees/{active_acc.employee_id}")
    assert archive_resp.status_code == 204
    archived_login = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "mgr@company.ru", "password": "Secret123!"},
    )
    assert archived_login.status_code == 403


async def test_access_token_validation_and_instant_revocation(
    anon_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """get_current_account отклоняет невалидный/просроченный JWT и мгновенно реагирует на блокировку/архивацию."""
    # Невалидная подпись -> 401 + WWW-Authenticate
    bad_sig = jwt.encode(
        {"sub": "1", "role": "admin", "type": "access", "iat": 1, "exp": 9999999999, "jti": "x"},
        "wrong-secret" * 4,
        algorithm="HS256",
    )
    resp_bad_sig = await anon_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {bad_sig}"})
    assert resp_bad_sig.status_code == 401
    assert resp_bad_sig.headers.get("www-authenticate") == "Bearer"

    # Неверный type != "access" -> 401
    wrong_type = jwt.encode(
        {"sub": "1", "role": "admin", "type": "refresh", "iat": 1, "exp": 9999999999, "jti": "x"},
        settings.jwt_secret_key,
        algorithm="HS256",
    )
    resp_wrong_type = await anon_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {wrong_type}"})
    assert resp_wrong_type.status_code == 401
    assert resp_wrong_type.headers.get("www-authenticate") == "Bearer"

    # Отсутствующий или невалидный claim role -> 401
    _, active_emp = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    missing_role = jwt.encode(
        {"sub": str(active_emp.id), "type": "access", "iat": 1, "exp": 9999999999, "jti": "x"},
        settings.jwt_secret_key,
        algorithm="HS256",
    )
    resp_missing_role = await anon_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {missing_role}"})
    assert resp_missing_role.status_code == 401
    assert resp_missing_role.headers.get("www-authenticate") == "Bearer"

    invalid_role = jwt.encode(
        {"sub": str(active_emp.id), "role": "superadmin", "type": "access", "iat": 1, "exp": 9999999999, "jti": "x"},
        settings.jwt_secret_key,
        algorithm="HS256",
    )
    resp_invalid_role = await anon_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {invalid_role}"})
    assert resp_invalid_role.status_code == 401
    assert resp_invalid_role.headers.get("www-authenticate") == "Bearer"

    # Просроченный токен -> 401
    expired_token, _ = create_access_token(1, SystemRole.ADMIN, expires_delta=timedelta(seconds=-10))
    resp_expired = await anon_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {expired_token}"})
    assert resp_expired.status_code == 401
    assert resp_expired.headers.get("www-authenticate") == "Bearer"

    # Живой токен сотрудника мгновенно перестаёт работать после архивации сотрудника
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert (await emp_client.get("/api/v1/auth/me")).status_code == 200
    assert emp_acc.employee_id is not None
    assert (await client.delete(f"/api/v1/employees/{emp_acc.employee_id}")).status_code == 204
    revoked_by_archive = await emp_client.get("/api/v1/auth/me")
    assert revoked_by_archive.status_code == 401
    assert revoked_by_archive.headers.get("www-authenticate") == "Bearer"

    # Живой токен мгновенно перестаёт работать после блокировки учётной записи
    mgr_client, mgr_acc = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)
    assert (await mgr_client.get("/api/v1/auth/me")).status_code == 200
    async with db_session_factory() as session:
        await session.execute(update(Account).where(Account.id == mgr_acc.id).values(is_active=False))
        await session.commit()
    revoked_by_block = await mgr_client.get("/api/v1/auth/me")
    assert revoked_by_block.status_code == 401
    assert revoked_by_block.headers.get("www-authenticate") == "Bearer"


async def test_require_role_hierarchy(
    db_session_factory: async_sessionmaker[AsyncSession],
    auth_client_factory: AuthClientFactory,
) -> None:
    """require_role соблюдает вложенную иерархию admin > manager > employee."""
    probe_app = FastAPI()
    probe_router = APIRouter()

    @probe_router.get("/probe/auth")
    async def _probe_auth(acc: Annotated[Account, Depends(get_current_account)]) -> dict[str, str]:
        return {"role": acc.system_role.value}

    @probe_router.get("/probe/manager")
    async def _probe_manager(acc: Annotated[Account, Depends(require_role(SystemRole.MANAGER))]) -> dict[str, str]:
        return {"role": acc.system_role.value}

    @probe_router.get("/probe/admin")
    async def _probe_admin(acc: Annotated[Account, Depends(require_role(SystemRole.ADMIN))]) -> dict[str, str]:
        return {"role": acc.system_role.value}

    probe_app.include_router(probe_router)

    async def _override_db() -> AsyncIterator[AsyncSession]:
        async with db_session_factory() as session:
            yield session

    probe_app.dependency_overrides[get_db] = _override_db

    _, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    _, mgr_acc = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)
    _, adm_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)

    emp_token, _ = create_access_token(emp_acc.id, emp_acc.system_role)
    mgr_token, _ = create_access_token(mgr_acc.id, mgr_acc.system_role)
    adm_token, _ = create_access_token(adm_acc.id, adm_acc.system_role)

    async with AsyncClient(transport=ASGITransport(app=probe_app), base_url="http://test") as probe:
        assert (await probe.get("/probe/auth")).status_code == 401

        assert (await probe.get("/probe/auth", headers={"Authorization": f"Bearer {emp_token}"})).status_code == 200
        assert (await probe.get("/probe/manager", headers={"Authorization": f"Bearer {emp_token}"})).status_code == 403
        assert (await probe.get("/probe/admin", headers={"Authorization": f"Bearer {emp_token}"})).status_code == 403

        assert (await probe.get("/probe/auth", headers={"Authorization": f"Bearer {mgr_token}"})).status_code == 200
        assert (await probe.get("/probe/manager", headers={"Authorization": f"Bearer {mgr_token}"})).status_code == 200
        assert (await probe.get("/probe/admin", headers={"Authorization": f"Bearer {mgr_token}"})).status_code == 403

        assert (await probe.get("/probe/auth", headers={"Authorization": f"Bearer {adm_token}"})).status_code == 200
        assert (await probe.get("/probe/manager", headers={"Authorization": f"Bearer {adm_token}"})).status_code == 200
        assert (await probe.get("/probe/admin", headers={"Authorization": f"Bearer {adm_token}"})).status_code == 200


async def test_refresh_rotation_and_reuse_detection(
    anon_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """POST /api/v1/auth/refresh ротирует токен, а повторное использование отзывает все сессии УЗ."""
    _, emp_acc = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email="refresh-user@company.ru",
        password="Secret123!",
        create_employee=True,
    )

    # Неизвестный и пустой токены
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": "   "})).status_code == 422
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": "unknown-token"})).status_code == 401

    # Две независимые сессии (два логина)
    login1 = await anon_client.post("/api/v1/auth/login", json={"email": "refresh-user@company.ru", "password": "Secret123!"})
    login2 = await anon_client.post("/api/v1/auth/login", json={"email": "refresh-user@company.ru", "password": "Secret123!"})
    assert login1.status_code == 200 and login2.status_code == 200
    rt1 = login1.json()["refresh_token"]
    rt2 = login2.json()["refresh_token"]

    # Ротация rt1 -> rt1_new
    refresh_ok = await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": f" {rt1} "})
    assert refresh_ok.status_code == 200
    rt1_new = refresh_ok.json()["refresh_token"]
    assert rt1_new != rt1
    assert refresh_ok.json()["account"]["id"] == emp_acc.id
    assert refresh_ok.json()["account"]["employee_full_name"] is not None

    # Повторное использование старого rt1 (reuse detection) -> 401 и отзыв ВСЕХ сессий (rt1_new и rt2)!
    reuse_resp = await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": rt1})
    assert reuse_resp.status_code == 401

    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": rt1_new})).status_code == 401
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": rt2})).status_code == 401

    # Истёкший токен -> 401
    login3 = await anon_client.post("/api/v1/auth/login", json={"email": "refresh-user@company.ru", "password": "Secret123!"})
    assert login3.status_code == 200
    rt3 = login3.json()["refresh_token"]
    async with db_session_factory() as session:
        await session.execute(
            update(RefreshToken)
            .where(RefreshToken.token_hash == hash_token(rt3))
            .values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
        )
        await session.commit()
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": rt3})).status_code == 401

    # Архивация сотрудника -> 401 при refresh и отзыв токена
    login4 = await anon_client.post("/api/v1/auth/login", json={"email": "refresh-user@company.ru", "password": "Secret123!"})
    assert login4.status_code == 200
    rt4 = login4.json()["refresh_token"]
    assert emp_acc.employee_id is not None
    assert (await client.delete(f"/api/v1/employees/{emp_acc.employee_id}")).status_code == 204
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": rt4})).status_code == 401
    async with db_session_factory() as session:
        rt4_row = (await session.execute(select(RefreshToken).where(RefreshToken.token_hash == hash_token(rt4)))).scalar_one()
        assert rt4_row.revoked_at is not None


async def test_logout_and_logout_all(
    anon_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """logout идемпотентно отзывает один токен, а logout-all отзывает все сессии текущего пользователя."""
    user1_client, _ = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email="logout1@company.ru",
        password="Secret123!",
        create_employee=True,
    )
    _, _ = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email="logout2@company.ru",
        password="Secret123!",
        create_employee=True,
    )

    assert (await anon_client.post("/api/v1/auth/logout", json={"refresh_token": "   "})).status_code == 422
    assert (await anon_client.post("/api/v1/auth/logout-all")).status_code == 401

    s1 = (await anon_client.post("/api/v1/auth/login", json={"email": "logout1@company.ru", "password": "Secret123!"})).json()
    s2 = (await anon_client.post("/api/v1/auth/login", json={"email": "logout1@company.ru", "password": "Secret123!"})).json()
    other = (await anon_client.post("/api/v1/auth/login", json={"email": "logout2@company.ru", "password": "Secret123!"})).json()

    # Идемпотентный logout только для s1
    assert (await anon_client.post("/api/v1/auth/logout", json={"refresh_token": s1["refresh_token"]})).status_code == 204
    assert (await anon_client.post("/api/v1/auth/logout", json={"refresh_token": s1["refresh_token"]})).status_code == 204
    assert (await anon_client.post("/api/v1/auth/logout", json={"refresh_token": "nonexistent-token"})).status_code == 204

    # s1 больше не обновляется, но s2 продолжает работать
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": s2["refresh_token"]})).status_code == 200
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": s1["refresh_token"]})).status_code == 401

    # Создаём ещё две сессии и вызываем logout-all от user1_client
    s3 = (await anon_client.post("/api/v1/auth/login", json={"email": "logout1@company.ru", "password": "Secret123!"})).json()
    s4 = (await anon_client.post("/api/v1/auth/login", json={"email": "logout1@company.ru", "password": "Secret123!"})).json()
    assert (await user1_client.post("/api/v1/auth/logout-all")).status_code == 204

    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": s3["refresh_token"]})).status_code == 401
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": s4["refresh_token"]})).status_code == 401
    # Сессия другого пользователя не затронута
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": other["refresh_token"]})).status_code == 200


async def test_change_password(
    anon_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """Смена пароля проверяет текущий пароль, соблюдает политику и отзывает активные refresh-токены."""
    assert (
        await anon_client.post(
            "/api/v1/auth/change-password",
            json={"current_password": "Secret123!", "new_password": "NewPassword123!"},
        )
    ).status_code == 401

    user_client, _ = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email="pwchange@company.ru",
        password="OldPassword1!",
        create_employee=True,
    )
    login_data = (
        await anon_client.post("/api/v1/auth/login", json={"email": "pwchange@company.ru", "password": "OldPassword1!"})
    ).json()

    # Политика пароля -> 422
    for bad_pw in ("short1!", "a" * 129, "        "):
        resp = await user_client.post(
            "/api/v1/auth/change-password",
            json={"current_password": "OldPassword1!", "new_password": bad_pw},
        )
        assert resp.status_code == 422

    # Неверный текущий пароль -> 400
    wrong_cur = await user_client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "WrongPassword!", "new_password": "NewPassword123!"},
    )
    assert wrong_cur.status_code == 400

    # Успешная смена пароля (пробелы по краям нового пароля сохраняются)
    new_pw = "  NewPassword123!  "
    ok_resp = await user_client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "OldPassword1!", "new_password": new_pw},
    )
    assert ok_resp.status_code == 204

    # Старый refresh_token отозван
    assert (
        await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": login_data["refresh_token"]})
    ).status_code == 401

    # Старый пароль и обрезанный новый пароль не подходят, точный новый пароль работает
    assert (
        await anon_client.post("/api/v1/auth/login", json={"email": "pwchange@company.ru", "password": "OldPassword1!"})
    ).status_code == 401
    assert (
        await anon_client.post("/api/v1/auth/login", json={"email": "pwchange@company.ru", "password": new_pw.strip()})
    ).status_code == 401
    assert (
        await anon_client.post("/api/v1/auth/login", json={"email": "pwchange@company.ru", "password": new_pw})
    ).status_code == 200


async def test_role_client_fixtures_and_db_non_admin_constraint(
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Фикстуры employee_client/manager_client привязаны к Employee, а БД запрещает non-admin без employee_id."""
    emp_me = await employee_client.get("/api/v1/auth/me")
    assert emp_me.status_code == 200
    assert emp_me.json()["system_role"] == "employee"
    assert emp_me.json()["employee_id"] is not None

    mgr_me = await manager_client.get("/api/v1/auth/me")
    assert mgr_me.status_code == 200
    assert mgr_me.json()["system_role"] == "manager"
    assert mgr_me.json()["employee_id"] is not None

    async with db_session_factory() as session:
        session.add(
            Account(
                employee_id=None,
                email="orphan-employee@company.ru",
                password_hash=hash_password("Secret123!"),
                system_role=SystemRole.EMPLOYEE,
                is_active=True,
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()
