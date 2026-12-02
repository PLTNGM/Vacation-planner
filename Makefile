.PHONY: check backend-lint backend-test backend-check backend-dev up down migrate

check: backend-check
	@if [ -f web/package.json ]; then \
		$(MAKE) web-check; \
	else \
		echo "web/package.json не найден — проверки фронтенда пропущены (будут подключены после инициализации web/)"; \
	fi

backend-lint:
	cd backend && uv run ruff check .
	cd backend && uv run ruff format --check .
	cd backend && uv run mypy src tests

backend-test:
	cd backend && uv run pytest

backend-check: backend-lint backend-test

backend-dev:
	cd backend && uv run uvicorn src.main:app --reload --host 0.0.0.0 --port 8000

up:
	docker compose up -d --wait

down:
	docker compose down

migrate:
	cd backend && uv run alembic upgrade head
