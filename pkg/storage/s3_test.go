package storage

import "testing"

func TestNewS3StorageAWSNativeWithIAMAndBucketMapping(t *testing.T) {
	st, err := NewS3Storage(S3Config{
		Region: "us-east-1",
		BucketMap: map[string]string{
			"toca-documents": "example-documents-bucket",
			"toca-avatars":   "example-avatars-bucket",
		},
		PublicBucketURLs: map[string]string{
			"toca-avatars": "https://d123456.cloudfront.net/",
		},
	})
	if err != nil {
		t.Fatalf("NewS3Storage AWS native failed: %v", err)
	}
	if !st.IsPrivate("toca-documents") || !st.IsPrivate("example-documents-bucket") {
		t.Fatal("expected documents bucket (logical and physical) to remain private")
	}
	if got := st.GetURL("toca-documents", "tenant/a.pdf"); got != "" {
		t.Fatalf("expected empty public URL for private bucket, got %q", got)
	}
	if got := st.GetURL("toca-avatars", "tenant/pic.png"); got != "https://d123456.cloudfront.net/tenant/pic.png" {
		t.Fatalf("unexpected CloudFront URL: %q", got)
	}
	if got := st.GetURL("toca-logos", "tenant/logo.svg"); got != "https://toca-logos.s3.us-east-1.amazonaws.com/tenant/logo.svg" {
		t.Fatalf("unexpected virtual-hosted S3 URL: %q", got)
	}
}

func TestNewFromEnvAWSS3WithoutStaticKeys(t *testing.T) {
	t.Setenv("STORAGE_PROVIDER", "s3")
	t.Setenv("S3_ENDPOINT", "")
	t.Setenv("S3_ACCESS_KEY", "")
	t.Setenv("S3_SECRET_KEY", "")
	t.Setenv("S3_REGION", "us-east-1")
	t.Setenv("S3_BUCKET_DOCUMENTS", "example-documents-bucket")
	t.Setenv("S3_PUBLIC_URL_PROPERTY_IMAGES", "https://d999.cloudfront.net")

	svc, err := NewFromEnv()
	if err != nil {
		t.Fatalf("NewFromEnv AWS S3 failed: %v", err)
	}
	s3Svc, ok := svc.(*S3Storage)
	if !ok {
		t.Fatalf("expected *S3Storage, got %T", svc)
	}
	if s3Svc.resolveBucket("toca-documents") != "example-documents-bucket" {
		t.Fatalf("unexpected mapped documents bucket: %q", s3Svc.resolveBucket("toca-documents"))
	}
	if got := svc.GetURL("toca-property-images", "prop/1.jpg"); got != "https://d999.cloudfront.net/prop/1.jpg" {
		t.Fatalf("unexpected properties CloudFront URL: %q", got)
	}
}
