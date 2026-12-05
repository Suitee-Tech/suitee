package storage

import (
	"bytes"
	"fmt"
	"io"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/gabriel-vasile/mimetype"
)

type BucketLimit struct {
	MaxSize     int64
	AllowedMIME []string
}

var limits = map[string]BucketLimit{
	"toca-avatars": {
		MaxSize: 5 * 1024 * 1024, // 5MB
		AllowedMIME: []string{
			"image/jpeg",
			"image/png",
			"image/webp",
			"image/svg+xml",
		},
	},
	"toca-logos": {
		MaxSize: 5 * 1024 * 1024, // 5MB
		AllowedMIME: []string{
			"image/jpeg",
			"image/png",
			"image/webp",
			"image/svg+xml",
		},
	},
	"toca-documents": {
		MaxSize: 25 * 1024 * 1024, // 25MB
		AllowedMIME: []string{
			"application/pdf",
			"image/jpeg",
			"image/png",
		},
	},
	"toca-message-attachments": {
		MaxSize: 10 * 1024 * 1024, // 10MB
		AllowedMIME: []string{
			"image/jpeg",
			"image/png",
			"image/webp",
			"image/gif",
			"application/pdf",
		},
	},
	"toca-property-images": {
		MaxSize: 10 * 1024 * 1024,
		AllowedMIME: []string{
			"image/jpeg",
			"image/png",
			"image/webp",
		},
	},
	InspectionsBucket: {
		MaxSize: 25 * 1024 * 1024, // 25MB
		AllowedMIME: []string{
			"image/jpeg",
			"image/png",
			"image/webp",
			"application/pdf",
		},
	},
}

func Validate(bucket string, filename string, size int64, headBytes []byte) (string, error) {
	ext, _, err := ValidateWithMIME(bucket, filename, size, headBytes)
	return ext, err
}

// ValidateWithMIME validates a file and returns both its safe extension and
// the MIME detected from the content. Upload callers should use the returned
// MIME instead of trusting the multipart header or persisting "image/*".
func ValidateWithMIME(bucket string, filename string, size int64, headBytes []byte) (string, string, error) {
	limit, ok := limits[bucket]
	if !ok {
		return "", "", fmt.Errorf("unknown bucket: %s", bucket)
	}

	if size > limit.MaxSize {
		return "", "", fmt.Errorf("file size %d exceeds limit %d for bucket %s", size, limit.MaxSize, bucket)
	}

	mtype := mimetype.Detect(headBytes)
	detectedMime := mtype.String()

	// Check if MIME is allowed
	allowed := false
	for _, mime := range limit.AllowedMIME {
		if strings.HasPrefix(detectedMime, mime) {
			allowed = true
			break
		}
	}

	// Special case for SVG since mimetype package might detect it as text/xml
	if !allowed && strings.Contains(detectedMime, "xml") && strings.HasSuffix(strings.ToLower(filename), ".svg") {
		for _, mime := range limit.AllowedMIME {
			if mime == "image/svg+xml" {
				allowed = true
				detectedMime = "image/svg+xml"
				break
			}
		}
	}

	if !allowed {
		return "", "", fmt.Errorf("file type %s is not allowed in bucket %s", detectedMime, bucket)
	}

	// Safe extension based on mime type, fallback to original extension if needed
	ext := mtype.Extension()
	if detectedMime == "image/svg+xml" {
		if err := validateSVGContent(headBytes); err != nil {
			return "", "", err
		}
		ext = ".svg"
	}
	if ext == "" {
		ext = filepath.Ext(filename)
	}

	return ext, detectedMime, nil
}

const maxSafeSVGBytes int64 = 5 * 1024 * 1024

var (
	unsafeSVGTagPattern   = regexp.MustCompile(`(?is)<\s*(script|foreignobject|iframe|object|embed|applet)\b`)
	unsafeSVGEventPattern = regexp.MustCompile(`(?is)\bon[a-z0-9_-]+\s*=`)
	unsafeSVGURIPattern   = regexp.MustCompile(`(?is)(javascript:|vbscript:|data\s*:\s*text/html)`)
	unsafeSVGHrefPattern  = regexp.MustCompile(`(?is)(?:xlink:)?href\s*=\s*["']\s*(?:https?:|//)`)
)

func validateSVGContent(data []byte) error {
	if unsafeSVGTagPattern.Match(data) {
		return fmt.Errorf("unsafe svg content: active script/embedded elements are not allowed")
	}
	if unsafeSVGEventPattern.Match(data) {
		return fmt.Errorf("unsafe svg content: inline event handlers are not allowed")
	}
	if unsafeSVGURIPattern.Match(data) {
		return fmt.Errorf("unsafe svg content: executable URI scheme is not allowed")
	}
	if unsafeSVGHrefPattern.Match(data) {
		return fmt.Errorf("unsafe svg content: remote href references are not allowed")
	}
	return nil
}

// ValidateSafeSVG reads the full SVG payload (up to maxSafeSVGBytes), rejects
// active script/event/remote-href constructs across the entire file (not just
// the MIME sniff header), and returns a fresh Reader over the verified bytes.
func ValidateSafeSVG(r io.Reader) (io.Reader, error) {
	limited := io.LimitReader(r, maxSafeSVGBytes+1)
	data, err := io.ReadAll(limited)
	if err != nil {
		return nil, fmt.Errorf("failed to read svg upload: %w", err)
	}
	if int64(len(data)) > maxSafeSVGBytes {
		return nil, fmt.Errorf("svg file exceeds maximum allowed size")
	}
	if err := validateSVGContent(data); err != nil {
		return nil, err
	}
	return bytes.NewReader(data), nil
}
