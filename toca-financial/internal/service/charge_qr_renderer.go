package service

import (
	"errors"
	"strings"

	qrcode "github.com/skip2/go-qrcode"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

// QRRendererSize define o lado do PNG em pixels. 320×320 fica nítido em
// telefones a 3-4× zoom (preview inline) e ainda comprime bem.
const QRRendererSize = 320

// RenderChargeQRPNG produz o PNG do QR code que aponta para a URL Abacate
// Pay v2 hospedada. A linha digitável de boleto não é exposta pelo SDK v2,
// então o QR atual é a URL do checkout (escaneável; abre a hospedagem
// Abacate no celular onde o cliente conclui o pagamento via PIX/CARD).
//
// Erro: quando a Charge ainda não tem payment_url (ex.: criação manual sem
// gateway), devolve erro — caller decide se renderiza placeholder na UI.
func RenderChargeQRPNG(c *charge.Charge) ([]byte, error) {
	if c == nil {
		return nil, errors.New("charge is required")
	}
	url := strings.TrimSpace(c.PaymentURL)
	if url == "" {
		return nil, errors.New("charge has no payment_url; cannot render QR")
	}
	// Medium recovery is the sweet spot for a screen-scanned QR; reading is
	// snappy and a logo overlay in a future iteration wouldn't fragmentar.
	png, err := qrcode.Encode(url, qrcode.Medium, QRRendererSize)
	if err != nil {
		return nil, err
	}
	return png, nil
}
