.PHONY: help up down install test demo dev

help:
	@echo "make up      - PostgreSQL + API in Docker, seeded with demo data"
	@echo "make install - backend virtualenv with dev dependencies"
	@echo "make test    - backend tests (integration tests need PostgreSQL, see README)"
	@echo "make demo    - seed the demo user into the configured database"
	@echo "make dev     - run the API with reload"

up:
	docker compose up --build

down:
	docker compose down

install:
	cd backend && python3.12 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt

test:
	cd backend && .venv/bin/python -m pytest -q

demo:
	cd backend && .venv/bin/python -m app.demo

dev:
	cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000
