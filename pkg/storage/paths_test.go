package storage

import "testing"

func TestExtractUploadObjectKey(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want string
		ok   bool
	}{
		{
			name: "relative legacy path",
			raw:  "/uploads/toca-documents/tenant-1/tickets/ticket-1/Fundo.png",
			want: "tenant-1/tickets/ticket-1/Fundo.png",
			ok:   true,
		},
		{
			name: "absolute legacy URL",
			raw:  "https://api.suitee.com.br/uploads/toca-documents/tenant-1/tickets/ticket-1/Fundo.png?version=1",
			want: "tenant-1/tickets/ticket-1/Fundo.png",
			ok:   true,
		},
		{
			name: "encoded filename",
			raw:  "/uploads/toca-documents/tenant-1/tickets/ticket-1/arquivo%20final.png",
			want: "tenant-1/tickets/ticket-1/arquivo final.png",
			ok:   true,
		},
		{
			name: "different bucket",
			raw:  "/uploads/toca-avatars/tenant-1/avatar.png",
			ok:   false,
		},
		{
			name: "signed Supabase URL",
			raw:  "https://project.supabase.co/storage/v1/object/sign/toca-documents/tenant-1/file.png?token=abc",
			ok:   false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, ok := ExtractUploadObjectKey("toca-documents", tt.raw)
			if ok != tt.ok || got != tt.want {
				t.Fatalf("ExtractUploadObjectKey() = (%q, %t), want (%q, %t)", got, ok, tt.want, tt.ok)
			}
		})
	}
}

func TestExtractStorageObjectKey(t *testing.T) {
	cases := []struct {
		name   string
		bucket string
		raw    string
		want   string
		ok     bool
	}{
		{
			name:   "authenticated supabase url",
			bucket: "toca-inspections",
			raw:    "http://localhost:54321/storage/v1/object/authenticated/toca-inspections/tenants/t1/inspections/i1/f1/photo.jpg",
			want:   "tenants/t1/inspections/i1/f1/photo.jpg",
			ok:     true,
		},
		{
			name:   "public supabase url",
			bucket: "toca-inspections",
			raw:    "https://proj.supabase.co/storage/v1/object/public/toca-inspections/tenants/t1/p.jpg?v=1",
			want:   "tenants/t1/p.jpg",
			ok:     true,
		},
		{
			name:   "legacy upload path",
			bucket: "toca-inspections",
			raw:    "/uploads/toca-inspections/tenants/t1/p.jpg",
			want:   "tenants/t1/p.jpg",
			ok:     true,
		},
		{
			name:   "already signed url re-extracts object key without token",
			bucket: "toca-inspections",
			raw:    "http://localhost:54321/storage/v1/object/sign/toca-inspections/tenants/t1/p.jpg?token=abc",
			want:   "tenants/t1/p.jpg",
			ok:     true,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := ExtractStorageObjectKey(tc.bucket, tc.raw)
			if ok != tc.ok || got != tc.want {
				t.Fatalf("ExtractStorageObjectKey() = (%q, %t), want (%q, %t)", got, ok, tc.want, tc.ok)
			}
		})
	}
}
