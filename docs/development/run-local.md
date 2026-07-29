# Rodar localmente (E2E)

## 1) Subir infraestrutura + microsserviços (Docker)

```bash
cp .env.example .env
make doctor ENV=local
make up ENV=local
```

Verifique o gateway:

```bash
curl http://localhost:8080/health
```

## 2) Frontend

### Opção A — Local (Vite)

```bash
make frontend-install
cd toka && pnpm dev
```

Abra: http://localhost:5173

### Opção B — Docker (mesma origem com proxy)

```bash
make up ENV=local
```

Esse comando, já usado no passo 1, inclui o frontend. Abra:
http://localhost:3000.

## 3) Smoke test rápido (API)

```bash
chmod +x scripts/smoke-test.sh
./scripts/smoke-test.sh
```

## 4) Testes E2E (Playwright)

O gate determinístico inicia o próprio frontend de teste e não depende de
serviços hospedados:

```bash
make test-e2e
```

Para validar a inicialização integrada dos containers com Postgres local:

```bash
make test-stack
```

Consulte a [interface completa de build, testes e
deploy](./build-test-deploy.md) para beta, produção, logs por serviço e limpeza
segura.
