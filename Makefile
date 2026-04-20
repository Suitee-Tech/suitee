.PHONY: build run stop clean test-e2e logs swagger-all

# Variables
DOCKER_COMPOSE = docker compose --env-file .env

# Build all services sequentially to avoid memory exhaustion
build:
	@echo "Building services sequentially to avoid memory exhaustion..."
	$(DOCKER_COMPOSE) build gateway
	$(DOCKER_COMPOSE) build toca-auth
	$(DOCKER_COMPOSE) build toca-core
	$(DOCKER_COMPOSE) build toca-financial
	$(DOCKER_COMPOSE) build toca-crm
	$(DOCKER_COMPOSE) build toca-deal
	$(DOCKER_COMPOSE) build toca-comm
	$(DOCKER_COMPOSE) build toca-ops
	$(DOCKER_COMPOSE) build toca-calendar
	$(DOCKER_COMPOSE) build toca-portal

build-experimental: build
	$(DOCKER_COMPOSE) --profile experimental build toca-mcp

# Run the full stack detached
run: build
	@echo "Starting full stack..."
	$(DOCKER_COMPOSE) up -d --no-build
	@echo "Waiting for services to be ready..."
	@sleep 10
	@echo "Stack is running! Gateway is at http://localhost:8080"

# Stop the full stack
stop:
	@echo "Stopping full stack..."
	$(DOCKER_COMPOSE) down

# Stop and remove volumes
clean:
	@echo "Cleaning up..."
	$(DOCKER_COMPOSE) down -v

# Show logs
logs:
	$(DOCKER_COMPOSE) logs -f

# Run End-to-End Tests (Playwright)
test-e2e:
	@echo "Running E2E tests..."
	@cd toka && npx playwright test

# Run E2E tests with isolated test databases
test-e2e-isolated:
	@echo "Starting test environment..."
	docker compose -f docker-compose.yml -f docker-compose.test.yml --env-file .env up -d
	@echo "Waiting for services..."
	@sleep 15
	@echo "Cleaning test data..."
	@./scripts/seed-test-data.sh
	@echo "Running E2E tests..."
	@cd toka && E2E_API_URL=http://localhost:8080/api/v1 npx playwright test
	@echo "Stopping test environment..."
	docker compose -f docker-compose.yml -f docker-compose.test.yml down -v

# Frontend dev server (local)
.PHONY: frontend
frontend:
	@echo "Installing frontend dependencies..."
	@cd toka && pnpm install
	@echo "Starting frontend dev server..."
	@cd toka && pnpm dev

# Frontend (Docker profile)
.PHONY: run-frontend
run-frontend:
	@echo "Starting frontend (Docker profile: frontend)..."
	$(DOCKER_COMPOSE) --profile frontend up -d toka-frontend

.PHONY: run-experimental
run-experimental: build-experimental
	$(DOCKER_COMPOSE) --profile experimental up -d --no-build toca-mcp

# Generate Swagger docs for all services
swagger-all:
	@echo "Generating Swagger docs for all services..."
	@cd toca-auth && make swagger
	@cd toca-comm && make swagger
	@cd toca-core && make swagger
	@cd toca-crm && make swagger
	@cd toca-deal && make swagger
	@cd toca-financial && make swagger
	@cd toca-ops && make swagger
	@cd toca-calendar && make swagger
	@echo "Done!"

# Development with mock data
.PHONY: dev-mock seed-mock clean-mock

dev-mock: build
	@echo "Starting development environment with mock data..."
	$(DOCKER_COMPOSE) up -d --no-build
	@echo "Waiting for services to be ready..."
	@sleep 15
	@echo "Seeding mock data..."
	@cd scripts/seed-mock-data && go run . --mongo-uri=mongodb://localhost:27017
	@echo ""
	@echo "Mock data seeded! Gateway at http://localhost:8080"
	@echo "Login: admin@mock.toca.dev / mock123"

seed-mock:
	@echo "Seeding mock data..."
	@cd scripts/seed-mock-data && go run . --mongo-uri=mongodb://localhost:27017
	@echo "Mock data seeded!"

clean-mock:
	@echo "Cleaning mock data..."
	@cd scripts/seed-mock-data && go run . --mongo-uri=mongodb://localhost:27017 --clean-only
	@echo "Mock data cleaned!"

# Development helpers
.PHONY: dev-up dev-down restart-service

dev-up: build
	@echo "Starting development environment..."
	$(DOCKER_COMPOSE) up -d --no-build

dev-down:
	@echo "Stopping development environment..."
	$(DOCKER_COMPOSE) down

# Usage: make restart-service service=toca-core
restart-service:
	@echo "Restarting $(service)..."
	$(DOCKER_COMPOSE) restart $(service)
