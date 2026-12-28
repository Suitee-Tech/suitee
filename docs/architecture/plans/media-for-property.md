# Plan — Upload de Imagens e Vídeos no Imóvel

> **Status:** referência histórica parcialmente implementada; confirme o estado canônico em `docs/TODO.md` e no código atual.

## Contexto

Hoje o cadastro de imóvel em `PropertyModal.tsx` aceita apenas uma URL de imagem única. O domínio Go já modela `Media { Images, Videos, VirtualTours }` mas o frontend/DTO não expõe vídeos, e não existe upload: URLs são digitadas manualmente. Queremos permitir:

- Upload de várias imagens para um carrossel.
- Mistura de imagens enviadas com URLs externas no mesmo carrossel.
- Lista de vídeos (YouTube, Vimeo, etc.), com detecção automática da plataforma.
- Exibir o carrossel no portfólio (thumbnail), detalhes do imóvel e Portal do Cliente.
- Ao remover um arquivo enviado, apagá-lo do bucket.

## Decisões (confirmadas)

- Upload por **multipart no backend Go** (padrão `document_handler.go`).
- Imagens de upload e URLs externas ficam **no mesmo campo** (`media.images`), reordenáveis.
- Vídeos suportam **múltiplas plataformas**, lista ordenável.
- Remoção de imagem enviada **apaga do storage** ao salvar.

---

## A. Backend (Go)

### A1. Registrar bucket novo
[pkg/storage/s3.go](pkg/storage/s3.go) (linhas 39–52):
- Adicionar `"toca-property-images": true` em `publicBuckets`.
- Adicionar `"toca-property-images"` em `allBuckets`. A policy pública se aplica automaticamente.

### A2. Limites/MIME
[pkg/storage/validator.go](pkg/storage/validator.go): adicionar entrada no mapa de limites:
```go
"toca-property-images": {
  MaxSize: 10 * 1024 * 1024,
  AllowedMIME: []string{"image/jpeg", "image/png", "image/webp"},
}
```

### A3. Handlers novos
[toca-core/internal/api/v1/handlers/property_handler.go](toca-core/internal/api/v1/handlers/property_handler.go):
- Injetar `storage.Service` no `PropertyHandler` (alterar `NewPropertyHandler`).
- `UploadImage(c *gin.Context)` — seguir exatamente o padrão de [toca-deal/internal/api/handlers/document_handler.go:106](toca-deal/internal/api/handlers/document_handler.go:106) (`Upload`):
  1. `c.Request.FormFile("file")`, ler 512 bytes do header.
  2. `storage.Validate("toca-property-images", header.Filename, header.Size, head[:n])`.
  3. Gerar nome `<propertyId>/<uuid>.<ext>`.
  4. `storageSvc.Upload(ctx, "toca-property-images", filename, contentType, multiFile)`.
  5. Opcional: buscar o imóvel para checar limite (ex.: 30 imagens) e rejeitar se saturado.
  6. Responder JSON `{ "url": "<publicURL>", "filename": "<propertyId>/<uuid>.<ext>" }`.
- `DeleteImage(c *gin.Context)` — aceita `filename` via query; valida que o prefixo é o `:id` da rota (evita apagar imagem de outro imóvel); chama `storageSvc.Delete(ctx, "toca-property-images", filename)`; retorna 204.

### A4. Rotas
[toca-core/internal/api/routes/routes.go](toca-core/internal/api/routes/routes.go): registrar
```go
properties.POST("/:id/media/images", requirePerm("properties:write"), h.UploadImage)
properties.DELETE("/:id/media/images", requirePerm("properties:write"), h.DeleteImage)
```
[toca-core/cmd/server/main.go](toca-core/cmd/server/main.go): passar `storageSvc` para `NewPropertyHandler` (já instanciado para outros módulos).

### A5. Persistência de `media` (já pronta)
Confirmado: `property_requests.go:31` carrega `Media property.Media` e `ToDomain()` já copia. `PUT /properties/:id` grava `media.images` e `media.videos` sem alteração.

### A6. Detecção de plataforma
Fica **só no frontend**. O backend apenas armazena `Video.URL` + `Video.Platform` como strings.

---

## B. DTO/Service Frontend

[toka/src/app/services/property.service.ts](toka/src/app/services/property.service.ts):
- Substituir a `Media` atual (linha ~66) por:
  ```ts
  export interface PropertyImage { url: string; description?: string; order?: number }
  export interface PropertyVideo { url: string; platform?: 'youtube' | 'vimeo' | 'other' }
  export interface Media {
    images: PropertyImage[]
    videos?: PropertyVideo[]
    virtual_tours?: { url: string }[]
  }
  ```
- Adicionar métodos no `PropertyService`:
  - `uploadImage(propertyId: string, file: File): Promise<{ url: string; filename: string }>` — `FormData` com campo `file`, `POST {baseUrl}/{id}/media/images`.
  - `deleteImage(propertyId: string, filename: string): Promise<void>` — `DELETE {baseUrl}/{id}/media/images?filename=...`.

---

## C. Formulário (PropertyModal)

[toka/src/app/components/PropertyModal.tsx](toka/src/app/components/PropertyModal.tsx):
- Em `data.ts` (Property), adicionar `images?: PropertyImage[]` e `videos?: PropertyVideo[]`. Manter `image: string` como fallback derivado (`images[0]?.url`) para compatibilidade temporária.
- Remover o input único de URL de imagem (linhas ~337–346).
- Em `defaultValues` (linhas ~48–88): semear `images` e `videos` a partir de `property.media`; se ausente, caia para `[{ url: property.image }]`.

Novo componente [toka/src/app/components/PropertyMediaSection.tsx](toka/src/app/components/PropertyMediaSection.tsx):
- Recebe `control`, `register`, `watch`, `setValue`, `propertyId?`.
- `useFieldArray({ control, name: "images" })` e `"videos"`.
- Estado local: `pendingFiles: Map<fieldArrayId, File>` (arquivos aguardando upload no submit) e `pendingDeletes: string[]` (filenames de imagens enviadas que foram removidas).
- **Imagens**:
  - Dropzone multi-arquivo adaptado de [FileDropzone](toka/src/apps/portal/components/FileDropzone.tsx) (remover `[0]` nas linhas ~46 e ~52, expor `onUpload(files: File[])`). Pode virar `MultiFileDropzone` reutilizável no mesmo diretório.
  - Cada arquivo solto → `append({ url: URL.createObjectURL(file) })` + grava File em `pendingFiles[field.id]`.
  - Input secundário "+ URL externa" → `append({ url: inputValue })`.
  - Lista de cards com thumbnail (`<img>` ou preview), campo `description`, botões ↑/↓ para reordenar (`move(i, i±1)` — sem nova dep), botão remover.
  - Remover: se era imagem já enviada (não em `pendingFiles` e URL aponta para o bucket), empilhar em `pendingDeletes` para deletar após save.
- **Vídeos**:
  - Lista de linhas: input URL, `<select>` de plataforma pré-preenchido via `detectVideoPlatform(url)`, botão remover.
  - Botão "Adicionar vídeo" no final (`append({ url: "", platform: "youtube" })`).

Submit de `PropertyModal`:
1. Para cada `images[i]` com entrada em `pendingFiles`, chamar `propertyService.uploadImage(id, file)` e substituir `url` pela URL retornada (salvar `filename` no item para deletes futuros).
2. Chamar `propertyService.update(id, { ...payload, media: { images, videos } })`.
3. Após sucesso, processar `pendingDeletes` com `propertyService.deleteImage(id, filename)` (fire-and-forget; erros só logados).

---

## D. Exibição

### D1. Detalhes do imóvel
[toka/src/app/pages/PropertyDetails.tsx](toka/src/app/pages/PropertyDetails.tsx):
- Trocar o `<img src={property.image}>` (linha ~192) por `Carousel` de [ui/carousel.tsx](toka/src/app/components/ui/carousel.tsx).
- Iterar `property.media?.images ?? [{ url: property.image }]` e usar `getImgproxyUrl(toGatewayUrl(img.url), { width: 1200, height: 720 })`.
- Abaixo do carrossel: seção "Vídeos" com `<iframe>` por vídeo, `src={getVideoEmbedUrl(v)}`.

### D2. Portal do cliente
[toka/src/apps/portal/pages/PortalDashboard.tsx](toka/src/apps/portal/pages/PortalDashboard.tsx) (linhas ~201–209 e ~346–352) e [toka/src/apps/portal/pages/PortalBuscar.tsx](toka/src/apps/portal/pages/PortalBuscar.tsx) (linhas ~205–212):
- Extrair um `PropertyMediaCarousel` (wrapper pequeno de `ui/carousel.tsx`).
- Fallback: se `media?.images` vazio, usar o atual `image_url` com imgproxy.

### D3. Portfólio
[toka/src/app/pages/Properties.tsx:213](toka/src/app/pages/Properties.tsx:213):
- `src={property.media?.images?.[0]?.url ?? property.image}`.

---

## E. Utilitários

Novo [toka/src/app/services/video-platform.ts](toka/src/app/services/video-platform.ts):
```ts
export type VideoPlatform = 'youtube' | 'vimeo' | 'other'
export function detectVideoPlatform(url: string): VideoPlatform
export function extractVideoId(url: string): { platform: VideoPlatform; id: string | null }
export function getVideoEmbedUrl(v: { url: string; platform?: string }): string
```
Regex: `youtube.com/watch?v=`, `youtu.be/`, `youtube.com/shorts/`, `youtube.com/embed/`, `vimeo.com/`, `player.vimeo.com/video/`.

Reusar [imgproxy.ts](toka/src/app/services/imgproxy.ts) em todos os `<img>` do carrossel.

---

## F. Arquivos críticos

- [toca-core/internal/api/v1/handlers/property_handler.go](toca-core/internal/api/v1/handlers/property_handler.go)
- [toca-core/internal/api/routes/routes.go](toca-core/internal/api/routes/routes.go)
- [pkg/storage/s3.go](pkg/storage/s3.go)
- [pkg/storage/validator.go](pkg/storage/validator.go)
- [toka/src/app/components/PropertyModal.tsx](toka/src/app/components/PropertyModal.tsx)
- [toka/src/app/components/PropertyMediaSection.tsx](toka/src/app/components/PropertyMediaSection.tsx) (novo)
- [toka/src/app/services/property.service.ts](toka/src/app/services/property.service.ts)
- [toka/src/app/services/video-platform.ts](toka/src/app/services/video-platform.ts) (novo)
- [toka/src/app/pages/PropertyDetails.tsx](toka/src/app/pages/PropertyDetails.tsx)
- [toka/src/apps/portal/pages/PortalDashboard.tsx](toka/src/apps/portal/pages/PortalDashboard.tsx)
- [toka/src/apps/portal/pages/PortalBuscar.tsx](toka/src/apps/portal/pages/PortalBuscar.tsx)
- [toka/src/app/pages/Properties.tsx](toka/src/app/pages/Properties.tsx)

---

## G. Verificação

1. `go mod tidy` no `toca-core`, `pnpm install` no `toka` (antes do docker build).
2. Subir stack: `docker-compose up minio toca-core toka` (ou `make up`).
3. Criar imóvel → soltar 3 JPGs + colar 1 URL externa (ex. Unsplash) + adicionar 1 YouTube + 1 Vimeo → salvar.
4. Reabrir o modal → reordenar imagens → remover 1 imagem enviada → salvar.
5. Verificar MinIO (`localhost:9001`, bucket `toca-property-images`): a imagem removida não existe mais.
6. Conferir renderização: carrossel em `/properties/:id`, thumbnail em `/properties`, carrossel no Portal (`/portal`, `/portal/buscar`).
7. Teste unitário opcional: `services/video-platform.test.ts` cobrindo YouTube watch/short/shorts/embed e Vimeo.
