import importlib
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

OCR_ROOT = Path(__file__).resolve().parents[1]
if str(OCR_ROOT) not in sys.path:
    sys.path.insert(0, str(OCR_ROOT))

ocr_main = importlib.import_module("app.main")


@pytest.fixture
def client(monkeypatch):
    async def fake_to_thread(fn, *args, **kwargs):
        return fn(*args, **kwargs)

    monkeypatch.setattr(ocr_main, "_converter", None)
    monkeypatch.setattr(ocr_main, "_converter_error", None)
    monkeypatch.setattr(ocr_main, "get_converter", lambda: SimpleNamespace())
    monkeypatch.setattr(ocr_main.asyncio, "to_thread", fake_to_thread)
    monkeypatch.setenv("INTERNAL_API_KEY", "test-internal-secret")

    with TestClient(ocr_main.app) as c:
        yield c


def test_live_and_health_endpoints(client):
    for path in ("/health", "/live", "/health/live"):
        resp = client.get(path)
        assert resp.status_code == 200
        assert resp.json() == {"status": "ok"}


def test_ready_and_metrics_states(monkeypatch):
    monkeypatch.setattr(ocr_main, "get_converter", lambda: (_ for _ in ()).throw(RuntimeError("boom")))
    with TestClient(ocr_main.app) as c:
        monkeypatch.setattr(ocr_main, "_converter", None)
        monkeypatch.setattr(ocr_main, "_converter_error", None)
        assert c.get("/ready").status_code == 503
        assert "toca_ocr_ready 0" in c.get("/metrics").text

        monkeypatch.setattr(ocr_main, "_converter_error", RuntimeError("model_err"))
        resp_err = c.get("/health/ready")
        assert resp_err.status_code == 503
        assert resp_err.json()["reason"] == "model_load_failed"

        monkeypatch.setattr(ocr_main, "_converter_error", None)
        monkeypatch.setattr(ocr_main, "_converter", SimpleNamespace())
        assert c.get("/ready").status_code == 200
        assert "toca_ocr_ready 1" in c.get("/metrics").text


def test_parse_requires_internal_key(client):
    resp_missing = client.post("/ocr/parse", json={"source_url": "https://example.com/a.pdf"})
    assert resp_missing.status_code == 401

    resp_wrong = client.post(
        "/ocr/parse",
        headers={"X-Internal-Key": "wrong-key"},
        json={"source_url": "https://example.com/a.pdf"},
    )
    assert resp_wrong.status_code == 401


def test_parse_validation_and_success(client, monkeypatch):
    headers = {"X-Internal-Key": "test-internal-secret"}

    resp_bad_ct = client.post("/ocr/parse", headers=headers, content=b"plain-text")
    assert resp_bad_ct.status_code == 415

    resp_no_url = client.post("/ocr/parse", headers=headers, json={})
    assert resp_no_url.status_code == 400

    resp_empty = client.post(
        "/ocr/parse",
        headers=headers,
        files={"file": ("empty.pdf", b"", "application/pdf")},
    )
    assert resp_empty.status_code == 400

    monkeypatch.setattr(
        ocr_main,
        "_convert_bytes",
        lambda content, filename: {
            "text": "Contrato de Locação",
            "pages": 1,
            "confidence": 0.98,
            "filename": filename,
        },
    )
    resp_ok = client.post(
        "/ocr/parse",
        headers=headers,
        files={"file": ("contrato.pdf", b"%PDF-1.4\nfake", "application/pdf")},
    )
    assert resp_ok.status_code == 200
    assert resp_ok.json()["text"] == "Contrato de Locação"
    assert resp_ok.json()["pages"] == 1
