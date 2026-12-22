package tracing

import (
	"context"
	"testing"

	"go.opentelemetry.io/otel"
)

func TestInitProvider_WithoutEndpointDoesNotExport(t *testing.T) {
	prevTP := otel.GetTracerProvider()
	prevProp := otel.GetTextMapPropagator()
	t.Cleanup(func() {
		otel.SetTracerProvider(prevTP)
		otel.SetTextMapPropagator(prevProp)
	})

	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "")
	t.Setenv("OTEL_TRACES_EXPORTER", "")

	shutdown, err := InitProvider("test-service")
	if err != nil {
		t.Fatalf("InitProvider returned error: %v", err)
	}

	_, span := otel.Tracer("test").Start(context.Background(), "noop-export-span")
	span.End()

	if err := shutdown(context.Background()); err != nil {
		t.Fatalf("shutdown returned error: %v", err)
	}
}

func TestInitProvider_ExporterNoneOverridesEndpoint(t *testing.T) {
	prevTP := otel.GetTracerProvider()
	prevProp := otel.GetTextMapPropagator()
	t.Cleanup(func() {
		otel.SetTracerProvider(prevTP)
		otel.SetTextMapPropagator(prevProp)
	})

	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://nonexistent.invalid:4317")
	t.Setenv("OTEL_TRACES_EXPORTER", "NONE")

	shutdown, err := InitProvider("test-service")
	if err != nil {
		t.Fatalf("InitProvider returned error: %v", err)
	}

	_, span := otel.Tracer("test").Start(context.Background(), "disabled-export-span")
	span.End()

	if err := shutdown(context.Background()); err != nil {
		t.Fatalf("shutdown returned error: %v", err)
	}
}
