.PHONY: up down

up:
	docker compose up --build --wait

down:
	docker compose down
