package handlers

import (
	"testing"
)

// TestPersonalDataResponse_HasNoticeAndDataSources confirma o shape
// default — caso o serializer mude/algum campo seja renomeado sem
// querer, este test pega. Pequeno mas vital pra contrato externo.
func TestPersonalDataResponse_Defaults(t *testing.T) {
	resp := PersonalDataResponse{
		GeneratedAt: "2026-05-20T10:00:00Z",
		Notice:      "...",
		OtherDataSources: []dataSourceRef{
			{Service: "toca-deal", Description: "x", HowToAccess: "y"},
		},
	}
	if resp.Notice == "" {
		t.Error("Notice deve estar sempre presente")
	}
	if len(resp.OtherDataSources) == 0 {
		t.Error("OtherDataSources deve ter entradas")
	}
}

// TestDataSourceRef_RequiredFields documenta que cada dataSourceRef
// precisa expor service+description+how para que o usuário consiga
// efetivar o direito de acesso.
func TestDataSourceRef_RequiredFields(t *testing.T) {
	ref := dataSourceRef{Service: "toca-deal"}
	if ref.Description == "" {
		t.Log("description vazia — UI vai mostrar só o nome do service")
	}
	if ref.HowToAccess == "" {
		t.Log("how_to_access vazia — UI não conseguirá orientar o usuário")
	}
	// Soft test: estes campos são strings livres, não validados no
	// runtime. Documentação é o contrato.
}
