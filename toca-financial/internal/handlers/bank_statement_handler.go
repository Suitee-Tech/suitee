package handlers

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/services"
)

// BankStatementHandler expõe o endpoint de importação de extrato bancário
// (OFX v1 ou CSV). O upload é multipart/form-data com um único arquivo.
// A conciliação real (match com cobranças existentes) é responsabilidade
// do operador após a prévia dos lançamentos importados.
type BankStatementHandler struct{}

// NewBankStatementHandler cria o handler de importação de extrato.
func NewBankStatementHandler() *BankStatementHandler {
	return &BankStatementHandler{}
}

// ImportBankStatement godoc
// @Summary      Importar extrato bancário (OFX ou CSV)
// @Description  Recebe um arquivo de extrato bancário em formato OFX v1 (SGML) ou CSV e devolve os lançamentos parseados para conciliação manual com as cobranças do sistema.
// @Tags         reconciliation
// @Accept       multipart/form-data
// @Produce      json
// @Security     BearerAuth
// @Param        file     formData  file    true  "Arquivo OFX ou CSV do extrato bancário"
// @Param        format   formData  string  false "Formato do arquivo: 'ofx' ou 'csv'. Detectado automaticamente se omitido."
// @Success      200      {object}  response.Response
// @Failure      400      {object}  response.Response
// @Failure      403      {object}  response.Response
// @Failure      413      {object}  response.Response
// @Failure      500      {object}  response.Response
// @Router       /bank-statement/import [post]
func (h *BankStatementHandler) ImportBankStatement(c *gin.Context) {
	_, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context obrigatório")
		return
	}

	// Limite de 5 MB para evitar uploads abusivos.
	const maxUploadBytes = 5 << 20
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxUploadBytes)
	if err := c.Request.ParseMultipartForm(maxUploadBytes); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			response.Error(c, http.StatusRequestEntityTooLarge, "arquivo muito grande (máximo 5 MB)")
			return
		}
		response.Error(c, http.StatusBadRequest, "arquivo muito grande (máximo 5 MB) ou formulário inválido")
		return
	}

	file, header, err := c.Request.FormFile("file")
	if err != nil {
		response.Error(c, http.StatusBadRequest, "arquivo 'file' obrigatório no formulário")
		return
	}
	defer file.Close()

	// Detecta o formato pelo parâmetro ou pela extensão do arquivo.
	format := strings.ToLower(strings.TrimSpace(c.PostForm("format")))
	if format == "" {
		format = detectFormat(header.Filename)
	}

	var stmt interface{}
	switch format {
	case "ofx":
		s, parseErr := services.ParseOFX(file)
		if parseErr != nil {
			response.Error(c, http.StatusBadRequest, fmt.Sprintf("erro ao processar OFX: %s", parseErr.Error()))
			return
		}
		stmt = s
	case "csv":
		cfg := services.DefaultCSVConfig()
		s, parseErr := services.ParseCSV(file, cfg)
		if parseErr != nil {
			response.Error(c, http.StatusBadRequest, fmt.Sprintf("erro ao processar CSV: %s", parseErr.Error()))
			return
		}
		stmt = s
	default:
		response.Error(c, http.StatusBadRequest, "formato não suportado; informe 'format=ofx' ou 'format=csv'")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"data": stmt,
	})
}

// detectFormat infere o formato do arquivo pela extensão.
func detectFormat(filename string) string {
	lower := strings.ToLower(filename)
	switch {
	case strings.HasSuffix(lower, ".ofx"):
		return "ofx"
	case strings.HasSuffix(lower, ".csv"):
		return "csv"
	case strings.HasSuffix(lower, ".txt"):
		// Muitos bancos BR exportam OFX com .txt.
		return "ofx"
	default:
		return ""
	}
}
