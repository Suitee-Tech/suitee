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


def test_ocr_timeout_page_limit_and_clamav_fail_closed(client, monkeypatch):
    headers = {"X-Internal-Key": "test-internal-secret"}

    # 1. PDF page-limit rejection returns 422.
    def _raise_page_limit(_content, _filename):
        raise ocr_main.PDFPageLimitError(55, 30)

    monkeypatch.setattr(ocr_main, "_convert_bytes", _raise_page_limit)
    resp_limit = client.post(
        "/ocr/parse",
        headers=headers,
        files={"file": ("huge.pdf", b"%PDF-1.4\nfake", "application/pdf")},
    )
    assert resp_limit.status_code == 422

    # 2. Timeout in conversion returns 504.
    async def _slow_to_thread(_fn, *_args, **_kwargs):
        await ocr_main.asyncio.sleep(0.2)
        return {}

    monkeypatch.setattr(ocr_main.asyncio, "to_thread", _slow_to_thread)
    monkeypatch.setattr(ocr_main, "OCR_CONVERSION_TIMEOUT_SECONDS", 0.02)
    resp_timeout = client.post(
        "/ocr/parse",
        headers=headers,
        files={"file": ("slow.pdf", b"%PDF-1.4\nfake", "application/pdf")},
    )
    assert resp_timeout.status_code == 504

    # 3. ClamAV required / configured fails closed on unavailable (503) or infected (422).
    monkeypatch.setenv("OCR_REQUIRE_CLAMAV", "true")
    monkeypatch.delenv("CLAMAV_URL", raising=False)
    resp_missing_av = client.post(
        "/ocr/parse",
        headers=headers,
        files={"file": ("doc.pdf", b"%PDF-1.4\nfake", "application/pdf")},
    )
    assert resp_missing_av.status_code == 503

    monkeypatch.delenv("OCR_REQUIRE_CLAMAV", raising=False)
    monkeypatch.setenv("CLAMAV_URL", "127.0.0.1:3310")

    async def _direct_to_thread(fn, *args, **kwargs):
        return fn(*args, **kwargs)

    monkeypatch.setattr(ocr_main.asyncio, "to_thread", _direct_to_thread)

    class _InfectedSock:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def settimeout(self, _t):
            pass

        def sendall(self, _data):
            pass

        def recv(self, _n):
            return b"stream: Eicar-Signature FOUND\x00"

    monkeypatch.setattr(ocr_main.socket, "create_connection", lambda *_a, **_k: _InfectedSock())
    resp_infected = client.post(
        "/ocr/parse",
        headers=headers,
        files={"file": ("eicar.pdf", b"%PDF-1.4\nfake", "application/pdf")},
    )
    assert resp_infected.status_code == 422


def test_source_url_rejects_ipv4_mapped_and_pins_resolved_ip(client, monkeypatch):
    import socket

    headers = {"X-Internal-Key": "test-internal-secret"}

    # 1. IPv4-mapped IPv6 loopback returned by DNS must be rejected
    async def _resolve_mapped(*_a, **_k):
        return [(socket.AF_INET6, socket.SOCK_STREAM, 6, "", ("::ffff:127.0.0.1", 443, 0, 0))]

    monkeypatch.setattr(ocr_main, "_resolve_host", _resolve_mapped)
    resp_mapped = client.post(
        "/ocr/parse",
        headers=headers,
        json={"source_url": "https://rebind.example.com/doc.pdf"},
    )
    assert resp_mapped.status_code == 400

    # 2. Public IP resolution pins request URL to literal IP with original Host & SNI (single DNS lookup)
    dns_calls = 0

    async def _resolve_public(host, port):
        nonlocal dns_calls
        dns_calls += 1
        if dns_calls > 1:
            raise AssertionError("secondary DNS resolution must not occur")
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]

    captured = {}

    class _FakeStreamResp:
        status_code = 200
        headers = {"content-length": "9"}

        def raise_for_status(self):
            return None

        async def aiter_bytes(self):
            yield b"%PDF-1.4\n"

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_a):
            return False

    class _FakeAsyncClient:
        def __init__(self, **_k):
            pass

        def stream(self, method, url, *, headers=None, extensions=None):
            captured["method"] = method
            captured["url"] = url
            captured["headers"] = headers
            captured["extensions"] = extensions
            return _FakeStreamResp()

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_a):
            return False

    monkeypatch.setattr(ocr_main, "_resolve_host", _resolve_public)
    monkeypatch.setattr(ocr_main.httpx, "AsyncClient", _FakeAsyncClient)
    monkeypatch.setattr(
        ocr_main,
        "_convert_bytes",
        lambda *_a, **_k: {"markdown": "ok", "text": "ok", "pages": [], "ocr_confidence": 0.9, "provider": "docling"},
    )

    resp_ok = client.post(
        "/ocr/parse",
        headers=headers,
        json={"source_url": "https://docs.example.com/contrato.pdf"},
    )
    assert resp_ok.status_code == 200
    assert dns_calls == 1
    assert captured["url"] == "https://93.184.216.34/contrato.pdf"
    assert captured["headers"] == {"Host": "docs.example.com"}
    assert captured["extensions"] == {"sni_hostname": "docs.example.com"}


def test_source_url_allows_configured_s3_and_supabase_hosts(client, monkeypatch):
    headers = {"X-Internal-Key": "test-internal-secret"}
    monkeypatch.setenv("S3_ENDPOINT", "minio:4566")
    monkeypatch.setenv("S3_PUBLIC_ENDPOINT", "http://localhost:9000")
    monkeypatch.setenv("SUPABASE_URL", "http://host.docker.internal:54321")
    monkeypatch.setenv("SUPABASE_PUBLIC_URL", "https://storage.example.test:8443")
    monkeypatch.setenv("OCR_ALLOWED_SOURCE_HOSTS", "internal-minio:4566, http://[::1]:9000")

    allowed = ocr_main._allowed_source_hosts()
    assert {"minio", "localhost", "host.docker.internal", "storage.example.test", "internal-minio", "::1"} <= allowed

    captured_urls = []

    class _FakeStreamResp:
        status_code = 200
        headers = {"content-length": "9"}

        def raise_for_status(self):
            return None

        async def aiter_bytes(self):
            yield b"%PDF-1.4\n"

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_a):
            return False

    class _FakeAsyncClient:
        def __init__(self, **_k):
            pass

        def stream(self, _method, url, **_k):
            captured_urls.append(url)
            return _FakeStreamResp()

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_a):
            return False

    monkeypatch.setattr(ocr_main.httpx, "AsyncClient", _FakeAsyncClient)
    monkeypatch.setattr(
        ocr_main,
        "_convert_bytes",
        lambda *_a, **_k: {"markdown": "ok", "text": "ok", "pages": [], "ocr_confidence": 0.9, "provider": "docling"},
    )
    monkeypatch.setenv("APP_MODE", "release")

    target_url = "http://minio:4566/toca-documents/tenant/doc.pdf?X-Amz-Signature=deadbeef"
    resp = client.post("/ocr/parse", headers=headers, json={"source_url": target_url})
    assert resp.status_code == 200
    assert captured_urls == [target_url]

    # Non-allowlisted loopback/internal hosts stay blocked.
    resp_blocked = client.post("/ocr/parse", headers=headers, json={"source_url": "http://127.0.0.1:9000/secret.pdf"})
    assert resp_blocked.status_code == 400


def test_docling_artifacts_ready_and_bootstrap(tmp_path, monkeypatch):
    import types

    artifacts_dir = tmp_path / "docling"
    artifacts_dir.mkdir()
    assert not ocr_main._docling_artifacts_ready(artifacts_dir)

    rapid_dir = artifacts_dir / "RapidOcr"
    rapid_dir.mkdir()
    assert not ocr_main._docling_artifacts_ready(artifacts_dir)

    (rapid_dir / "PP-OCRv6_det_small.pth").write_bytes(b"weights")
    assert not ocr_main._docling_artifacts_ready(artifacts_dir)

    download_calls = []

    def _fake_download_models(**kwargs):
        download_calls.append(kwargs)
        (kwargs["output_dir"] / "docling-project--docling-layout-heron").mkdir(exist_ok=True)

    fake_downloader = types.ModuleType("docling.utils.model_downloader")
    fake_downloader.download_models = _fake_download_models
    fake_docling = types.ModuleType("docling")
    fake_utils = types.ModuleType("docling.utils")
    fake_datamodel = types.ModuleType("docling.datamodel")
    fake_base_models = types.ModuleType("docling.datamodel.base_models")
    fake_base_models.InputFormat = SimpleNamespace(IMAGE="IMAGE")
    initialized_formats = []

    class _FakeConverter:
        def initialize_pipeline(self, fmt):
            initialized_formats.append(fmt)

    fake_conv_mod = types.ModuleType("docling.document_converter")
    fake_conv_mod.DocumentConverter = _FakeConverter

    for mod_name, mod in (
        ("docling", fake_docling),
        ("docling.utils", fake_utils),
        ("docling.utils.model_downloader", fake_downloader),
        ("docling.datamodel", fake_datamodel),
        ("docling.datamodel.base_models", fake_base_models),
        ("docling.document_converter", fake_conv_mod),
    ):
        monkeypatch.setitem(sys.modules, mod_name, mod)

    monkeypatch.setenv("DOCLING_ARTIFACTS_PATH", str(artifacts_dir))
    monkeypatch.setenv("HF_HOME", str(tmp_path / "hf"))
    monkeypatch.setenv("EASYOCR_MODULE_PATH", str(tmp_path / "easyocr"))
    monkeypatch.setattr(ocr_main, "_converter", None)

    conv = ocr_main.get_converter()
    assert isinstance(conv, _FakeConverter)
    assert len(download_calls) == 1
    assert download_calls[0]["output_dir"] == artifacts_dir
    assert download_calls[0]["with_rapidocr"] is True
    assert initialized_formats == ["IMAGE"]
    assert ocr_main._docling_artifacts_ready(artifacts_dir)

    # Second warm call with populated cache skips model download.
    monkeypatch.setattr(ocr_main, "_converter", None)
    ocr_main.get_converter()
    assert len(download_calls) == 1
