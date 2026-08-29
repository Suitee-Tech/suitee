package main

import (
	"net/http"
	"os"
	"path"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/storage"
)

// protectedUploadFS keeps the legacy local /uploads endpoint available for
// public assets while removing the financial proof bucket from that surface.
// Financial proofs are streamed by toca-financial after authentication.
type protectedUploadFS struct {
	http.FileSystem
}

func newProtectedUploadFS(root string) http.FileSystem {
	return protectedUploadFS{FileSystem: gin.Dir(root, false)}
}

func (fs protectedUploadFS) Open(name string) (http.File, error) {
	normalized := strings.TrimPrefix(path.Clean("/"+strings.ReplaceAll(name, "\\", "/")), "/")
	if normalized == storage.FinancialProofsBucket || strings.HasPrefix(normalized, storage.FinancialProofsBucket+"/") {
		return nil, os.ErrPermission
	}
	return fs.FileSystem.Open(name)
}
