package report

import (
	"time"
)

// BankEntry representa uma transação individual de um extrato bancário importado.
// Pode ser crédito (Amount > 0) ou débito (Amount < 0).
type BankEntry struct {
	// TransactionID é o ID único da transação no extrato (ex: FITID no OFX).
	// Pode ser vazio para formatos CSV sem ID.
	TransactionID string

	// Date é a data de postagem (settlement date) da transação.
	Date time.Time

	// Amount é o valor da transação. Positivo = crédito, negativo = débito.
	Amount float64

	// Description é a descrição do lançamento (MEMO no OFX, ou coluna livre no CSV).
	Description string

	// TransactionType é o tipo da transação: "credit", "debit" ou "" (desconhecido).
	TransactionType string
}

// BankStatement representa um extrato bancário completo importado de OFX ou CSV.
type BankStatement struct {
	// BankName é o nome do banco identificado no cabeçalho do arquivo (pode ser vazio).
	BankName string

	// AccountNumber é o número da conta identificado no arquivo (pode ser vazio).
	AccountNumber string

	// Period é o intervalo de datas do extrato: [início, fim].
	// Pode ser zero quando o formato não informa o período explicitamente.
	Period [2]time.Time

	// Entries são os lançamentos do extrato, em ordem cronológica crescente.
	Entries []BankEntry

	// Source indica o formato de origem: "ofx" ou "csv".
	Source string
}
