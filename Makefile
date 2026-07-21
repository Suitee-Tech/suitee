.PHONY: build build-experimental build-beta build-prod deploy-beta deploy-prod hostinger-deploy test-migration-gate test-deployment-pipeline test-deploy-wrapper run stop clean test-e2e logs swagger-all check-rls frontend run-frontend run-experimental dev-up dev-down restart-service supabase-local-start supabase-local-stop supabase-local-status local-run local-stop local-logs

# Check that every multi-tenant table declared in supabase/migrations
# has RLS enabled and at least one policy. See
# supabase/migrations/GUIDELINES.md for the rules and
# supabase/migrations/.no-rls-allowlist.txt for intentional exceptions.
check-rls:
	cd scripts/check-migrations-rls && GOWORK=off go run . -dir ../../supabase/migrations


# Variables
DOCKER_COMPOSE = docker compose --env-file .env
DOCKER_COMPOSE_FRONTEND = $(DOCKER_COMPOSE) --profile frontend
SUPABASE_HOME ?= $(CURDIR)/.supabase-home
SUPABASE = HOME=$(SUPABASE_HOME) SUPABASE_DISABLE_TELEMETRY=1 supabase
IMAGE_TAG ?= $(shell git rev-parse HEAD)
ENVIRONMENT ?= beta
HOSTINGER_BUILD = docker compose --env-file .env.$(ENVIRONMENT) -f docker-compose.prod.yml $(if $(filter beta,$(ENVIRONMENT)),-f docker-compose.beta.yml) -f docker-compose.hostinger-build.yml

build-beta:
	@$(MAKE) hostinger-build ENVIRONMENT=beta IMAGE_TAG=$(IMAGE_TAG)

build-prod:
	@$(MAKE) hostinger-build ENVIRONMENT=prod IMAGE_TAG=$(IMAGE_TAG)

deploy-beta:
	./scripts/deployment/deploy-hostinger.sh beta $(IMAGE_TAG)

deploy-prod:
	./scripts/deployment/deploy-hostinger.sh prod $(IMAGE_TAG)

hostinger-deploy:
	./scripts/deployment/deploy-environment.sh $(ENVIRONMENT) $(IMAGE_TAG)

test-migration-gate:
	bash scripts/deployment/migration-gate_test.sh

test-deployment-pipeline:
	bash scripts/deployment/deploy-environment_test.sh

test-deploy-wrapper:
	bash scripts/deployment/deploy-hostinger_test.sh

.PHONY: hostinger-build
hostinger-build:
	@set -eu; \
	services="$$(IMAGE_TAG=$(IMAGE_TAG) GITHUB_REPOSITORY=$${GITHUB_REPOSITORY:-suitee/local} COMPOSE_PROJECT_NAME=$${COMPOSE_PROJECT_NAME:-suitee-$(ENVIRONMENT)} $(HOSTINGER_BUILD) config --services)"; \
	for service in $$services; do \
		image="$$(IMAGE_TAG=$(IMAGE_TAG) GITHUB_REPOSITORY=$${GITHUB_REPOSITORY:-suitee/local} COMPOSE_PROJECT_NAME=$${COMPOSE_PROJECT_NAME:-suitee-$(ENVIRONMENT)} $(HOSTINGER_BUILD) config --images $$service)"; \
		case "$$image" in ghcr.io/*) ;; *) continue ;; esac; \
		echo "[build:$(ENVIRONMENT)] $$service"; \
		IMAGE_TAG=$(IMAGE_TAG) GITHUB_REPOSITORY=$${GITHUB_REPOSITORY:-suitee/local} COMPOSE_PROJECT_NAME=$${COMPOSE_PROJECT_NAME:-suitee-$(ENVIRONMENT)} $(HOSTINGER_BUILD) build $$service; \
	done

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
	$(DOCKER_COMPOSE) build toca-signature
	$(DOCKER_COMPOSE) build toca-mcp
	$(DOCKER_COMPOSE) build toca-ocr
	$(DOCKER_COMPOSE) build toca-ai

# Backward-compatible alias. The AI chain is part of the supported stack now.
build-experimental: build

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

# Supabase local (CLI)
supabase-local-start:
	@echo "Starting local Supabase stack..."
	@mkdir -p "$(SUPABASE_HOME)"
	$(SUPABASE) start

supabase-local-stop:
	@echo "Stopping local Supabase stack..."
	@mkdir -p "$(SUPABASE_HOME)"
	$(SUPABASE) stop

supabase-local-status:
	@echo "Supabase local status:"
	@mkdir -p "$(SUPABASE_HOME)"
	$(SUPABASE) status

# Full local developer flow: Supabase local + backend/dependencies + frontend
local-run: build supabase-local-start
	@echo "Starting backend, dependencies, and frontend..."
	$(DOCKER_COMPOSE_FRONTEND) up -d --no-build
	@echo "Waiting for services to be ready..."
	@sleep 10
	@echo "Local stack is running:"
	@echo "  Frontend: http://localhost:3000"
	@echo "  Gateway:  http://localhost:8080"
	@echo "  Supabase: http://localhost:54321"

local-stop:
	@echo "Stopping local Docker stack..."
	$(DOCKER_COMPOSE_FRONTEND) down
	@echo "Stopping local Supabase..."
	@mkdir -p "$(SUPABASE_HOME)"
	$(SUPABASE) stop

local-logs:
	$(DOCKER_COMPOSE_FRONTEND) logs -f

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
	docker compose -f docker-compose.yml -f docker-compose.test.yml --profile local-db --env-file .env up -d
	@echo "Waiting for services..."
	@sleep 15
	@echo "Cleaning test data..."
	@./scripts/seed-test-data.sh
	@echo "Running E2E tests..."
	@cd toka && E2E_API_URL=http://localhost:8080/api/v1 npx playwright test
	@echo "Stopping test environment..."
	docker compose -f docker-compose.yml -f docker-compose.test.yml --profile local-db down -v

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
	$(DOCKER_COMPOSE) up -d --no-build toca-mcp toca-ocr toca-ai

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

# --- Coverage (Onda 5.1) --------------------------------------------------
# Runs `go test -cover` across every Go module in the monorepo and records a
# one-line per-module summary. `test-coverage-gate` compares every module with
# its own ratcheting baseline, so a well-covered package cannot hide a
# regression in a critical low-coverage service.
.PHONY: test-coverage test-coverage-gate

GO_MODULES := pkg toca-auth toca-core toca-crm toca-deal toca-comm toca-financial toca-signature toca-ops toca-calendar toca-portal toca-mcp toca-ai gateway
COVERAGE_BASELINES ?= scripts/coverage-baselines.tsv

test-coverage:
	@set -eu; : > coverage-summary.txt; \
	for mod in $(GO_MODULES); do \
		echo "==> $$mod"; \
		(cd "$$mod" && GOWORK=off go test -coverprofile=cover.out -covermode=atomic ./...); \
		pct=$$(cd "$$mod" && GOWORK=off go tool cover -func=cover.out | awk '/^total:/ { gsub("%", "", $$3); print $$3 }'); \
		test -n "$$pct"; \
		echo "$$mod $$pct" >> coverage-summary.txt; \
	done
	@echo ""
	@echo "Per-module coverage:"
	@cat coverage-summary.txt

test-coverage-gate: test-coverage
	@set -eu; \
	while read -r mod actual; do \
		bash scripts/check-coverage-baseline.sh "$$mod" "$$actual" "$(COVERAGE_BASELINES)"; \
	done < coverage-summary.txt
