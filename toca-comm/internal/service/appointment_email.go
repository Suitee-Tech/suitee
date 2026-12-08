package service

import (
	"fmt"
	"html"
	"strings"
	"time"
)

// Copy dos e-mails transacionais de agenda (beta F2 — docs/features/
// comunicacao/notificacoes-email-beta.md). Fraseado neutro ("Compromisso")
// para não depender de gênero/plural dos tipos (Visita/Reunião/Vistoria…).

// appointmentTypeNoun devolve o substantivo pt-BR do tipo de compromisso;
// "" para tipos desconhecidos (caller cai para "Compromisso").
func appointmentTypeNoun(t string) string {
	switch t {
	case "Visita":
		return "Visita"
	case "Reuniao":
		return "Reunião"
	case "Vistoria":
		return "Vistoria"
	case "Assinatura":
		return "Assinatura"
	case "Entrega":
		return "Entrega"
	default:
		return ""
	}
}

// appointmentDisplayName devolve o nome do compromisso para copy: o título
// quando existe, senão o substantivo do tipo, senão "Compromisso".
func appointmentDisplayName(title, apptType string) string {
	if title != "" {
		return title
	}
	if noun := appointmentTypeNoun(apptType); noun != "" {
		return noun
	}
	return "Compromisso"
}

// appointmentDateBR converte datas ISO ("2026-11-30" ou RFC3339) para o padrão
// brasileiro ("30/11/2026"). Devolve o valor original quando já estiver
// formatado ou não for reconhecido.
func appointmentDateBR(date string) string {
	trimmed := strings.TrimSpace(date)
	if trimmed == "" {
		return ""
	}
	if len(trimmed) >= 10 {
		if parsed, err := time.Parse("2006-01-02", trimmed[:10]); err == nil {
			return parsed.Format("02/01/2006")
		}
	}
	if parsed, err := time.Parse(time.RFC3339, trimmed); err == nil {
		return parsed.Format("02/01/2006")
	}
	return trimmed
}

// appointmentWhen formata data/hora do compromisso no padrão brasileiro:
// "10/10/2026 às 14:00", só data quando não há hora, "" quando não há nada.
func appointmentWhen(date, timeVal string) string {
	formattedDate := appointmentDateBR(date)
	if formattedDate == "" {
		return ""
	}
	trimmedTime := strings.TrimSpace(timeVal)
	if len(trimmedTime) == 8 && trimmedTime[2] == ':' && trimmedTime[5] == ':' {
		trimmedTime = trimmedTime[:5]
	}
	if trimmedTime == "" {
		return formattedDate
	}
	return formattedDate + " às " + trimmedTime
}

// appointmentStatusNeedsEmail define o gate de status do beta: só os marcos
// de confirmação, reagendamento e cancelamento viram e-mail; os demais
// (Pendente, Agendado, Em Andamento, Concluido) permanecem apenas in-app.
func appointmentStatusNeedsEmail(status string) bool {
	switch status {
	case "Confirmado", "Reagendado", "Cancelado":
		return true
	default:
		return false
	}
}

// appointmentClientSubjectCreated distingue o pedido ainda pendente do
// horário já marcado: o cliente pediu um horário pelo portal e quem confirma é
// o corretor, então a comunicação não pode anunciar como agendado.
func appointmentClientSubjectCreated(title, apptType, status string) string {
	if appointmentPendingStatus(status) {
		return "Solicitação de horário recebida: " + appointmentDisplayName(title, apptType)
	}
	return "Compromisso agendado: " + appointmentDisplayName(title, apptType)
}

func appointmentClientBodyCreated(title, apptType, when, status string) string {
	paragraph := func(text string) string {
		return fmt.Sprintf("<p style='margin: 0 0 24px 0; font-size: 16px; color: #4b5563; line-height: 1.6;'>%s</p>", text)
	}
	whenLine := ""
	if when != "" {
		whenLine = fmt.Sprintf(" para <strong>%s</strong>", html.EscapeString(when))
	}
	if appointmentPendingStatus(status) {
		return paragraph(fmt.Sprintf("Recebemos a sua solicitação de horário%s.", whenLine)) +
			paragraph("O corretor confirma a disponibilidade e você recebe um novo aviso assim que o horário estiver marcado.")
	}
	noun := appointmentTypeNoun(apptType)
	what := "Um novo compromisso foi agendado"
	if noun != "" {
		what = fmt.Sprintf("Uma nova <strong>%s</strong> foi agendada", html.EscapeString(noun))
	}
	return paragraph(what+whenLine+".") + paragraph(html.EscapeString(appointmentDisplayName(title, apptType)))
}

// appointmentPendingStatus cobre o pedido do portal aguardando confirmação.
func appointmentPendingStatus(status string) bool { return status == "Pendente" }

// appointmentCalendarCTA decide o convite do e-mail de agenda: com arquivo de
// calendário o botão principal é o download e o portal vira link secundário;
// sem arquivo (pendente, cancelado ou assinador desligado) o portal continua
// sendo o botão.
func appointmentCalendarCTA(calendarURL, portalURL string) (btnText, btnURL, secondaryText, secondaryURL string) {
	if calendarURL == "" {
		return "Ver no portal", portalURL, "", ""
	}
	return "Adicionar ao calendário", calendarURL, "Ver no portal", portalURL
}

func appointmentClientSubjectChanged(status, title string) string {
	name := appointmentDisplayName(title, "")
	switch status {
	case "Confirmado":
		return "Compromisso confirmado: " + name
	case "Reagendado":
		return "Compromisso reagendado: " + name
	case "Cancelado":
		return "Compromisso cancelado: " + name
	default:
		return "Atualização do seu compromisso: " + name
	}
}

func appointmentClientBodyChanged(status, title, when string) string {
	name := html.EscapeString(appointmentDisplayName(title, ""))
	whenLine := ""
	if when != "" {
		whenLine = fmt.Sprintf(" (<strong>%s</strong>)", html.EscapeString(when))
	}
	var line string
	switch status {
	case "Confirmado":
		line = fmt.Sprintf("Seu compromisso <strong>%s</strong> foi confirmado%s.", name, whenLine)
	case "Reagendado":
		line = fmt.Sprintf("Seu compromisso <strong>%s</strong> foi reagendado%s.", name, whenLine)
	case "Cancelado":
		line = fmt.Sprintf("Seu compromisso <strong>%s</strong>%s foi cancelado.", name, whenLine)
	default:
		line = fmt.Sprintf("Seu compromisso <strong>%s</strong> foi atualizado%s.", name, whenLine)
	}
	return fmt.Sprintf("<p style='margin: 0 0 24px 0; font-size: 16px; color: #4b5563; line-height: 1.6;'>%s</p>", line)
}

func appointmentOperatorSubjectChanged(status, title string) string {
	name := appointmentDisplayName(title, "")
	switch status {
	case "Confirmado":
		return "Compromisso confirmado: " + name
	case "Reagendado":
		return "Compromisso reagendado: " + name
	case "Cancelado":
		return "Compromisso cancelado: " + name
	default:
		return "Atualização de compromisso: " + name
	}
}

func appointmentOperatorBodyChanged(status, title, when string) string {
	name := html.EscapeString(appointmentDisplayName(title, ""))
	whenLine := ""
	if when != "" {
		whenLine = fmt.Sprintf(" para <strong>%s</strong>", html.EscapeString(when))
	}
	var line string
	switch status {
	case "Confirmado":
		line = fmt.Sprintf("O compromisso <strong>%s</strong> foi confirmado%s.", name, whenLine)
	case "Reagendado":
		line = fmt.Sprintf("O compromisso <strong>%s</strong> foi reagendado%s.", name, whenLine)
	case "Cancelado":
		line = fmt.Sprintf("O compromisso <strong>%s</strong> foi cancelado.", name)
	default:
		line = fmt.Sprintf("O compromisso <strong>%s</strong> foi atualizado%s.", name, whenLine)
	}
	return fmt.Sprintf("<p style='margin: 0 0 24px 0; font-size: 16px; color: #4b5563; line-height: 1.6;'>%s</p>", line)
}
