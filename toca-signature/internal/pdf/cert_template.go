// Package pdf — HTML template for the digital signature certification page.
//
// Design: professional, similar to DocuSign's Certificate of Completion.
// Self-contained: all CSS is inline, no external dependencies.
// Language: pt-BR (as required).
package pdf

import (
	"bytes"
	"html/template"
	"strings"
	"time"
)

// certPageHTML is the HTML template for the certification page.
// It uses Go's html/template for XSS-safe rendering.
var certPageHTML = template.Must(template.New("cert").Funcs(template.FuncMap{
	"brtDate": func(t time.Time) string {
		if t.IsZero() {
			return "—"
		}
		brt := time.FixedZone("BRT", -3*3600)
		return t.In(brt).Format("02/01/2006 15:04") + " (BRT)"
	},
	"brtTime": func(t time.Time) string {
		if t.IsZero() {
			return "—"
		}
		brt := time.FixedZone("BRT", -3*3600)
		return t.In(brt).Format("02/01 15:04") + " BRT"
	},
	"auditIcon": func(eventType string) string {
		switch eventType {
		case "DOCUMENT_RECIPIENT_COMPLETED", "DOCUMENT_COMPLETED":
			return "✅"
		case "DOCUMENT_FIELD_INSERTED":
			return "✍️"
		case "DOCUMENT_OPENED", "DOCUMENT_VIEWED":
			return "👁️"
		case "EMAIL_SENT":
			return "📧"
		case "DOCUMENT_SENT":
			return "📤"
		default:
			return "⬛"
		}
	},
	"auditLabel": func(eventType, name string) string {
		switch eventType {
		case "DOCUMENT_OPENED", "DOCUMENT_VIEWED":
			if name != "" {
				return name + " acessou o documento"
			}
			return "Documento acessado"
		case "DOCUMENT_FIELD_INSERTED":
			if name != "" {
				return name + " assinou o documento"
			}
			return "Campo preenchido"
		case "DOCUMENT_RECIPIENT_COMPLETED":
			if name != "" {
				return name + " concluiu a assinatura"
			}
			return "Signatário concluiu"
		case "DOCUMENT_COMPLETED":
			return "Documento finalizado"
		case "DOCUMENT_SENT":
			return "Documento enviado para assinatura"
		case "EMAIL_SENT":
			return "E-mail de convite enviado"
		default:
			return eventType
		}
	},
	"shortHash": func(h string) string {
		if len(h) > 16 {
			return h[:16] + "..." + h[len(h)-4:]
		}
		return h
	},
	"signerStatus": func(s SignerInfo) string {
		switch strings.ToUpper(strings.TrimSpace(s.Status)) {
		case "REJECTED", "REFUSED", "DECLINED":
			return "Recusado"
		case "SIGNED":
			if !s.SignedAt.IsZero() {
				return "Assinado"
			}
			return "Pendente"
		case "":
			if !s.SignedAt.IsZero() {
				return "Assinado"
			}
		}
		return "Pendente"
	},
	"completedBadge": func(completedAt time.Time) string {
		if completedAt.IsZero() {
			return "EM ANDAMENTO"
		}
		return "CONCLUÍDO"
	},
}).Parse(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Certificado de Assinatura Digital</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: Arial, Helvetica, sans-serif;
    font-size: 11px;
    color: #1a1a2e;
    background: #fff;
    padding: 24px 32px;
  }
  .header {
    display: flex;
    align-items: center;
    border-bottom: 3px solid #0a3d62;
    padding-bottom: 14px;
    margin-bottom: 18px;
  }
  .header-icon {
    font-size: 28px;
    margin-right: 14px;
  }
  .header-title {
    flex: 1;
  }
  .header-title h1 {
    font-size: 17px;
    font-weight: 700;
    color: #0a3d62;
    letter-spacing: 0.5px;
    text-transform: uppercase;
  }
  .header-title p {
    font-size: 10px;
    color: #666;
    margin-top: 2px;
  }
  .header-badge {
    background: #0a3d62;
    color: white;
    font-size: 10px;
    padding: 5px 11px;
    border-radius: 4px;
    font-weight: 600;
    letter-spacing: 0.5px;
  }

  .section {
    margin-bottom: 16px;
  }
  .section-title {
    font-size: 10px;
    font-weight: 700;
    color: #0a3d62;
    text-transform: uppercase;
    letter-spacing: 1px;
    border-left: 3px solid #0a3d62;
    padding-left: 7px;
    margin-bottom: 8px;
  }
  .info-grid {
    display: grid;
    grid-template-columns: 130px 1fr;
    gap: 4px 10px;
    background: #f8f9fa;
    border: 1px solid #dee2e6;
    border-radius: 5px;
    padding: 10px 14px;
  }
  .info-label {
    font-weight: 600;
    color: #495057;
    white-space: nowrap;
  }
  .info-value {
    color: #1a1a2e;
    word-break: break-all;
  }
  .hash-value {
    font-family: monospace;
    font-size: 9px;
    color: #495057;
    word-break: break-all;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 10px;
  }
  thead th {
    background: #0a3d62;
    color: white;
    text-align: left;
    padding: 7px 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    font-size: 9px;
  }
  tbody tr:nth-child(even) { background: #f8f9fa; }
  tbody td {
    padding: 7px 10px;
    border-bottom: 1px solid #dee2e6;
    vertical-align: top;
  }
  .badge {
    display: inline-block;
    padding: 2px 6px;
    border-radius: 3px;
    font-size: 9px;
    font-weight: 600;
    text-transform: uppercase;
  }
  .badge-signer { background: #d4edda; color: #155724; }
  .badge-viewer { background: #cce5ff; color: #004085; }

  .audit-list {
    list-style: none;
    border: 1px solid #dee2e6;
    border-radius: 5px;
    overflow: hidden;
  }
  .audit-list li {
    display: flex;
    align-items: flex-start;
    padding: 6px 12px;
    border-bottom: 1px solid #f0f0f0;
    font-size: 10px;
    gap: 10px;
  }
  .audit-list li:last-child { border-bottom: none; }
  .audit-list li:nth-child(even) { background: #f8f9fa; }
  .audit-time {
    color: #666;
    white-space: nowrap;
    font-size: 9px;
    min-width: 90px;
    padding-top: 1px;
  }
  .audit-icon { font-size: 12px; min-width: 18px; }
  .audit-text { flex: 1; }

  .verify-box {
    background: #f0f7ff;
    border: 1px solid #b8daff;
    border-radius: 5px;
    padding: 12px 14px;
  }
  .verify-box p { font-size: 10px; color: #004085; margin-bottom: 6px; }
  .verify-url {
    font-family: monospace;
    font-size: 9px;
    color: #0056b3;
    word-break: break-all;
    font-weight: 600;
  }

  .footer {
    margin-top: 20px;
    border-top: 1px solid #dee2e6;
    padding-top: 10px;
    text-align: center;
    font-size: 9px;
    color: #888;
    line-height: 1.6;
  }
</style>
</head>
<body>

<div class="header">
  <div class="header-icon">🔐</div>
  <div class="header-title">
    <h1>Certificado de Assinatura Digital</h1>
    <p>Este certificado faz parte integrante do documento assinado eletronicamente</p>
  </div>
  <div class="header-badge">{{completedBadge .CompletedAt}}</div>
</div>

<!-- INFORMAÇÕES DO DOCUMENTO -->
<div class="section">
  <div class="section-title">Informações do Documento</div>
  <div class="info-grid">
    <span class="info-label">Documento:</span>
    <span class="info-value">{{.Title}}</span>
    <span class="info-label">ID do Contrato:</span>
    <span class="info-value">{{.ContractID}}</span>
    <span class="info-label">ID do Envelope:</span>
    <span class="info-value">{{.EnvelopeID}}</span>
    <span class="info-label">Concluído em:</span>
    <span class="info-value">{{brtDate .CompletedAt}}</span>
    <span class="info-label">Hash SHA-256:</span>
    <span class="hash-value">{{.Hash}}</span>
  </div>
</div>

<!-- SIGNATÁRIOS -->
<div class="section">
  <div class="section-title">Signatários</div>
  <table>
    <thead>
      <tr>
        <th>Nome</th>
        <th>E-mail</th>
        <th>Papel</th>
        <th>Status</th>
        <th>Data / Hora</th>
        <th>IP</th>
      </tr>
    </thead>
    <tbody>
      {{range .Signers}}
      <tr>
        <td>{{.Name}}</td>
        <td>{{.Email}}</td>
        <td><span class="badge badge-signer">{{.Role}}</span></td>
        <td>{{signerStatus .}}</td>
        <td>{{brtTime .SignedAt}}</td>
        <td>{{if .IPAddress}}{{.IPAddress}}{{else}}—{{end}}</td>
      </tr>
      {{end}}
    </tbody>
  </table>
</div>

<!-- TRILHA DE AUDITORIA -->
<div class="section">
  <div class="section-title">Trilha de Auditoria</div>
  <ul class="audit-list">
    {{range .AuditEvents}}
    <li>
      <span class="audit-time">{{brtTime .Timestamp}}</span>
      <span class="audit-icon">{{auditIcon .Type}}</span>
      <span class="audit-text">{{auditLabel .Type .Name}}</span>
    </li>
    {{end}}
  </ul>
</div>

<!-- VERIFICAÇÃO -->
<div class="section">
  <div class="section-title">Verificação de Autenticidade</div>
  <div class="verify-box">
    <p>Este documento foi assinado eletronicamente. Para verificar a autenticidade, acesse:</p>
    <div class="verify-url">{{.VerifyURL}}</div>
  </div>
</div>

<div class="footer">
  Certificado gerado em {{brtDate .GeneratedAt}} &nbsp;|&nbsp;
  Este certificado é gerado automaticamente e faz parte integrante do documento assinado.<br>
  As assinaturas eletrônicas têm validade jurídica conforme a Lei nº 14.063/2020 (ICP-Brasil / MP nº 2.200-2/2001).
</div>

</body>
</html>`))

// certPageData is the data struct passed to certPageHTML.
type certPageData struct {
	CertInfo
	GeneratedAt time.Time
}

// renderCertHTML renders the certification page HTML for the given CertInfo.
func renderCertHTML(info CertInfo) string {
	var buf bytes.Buffer
	data := certPageData{
		CertInfo:    info,
		GeneratedAt: time.Now(),
	}
	if err := certPageHTML.Execute(&buf, data); err != nil {
		// Fallback: minimal plain-text HTML
		return "<html><body><h1>Certificado de Assinatura Digital</h1><p>Contrato: " + info.ContractID + "</p></body></html>"
	}
	return buf.String()
}
