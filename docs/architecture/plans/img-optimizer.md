# Plano: Otimização de Imagens com imgproxy + MinIO

> **Status:** referência histórica parcialmente implementada; confirme o estado canônico em `docs/TODO.md` e no código atual.

## Contexto

A plataforma Toca (Suitee) não tem nenhuma otimização de imagens hoje: arquivos são armazenados no MinIO no tamanho e formato originais, servidos com `<img>` tags simples sem lazy loading, sem WebP, sem redimensionamento. O objetivo é adicionar processamento on-the-fly via **imgproxy** — servindo imagens WebP com tamanho certo para cada contexto — além de otimizar os assets estáticos do bundle Vite. Nenhuma alteração no backend Go é necessária.

---

## Arquitetura

```
Browser → https://media.suitee.com.br/insecure/rs:fill:400:400/q:80/plain/s3://toca-avatars/abc.jpg@webp
           (Traefik TLS → imgproxy container)
                       ↓
                  MinIO (S3 API interno — Docker network)
```

- **imgproxy** lê diretamente do MinIO via protocolo S3 (sem passar pelo Gateway)
- `IMGPROXY_ALLOWED_SOURCES=s3://` impede SSRF (só processa objetos do MinIO próprio)
- Modo `insecure` (sem HMAC) é seguro porque o allowed sources restringe a origem
- Frontend transforma as URLs raw do backend em URLs imgproxy antes de renderizar

---

## Arquivos a Modificar

| Arquivo | Mudança |
|---------|---------|
| `docker-compose.yml` | Adicionar serviço `imgproxy` |
| `docker-compose.prod.yml` | Adicionar serviço `imgproxy` com labels Traefik |
| `.env.example` | Adicionar vars imgproxy |
| `toka/.env.example` | Adicionar `VITE_IMGPROXY_URL` |
| `toka/nginx.conf` | Adicionar `.webp`/`.avif` ao bloco de cache |
| `toka/vite.config.ts` | Adicionar `vite-plugin-image-optimizer` |
| `toka/package.json` | Adicionar `vite-plugin-image-optimizer` como devDependency |
| `toka/src/app/components/figma/ImageWithFallback.tsx` | lazy loading + prop `imgproxy` |

## Arquivo a Criar

| Arquivo | Conteúdo |
|---------|---------|
| `toka/src/app/services/imgproxy.ts` | `extractS3Path()` + `getImgproxyUrl()` |

**Nenhum arquivo Go é alterado.**

---

## Passo 1 — Serviço imgproxy no Docker

### `docker-compose.yml` (dev) — adicionar após o serviço `minio`:

```yaml
  imgproxy:
    image: darthsim/imgproxy:latest
    container_name: toca-imgproxy
    ports:
      - "8090:8080"
    environment:
      - IMGPROXY_BIND=:8080
      - IMGPROXY_USE_S3=true
      - IMGPROXY_S3_ENDPOINT=http://minio:9000
      - IMGPROXY_S3_REGION=${S3_REGION:-us-east-1}
      - IMGPROXY_S3_FORCE_PATH_STYLE=true        # necessário para MinIO
      - AWS_ACCESS_KEY_ID=${S3_ACCESS_KEY:-minioadmin}
      - AWS_SECRET_ACCESS_KEY=${S3_SECRET_KEY:-minioadmin}
      - IMGPROXY_ALLOWED_SOURCES=s3://            # bloqueia SSRF
      - IMGPROXY_CONCURRENCY=4                    # limita CPU no VPS
      - IMGPROXY_MAX_SRC_RESOLUTION=25            # megapixels max (evita OOM)
      - IMGPROXY_DOWNLOAD_TIMEOUT=10
      - IMGPROXY_WRITE_TIMEOUT=20
    mem_limit: 512m
    depends_on:
      - minio
    healthcheck:
      test: ["CMD", "wget", "-q", "--tries=1", "--spider", "http://localhost:8080/health"]
      interval: 15s
      timeout: 5s
      retries: 3
      start_period: 10s
    restart: unless-stopped
    networks:
      - toca-network
```

### `docker-compose.prod.yml` — adicionar após o serviço `minio`:

```yaml
  imgproxy:
    image: darthsim/imgproxy:latest
    container_name: toca-imgproxy
    environment:
      - IMGPROXY_BIND=:8080
      - IMGPROXY_USE_S3=true
      - IMGPROXY_S3_ENDPOINT=http://minio:9000
      - IMGPROXY_S3_REGION=${S3_REGION:-us-east-1}
      - IMGPROXY_S3_FORCE_PATH_STYLE=true
      - AWS_ACCESS_KEY_ID=${S3_ACCESS_KEY}
      - AWS_SECRET_ACCESS_KEY=${S3_SECRET_KEY}
      - IMGPROXY_ALLOWED_SOURCES=s3://
      - IMGPROXY_CONCURRENCY=4
      - IMGPROXY_MAX_SRC_RESOLUTION=25
      - IMGPROXY_DOWNLOAD_TIMEOUT=10
      - IMGPROXY_WRITE_TIMEOUT=20
    mem_limit: 512m
    depends_on:
      - minio
    restart: unless-stopped
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.imgproxy.rule=Host(`media.suitee.com.br`)"
      - "traefik.http.routers.imgproxy.entrypoints=websecure"
      - "traefik.http.routers.imgproxy.tls.certresolver=myresolver"
      - "traefik.http.services.imgproxy.loadbalancer.server.port=8080"
    networks:
      - toca-network
```

> **Pré-requisito DNS**: Criar registro `A` para `media.suitee.com.br` apontando para o IP do VPS antes do deploy.

---

## Passo 2 — Variáveis de Ambiente

### `.env.example` — adicionar na seção de storage:

```dotenv
# imgproxy (reutiliza S3_ACCESS_KEY e S3_SECRET_KEY já definidos acima)
IMGPROXY_S3_REGION=us-east-1
# Se adotar URLs assinadas no futuro:
# IMGPROXY_KEY=<hex-32-bytes>
# IMGPROXY_SALT=<hex-32-bytes>
```

### `toka/.env.example` — adicionar:

```dotenv
# URL pública do imgproxy (dev: http://localhost:8090 | prod: https://media.suitee.com.br)
# Deixar vazio para desabilitar imgproxy e servir imagens originais.
VITE_IMGPROXY_URL=http://localhost:8090
```

---

## Passo 3 — URL Utility no Frontend

### Criar `toka/src/app/services/imgproxy.ts`:

```typescript
const IMGPROXY_URL = import.meta.env.VITE_IMGPROXY_URL as string | undefined;

export interface ImgproxyOptions {
  width?: number;
  height?: number;
  quality?: number;         // 1–100, padrão 80
  resizingType?: 'fill' | 'fit' | 'crop' | 'pad';
}

/**
 * Converte uma URL MinIO/uploads para o formato s3://bucket/key.
 * Retorna null para: SVGs, data URIs, blob URLs, bucket toca-documents (privado).
 */
export function extractS3Path(rawUrl: string): string | null {
  if (!rawUrl) return null;
  if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) return null;
  if (rawUrl.endsWith('.svg') || rawUrl.includes('.svg?')) return null;
  // Bucket privado — usa presigned URLs, não imgproxy
  if (rawUrl.includes('toca-documents')) return null;

  const MINIO_HOSTS = ['minio:9000', 'localhost:9000', '127.0.0.1:9000'];

  try {
    // Normaliza /uploads/bucket/key para URL completa
    const base = rawUrl.startsWith('/') ? `http://placeholder${rawUrl}` : rawUrl;
    const parsed = new URL(base);
    const hostPort = `${parsed.hostname}${parsed.port ? ':' + parsed.port : ''}`;

    // Padrão 1: http://minio:9000/bucket/key ou http://localhost:9000/bucket/key
    if (MINIO_HOSTS.includes(hostPort)) {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2) {
        const [bucket, ...keyParts] = parts;
        return `s3://${bucket}/${encodeURIComponent(keyParts.join('/'))}`;
      }
    }

    // Padrão 2: /uploads/bucket/key ou https://api.suitee.com.br/uploads/bucket/key
    const uploadsMatch = parsed.pathname.match(/^\/uploads\/([^/]+)\/(.+)$/);
    if (uploadsMatch) {
      return `s3://${uploadsMatch[1]}/${encodeURIComponent(uploadsMatch[2])}`;
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Retorna URL imgproxy para a imagem, com WebP e resize.
 * Faz fallback para a URL original se VITE_IMGPROXY_URL não está configurado
 * ou se a URL não mapeia para um recurso MinIO público.
 */
export function getImgproxyUrl(
  rawUrl: string,
  options: ImgproxyOptions = {}
): string {
  if (!rawUrl || !IMGPROXY_URL) return rawUrl;

  const s3Path = extractS3Path(rawUrl);
  if (!s3Path) return rawUrl;

  const { width = 0, height = 0, quality = 80, resizingType = 'fill' } = options;
  const base = IMGPROXY_URL.replace(/\/$/, '');
  const opts = `rs:${resizingType}:${width}:${height}/q:${quality}`;

  // /insecure/{opts}/plain/{s3://bucket/key}@webp
  return `${base}/insecure/${opts}/plain/${s3Path}@webp`;
}
```

---

## Passo 4 — ImageWithFallback

### `toka/src/app/components/figma/ImageWithFallback.tsx` — substituir completamente:

```tsx
import React, { useState } from 'react'
import { getImgproxyUrl, ImgproxyOptions } from '../../services/imgproxy'

const ERROR_IMG_SRC =
  'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iODgiIGhlaWdodD0iODgiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIgc3Ryb2tlPSIjMDAwIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBvcGFjaXR5PSIuMyIgZmlsbD0ibm9uZSIgc3Ryb2tlLXdpZHRoPSIzLjciPjxyZWN0IHg9IjE2IiB5PSIxNiIgd2lkdGg9IjU2IiBoZWlnaHQ9IjU2IiByeD0iNiIvPjxwYXRoIGQ9Im0xNiA1OCAxNi0xOCAzMiAzMiIvPjxjaXJjbGUgY3g9IjUzIiBjeT0iMzUiIHI9IjciLz48L3N2Zz4KCg=='

export interface ImageWithFallbackProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  /**
   * Opções de resize/qualidade para imgproxy.
   * Se fornecido e VITE_IMGPROXY_URL estiver configurado, a imagem é
   * servida como WebP no tamanho especificado.
   * Omita para não usar imgproxy (ex: SVGs passados diretamente via src).
   */
  imgproxy?: ImgproxyOptions
}

export function ImageWithFallback({
  src,
  alt,
  style,
  className,
  imgproxy: imgproxyOpts,
  loading = 'lazy',
  decoding = 'async',
  ...rest
}: ImageWithFallbackProps) {
  const resolvedSrc =
    src && imgproxyOpts !== undefined ? getImgproxyUrl(src, imgproxyOpts) : src

  const [didError, setDidError] = useState(false)

  if (didError) {
    return (
      <div
        className={`inline-block bg-muted text-center align-middle ${className ?? ''}`}
        style={style}
      >
        <div className="flex items-center justify-center w-full h-full">
          <img src={ERROR_IMG_SRC} alt="Error loading image" {...rest} data-original-url={src} />
        </div>
      </div>
    )
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={className}
      style={style}
      loading={loading}
      decoding={decoding}
      onError={() => setDidError(true)}
      {...rest}
    />
  )
}
```

### Call sites prioritários (migrar um por um, de menor para maior risco):

| Arquivo | Elemento | Dimensões sugeridas |
|---------|---------|---------------------|
| `toka/src/app/components/CompanyLogo.tsx` | Logo da empresa | `{ width: 160, height: 80, resizingType: 'fit' }` |
| `toka/src/app/components/UserAvatar.tsx` | Avatar do usuário | `{ width: 64, height: 64 }` |
| `toka/src/app/components/EsteiraDealDetails.tsx` | Avatar do cliente no deal | `{ width: 48, height: 48 }` |
| `toka/src/app/pages/PortalBuscar.tsx` | Imagem do imóvel | `{ width: 600, height: 400 }` |
| `toka/src/app/pages/PortalDashboard.tsx` | Imagens do portal | `{ width: 400, height: 300 }` |
| `toka/src/app/components/Messages.tsx` | Imagens em anexos | `{ width: 280, height: 200 }` (só para image/*) |

> **Nota**: Imagens em `Messages.tsx` precisam de verificação de content-type antes de aplicar imgproxy. Não aplicar para anexos PDF.

---

## Passo 5 — Assets Estáticos (Vite)

### Instalar:
```bash
pnpm add -D vite-plugin-image-optimizer
```

### `toka/vite.config.ts` — adicionar plugin:

```typescript
import { defineConfig } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { ViteImageOptimizer } from 'vite-plugin-image-optimizer'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ViteImageOptimizer({
      png:  { quality: 80 },
      jpg:  { quality: 80 },
      jpeg: { quality: 80 },
      webp: { lossless: false, quality: 80 },
      logStats: true,
    }),
  ],
  // ... resto inalterado
})
```

> Não usar `vite-imagetools` — exigiria mudar todos os imports de imagem. `vite-plugin-image-optimizer` funciona transparentemente em build-time sem alterar imports.

---

## Passo 6 — nginx.conf

Adicionar `.webp` e `.avif` ao bloco de cache de assets estáticos (linha 25):

```nginx
# Antes:
location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|webmanifest)$ {

# Depois:
location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|webp|avif|woff|woff2|webmanifest)$ {
```

---

## Verificação

### Dev

```bash
# 1. Subir imgproxy
docker compose up -d imgproxy
docker compose logs imgproxy --tail=20
# Esperado: "Starting the server..."

# 2. Testar acesso ao MinIO via imgproxy
# (após upload de uma imagem de teste no MinIO console http://localhost:9001)
curl -v "http://localhost:8090/insecure/rs:fill:100:100/q:80/plain/s3://toca-avatars/SEU_ARQUIVO@webp"
# Esperado: HTTP 200, Content-Type: image/webp

# 3. Confirmar bloqueio SSRF
curl -v "http://localhost:8090/insecure/rs:fill:100:100/plain/https://example.com/foto.jpg"
# Esperado: HTTP 403 — "Forbidden source"
```

### Produção

```bash
# DNS deve resolver antes do deploy
dig A media.suitee.com.br   # deve retornar o IP do VPS

# Após deploy:
curl -v https://media.suitee.com.br/health
# HTTP 200, {"status":"ok"}

curl -v "https://media.suitee.com.br/insecure/rs:fill:200:200/q:80/plain/s3://toca-avatars/CHAVE@webp"
# HTTP 200, Content-Type: image/webp

# Verificar que docs privados ainda funcionam via presigned URL (não via imgproxy)
# Abrir visualizador de documento em /deals — deve usar URL assinada MinIO, não media.suitee.com.br
```

---

## Ordem de Implementação

1. Criar `toca/src/app/services/imgproxy.ts` (sem efeito até usar)
2. Adicionar imgproxy ao `docker-compose.yml` e testar localmente
3. Atualizar `toka/.env.example` e `.env.example`
4. Atualizar `ImageWithFallback` (backward-compatible — prop `imgproxy` é opt-in)
5. Migrar call sites um a um, começando por `CompanyLogo` → `UserAvatar` → portais → mensagens
6. Instalar `vite-plugin-image-optimizer`, atualizar `vite.config.ts`, rodar `pnpm build`
7. Atualizar `toka/nginx.conf`
8. Adicionar imgproxy ao `docker-compose.prod.yml`
9. Criar registro DNS `A` para `media.suitee.com.br`
10. Deploy e verificação em produção

---

## Notas de Produção (VPS Hostinger)

- `mem_limit: 512m` é suficiente com `IMGPROXY_CONCURRENCY=4`
- Sem cache em disco — browser cache via `Cache-Control` cobre requisições repetidas
- Para alto tráfego futuro: colocar Cloudflare (free tier) na frente de `media.suitee.com.br`
- `IMGPROXY_S3_FORCE_PATH_STYLE=true` é **obrigatório** para MinIO (não usa virtual-hosted style)
