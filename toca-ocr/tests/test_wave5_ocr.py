import asyncio
import importlib
import socket
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

OCR_ROOT = Path(__file__).resolve().parents[1]
if str(OCR_ROOT) not in sys.path:
    sys.path.insert(0, str(OCR_ROOT))

ocr_main = importlib.import_module("app.main")


def test_allowlist_enforces_port_scheme_and_blocks_metadata_ip(monkeypatch):
    monkeypatch.setattr(ocr_main, "_converter", SimpleNamespace())
    monkeypatch.setattr(ocr_main, "_converter_error", None)
    monkeypatch.setattr(ocr_main, "get_converter", lambda: SimpleNamespace())
    monkeypatch.setenv("INTERNAL_API_KEY", "test-internal-secret")
    monkeypatch.setenv("APP_MODE", "release")
    monkeypatch.setenv("S3_ENDPOINT", "minio:4566")
    monkeypatch.setenv("SUPABASE_PUBLIC_URL", "https://storage.example.test:8443")

    headers = {"X-Internal-Key": "test-internal-secret"}
    with TestClient(ocr_main.app) as client:
        # Wrong port on allowlisted host must be blocked
        r_bad_port = client.post("/ocr/parse", headers=headers, json={"source_url": "http://minio:9001/bucket/doc.pdf"})
        assert r_bad_port.status_code == 400

        # HTTP downgrade on HTTPS-configured allowlisted endpoint must be blocked in release
        r_bad_scheme = client.post(
            "/ocr/parse",
            headers=headers,
            json={"source_url": "http://storage.example.test:8443/bucket/doc.pdf"},
        )
        assert r_bad_scheme.status_code == 400

        # Cloud metadata IP returned for an allowlisted host must still be rejected
        async def _resolve_meta(_host, port):
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("169.254.169.254", port))]

        monkeypatch.setattr(ocr_main, "_resolve_host", _resolve_meta)
        r_meta = client.post(
            "/ocr/parse",
            headers=headers,
            json={"source_url": "https://storage.example.test:8443/latest/meta-data/"},
        )
        assert r_meta.status_code == 400


def test_markdown_export_failure_propagates_instead_of_returning_empty(monkeypatch):
    class _BrokenDoc:
        def export_to_markdown(self):
            raise ValueError("broken markdown")

    class _FakeConverter:
        def convert(self, _stream):
            return SimpleNamespace(document=_BrokenDoc(), confidence=None)

    fake_datamodel = SimpleNamespace(DocumentStream=lambda **kw: kw)
    monkeypatch.setitem(sys.modules, "docling", SimpleNamespace(datamodel=SimpleNamespace(base_models=fake_datamodel)))
    monkeypatch.setitem(sys.modules, "docling.datamodel", SimpleNamespace(base_models=fake_datamodel))
    monkeypatch.setitem(sys.modules, "docling.datamodel.base_models", fake_datamodel)
    monkeypatch.setattr(ocr_main, "get_converter", lambda: _FakeConverter())

    with pytest.raises(RuntimeError, match="markdown"):
        ocr_main._convert_bytes(b"fake-image-bytes", "foto.png")


def test_pdf_closes_pdfium_and_skips_raster_for_text_pdfs(monkeypatch):
    closed = []
    called_direct = []

    class _FakeTextPage:
        def get_text_range(self):
            return "A" * 120

        def close(self):
            closed.append("textpage")

    class _FakePage:
        def get_textpage(self):
            return _FakeTextPage()

        def get_objects(self):
            return [SimpleNamespace(type=1)]

        def close(self):
            closed.append("page")

    class _FakePdfDoc:
        def __init__(self, _content):
            pass

        def __len__(self):
            return 1

        def __getitem__(self, idx):
            assert idx == 0
            return _FakePage()

        def close(self):
            closed.append("pdf")

    monkeypatch.setitem(sys.modules, "pypdfium2", SimpleNamespace(PdfDocument=_FakePdfDoc))
    fake_datamodel = SimpleNamespace(DocumentStream=lambda **kw: kw)
    monkeypatch.setitem(sys.modules, "docling", SimpleNamespace(datamodel=SimpleNamespace(base_models=fake_datamodel)))
    monkeypatch.setitem(sys.modules, "docling.datamodel", SimpleNamespace(base_models=fake_datamodel))
    monkeypatch.setitem(sys.modules, "docling.datamodel.base_models", fake_datamodel)
    monkeypatch.setattr(
        ocr_main,
        "_convert_pdf_direct",
        lambda _c, f: (called_direct.append(f) or {"markdown": "ok", "text": "ok", "pages": [], "ocr_confidence": 0.9, "provider": "docling"}),
    )

    out = ocr_main._convert_pdf_pages(b"%PDF-1.4\n...", "texto.pdf")
    assert out["provider"] == "docling"
    assert called_direct == ["texto.pdf"]
    assert closed == ["textpage", "page", "pdf"]
