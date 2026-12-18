package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/storage"
)

// SECURITY (achado B8 da revisão de permissões de 2026-09-19): o toca-deal
// servia `r.Static("/uploads", "./uploads")` — o diretório de arquivos sem
// autenticação. O mount foi removido; o download continua funcionando pelos
// endpoints autenticados (documento, checklist do operador e do portal), que
// chegam aqui depois das guardas de permissão/escopo.
//
// serveLocalUploadIfPresent serve o arquivo quando a URL aponta para o storage
// local e o arquivo existe, devolvendo true. Quando devolve false o chamador
// segue com o redirect para a URL pré-assinada (MinIO/S3/Supabase) — o
// comportamento anterior era exatamente esse, agora com a resolução do caminho
// em storage.LocalUploadPath (confinada ao STORAGE_DIR e sem path traversal).
func serveLocalUploadIfPresent(c *gin.Context, fileURL string) bool {
	localPath, ok := storage.LocalUploadFile(fileURL)
	if !ok {
		return false
	}
	c.File(localPath)
	return true
}

// streamDownloadedFile entrega bytes autenticados direto pela API, evitando
// redirecionamentos 302 cross-origin (bloqueados pelo S3 CORS com Origin: null
// em chamadas fetch() do navegador).
func streamDownloadedFile(c *gin.Context, downloaded *storage.DownloadedFile) {
	if downloaded == nil || downloaded.Body == nil {
		return
	}
	requestedDisp := c.Query("disposition")
	if c.Query("download") == "1" {
		requestedDisp = "attachment"
	}
	stream, contentType, contentDisposition, _ := storage.PrepareDownloadStream(
		downloaded.Body,
		downloaded.ContentType,
		downloaded.HintContentType,
		downloaded.Filename,
		requestedDisp,
	)
	defer stream.Close()

	c.Header("Cache-Control", "private, no-store")
	c.Header("Content-Disposition", contentDisposition)
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Referrer-Policy", "no-referrer")
	c.DataFromReader(http.StatusOK, downloaded.Size, contentType, stream, nil)
}
