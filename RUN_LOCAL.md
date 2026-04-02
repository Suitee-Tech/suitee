# Rodar localmente (E2E)

## 1) Subir infraestrutura + microsserviços (Docker)

```bash
cp .env.example .env
make run
```

Verifique o gateway:

```bash
curl http://localhost:8080/health
```

## 2) (Opcional) Popular dados mock

```bash
make dev-mock
```

## 3) Frontend

### Opção A — Local (Vite)

```bash
cd toka
npm i
npm run dev
```

Abra: http://localhost:5173

### Opção B — Docker (mesma origem com proxy)

```bash
make run-frontend
```

Abra: http://localhost:3000

## 4) Smoke test rápido (API)

```bash
chmod +x scripts/smoke-test.sh
./scripts/smoke-test.sh
```

## 5) Testes E2E (Playwright)

Com o stack rodando:

```bash
make test-e2e
```

Ou com bancos isolados (usa `docker-compose.test.yml`):

```bash
make test-e2e-isolated
```

