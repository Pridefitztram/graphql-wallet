.PHONY: up down test

up:
	docker compose up --build --wait

down:
	docker compose down

test:
	sh tests/run.sh
