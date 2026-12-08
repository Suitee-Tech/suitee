package services

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"io"
	"testing"

	"github.com/oginoino/toca/pkg/virusscan"
	"github.com/oginoino/toca/toca-ops/internal/models/inspection"
)

type lote2VirusScanner struct {
	res virusscan.Result
	err error
}

func (s *lote2VirusScanner) Scan(_ context.Context, _ io.Reader) (virusscan.Result, error) {
	return s.res, s.err
}

type lote2InspectionRepo struct {
	inspection.Repository
	rec *inspection.Inspection
}

func (r *lote2InspectionRepo) GetByID(_ context.Context, tenantID, id string) (*inspection.Inspection, error) {
	if r.rec == nil || r.rec.TenantID != tenantID || r.rec.ID != id {
		return nil, nil
	}
	cp := *r.rec
	cp.Findings = append([]inspection.Finding(nil), r.rec.Findings...)
	return &cp, nil
}

func (r *lote2InspectionRepo) Update(_ context.Context, insp *inspection.Inspection) error {
	cp := *insp
	r.rec = &cp
	return nil
}

func makeLote2JPEG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 16, 16))
	for y := 0; y < 16; y++ {
		for x := 0; x < 16; x++ {
			img.Set(x, y, color.RGBA{R: 120, G: 80, B: 40, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, nil); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	return buf.Bytes()
}

func TestInspectionUpload_FailsClosedWhenScannerMissingOrInfected(t *testing.T) {
	rawJPEG := makeLote2JPEG(t)

	t.Run("nil scanner fails closed with ErrScannerUnavailable before storage", func(t *testing.T) {
		repo := &lote2InspectionRepo{rec: &inspection.Inspection{
			ID:       "insp-1",
			TenantID: "tenant-A",
			Findings: []inspection.Finding{{ID: "finding-1"}},
		}}
		store := &stubStorage{}
		svc := NewInspectionService(repo, nil).WithStorage(store)

		_, err := svc.UploadFindingPhotos(context.Background(), "tenant-A", "insp-1", "finding-1", "actor-1", "Op", []FindingPhotoUpload{
			{RawBytes: rawJPEG, FileName: "photo.jpg"},
		})
		if !errors.Is(err, virusscan.ErrScannerUnavailable) {
			t.Fatalf("expected ErrScannerUnavailable, got %v", err)
		}
		if len(store.uploads) != 0 {
			t.Fatalf("expected 0 uploads when scanner missing, got %d", len(store.uploads))
		}
	})

	t.Run("infected file rejected with ErrVirusFound before storage", func(t *testing.T) {
		repo := &lote2InspectionRepo{rec: &inspection.Inspection{
			ID:       "insp-1",
			TenantID: "tenant-A",
			Findings: []inspection.Finding{{ID: "finding-1"}},
		}}
		store := &stubStorage{}
		svc := NewInspectionService(repo, nil).
			WithStorage(store).
			WithVirusScanner(&lote2VirusScanner{err: virusscan.ErrVirusFound})

		_, err := svc.UploadFindingPhotos(context.Background(), "tenant-A", "insp-1", "finding-1", "actor-1", "Op", []FindingPhotoUpload{
			{RawBytes: rawJPEG, FileName: "eicar.jpg"},
		})
		if !errors.Is(err, virusscan.ErrVirusFound) {
			t.Fatalf("expected ErrVirusFound, got %v", err)
		}
		if len(store.uploads) != 0 {
			t.Fatalf("expected 0 uploads for infected file, got %d", len(store.uploads))
		}
	})
}
