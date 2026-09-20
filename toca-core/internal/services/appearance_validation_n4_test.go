package services

import (
	"context"
	"errors"
	"testing"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
)

// N4 (reauditoria de 2026-09-20): `loginBannerUrl` e `customDomain` eram
// gravados sem validação. A tela de login é PÚBLICA e carrega a imagem para
// todos os usuários do tenant — URL arbitrária é requisição a terceiros numa
// página não autenticada, e `customDomain` sem forma de domínio não é domínio.

func TestValidateAppearanceFields_CustomDomain(t *testing.T) {
	cases := map[string]bool{
		"":                               true,
		"crm.suaimobiliaria.com.br":      true,
		"crm.suaimobiliaria.com.br:8443": true,
		"localhost:3000":                 true,
		"http://evil.example.com":        false, // esquema não é domínio
		"evil.example.com/caminho":       false, // caminho não é domínio
		"javascript:alert(1)":            false,
		"com espaço.com":                 false,
		"-comeca-com-hifen.com":          false,
	}
	for domain, wantOK := range cases {
		t.Run(domain, func(t *testing.T) {
			err := validateAppearanceFields(&settings.AppearanceSettings{CustomDomain: domain})
			if wantOK && err != nil {
				t.Fatalf("domínio %q deveria ser aceito: %v", domain, err)
			}
			if !wantOK && !errors.Is(err, ErrInvalidAppearance) {
				t.Fatalf("domínio %q deveria ser recusado, err = %v", domain, err)
			}
		})
	}
}

func TestValidateAppearanceFields_LoginBannerURL(t *testing.T) {
	// Host da plataforma: o mesmo que pkg/storage usa para montar a URL pública.
	t.Setenv("PUBLIC_UPLOADS_URL", "http://localhost:8080/uploads")
	t.Setenv("SUPABASE_URL", "http://localhost:54321")

	cases := map[string]bool{
		"":                        true,
		"/toca-logos/banner.webp": true, // caminho relativo (mesma origem)
		"http://localhost:8080/toca-logos/a.webp":                           true, // host da plataforma
		"http://localhost:54321/storage/v1/object/public/toca-logos/a.webp": true,
		// Protocol-relative: resolvido contra a origem, mas aponta para fora.
		"//evil.example.com/banner.png":       false,
		"https://evil.example.com/banner.png": false,
		"javascript:alert(1)":                 false,
		"data:image/png;base64,AAAA":          false,
		"file:///etc/passwd":                  false,
	}
	for raw, wantOK := range cases {
		t.Run(raw, func(t *testing.T) {
			err := validateAppearanceFields(&settings.AppearanceSettings{LoginBannerURL: raw})
			if wantOK && err != nil {
				t.Fatalf("URL %q deveria ser aceita: %v", raw, err)
			}
			if !wantOK && !errors.Is(err, ErrInvalidAppearance) {
				t.Fatalf("URL %q deveria ser recusada, err = %v", raw, err)
			}
		})
	}
}

// Sem host de plataforma configurado, URL absoluta falha FECHADO — só caminho
// relativo passa.
func TestValidateAppearanceFields_FailsClosedWithoutPlatformHost(t *testing.T) {
	t.Setenv("PUBLIC_UPLOADS_URL", "")
	t.Setenv("PUBLIC_GATEWAY_URL", "")
	t.Setenv("PUBLIC_API_URL", "")
	t.Setenv("SUPABASE_URL", "")
	t.Setenv("STORAGE_PUBLIC_URL", "")

	if err := validateAppearanceFields(&settings.AppearanceSettings{LoginBannerURL: "/toca-logos/a.webp"}); err != nil {
		t.Fatalf("caminho relativo deveria passar: %v", err)
	}
	if err := validateAppearanceFields(&settings.AppearanceSettings{LoginBannerURL: "https://qualquer.example.com/a.webp"}); !errors.Is(err, ErrInvalidAppearance) {
		t.Fatalf("URL absoluta sem host configurado deveria falhar fechado, err = %v", err)
	}
}

// A FIACÃO também é contrato: `UpdateAppearance` precisa recusar ANTES de tocar o
// repositório. Sem este caso, remover a chamada da validação não quebraria nenhum
// teste — foi exatamente o que a mutação revelou.
func TestUpdateAppearance_RejectsInvalidFieldsBeforeRepository(t *testing.T) {
	defer func() {
		if r := recover(); r != nil {
			t.Fatalf("validação não rodou antes do repositório (panic: %v)", r)
		}
	}()

	// Serviço sem repositório: qualquer caminho que chegue ao I/O estoura.
	svc := &SettingsService{}

	cases := map[string]*settings.AppearanceSettings{
		"customDomain com esquema":         {CustomDomain: "http://evil.example.com"},
		"customDomain com caminho":         {CustomDomain: "evil.example.com/caminho"},
		"loginBannerUrl de terceiro":       {LoginBannerURL: "https://evil.example.com/banner.png"},
		"loginBannerUrl protocol-relativa": {LoginBannerURL: "//evil.example.com/banner.png"},
	}
	for name, req := range cases {
		t.Run(name, func(t *testing.T) {
			err := svc.UpdateAppearance(context.Background(), "tenant-1", req)
			if !errors.Is(err, ErrInvalidAppearance) {
				t.Fatalf("esperava ErrInvalidAppearance antes do repositório, veio %v", err)
			}
		})
	}
}
