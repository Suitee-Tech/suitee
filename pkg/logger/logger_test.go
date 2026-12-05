package logger

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
)

func TestLoggerNormalizesMapAndNilArgsWithoutBadKey(t *testing.T) {
	var buf bytes.Buffer
	old := defaultLogger
	defaultLogger = slog.New(NewContextHandler(slog.NewJSONHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() {
		defaultLogger = old
		slog.SetDefault(old)
	})

	Warn("legacy warning", nil)
	Error("db failure", map[string]interface{}{"error": "timeout", "attempt": 2})

	out := buf.String()
	if strings.Contains(out, "!BADKEY") {
		t.Fatalf("unexpected !BADKEY in log output: %s", out)
	}
	if !strings.Contains(out, `"error":"timeout"`) || !strings.Contains(out, `"attempt":2`) {
		t.Fatalf("normalized map fields missing in log output: %s", out)
	}
}
