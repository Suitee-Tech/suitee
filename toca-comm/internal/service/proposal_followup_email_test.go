package service

import (
	"strings"
	"testing"

	"github.com/oginoino/toca/pkg/events"
)

func TestProposalFollowUpWhere(t *testing.T) {
	// Proposta do corretor aguardando o cliente: valor da proposta.
	if got := proposalFollowUpWhere("client", 350000, nil, 3); !strings.Contains(got, "no valor de") || !strings.Contains(got, "350000.00") || !strings.Contains(got, "3 dia") {
		t.Errorf("where (client): %q", got)
	}
	// Contraproposta: o valor relevante é o contra-ofertado.
	counter := 320000.0
	if got := proposalFollowUpWhere("broker", 350000, &counter, 5); !strings.Contains(got, "contraproposta de") || !strings.Contains(got, "320000.00") {
		t.Errorf("where (broker): %q", got)
	}
	// Contraproposta zerada cai no valor da proposta.
	zero := 0.0
	if got := proposalFollowUpWhere("broker", 350000, &zero, 5); !strings.Contains(got, "350000.00") {
		t.Errorf("where (counter 0): %q", got)
	}
	// Sem valor nenhum, o texto não inventa número.
	if got := proposalFollowUpWhere("client", 0, nil, 4); got != "há 4 dia(s)" {
		t.Errorf("where (sem valor): %q", got)
	}
}

func TestProposalFollowUpCopy(t *testing.T) {
	if got := proposalFollowUpClientSubject(3); !strings.Contains(got, "Ainda aguardando sua resposta") || !strings.Contains(got, "3 dia") {
		t.Errorf("client subject: %q", got)
	}
	if got := proposalFollowUpBrokerSubject(7); !strings.Contains(got, "Contraproposta") {
		t.Errorf("broker subject: %q", got)
	}
	if got := proposalFollowUpCopySubject(); !strings.Contains(got, "Cópia") || !strings.Contains(got, "cliente") {
		t.Errorf("copy subject: %q", got)
	}

	body := proposalFollowUpClientBody("no valor de R$ 350000.00 há 3 dia(s)")
	for _, want := range []string{"350000.00", "ainda não recebemos sua resposta"} {
		if !strings.Contains(body, want) {
			t.Errorf("client body sem %q: %s", want, body)
		}
	}
	broker := proposalFollowUpBrokerBody("com contraproposta de R$ 320000.00 há 5 dia(s)")
	if !strings.Contains(broker, "contraproposta") {
		t.Errorf("broker body: %q", broker)
	}
	copyBody := proposalFollowUpCopyBody(2, 3, "no valor de R$ 350000.00 há 10 dia(s)")
	if !strings.Contains(copyBody, "2/3") {
		t.Errorf("copy body sem o estágio: %q", copyBody)
	}

	if got := proposalFollowUpClientInApp(3); !strings.Contains(got, "3 dia") {
		t.Errorf("client in-app: %q", got)
	}
	if got := proposalFollowUpBrokerInApp(7); !strings.Contains(got, "7 dia") {
		t.Errorf("broker in-app: %q", got)
	}
}

// A chave de dedup não pode depender do transporte: eventos que passam pelo
// outbox chegam com o id da linha do outbox como EventID (novo a cada
// publicação), então a chave precisa derivar do payload para que uma
// republicação do mesmo grupo não vire um segundo e-mail.
func TestProposalFollowUpGroupIDIsPayloadAnchored(t *testing.T) {
	a := proposalFollowUpGroupID("prop-1", 1)
	b := proposalFollowUpGroupID("prop-1", 1)
	if a != b {
		t.Fatalf("mesmo grupo deve ter a mesma chave: %s != %s", a, b)
	}
	if want := events.DeriveNotificationID("prop-1", "proposal_followup", "1"); a != want {
		t.Fatalf("chave inesperada: got %s want %s", a, want)
	}
	// Estágio novo (grupo novo) e proposta nova mudam a chave.
	if a == proposalFollowUpGroupID("prop-1", 2) {
		t.Fatal("estágios diferentes não podem compartilhar a chave")
	}
	if a == proposalFollowUpGroupID("prop-2", 1) {
		t.Fatal("propostas diferentes não podem compartilhar a chave")
	}
}
