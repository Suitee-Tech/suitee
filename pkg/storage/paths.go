package storage

import (
	"net/url"
	"strings"
)

// ExtractUploadObjectKey converts a legacy /uploads/{bucket}/{key} reference
// back to the object key used by the configured storage provider. It accepts
// both relative paths and absolute URLs so records created by older local or
// production deployments can be migrated at read time.
func ExtractUploadObjectKey(bucket, rawURL string) (string, bool) {
	bucket = strings.Trim(bucket, "/")
	value := strings.TrimSpace(rawURL)
	if bucket == "" || value == "" {
		return "", false
	}

	parsed, err := url.Parse(value)
	if err != nil {
		return "", false
	}

	prefix := "/uploads/" + bucket + "/"
	if !strings.HasPrefix(parsed.Path, prefix) {
		return "", false
	}

	key, err := url.PathUnescape(strings.TrimPrefix(parsed.Path, prefix))
	if err != nil {
		return "", false
	}
	key = strings.TrimSpace(key)
	if key == "" {
		return "", false
	}
	return key, true
}
