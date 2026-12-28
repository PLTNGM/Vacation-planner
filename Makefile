.PHONY: check workflow-lint backend-lint backend-test backend-check backend-dev up down migrate seed seed-reset web-check web-install web-dev

ARBITRE_VERSION := 3.2.0

check: workflow-lint backend-check
	@if [ -f web/package.json ]; then \
		$(MAKE) web-check; \
	else \
		echo "web/package.json не найден — инициализируйте фронтенд (см. web/README.md)"; \
	fi

workflow-lint:
	uvx --from arbitre==$(ARBITRE_VERSION) arbitre

backend-lint:
	cd backend && uv run ruff check .
	cd backend && uv run ruff format --check .
	cd backend && uv run mypy src tests

backend-test:
	cd backend && uv run pytest

backend-check: backend-lint backend-test

backend-dev:
	cd backend && uv run uvicorn src.main:app --reload --host 0.0.0.0 --port 8000

web-install:
	cd web && npm install

web-check:
	cd web && npm run lint
	cd web && npm run typecheck
	cd web && npm test

web-dev:
	cd web && npm run dev

up:
	docker compose up -d --wait

down:
	docker compose down

migrate:
	cd backend && uv run alembic upgrade head

seed:
	cd backend && uv run python -m src.cli seed

seed-reset:
	cd backend && uv run python -m src.cli seed --reset
