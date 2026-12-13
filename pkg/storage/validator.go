package storage

import (
	"bytes"
	"encoding/xml"
	"fmt"
	"html"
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
	FinancialProofsBucket: {
		MaxSize: 25 * 1024 * 1024, // 25MB
		AllowedMIME: []string{
			"application/pdf",
			"image/jpeg",
			"image/png",
			"image/webp",
		},
	},
}

func Validate(bucket string, filename string, size int64, headBytes []byte) (string, error) {
	ext, _, err := ValidateWithMIME(bucket, filename, size, headBytes)
	return ext, err
}

// ValidatePortalChecklistMetadata validates file extension, declared MIME type,
// and declared size against bucket limits before direct/presigned uploads.
func ValidatePortalChecklistMetadata(bucket, filename, contentType string, size int64) error {
	limit, ok := limits[bucket]
	if !ok {
		return fmt.Errorf("unknown bucket: %s", bucket)
	}
	if size < 0 {
		return fmt.Errorf("invalid file size: %d", size)
	}
	if size > limit.MaxSize {
		return fmt.Errorf("file size %d exceeds limit %d for bucket %s", size, limit.MaxSize, bucket)
	}
	ext := strings.ToLower(strings.TrimSpace(filepath.Ext(filename)))
	allowedExt := map[string]string{
		".pdf":  "application/pdf",
		".jpg":  "image/jpeg",
		".jpeg": "image/jpeg",
		".png":  "image/png",
		".webp": "image/webp",
	}
	expectedPrefix, knownExt := allowedExt[ext]
	if !knownExt {
		return fmt.Errorf("file extension %q is not allowed", ext)
	}
	extAllowed := false
	for _, m := range limit.AllowedMIME {
		if expectedPrefix == m {
			extAllowed = true
			break
		}
	}
	if !extAllowed {
		return fmt.Errorf("file type %s is not allowed in bucket %s", expectedPrefix, bucket)
	}
	if ct := strings.ToLower(strings.TrimSpace(strings.SplitN(contentType, ";", 2)[0])); ct != "" {
		ctAllowed := false
		for _, m := range limit.AllowedMIME {
			if ct == m {
				ctAllowed = true
				break
			}
		}
		if !ctAllowed {
			return fmt.Errorf("content_type %q is not allowed in bucket %s", ct, bucket)
		}
		if (expectedPrefix == "application/pdf") != (ct == "application/pdf") {
			return fmt.Errorf("content_type %q does not match file extension %q", ct, ext)
		}
	}
	return nil
}

// RejectDangerousPayload inspects sniffed content headers and blocks active scripts,
// HTML/SVG/XML documents, and binaries regardless of file extension.
func RejectDangerousPayload(filename string, headBytes []byte) error {
	if len(headBytes) == 0 {
		return nil
	}
	detected := strings.ToLower(strings.SplitN(mimetype.Detect(headBytes).String(), ";", 2)[0])
	switch detected {
	case "text/html",
		"image/svg+xml",
		"text/xml",
		"application/xml",
		"application/xhtml+xml",
		"application/javascript",
		"text/javascript",
		"application/x-executable",
		"application/x-mach-binary",
		"application/x-msdownload",
		"application/vnd.microsoft.portable-executable",
		"application/x-sh",
		"text/x-shellscript":
		return fmt.Errorf("unsafe file content %q detected for %s", detected, filename)
	}
	trimmedLower := strings.ToLower(string(bytes.TrimSpace(headBytes)))
	for _, prefix := range []string{"<!doctype html", "<html", "<svg", "<script", "<?xml"} {
		if strings.HasPrefix(trimmedLower, prefix) {
			return fmt.Errorf("unsafe markup content (%s) detected for %s", prefix, filename)
		}
	}
	return nil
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
		if err := validateSVGContentPrefix(headBytes, size > int64(len(headBytes))); err != nil {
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
	unsafeSVGTagPattern   = regexp.MustCompile(`(?is)<\s*(script|foreignobject|iframe|object|embed|applet|style|animate|set|animatemotion|animatetransform|feimage|handler)\b`)
	unsafeSVGEventPattern = regexp.MustCompile(`(?is)\bon[a-z0-9_-]+\s*=`)
	unsafeSVGURIPattern   = regexp.MustCompile(`(?is)(javascript:|vbscript:|data\s*:\s*(?:text/html|image/svg\+xml))`)
	unsafeSVGHrefPattern  = regexp.MustCompile(`(?is)(?:xlink:)?href\s*=\s*["']\s*(?:https?:|//)`)
)

func normalizeSVGAttrValue(raw string) string {
	// Decode XML/HTML entities twice in case of double-encoded schemes, then strip
	// whitespace and ASCII control characters before inspecting URI/style payloads.
	decoded := html.UnescapeString(html.UnescapeString(raw))
	var b strings.Builder
	b.Grow(len(decoded))
	for _, r := range decoded {
		if r <= 0x20 || r == 0x7f {
			continue
		}
		b.WriteRune(r)
	}
	return strings.ToLower(b.String())
}

func validateSVGAttr(name, value string) error {
	attrName := strings.ToLower(strings.TrimSpace(name))
	if strings.HasPrefix(attrName, "on") {
		return fmt.Errorf("unsafe svg content: inline event handlers are not allowed")
	}
	compact := normalizeSVGAttrValue(value)
	if strings.Contains(compact, "javascript:") || strings.Contains(compact, "vbscript:") {
		return fmt.Errorf("unsafe svg content: executable URI scheme is not allowed")
	}
	if attrName == "style" {
		if strings.Contains(compact, "@import") || strings.Contains(compact, "expression(") ||
			(strings.Contains(compact, "url(") && !strings.Contains(compact, "url(#") && !strings.Contains(compact, "url('#") && !strings.Contains(compact, `url("#`)) {
			return fmt.Errorf("unsafe svg content: unsafe inline style directives are not allowed")
		}
	}
	switch attrName {
	case "href", "src", "action", "formaction", "poster", "data":
		if compact == "" || strings.HasPrefix(compact, "#") {
			return nil
		}
		if strings.HasPrefix(compact, "http:") || strings.HasPrefix(compact, "https:") || strings.HasPrefix(compact, "//") {
			return fmt.Errorf("unsafe svg content: remote href references are not allowed")
		}
		if strings.HasPrefix(compact, "data:") {
			return fmt.Errorf("unsafe svg content: executable or embedded data URI is not allowed")
		}
	}
	return nil
}

func validateSVGContent(data []byte) error {
	return validateSVGContentPrefix(data, false)
}

func validateSVGContentPrefix(data []byte, partial bool) error {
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
	dec := xml.NewDecoder(bytes.NewReader(data))
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			if partial {
				// ValidateWithMIME only receives the first 512 bytes when sniffing large
				// SVGs; ValidateSafeSVG enforces full XML completion on the whole stream.
				break
			}
			return fmt.Errorf("unsafe svg content: invalid xml structure: %w", err)
		}
		switch t := tok.(type) {
		case xml.Directive:
			return fmt.Errorf("unsafe svg content: XML directives/DOCTYPE are not allowed")
		case xml.ProcInst:
			if !strings.EqualFold(t.Target, "xml") {
				return fmt.Errorf("unsafe svg content: processing instruction %q is not allowed", t.Target)
			}
		case xml.StartElement:
			tag := strings.ToLower(t.Name.Local)
			switch tag {
			case "script", "foreignobject", "iframe", "object", "embed", "applet", "style", "animate", "set", "animatemotion", "animatetransform", "feimage", "handler":
				return fmt.Errorf("unsafe svg content: element <%s> is not allowed", tag)
			}
			for _, attr := range t.Attr {
				if err := validateSVGAttr(attr.Name.Local, attr.Value); err != nil {
					return err
				}
			}
		case xml.CharData:
			decoded := html.UnescapeString(html.UnescapeString(string(t)))
			if unsafeSVGTagPattern.MatchString(decoded) || unsafeSVGURIPattern.MatchString(decoded) {
				return fmt.Errorf("unsafe svg content: encoded script/URI payload is not allowed")
			}
		}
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
