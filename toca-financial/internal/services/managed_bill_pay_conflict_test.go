package services

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/managed_bill"
)

// Reproduz o 409 observado ao "Registrar pagamento" de uma conta administrada.
//
// O cliente envia `expected_version` do registro que tem em mãos. Quando essa
// versão está defasada — a conta já foi paga em outra aba, por outro operador, ou
// a lista simplesmente não recarregou — o serviço rejeita com
// ErrConcurrentModification, que a borda HTTP traduz em 409 com a mensagem fixa
// "managed bill was modified by another operation". O operador não descobre o que
// de fato aconteceu nem que basta recarregar.
func TestManagedBillService_PayWithStaleVersionIsRejected(t *testing.T) {
	fixture := newManagedBillFixture(t)
	ctx := context.Background()

	reserved, err := fixture.service.EnsureReserved(ctx, managedBillReserveInput("condo", "reserve:condo", "condominio", "Condominio", 70000))
	if err != nil {
		t.Fatal(err)
	}
	approved, err := fixture.service.Approve(ctx, "tenant-1", reserved.Bill.ID, "operator-1", reserved.Bill.Version)
	if err != nil {
		t.Fatal(err)
	}

	// Estado que o cliente tinha em mãos antes de outra sessão pagar.
	staleVersion := approved.Bill.Version

	if _, err := fixture.service.Pay(ctx, "tenant-1", reserved.Bill.ID, "payer-1", approved.Bill.Version, "pix-a", "", time.Time{}); err != nil {
		t.Fatalf("pagamento inicial: %v", err)
	}

	// Nova tentativa com a versão defasada e uma referência de pagamento nova.
	_, err = fixture.service.Pay(ctx, "tenant-1", reserved.Bill.ID, "payer-2", staleVersion, "pix-b", "", time.Time{})
	if !errors.Is(err, managed_bill.ErrConcurrentModification) {
		t.Fatalf("err = %v, want ErrConcurrentModification", err)
	}
}

// A repetição exata é idempotente e devolve sucesso — comportamento correto a
// preservar. O problema é que uma repetição NÃO exata cai no mesmo erro genérico.
func TestManagedBillService_PayReplayWithDifferentReferenceIsIndistinguishable(t *testing.T) {
	fixture := newManagedBillFixture(t)
	ctx := context.Background()

	reserved, err := fixture.service.EnsureReserved(ctx, managedBillReserveInput("condo", "reserve:condo", "condominio", "Condominio", 70000))
	if err != nil {
		t.Fatal(err)
	}
	approved, err := fixture.service.Approve(ctx, "tenant-1", reserved.Bill.ID, "operator-1", reserved.Bill.Version)
	if err != nil {
		t.Fatal(err)
	}
	paid, err := fixture.service.Pay(ctx, "tenant-1", reserved.Bill.ID, "payer-1", approved.Bill.Version, "pix-a", "", time.Time{})
	if err != nil {
		t.Fatal(err)
	}

	// Repetição exata: sucesso, sem duplicar movimento.
	replay, err := fixture.service.Pay(ctx, "tenant-1", reserved.Bill.ID, "payer-1", approved.Bill.Version, "pix-a", "", time.Time{})
	if err != nil {
		t.Fatalf("repetição exata deveria ser idempotente: %v", err)
	}
	if replay.Bill.Status != managed_bill.StatusPaid || replay.Bill.PaymentReference != paid.Bill.PaymentReference {
		t.Fatalf("repetição alterou o estado: %+v", replay.Bill)
	}

	// Já paga, mas com referência diferente: mesmo erro de "modificado por outra
	// operação", embora a causa real seja outra.
	_, err = fixture.service.Pay(ctx, "tenant-1", reserved.Bill.ID, "payer-1", paid.Bill.Version, "pix-diferente", "", time.Time{})
	if !errors.Is(err, managed_bill.ErrConcurrentModification) {
		t.Fatalf("err = %v, want ErrConcurrentModification", err)
	}
}
