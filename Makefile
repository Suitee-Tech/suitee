.PHONY: build run stop clean test-e2e logs swagger-all check-rls

# Check that every multi-tenant table declared in supabase/migrations
# has RLS enabled and at least one policy. See
# supabase/migrations/GUIDELINES.md for the rules and
# supabase/migrations/.no-rls-allowlist.txt for intentional exceptions.
check-rls:
	cd scripts/check-migrations-rls && GOWORK=off go run . -dir ../../supabase/migrations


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
	$(DOCKER_COMPOSE) build toca-signature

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
# Runs `go test -cover` across every Go module in the monorepo and prints
# a one-line per-module summary plus the global percentage. CI uploads the
# resulting cover.out files; the `test-coverage-gate` target fails the
# build when the global percentage drops below COVERAGE_THRESHOLD (default
# 50, raised by 5 points per sprint until it lands at 70).
.PHONY: test-coverage test-coverage-gate

GO_MODULES := pkg toca-auth toca-core toca-crm toca-deal toca-comm toca-financial toca-signature toca-ops toca-calendar toca-portal toca-ai gateway
COVERAGE_THRESHOLD ?= 50

test-coverage:
	@rm -f coverage-summary.txt
	@for mod in $(GO_MODULES); do \
		echo "==> $$mod"; \
		(cd $$mod && GOWORK=off go test -coverprofile=cover.out -covermode=atomic ./... 2>&1 | tail -20); \
		if [ -f $$mod/cover.out ]; then \
			pct=$$(cd $$mod && GOWORK=off go tool cover -func=cover.out | grep total: | awk '{print $$3}'); \
			echo "$$mod $$pct" >> coverage-summary.txt; \
		fi; \
	done
	@echo ""
	@echo "Per-module coverage:"
	@cat coverage-summary.txt

test-coverage-gate: test-coverage
	@total=$$(awk '{ gsub("%",""); sum += $$2; n++ } END { if (n>0) printf "%.1f", sum/n; else print "0" }' coverage-summary.txt); \
	echo "Global coverage: $$total%"; \
	echo "Threshold: $(COVERAGE_THRESHOLD)%"; \
	awk -v t=$$total -v th=$(COVERAGE_THRESHOLD) 'BEGIN { if (t+0 < th+0) { printf "FAIL: %s%% < %s%%\n", t, th; exit 1 } else { printf "OK: %s%% >= %s%%\n", t, th } }'
