package services_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

func TestPersistSignedContractPDF_AttachesInternalAuthForSelfURLAndProtectsExternal(t *testing.T) {
	pdfBody := buildFakeSignedPDF("contract-self-url")
	var selfInternalKey, selfTenantID, selfContractID string
	selfSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		selfInternalKey = r.Header.Get("X-Internal-Key")
		selfTenantID = r.Header.Get("X-Tenant-Id")
		selfContractID = r.URL.Query().Get("contract_id")
		if selfInternalKey != "test-internal-key" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		_, _ = w.Write(pdfBody)
	}))
	defer selfSrv.Close()

	var extInternalKey, extTenantID string
	extSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		extInternalKey = r.Header.Get("X-Internal-Key")
		extTenantID = r.Header.Get("X-Tenant-Id")
		w.Header().Set("Content-Type", "application/pdf")
		_, _ = w.Write(pdfBody)
	}))
	defer extSrv.Close()

	t.Setenv("INTERNAL_CALLER_KEY", "test-internal-key")
	t.Setenv("SIGNATURE_SERVICE_URL", "http://toca-signature:8093")
	t.Setenv("TOCA_SIGNATURE_SELF_URL", selfSrv.URL)

	repo := &fakeDocumentRepo{
		docs: []*document.Document{{
			ID:         "doc-self",
			TenantID:   "tenant-1",
			ContractID: "contract-self-url",
			Category:   document.CategoryContrato,
			Source:     document.SourceDeal,
		}},
	}
	stor := &fakeStorage{}
	svc := service.NewDocumentService(repo, stor).WithVirusScanner(&fakeVirusScanner{clean: true}).WithHTTPClient(extSrv.Client())

	if err := svc.PersistSignedContractPDF(context.Background(), "tenant-1", "contract-self-url", selfSrv.URL+"/api/v1/signature/internal/documenso/signed-pdf/env-1"); err != nil {
		t.Fatalf("PersistSignedContractPDF() error = %v", err)
	}
	if selfInternalKey != "test-internal-key" || selfTenantID != "tenant-1" || selfContractID != "contract-self-url" {
		t.Fatalf("expected internal auth headers + contract_id for TOCA_SIGNATURE_SELF_URL, got key=%q tenant=%q contract_id=%q", selfInternalKey, selfTenantID, selfContractID)
	}

	if err := svc.PersistSignedContractPDF(context.Background(), "tenant-1", "contract-ext-url", extSrv.URL+"/signed.pdf"); err != nil {
		t.Fatalf("external PersistSignedContractPDF() error = %v", err)
	}
	if extInternalKey != "" || extTenantID != "" {
		t.Fatalf("must never leak internal credentials to external origin, got key=%q tenant=%q", extInternalKey, extTenantID)
	}
}

func TestGetDownloadURLAndFileContent_RecoverSignedPDFOverDocxDraft(t *testing.T) {
	const docxMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	pdfBody := buildFakeSignedPDF("contract-signed-docx")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/pdf")
		_, _ = w.Write(pdfBody)
	}))
	defer srv.Close()

	repo := &fakeDocumentRepo{
		docs: []*document.Document{{
			ID:         "doc-signed-docx",
			TenantID:   "tenant-1",
			ContractID: "contract-signed-docx",
			Category:   document.CategoryContrato,
			Source:     document.SourceDeal,
			Status:     document.StatusAssinado,
			StorageKey: "tenant-1/contrato/rascunho.docx",
			FileType:   docxMime,
		}},
	}
	stor := &fakeStorage{existsResult: true}
	svc := service.NewDocumentService(repo, stor).WithVirusScanner(&fakeVirusScanner{clean: true}).WithHTTPClient(srv.Client())
	svc.SetContractLookup(&fakeContractLookupSigned{
		refreshedSignedURLByContract: map[string]string{
			"contract-signed-docx": srv.URL,
		},
	})

	url, err := svc.GetDownloadURL(context.Background(), "doc-signed-docx", "tenant-1")
	if err != nil {
		t.Fatalf("GetDownloadURL() error = %v", err)
	}
	if !strings.Contains(url, ".pdf") {
		t.Fatalf("expected presigned signed PDF URL, got %q", url)
	}
	if repo.docs[0].FileType != "application/pdf" {
		t.Fatalf("expected document FileType upgraded to application/pdf, got %q", repo.docs[0].FileType)
	}
	if stor.uploadCalls != 1 {
		t.Fatalf("expected 1 upload to replace DOCX draft, got %d", stor.uploadCalls)
	}

	// File content check when starting directly from a DOCX-backed signed row.
	repo.docs[0].StorageKey = "tenant-1/contrato/rascunho-2.docx"
	repo.docs[0].FileType = docxMime
	repo.docs[0].SignedSourceHash = ""

	pdfServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/pdf")
		_, _ = w.Write(pdfBody)
	}))
	defer pdfServer.Close()
	stor.internalURL = pdfServer.URL

	ctx := pkgcontext.WithTenantID(context.Background(), "tenant-1")
	gotDoc, bytesRead, err := svc.GetFileContent(ctx, "doc-signed-docx")
	if err != nil {
		t.Fatalf("GetFileContent() error = %v", err)
	}
	if gotDoc.FileType != "application/pdf" || string(bytesRead) != string(pdfBody) {
		t.Fatalf("expected signed PDF bytes and type, got type=%q len=%d", gotDoc.FileType, len(bytesRead))
	}
}

func TestGetDownloadURLAndFileContent_BlockDocxFallbackWhenSignedPDFMissing(t *testing.T) {
	const docxMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	repo := &fakeDocumentRepo{
		docs: []*document.Document{{
			ID:         "doc-stuck-docx",
			TenantID:   "tenant-1",
			ContractID: "contract-stuck-docx",
			Category:   document.CategoryContrato,
			Source:     document.SourceDeal,
			Status:     document.StatusAssinado,
			StorageKey: "tenant-1/contrato/rascunho.docx",
			FileType:   docxMime,
		}},
	}
	stor := &fakeStorage{existsResult: true}
	svc := service.NewDocumentService(repo, stor).WithVirusScanner(&fakeVirusScanner{clean: true})
	svc.SetContractLookup(&fakeContractLookupSigned{})

	if _, err := svc.GetDownloadURL(context.Background(), "doc-stuck-docx", "tenant-1"); err == nil {
		t.Fatal("expected error rather than leaking DOCX draft for signed contract document")
	}
	if _, _, err := svc.GetFileContent(pkgcontext.WithTenantID(context.Background(), "tenant-1"), "doc-stuck-docx"); err == nil {
		t.Fatal("expected GetFileContent error rather than leaking DOCX draft for signed contract document")
	}
}
