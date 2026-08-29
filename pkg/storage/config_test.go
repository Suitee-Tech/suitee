package storage

import "testing"

func TestLocalUploadsURLUsesActiveEnvironment(t *testing.T) {
	tests := []struct {
		name    string
		env     map[string]string
		wantURL string
	}{
		{
			name:    "explicit uploads URL",
			env:     map[string]string{"PUBLIC_UPLOADS_URL": "https://beta.example/uploads"},
			wantURL: "https://beta.example/uploads",
		},
		{
			name:    "gateway URL",
			env:     map[string]string{"PUBLIC_GATEWAY_URL": "https://beta.example"},
			wantURL: "https://beta.example/uploads",
		},
		{
			name:    "API URL",
			env:     map[string]string{"PUBLIC_API_URL": "https://beta.example/api/v1"},
			wantURL: "https://beta.example/uploads",
		},
		{
			name:    "local default",
			env:     map[string]string{},
			wantURL: "http://localhost:8080/uploads",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("PUBLIC_UPLOADS_URL", "")
			t.Setenv("PUBLIC_GATEWAY_URL", "")
			t.Setenv("PUBLIC_API_URL", "")
			for key, value := range tt.env {
				t.Setenv(key, value)
			}
			if got := localUploadsURL(); got != tt.wantURL {
				t.Fatalf("localUploadsURL() = %q, want %q", got, tt.wantURL)
			}
		})
	}
}
