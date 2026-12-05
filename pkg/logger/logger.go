package logger

import (
	"context"
	"log/slog"
	"os"
	"sort"
)

type Logger = slog.Logger

type Config struct {
	Level  string
	Format string
}

var (
	defaultLogger *slog.Logger
)

func init() {
	base := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: slog.LevelInfo,
	})
	defaultLogger = slog.New(NewContextHandler(base))
	slog.SetDefault(defaultLogger)
}

func Setup(cfg Config) {
	var handler slog.Handler
	opts := &slog.HandlerOptions{
		Level: parseLevel(cfg.Level),
	}

	if cfg.Format == "text" {
		handler = slog.NewTextHandler(os.Stdout, opts)
	} else {
		handler = slog.NewJSONHandler(os.Stdout, opts)
	}

	// Wrap with ContextHandler so every *Context call automatically
	// inherits trace_id / request_id / tenant_id / user_id. The wrapper
	// is no-op for callers that pass context.Background() or nil.
	defaultLogger = slog.New(NewContextHandler(handler))
	slog.SetDefault(defaultLogger)
}

func Get() *Logger {
	return defaultLogger
}

func normalizeArgs(args ...any) []any {
	if len(args) == 0 {
		return nil
	}
	out := make([]any, 0, len(args))
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == nil && len(args) == 1 {
			continue
		}
		if fields, ok := arg.(map[string]interface{}); ok {
			keys := make([]string, 0, len(fields))
			for k := range fields {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			for _, k := range keys {
				out = append(out, k, fields[k])
			}
			continue
		}
		out = append(out, arg)
	}
	return out
}

func Info(msg string, args ...any) {
	defaultLogger.Info(msg, normalizeArgs(args...)...)
}

func Error(msg string, args ...any) {
	defaultLogger.Error(msg, normalizeArgs(args...)...)
}

func Debug(msg string, args ...any) {
	defaultLogger.Debug(msg, normalizeArgs(args...)...)
}

func Warn(msg string, args ...any) {
	defaultLogger.Warn(msg, normalizeArgs(args...)...)
}

// InfoContext / ErrorContext / WarnContext / DebugContext route the call
// through slog.Record's context-aware path so ContextHandler can inject
// trace_id, request_id, tenant_id and user_id automatically. Prefer
// these in handlers / services where a ctx is available.
func InfoContext(ctx context.Context, msg string, args ...any) {
	defaultLogger.InfoContext(ctx, msg, normalizeArgs(args...)...)
}

func ErrorContext(ctx context.Context, msg string, args ...any) {
	defaultLogger.ErrorContext(ctx, msg, normalizeArgs(args...)...)
}

func WarnContext(ctx context.Context, msg string, args ...any) {
	defaultLogger.WarnContext(ctx, msg, normalizeArgs(args...)...)
}

func DebugContext(ctx context.Context, msg string, args ...any) {
	defaultLogger.DebugContext(ctx, msg, normalizeArgs(args...)...)
}

func With(args ...any) *Logger {
	return defaultLogger.With(normalizeArgs(args...)...)
}

// FromContext returns the package logger. The handler already pulls
// per-request attributes from ctx, so the same logger value is enough —
// callers must use *Context methods (InfoContext, etc.) to keep that
// correlation, otherwise the ctx is dropped and the attributes don't
// appear.
func FromContext(ctx context.Context) *Logger {
	return defaultLogger
}

func parseLevel(level string) slog.Level {
	switch level {
	case "debug":
		return slog.LevelDebug
	case "info":
		return slog.LevelInfo
	case "warn":
		return slog.LevelWarn
	case "error":
		return slog.LevelError
	default:
		return slog.LevelInfo
	}
}
