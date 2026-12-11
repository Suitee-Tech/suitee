SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

# Canonical inputs. ENV remains a compatibility alias for ENVIRONMENT, and the
# old lowercase `service=` form remains accepted for restart-service callers.
ifeq ($(origin ENVIRONMENT), undefined)
  ifneq ($(strip $(ENV)),)
    ENVIRONMENT := $(ENV)
  else
    ENVIRONMENT := local
  endif
endif

SERVICE ?=
ifneq ($(strip $(service)),)
  ifeq ($(strip $(SERVICE)),)
    SERVICE := $(service)
  endif
endif

ENV_FILE ?=
IMAGE_TAG ?= $(shell git rev-parse --verify HEAD 2>/dev/null)
WAIT_TIMEOUT ?= 420
TAIL ?= 200
FOLLOW ?= 1
CONFIRM ?=
MODULE ?=
SUPABASE_LOCAL ?= 1
NO_BUILD ?= 0
PARALLEL_BUILD ?= 1
COMPOSE_PARALLEL_LIMIT ?=
# Sites das imobiliárias (ADR 0006). SITES_PANEL=0 sobe só o site público.
SITES_SLUG ?= cariri
SITES_PANEL ?= 1
SITES_HOSTS_APPLY ?= 0

STACK = ENVIRONMENT="$(ENVIRONMENT)" \
	SERVICE="$(SERVICE)" \
	ENV_FILE="$(ENV_FILE)" \
	IMAGE_TAG="$(IMAGE_TAG)" \
	WAIT_TIMEOUT="$(WAIT_TIMEOUT)" \
	TAIL="$(TAIL)" \
	FOLLOW="$(FOLLOW)" \
	CONFIRM="$(CONFIRM)" \
	SUPABASE_LOCAL="$(SUPABASE_LOCAL)" \
	PARALLEL_BUILD="$(PARALLEL_BUILD)" \
	COMPOSE_PARALLEL_LIMIT="$(COMPOSE_PARALLEL_LIMIT)" \
	bash scripts/stack.sh

SUPABASE_HOME ?= $(CURDIR)/.supabase-home
SUPABASE = HOME=$(SUPABASE_HOME) SUPABASE_DISABLE_TELEMETRY=1 supabase
GO_MODULES := pkg toca-auth toca-core toca-crm toca-deal toca-comm toca-financial toca-signature toca-ops toca-calendar toca-portal toca-sites toca-mcp toca-ai gateway
COVERAGE_BASELINES ?= scripts/coverage-baselines.tsv
TOOLS_BIN ?= $(CURDIR)/.tools/bin
GOLANGCI_LINT_VERSION ?= v2.15.0
GOLANGCI_LINT_PACKAGE ?= github.com/golangci/golangci-lint/v2/cmd/golangci-lint
GOLANGCI_LINT_DIR := $(TOOLS_BIN)/golangci-lint-$(GOLANGCI_LINT_VERSION)
GOLANGCI_LINT := $(GOLANGCI_LINT_DIR)/golangci-lint
GOLANGCI_LINT_STAMP := $(GOLANGCI_LINT_DIR)/.go-version

.PHONY: \
	help tools ensure-golangci-lint doctor config build up down status ps logs restart deploy reset clean \
	check check-compose check-shell check-rls check-function-search-path ci \
	test test-go test-backend lint-go lint-backend test-stack test-e2e test-e2e-isolated test-e2e-journey \
	test-release test-release-rolling test-migration-gate test-deployment-pipeline test-deploy-wrapper test-smoke-production test-docker-guard test-deployment \
	frontend frontend-install frontend-lint frontend-test frontend-build frontend-check \
	frontend-playwright-install frontend-e2e-ci \
	build-beta build-prod deploy-beta deploy-prod hostinger-build hostinger-deploy \
	run stop dev-up dev-down local-run local-stop local-logs restart-service run-frontend \
	build-experimental run-experimental \
	supabase-local-start supabase-local-stop supabase-local-status supabase-migration-up \
	sites-check sites-up sites-public-up sites-down sites-status sites-logs \
	sites-smoke sites-url sites-hosts sites-migrate sites-reset sites-mail \
	swagger-all test-coverage test-coverage-gate \
	openwa-restart openwa-logs openwa-status \
	comm-build comm-test comm-up comm-logs comm-openwa-reset comm-health comm-migrate \
	signature-build signature-test signature-test-documenso signature-up signature-logs signature-rebuild \
	documenso-build documenso-up documenso-logs documenso-status

## Discoverability -----------------------------------------------------------

help:
	@bash scripts/stack.sh help
	@printf '\nAlvos Make adicionais:\n'
	@printf '  check              check-shell + check-compose + check-rls + check-function-search-path + check-route-guards + check-permission-catalog + check-tenant-writes + check-internal-tenant\n'
	@printf '  test               backend + frontend unitário + pipeline de deploy\n'
	@printf '  ci                 checks + coverage + frontend-check + deployment\n'
	@printf '  frontend-check     install + lint + testes + build do frontend\n'
	@printf '  frontend-e2e-ci    Playwright determinístico do CI\n'
	@printf '  test-e2e-journey   bateria E2E full-stack usuário→empresa→equipe→financeiro\n'
	@printf '  test-stack         stack Docker efêmera e smoke de readiness\n'
	@printf '  test-go MODULE=x   testes e coverage de um módulo Go\n'
	@printf '  lint-go MODULE=x   golangci-lint de um módulo Go\n'
	@printf '  lint-backend       golangci-lint em todos os módulos Go\n'
	@printf '  tools              instala ferramentas de CI pinadas em .tools/bin\n'
	@printf '\ntoca-comm / WhatsApp (OpenWA):\n'
	@printf '  comm-build         build Go local do toca-comm (rápido, sem Docker)\n'
	@printf '  comm-test          testes unitários Go do toca-comm\n'
	@printf '  comm-up            build Docker + recria container toca-comm\n'
	@printf '  comm-logs          logs do container toca-comm\n'
	@printf '  comm-health        health check de toca-comm e openwa\n'
	@printf '  comm-openwa-reset  reinicia openwa preservando API key + recria toca-comm\n'
	@printf '  comm-migrate       aplica migrations SQL + reinicia toca-comm\n'
	@printf '  openwa-restart     reinicia apenas o container openwa\n'
	@printf '  openwa-logs        logs do container openwa\n'
	@printf '  openwa-status      status do container openwa\n'
	@printf '\ntoca-signature / Documenso:\n'
	@printf '  signature-build          build Go local do toca-signature (sem Docker)\n'
	@printf '  signature-test           todos os testes unitários de toca-signature\n'
	@printf '  signature-test-documenso testes do pacote documenso (verbose)\n'
	@printf '  signature-rebuild        recompila binário e reinicia container (rápido)\n'
	@printf '  signature-up             build Docker + recria container toca-signature\n'
	@printf '  signature-logs           logs do container toca-signature\n'
	@printf '  documenso-build          build Docker local do Documenso (docker/documenso/Dockerfile)\n'
	@printf '  documenso-up             build Docker + sobe container documenso\n'
	@printf '  documenso-logs           logs do container documenso\n'
	@printf '  documenso-status         status do container documenso\n'
	@printf '\nExemplos:\n'
	@printf '  make up\n'
	@printf '  make comm-up                      # rebuild + deploy apenas o toca-comm\n'
	@printf '  make comm-test                    # testa toca-comm localmente\n'
	@printf '  make comm-openwa-reset            # reinicia openwa sem perder API key\n'
	@printf '  make comm-health                  # health check rápido\n'
	@printf '  make signature-test               # valida toca-signature localmente\n'
	@printf '  make signature-test-documenso     # foco nos testes do webhook Documenso\n'
	@printf '  make signature-rebuild            # recompila e reinicia container rapidamente\n'
	@printf '  make logs SERVICE=toca-financial FOLLOW=0\n'
	@printf '  make build ENV=test SERVICE=gateway\n'
	@printf '  make up SUPABASE_LOCAL=0  # usa Supabase local já iniciado, sem Supabase CLI\n'
	@printf '  make sites-up            # Toka + toca-sites + toca-web local\n'
	@printf '  make sites-public-up     # só site público (sem painel Toka)\n'
	@printf '  make sites-check         # .env, Docker, portas e host local\n'
	@printf '  make sites-smoke         # health do Go/Next + host público\n'
	@printf '  supabase-migration-up    # aplica migrations pendentes no banco local\n'
	@printf '  sites-mail               # abre o Mailpit (convites/OTP local)\n'
	@printf '  make deploy ENV=beta IMAGE_TAG=<sha-completa>\n'
	@printf '  make reset CONFIRM=reset\n'

## Canonical stack interface -------------------------------------------------

doctor:
	@$(STACK) doctor

config:
	@$(STACK) config

build:
	@$(STACK) build

# A successful up ensures images are built unless NO_BUILD=1 (e.g. right after
# `make build`). stack.sh deliberately keeps --no-build in the runtime phase.
up:
	@if [[ "$(NO_BUILD)" != "1" ]]; then \
		$(MAKE) --no-print-directory build; \
	fi
	@if [[ "$(ENVIRONMENT)" == "local" && "$(SUPABASE_LOCAL)" != "0" ]]; then \
		$(MAKE) --no-print-directory supabase-local-start; \
		$(MAKE) --no-print-directory supabase-migration-up; \
	fi
	@$(STACK) up

down:
	@$(STACK) down
	@if [[ "$(ENVIRONMENT)" == "local" && "$(SUPABASE_LOCAL)" != "0" ]]; then \
		$(MAKE) --no-print-directory supabase-local-stop; \
	fi

status:
	@$(STACK) status

ps:
	@$(STACK) ps

logs:
	@$(STACK) logs

restart:
	@$(STACK) restart

deploy:
	@$(STACK) deploy

reset:
	@$(STACK) reset

# Historical `clean` used to delete volumes without confirmation. It is now a
# safe alias and only proceeds with the same explicit reset acknowledgement.
clean: reset

## Structural checks ---------------------------------------------------------

check-shell:
	@bash scripts/stack.sh check-shell

check-compose:
	@bash scripts/stack.sh check-compose

# Every multi-tenant table declared in supabase/migrations must have RLS and at
# least one policy. Intentional exceptions live in the migration allowlist.
check-rls:
	cd scripts/check-migrations-rls && GOWORK=off go test ./... && GOWORK=off go run . -dir ../../supabase/migrations

# Lint `function_search_path_mutable` do Supabase como invariante de build: toda
# função criada por nós precisa de search_path fixo (ver scripts/check-function-search-path).
# É a mesma classe de falha do check-rls: uma migração nova introduz o problema e
# ninguém percebe até o advisor reclamar — ou até alguém explorar o vetor.
check-function-search-path:
	cd scripts/check-function-search-path && GOWORK=off go test ./... && GOWORK=off go run . -dir ../../supabase/migrations

# Invariantes de borda/autorização da revisão de permissões de 2026-09-19:
# a borda não publica /internal (P0/C10), as superfícies de operador rejeitam o
# papel `cliente` e os grupos do portal continuam exigindo-o (P0/A11).
check-route-guards:
	cd scripts/check-route-guards && GOWORK=off go test ./... && GOWORK=off go run . -root ../..

# O catálogo TS de permissões é GERADO de pkg/auth/permission_catalog.go (achado
# A6): drift entre backend e frontend escalava privilégios ao salvar a tela.
check-permission-catalog:
	cd pkg && GOWORK=off go run ./cmd/gen-permission-catalog -check

# Item 36 da revisão de permissões: toda escrita em agregado multi-tenant carrega
# o predicado de tenant na própria sentença (`AND tenant_id = $n`), e não só um
# GetByID escopado antes da escrita.
check-tenant-writes:
	cd scripts/check-tenant-scoped-writes && GOWORK=off go test ./... && GOWORK=off go run . -root ../..

# Toda chamada cliente a uma rota `/internal/` precisa carregar o tenant: desde o
# achado A3 a rota interna resolve o tenant pela credencial e recusa (400) sem
# ele. O defeito já aconteceu — a tela Financeiro do portal do cliente virava 403
# porque a chamada de cobranças saía sem `tenant_id`.
check-internal-tenant:
	cd scripts/check-internal-tenant-param && GOWORK=off go test ./... && GOWORK=off go run . -root ../..

# Serviço que inicializa JWKS precisa da configuração do Supabase no stack local.
# O `toca-mcp` não tinha e o painel de IA anunciava "servidor desconectado"
# (incidente de 2026-09-19) — o sintoma aparecia longe da causa.
check-cors-headers:
	@cd scripts/check-cors-headers && GOWORK=off go run . -root ../..

check-frontend-env:
	@cd scripts/check-frontend-env && GOWORK=off go run . -root ../..

check-internal-caller-key:
	@cd scripts/check-internal-caller-key && GOWORK=off go run . -root ../..

check-jwks-env:
	cd scripts/check-jwks-service-env && GOWORK=off go run . -root ../..

# Permissão do catálogo sem ponto de aplicação é promessa falsa: o admin revoga
# na tela de Permissões, a tela confirma e nada muda (achado A7 da revisão de
# 2026-09-19, remedido no N3 da reauditoria de 2026-09-20). A allowlist de
# permissões de UI/navegação vive no próprio verificador, com o motivo.
check-permission-enforcement:
	cd scripts/check-permission-enforcement && GOWORK=off go test ./... && GOWORK=off go run . -root ../..

# Serviço que checa permissão sem o endereço do core nega TUDO para quem não é
# owner/admin (o middleware nega quando o provider falha). Foi o que aconteceu
# com a agenda do corretor em 2026-09-21: `toca-calendar` (e mais quatro
# serviços) sem `CORE_SERVICE_URL` no compose.
check-core-url:
	cd scripts/check-core-service-url && GOWORK=off go run . -root ../..

check: check-shell check-compose check-rls check-function-search-path check-route-guards check-permission-catalog check-permission-enforcement check-tenant-writes check-internal-tenant check-jwks-env check-internal-caller-key check-internal-keys check-cors-headers check-core-url check-frontend-env check-virus-scan check-help-center

# Par do check-internal-caller-key: aquele garante que a variável
# INTERNAL_CALLER_KEY existe no compose; este roda o validador que confere o
# pareamento REAL (registro x chave apresentada, no arquivo de ambiente do host)
# contra fixtures — incluindo a linha colada que derrubou o envio de assinatura
# em 2026-10-05. O validador é operacional:
#   scripts/check-internal-keys.sh /root/toca-beta/.env.beta
check-internal-keys:
	@bash scripts/check-internal-keys.sh --self-test

# P1-13: o antivírus do funil de uploads é fail-closed no código — sem o
# clamd no compose e o CLAMAV_URL no toca-deal, TODO upload seria recusado.
# Este gate garante que o wiring de produção existe.
check-virus-scan:
	@bash scripts/check-virus-scan.sh

# Central de Ajuda: sincronia manifest × tópicos, links internos e imagens da
# fonte única (toka/src/help/docs) consumida pelo /ajuda e pelo toca-mcp.
check-help-center:
	@node scripts/docs/check-help-center.mjs

# PDF do Guia do Projeto a partir de docs/GUIA-DO-PROJETO.md (Chromium via
# Playwright; sem dependência nova). O PDF é versionado junto do Markdown.
docs-guide-pdf:
	@node scripts/docs/build-guide-pdf.mjs

## Go tests and lint ----------------------------------------------------------

tools: ensure-golangci-lint

ensure-golangci-lint:
	@mkdir -p "$(GOLANGCI_LINT_DIR)"
	@current_go="$$(go env GOVERSION)"; \
	saved_go="$$(cat "$(GOLANGCI_LINT_STAMP)" 2>/dev/null || true)"; \
	if [[ ! -x "$(GOLANGCI_LINT)" || "$$saved_go" != "$$current_go" ]]; then \
		rm -f "$(GOLANGCI_LINT)" "$(GOLANGCI_LINT_STAMP)"; \
		GOBIN="$(GOLANGCI_LINT_DIR)" go install $(GOLANGCI_LINT_PACKAGE)@$(GOLANGCI_LINT_VERSION); \
		printf '%s\n' "$$current_go" > "$(GOLANGCI_LINT_STAMP)"; \
	fi

$(GOLANGCI_LINT): ensure-golangci-lint

test-go:
	@MODULE="$(MODULE)" bash scripts/stack.sh test-go

test-backend:
	@bash scripts/stack.sh test-backend

# Kept per-module so CI can provision golangci-lint once and fan out safely.
lint-go: ensure-golangci-lint
	@PATH="$(GOLANGCI_LINT_DIR):$$PATH" MODULE="$(MODULE)" \
		GOLANGCI_TIMEOUT="$${GOLANGCI_TIMEOUT:-5m}" bash scripts/stack.sh lint-go

lint-backend:
	@set -eu; \
	for mod in $(GO_MODULES); do \
		$(MAKE) --no-print-directory lint-go MODULE="$$mod"; \
	done

## Frontend ------------------------------------------------------------------

frontend-install:
	cd toka && pnpm install --frozen-lockfile

frontend-lint: frontend-install
	cd toka && pnpm lint

frontend-test: frontend-install
	cd toka && pnpm test

frontend-build: frontend-install
	cd toka && pnpm build:ci

frontend-e2e-ci: frontend-install
	cd toka && pnpm test:e2e:ci

frontend-check: frontend-lint frontend-test frontend-build

frontend-playwright-install: frontend-install
	cd toka && pnpm exec playwright install --with-deps chromium

# Blocking HMR server retained for local frontend-only development.
frontend: frontend-install
	cd toka && pnpm dev

## Deployment pipeline tests -------------------------------------------------

test-release:
	bash scripts/deployment/release_test.sh

test-release-rolling:
	bash scripts/deployment/release_rolling_test.sh

test-migration-gate:
	bash scripts/deployment/migration-gate_test.sh

test-deployment-pipeline:
	bash scripts/deployment/deploy-environment_test.sh

test-deploy-wrapper:
	bash scripts/deployment/deploy-hostinger_test.sh

test-smoke-production:
	bash scripts/deployment/smoke-production_test.sh

test-docker-guard:
	bash scripts/deployment/docker-guard_test.sh

test-deployment: test-release test-release-rolling test-migration-gate test-deployment-pipeline test-deploy-wrapper test-smoke-production test-docker-guard

test-stack:
	bash scripts/test-stack.sh

# The deterministic Playwright suite is the supported isolated E2E gate.
test-e2e: frontend-e2e-ci

# Compatibility target: retain both the isolated stack smoke and the
# deterministic Playwright journeys, so old callers do not silently lose UI
# coverage.
test-e2e-isolated: test-stack frontend-e2e-ci

# End-to-end full-stack journey against the running local stack (or explicit
# E2E_BASE_URL/E2E_API_URL): user signup -> company -> invite/add users ->
# deal/contract -> rent/sale charges, transfers, payouts & accounting reports.
test-e2e-journey: frontend-install
	cd toka && pnpm test:e2e:journey

test: test-backend frontend-test test-deployment

ci: check test-coverage-gate lint-backend frontend-check test-deployment

## Hostinger release entrypoints ---------------------------------------------

build-beta:
	@$(MAKE) --no-print-directory build ENVIRONMENT=beta IMAGE_TAG="$(IMAGE_TAG)" SERVICE="$(SERVICE)"

build-prod:
	@$(MAKE) --no-print-directory build ENVIRONMENT=prod IMAGE_TAG="$(IMAGE_TAG)" SERVICE="$(SERVICE)"

deploy-beta:
	@$(MAKE) --no-print-directory deploy ENVIRONMENT=beta IMAGE_TAG="$(IMAGE_TAG)"

deploy-prod:
	@$(MAKE) --no-print-directory deploy ENVIRONMENT=prod IMAGE_TAG="$(IMAGE_TAG)"

# Internal build alias retained for operators and older automation.
hostinger-build:
	@$(STACK) build

# Internal remote release entrypoint. deploy-hostinger.sh invokes this exact
# function after publishing and attesting the immutable source snapshot.
hostinger-deploy:
	./scripts/deployment/deploy-environment.sh $(ENVIRONMENT) $(IMAGE_TAG)

## Sites local stack (ADR 0006) ---------------------------------------------

# Interface única para a vitrine local. Lê WEB_PORT/SITES_PORT/
# PUBLIC_SITE_HOST_SUFFIX do .env; o padrão do toca-web é 3002 para não colidir
# com o Toka (3000) nem com o Grafana (3001).
SITES_STACK = SITES_SLUG="$(SITES_SLUG)" \
	SITES_PANEL="$(SITES_PANEL)" \
	SITES_HOSTS_APPLY="$(SITES_HOSTS_APPLY)" \
	ENV_FILE="$(ENV_FILE)" \
	SUPABASE_LOCAL="$(SUPABASE_LOCAL)" \
	bash scripts/local/sites.sh

sites-check:
	@$(SITES_STACK) check

# Stack completa (Toka + gateway + toca-sites + toca-web). Use SITES_PANEL=0
# para subir apenas o site público e a cadeia core/crm/rabbit.
sites-up:
	@$(SITES_STACK) up

sites-public-up:
	@$(MAKE) --no-print-directory sites-up SITES_PANEL=0

sites-down:
	@$(SITES_STACK) down

sites-status:
	@$(SITES_STACK) status

sites-logs:
	@$(SITES_STACK) logs

sites-smoke:
	@$(SITES_STACK) smoke

sites-url:
	@$(SITES_STACK) urls

sites-hosts:
	@$(SITES_STACK) hosts

sites-migrate:
	@$(SITES_STACK) migrate

sites-mail:
	@printf 'Mailpit local (convites/OTP): http://localhost:54324\n'
	@(command -v open >/dev/null 2>&1 && open http://localhost:54324) || \
		(command -v xdg-open >/dev/null 2>&1 && xdg-open http://localhost:54324) || true

sites-reset:
	@[[ "$(CONFIRM)" == "reset" ]] || { \
		printf 'sites-reset remove containers e volumes da stack local. Reexecute com CONFIRM=reset.\n' >&2; \
		exit 2; \
	}
	@$(MAKE) --no-print-directory reset ENVIRONMENT=local CONFIRM=reset

## Backward-compatible local aliases ----------------------------------------

run:
	@$(MAKE) --no-print-directory up ENVIRONMENT=local SERVICE="$(SERVICE)"

stop:
	@$(MAKE) --no-print-directory down ENVIRONMENT=local

dev-up:
	@$(MAKE) --no-print-directory up ENVIRONMENT=local SERVICE="$(SERVICE)"

dev-down:
	@$(MAKE) --no-print-directory down ENVIRONMENT=local

local-run:
	@$(MAKE) --no-print-directory up ENVIRONMENT=local SERVICE="$(SERVICE)"

local-stop:
	@$(MAKE) --no-print-directory down ENVIRONMENT=local

local-logs:
	@$(MAKE) --no-print-directory logs ENVIRONMENT=local SERVICE="$(SERVICE)" TAIL="$(TAIL)" FOLLOW="$(FOLLOW)"

restart-service:
	@$(MAKE) --no-print-directory restart ENVIRONMENT=local SERVICE="$(SERVICE)"

run-frontend:
	@$(MAKE) --no-print-directory up ENVIRONMENT=local SERVICE=toka-frontend

# The AI chain is part of the supported stack; these names remain aliases.
build-experimental:
	@$(MAKE) --no-print-directory build ENVIRONMENT=local

run-experimental:
	@$(MAKE) --no-print-directory up ENVIRONMENT=local

## Supabase CLI helpers -------------------------------------------------------

supabase-local-start:
	@printf 'Starting local Supabase stack...\n'
	@mkdir -p "$(SUPABASE_HOME)"
	$(SUPABASE) start

supabase-local-stop:
	@printf 'Stopping local Supabase stack...\n'
	@mkdir -p "$(SUPABASE_HOME)"
	$(SUPABASE) stop

supabase-local-status:
	@printf 'Supabase local status:\n'
	@mkdir -p "$(SUPABASE_HOME)"
	$(SUPABASE) status

# Aplica as migrations pendentes de supabase/migrations no banco local já
# iniciado (o `supabase start` só aplica na primeira inicialização do volume).
supabase-migration-up:
	@printf 'Aplicando migrations locais do Supabase...\n'
	@mkdir -p "$(SUPABASE_HOME)"
	$(SUPABASE) migration up

## OpenWA / WhatsApp ----------------------------------------------------------
# O serviço openwa sobe junto com a stack em todos os ambientes (make up,
# make up ENV=local SUPABASE_LOCAL=0, make build-beta, etc.).
# O profile "openwa" é ativado automaticamente pelo stack.sh.
#
# Variáveis necessárias no .env do ambiente:
#   OPENWA_BASE_URL       URL interna do container openwa (hardcoded: http://openwa:2785)
#   OPENWA_API_KEY        chave admin (>= 32 chars, mapeada para API_MASTER_KEY no openwa)
#   OPENWA_WEBHOOK_SECRET secret HMAC-SHA256 (>= 16 chars) para eventos inbound
#
# Em local, ambas as credenciais vêm pré-configuradas (.env.example e compose).
# Para desabilitar o canal, remova/esvazie OPENWA_BASE_URL no compose (toca-comm responde 503).

openwa-restart: ## Reinicia apenas o container openwa sem derrubar a stack
	@$(STACK) restart SERVICE=openwa

openwa-logs: ## Acompanha logs do serviço openwa
	@$(STACK) logs SERVICE=openwa

openwa-status: ## Mostra estado do container openwa
	@$(STACK) status SERVICE=openwa

## toca-comm / WhatsApp — build, deploy e teste rápido ---------------------
# Fluxo recomendado de desenvolvimento:
#   make comm-build         → compila toca-comm (Go GOWORK=off) localmente
#   make comm-up            → build Docker + recria container toca-comm
#   make comm-test          → testes unitários Go do módulo toca-comm
#   make comm-logs          → acompanha logs do container
#   make comm-openwa-reset  → salva API key, recria openwa, restaura API key
#
# Usado no pipeline de CI:
#   make comm-build && make comm-test  (sem Docker)

## Verifica se o build Go do toca-comm está limpo (sem Docker).
comm-build: ## Build Go local do toca-comm (rápido, sem Docker)
	@printf '[comm] Compilando toca-comm (GOWORK=off)...\n'
	@cd toca-comm && GOWORK=off go build ./... && printf '[comm] Build OK\n'

## Testa o módulo toca-comm localmente (sem Docker).
comm-test: ## Testes unitários Go do toca-comm
	@printf '[comm] Rodando testes do toca-comm...\n'
	@cd toca-comm && GOWORK=off go test ./... -count=1 -timeout 120s && printf '[comm] Testes OK\n'

## Build Docker + recria container toca-comm (mantém openwa e demais serviços).
comm-up: comm-build ## Build Docker + deploy do container toca-comm
	@printf '[comm] Construindo imagem Docker toca-comm...\n'
	@docker compose -f docker-compose.yml --env-file .env build toca-comm --progress=plain
	@printf '[comm] Recriando container toca-comm...\n'
	@docker compose -f docker-compose.yml --env-file .env up toca-comm -d --no-build --force-recreate
	@printf '[comm] Container toca-comm iniciado. Aguardando health check...\n'
	@timeout 30 bash -c 'until curl -sf http://localhost:8086/health >/dev/null; do sleep 1; done' \
		&& printf '[comm] ✅ toca-comm healthy\n' \
		|| printf '[comm] ⚠️  health check não respondeu em 30s — verifique: make comm-logs\n'

## Acompanha logs do container toca-comm.
comm-logs: ## Logs do container toca-comm (FOLLOW=0 para não seguir)
	@$(STACK) logs SERVICE=toca-comm

## Salva API key → recria openwa → restaura → recria toca-comm.
# Use quando o container openwa morreu ou a sessão foi perdida.
comm-openwa-reset: ## Reinicia openwa preservando a API key e recria toca-comm
	@printf '[comm] Verificando API key atual do OpenWA...\n'
	@_env_key=$$({ grep -E '^OPENWA_API_KEY=' .env 2>/dev/null || true; } | head -n1 | cut -d= -f2-); \
	_key=$$(docker compose -f docker-compose.yml --env-file .env exec -T openwa cat /app/data/.api-key 2>/dev/null || echo ""); \
	if [[ -z "$$_env_key" && -n "$$_key" ]]; then \
		printf '[comm] Preenchendo OPENWA_API_KEY no .env a partir de /app/data/.api-key...\n'; \
		if grep -q '^OPENWA_API_KEY=' .env 2>/dev/null; then \
			sed -i.bak "s|^OPENWA_API_KEY=.*|OPENWA_API_KEY=$$_key|" .env && rm -f .env.bak; \
		else \
			printf '\nOPENWA_API_KEY=%s\n' "$$_key" >> .env; \
		fi; \
	elif [[ -n "$$_env_key" && -n "$$_key" && "$$_env_key" != "$$_key" ]]; then \
		printf '[comm] ⚠️  OPENWA_API_KEY do .env difere de /app/data/.api-key no volume openwa_data.\n'; \
		printf '[comm]    OpenWA só semeia API_MASTER_KEY quando api_keys está vazia; remova main.sqlite/.api-key se quiser re-semear com o .env.\n'; \
	elif [[ -z "$$_key" ]]; then \
		printf '[comm] ℹ️  Container openwa sem /app/data/.api-key; vai semear API_MASTER_KEY na subida.\n'; \
	fi
	@printf '[comm] Recriando container openwa...\n'
	@docker compose -f docker-compose.yml --env-file .env --profile openwa up openwa -d --force-recreate
	@printf '[comm] Aguardando openwa ficar healthy (60s)...\n'
	@deadline=$$((SECONDS + 60)); \
	until curl -sf http://localhost:2785/api/health >/dev/null; do \
		if (( SECONDS >= deadline )); then \
			printf '[comm] ❌ openwa não ficou healthy — verifique: make openwa-logs\n'; \
			exit 1; \
		fi; \
		sleep 2; \
	done; \
	printf '[comm] ✅ openwa healthy\n'
	@printf '[comm] Recriando toca-comm para reconectar...\n'
	@docker compose -f docker-compose.yml --env-file .env up toca-comm -d --no-build --force-recreate
	@printf '[comm] ✅ Reinicialização completa. Acesse /configuracoes para escanear QR.\n'

## Verifica conectividade end-to-end: health checks de toca-comm e openwa.
comm-health: ## Health check rápido de toca-comm e openwa
	@printf '[comm] toca-comm /health/deep: '
	@curl -sf http://localhost:8086/health/deep | python3 -m json.tool 2>/dev/null \
		|| curl -sf http://localhost:8086/health/deep || printf 'OFFLINE\n'
	@printf '[comm] openwa /api/health: '
	@curl -sf http://localhost:2785/api/health | python3 -m json.tool 2>/dev/null \
		|| curl -sf http://localhost:2785/api/health || printf 'OFFLINE\n'

## Aplica as migrations do supabase e recria o toca-comm.
comm-migrate: ## Aplica migrations + reinicia toca-comm
	@printf '[comm] Aplicando migrations pendentes...\n'
	@$(MAKE) --no-print-directory supabase-migration-up
	@printf '[comm] Recriando toca-comm...\n'
	@docker compose -f docker-compose.yml --env-file .env up toca-comm -d --no-build --force-recreate
	@printf '[comm] ✅ Migrations aplicadas e toca-comm reiniciado\n'

## toca-signature / Documenso — build, deploy e teste rápido -----------------
#
#   make signature-build         → compila toca-signature (Go GOWORK=off) localmente
#   make signature-test          → todos os testes unitários de toca-signature
#   make signature-test-documenso → apenas pacote documenso (webhook/tipos/mapping)
#   make signature-up            → build Docker + recria container toca-signature
#   make signature-rebuild       → recompila, copia binário e reinicia container
#   make signature-logs          → logs do container toca-signature
#
# Exemplo de uso rápido:
#   make signature-test                    # valida sem Docker
#   make signature-test-documenso          # foco no Documenso webhook
#   make signature-rebuild                 # deploy imediato sem rebuild Docker completo

signature-build: ## Build Go local do toca-signature (rápido, sem Docker)
	@printf '[signature] Compilando toca-signature (GOWORK=off)...\n'
	@cd toca-signature && GOWORK=off go build ./... && printf '[signature] Build OK\n'

signature-test: ## Testes unitários Go do toca-signature (todos os pacotes)
	@printf '[signature] Rodando todos os testes...\n'
	@cd toca-signature && GOWORK=off go test ./... -count=1 -timeout 120s \
		&& printf '[signature] ✅ Todos os testes passaram\n'

signature-test-documenso: ## Testes do pacote documenso: webhook, tipos, mapeamento (verbose)
	@printf '[signature] Rodando testes documenso (verbose)...\n'
	@cd toca-signature && GOWORK=off go test ./internal/documenso/... -v -count=1 -timeout 60s \
		&& printf '[signature] ✅ documenso OK\n'

signature-up: signature-build ## Build Docker + deploy do container toca-signature
	@printf '[signature] Construindo imagem Docker toca-signature...\n'
	@docker compose -f docker-compose.yml --env-file .env build toca-signature --progress=plain
	@printf '[signature] Recriando container toca-signature...\n'
	@docker compose -f docker-compose.yml --env-file .env up toca-signature -d --no-build --force-recreate
	@printf '[signature] Container toca-signature iniciado. Aguardando health check...\n'
	@timeout 30 bash -c 'until curl -sf http://localhost:8093/health > /dev/null; do sleep 1; done' \
		&& printf '[signature] ✅ toca-signature healthy\n' \
		|| printf '[signature] ⚠️  health check não respondeu em 30s — verifique: make signature-logs\n'

## Recompila o binário Go, copia para o container e reinicia (mais rápido que signature-up).
## Útil para iterar rapidamente sem rebuildar a imagem Docker completa.
signature-rebuild: ## Recompila binário Go e reinicia container toca-signature
	@printf '[signature] Compilando binário para linux/arm64...\n'
	@cd toca-signature && GOWORK=off CGO_ENABLED=0 GOOS=linux GOARCH=arm64 \
		go build -mod=readonly -o /tmp/toca-signature ./cmd/server/
	@printf '[signature] Copiando binário para container...\n'
	@docker cp /tmp/toca-signature toca-toca-signature-1:/app/server
	@printf '[signature] Reiniciando container...\n'
	@docker restart toca-toca-signature-1
	@printf '[signature] Aguardando health check...\n'
	@timeout 20 bash -c 'until curl -sf http://localhost:8093/health > /dev/null; do sleep 1; done' \
		&& printf '[signature] ✅ toca-signature reiniciado e healthy\n' \
		|| printf '[signature] ⚠️  health check não respondeu em 20s — verifique: make signature-logs\n'

signature-logs: ## Logs do container toca-signature (FOLLOW=0 para não seguir)
	@$(STACK) logs SERVICE=toca-signature

documenso-build: ## Build Docker local do Documenso (docker/documenso/Dockerfile)
	@$(STACK) build SERVICE=documenso

documenso-up: documenso-build ## Build Docker + sobe/recria container documenso
	@$(STACK) up SERVICE=documenso

documenso-logs: ## Logs do container documenso (FOLLOW=0 para não seguir)
	@$(STACK) logs SERVICE=documenso

documenso-status: ## Status do container documenso
	@$(STACK) status SERVICE=documenso

## Documentation and coverage ------------------------------------------------

swagger-all:
	@printf 'Generating Swagger docs for all services...\n'
	@cd toca-auth && make swagger
	@cd toca-comm && make swagger
	@cd toca-core && make swagger
	@cd toca-crm && make swagger
	@cd toca-deal && make swagger
	@cd toca-financial && make swagger
	@cd toca-ops && make swagger
	@cd toca-calendar && make swagger
	@printf 'Done!\n'

test-coverage:
	@set -eu; : > coverage-summary.txt; \
	for mod in $(GO_MODULES); do \
		printf '==> %s\n' "$$mod"; \
		(cd "$$mod" && GOWORK=off go test -coverprofile=cover.out -covermode=atomic ./...); \
		pct=$$(cd "$$mod" && GOWORK=off go tool cover -func=cover.out | awk '/^total:/ { gsub("%", "", $$3); print $$3 }'); \
		test -n "$$pct"; \
		printf '%s %s\n' "$$mod" "$$pct" >> coverage-summary.txt; \
	done
	@printf '\nPer-module coverage:\n'
	@cat coverage-summary.txt

test-coverage-gate: test-coverage
	@set -eu; \
	while read -r mod actual; do \
		bash scripts/check-coverage-baseline.sh "$$mod" "$$actual" "$(COVERAGE_BASELINES)"; \
	done < coverage-summary.txt
