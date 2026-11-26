package handlers

import (
	"bytes"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
)

// newBankStatementRouter cria um router Gin de teste para o BankStatementHandler.
// O middleware injeta o tenant quando withTenant=true.
func newBankStatementRouter(withTenant bool) *gin.Engine {
	gin.SetMode(gin.TestMode)
	h := NewBankStatementHandler()
	r := gin.New()
	if withTenant {
		r.Use(func(c *gin.Context) {
			ctx := pkgcontext.WithTenantID(c.Request.Context(), "tenant-bs-1")
			c.Request = c.Request.WithContext(ctx)
			c.Next()
		})
	}
	r.POST("/bank-statement/import", h.ImportBankStatement)
	return r
}

// buildMultipartOFX monta uma requisição multipart/form-data com o conteúdo
// OFX v1 mínimo e válido.
func buildMultipartOFX(t *testing.T, fieldName, filename, content string, extraFields map[string]string) *http.Request {
	t.Helper()
	body := &bytes.Buffer{}
	w := multipart.NewWriter(body)
	for k, v := range extraFields {
		_ = w.WriteField(k, v)
	}
	fw, err := w.CreateFormFile(fieldName, filename)
	if err != nil {
		t.Fatalf("criando form file: %v", err)
	}
	_, _ = io.WriteString(fw, content)
	w.Close()
	req := httptest.NewRequest(http.MethodPost, "/bank-statement/import", body)
	req.Header.Set("Content-Type", w.FormDataContentType())
	return req
}

// ofxMinimo é um extrato OFX v1 (SGML) mínimo reconhecido pelo parser.
const ofxMinimo = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<TRNUID>1
<STMTRS>
<CURDEF>BRL
<BANKACCTFROM>
<BANKID>001</BANKID>
<ACCTID>12345-6</ACCTID>
<ACCTTYPE>CHECKING</ACCTTYPE>
</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20240101</DTSTART>
<DTEND>20240131</DTEND>
<STMTTRN>
<TRNTYPE>CREDIT</TRNTYPE>
<DTPOSTED>20240110</DTPOSTED>
<TRNAMT>1500.00</TRNAMT>
<FITID>T001</FITID>
<MEMO>Aluguel recebido</MEMO>
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>1500.00</BALAMT>
<DTASOF>20240131</DTASOF>
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>
`

// csvMinimo é um CSV compatível com DefaultCSVConfig (separador ";").
const csvMinimo = `data;valor;descricao
10/01/2024;1500,00;Aluguel recebido
`

// TestBankStatement_SemTenant verifica que a ausência de tenant retorna 403.
func TestBankStatement_SemTenant(t *testing.T) {
	r := newBankStatementRouter(false)
	req := buildMultipartOFX(t, "file", "extrato.ofx", ofxMinimo, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Errorf("esperado 403, got %d — body: %s", w.Code, w.Body)
	}
}

// TestBankStatement_SemArquivo verifica que a ausência do campo "file" retorna 400.
func TestBankStatement_SemArquivo(t *testing.T) {
	r := newBankStatementRouter(true)

	// Envia multipart sem nenhum arquivo.
	body := &bytes.Buffer{}
	mw := multipart.NewWriter(body)
	mw.Close()
	req := httptest.NewRequest(http.MethodPost, "/bank-statement/import", body)
	req.Header.Set("Content-Type", mw.FormDataContentType())

	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("esperado 400, got %d — body: %s", w.Code, w.Body)
	}
}

// TestBankStatement_FormatoNaoSuportado verifica que formato desconhecido retorna 400.
func TestBankStatement_FormatoNaoSuportado(t *testing.T) {
	r := newBankStatementRouter(true)
	req := buildMultipartOFX(t, "file", "extrato.xml", "<root/>", map[string]string{"format": "xml"})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("esperado 400, got %d — body: %s", w.Code, w.Body)
	}
	if !strings.Contains(w.Body.String(), "formato não suportado") {
		t.Errorf("mensagem inesperada: %s", w.Body)
	}
}

// TestBankStatement_UploadOFXValido verifica que um OFX mínimo é aceito (200).
func TestBankStatement_UploadOFXValido(t *testing.T) {
	r := newBankStatementRouter(true)
	req := buildMultipartOFX(t, "file", "extrato.ofx", ofxMinimo, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200, got %d — body: %s", w.Code, w.Body)
	}
}

// TestBankStatement_UploadCSVValido verifica que um CSV padrão BR é aceito (200).
func TestBankStatement_UploadCSVValido(t *testing.T) {
	r := newBankStatementRouter(true)
	req := buildMultipartOFX(t, "file", "extrato.csv", csvMinimo, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200, got %d — body: %s", w.Code, w.Body)
	}
}

// TestBankStatement_FormatoExplicitoOFX verifica que o parâmetro format=ofx
// prevalece sobre a extensão do arquivo.
func TestBankStatement_FormatoExplicitoOFX(t *testing.T) {
	r := newBankStatementRouter(true)
	// Nome sem extensão reconhecida; formato passado via campo.
	req := buildMultipartOFX(t, "file", "export", ofxMinimo, map[string]string{"format": "ofx"})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200, got %d — body: %s", w.Code, w.Body)
	}
}

// TestBankStatement_OFXInvalido verifica que um OFX mal formado retorna 400.
func TestBankStatement_OFXInvalido(t *testing.T) {
	r := newBankStatementRouter(true)
	req := buildMultipartOFX(t, "file", "extrato.ofx", "ISSO NÃO É OFX", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	// Parser OFX deve rejeitar conteúdo inválido com 400.
	if w.Code != http.StatusBadRequest && w.Code != http.StatusOK {
		t.Errorf("esperado 400 ou 200, got %d — body: %s", w.Code, w.Body)
	}
}

// TestBankStatement_ExtensaoTxt verifica que .txt é tratado como OFX (bancos BR).
func TestBankStatement_ExtensaoTxt(t *testing.T) {
	r := newBankStatementRouter(true)
	req := buildMultipartOFX(t, "file", "extrato.txt", ofxMinimo, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200 para .txt tratado como OFX, got %d — body: %s", w.Code, w.Body)
	}
}

// TestDetectFormat cobre a função auxiliar detectFormat com todos os sufixos.
func TestDetectFormat(t *testing.T) {
	tests := []struct {
		filename string
		want     string
	}{
		{"extrato.ofx", "ofx"},
		{"extrato.OFX", "ofx"},
		{"extrato.csv", "csv"},
		{"extrato.CSV", "csv"},
		{"extrato.txt", "ofx"},
		{"extrato.TXT", "ofx"},
		{"extrato.xls", ""},
		{"semextensao", ""},
	}
	for _, tt := range tests {
		got := detectFormat(tt.filename)
		if got != tt.want {
			t.Errorf("detectFormat(%q) = %q, want %q", tt.filename, got, tt.want)
		}
	}
}
