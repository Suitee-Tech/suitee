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


def test_internal_key_fails_closed_when_unset(monkeypatch):
    monkeypatch.setattr(ocr_main, "get_converter", lambda: SimpleNamespace())
    monkeypatch.delenv("INTERNAL_API_KEY", raising=False)
    with TestClient(ocr_main.app) as c:
        resp = c.post(
            "/ocr/parse",
            files={"file": ("doc.pdf", b"%PDF-1.4\nfake", "application/pdf")},
        )
        assert resp.status_code == 401


def test_source_url_ssrf_and_size_caps(client, monkeypatch):
    headers = {"X-Internal-Key": "test-internal-secret"}

    for bad_url in (
        "file:///etc/passwd",
        "http://127.0.0.1:8080/secret",
        "http://169.254.169.254/latest/meta-data/",
        "https://user:pass@example.com/a.pdf",
    ):
        resp = client.post("/ocr/parse", headers=headers, json={"source_url": bad_url})
        assert resp.status_code == 400, f"expected 400 for {bad_url}, got {resp.status_code}"

    monkeypatch.setattr(ocr_main, "MAX_DOCUMENT_BYTES", 8)
    resp_big = client.post(
        "/ocr/parse",
        headers=headers,
        files={"file": ("big.pdf", b"0123456789", "application/pdf")},
    )
    assert resp_big.status_code == 413


def test_ensure_writable_cache_dirs_redirects_unwritable_empty_paths(tmp_path, monkeypatch):
    readonly_dir = tmp_path / "readonly-cache"
    readonly_dir.mkdir()
    monkeypatch.setenv("HF_HOME", str(readonly_dir / "hf"))
    monkeypatch.setenv("DOCLING_ARTIFACTS_PATH", str(readonly_dir / "docling"))
    monkeypatch.setenv("EASYOCR_MODULE_PATH", str(readonly_dir / "easyocr"))
    monkeypatch.setattr(
        ocr_main,
        "_dir_is_writable",
        lambda path: str(fallback_root) in str(path),
    )

    fallback_root = tmp_path / "fallback-cache"
    resolved = ocr_main._ensure_writable_cache_dirs(fallback_root=fallback_root)

    assert resolved["HF_HOME"] == str(fallback_root / "huggingface")
    assert resolved["DOCLING_ARTIFACTS_PATH"] == str(fallback_root / "docling")
    assert resolved["EASYOCR_MODULE_PATH"] == str(fallback_root / "easyocr")
    assert (fallback_root / "docling").is_dir()


def test_sanitize_url_credentials_strips_presigned_query():
    msg = "Client error for url 'https://storage.local/doc.pdf?X-Amz-Signature=deadbeef&token=secret123'"
    sanitized = ocr_main._sanitize_url_credentials(msg)
    assert "deadbeef" not in sanitized
    assert "secret123" not in sanitized
    assert "https://storage.local/doc.pdf?[redacted]" in sanitized
