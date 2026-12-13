"""toca-ocr — wrapper FastAPI fino em volta da lib `docling`.

Converte PDFs/imagens em markdown/texto e expõe a confiança do OCR (por página e
agregada). É o único serviço Python do monorepo: isola a dependência de ML.

Contrato consumido pelo `toca-ai` (ver toca-ai/internal/services/ocr_client.go):

    POST /ocr/parse
      - multipart/form-data com campo `file`            (teste/upload direto)
      - application/json  {"source_url": "<presigned>"}  (fluxo assíncrono — primário)
    -> 200 {
         "markdown": "...",
         "text": "...",
         "pages": [{"page": 1, "ocr_score": 0.97, "layout_score": ..., "overall_score": ...}],
         "ocr_confidence": 0.94 | null,
         "provider": "docling"
       }

Autenticação: header `X-Internal-Key` validado contra a env `INTERNAL_API_KEY`
(mesmo contrato dos serviços Go — pkg/auth/middleware.go RequireInternalKey).
"""

from __future__ import annotations

import asyncio
import hmac
import io
import ipaddress
import logging
import multiprocessing
import os
import re
import socket
import struct
import tempfile
import threading
import weakref
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse, urlunparse

import httpx
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse, Response

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("toca-ocr")

# Singleton do conversor: o carregamento dos modelos acontece uma única vez.
_converter: Any = None
_converter_error: Optional[str] = None
_converter_lock = threading.Lock()


_CACHE_ENV_DEFAULTS: dict[str, str] = {
    "HF_HOME": "huggingface",
    "DOCLING_ARTIFACTS_PATH": "docling",
    "EASYOCR_MODULE_PATH": "easyocr",
}


def _dir_is_writable(path: Path) -> bool:
    """Retorna True se `path` existir e for gravável ou puder ser criado pelo usuário atual."""
    probe = path
    while not probe.exists():
        parent = probe.parent
        if parent == probe:
            return False
        probe = parent
    return os.access(probe, os.W_OK | os.X_OK)


def _ensure_writable_cache_dirs(fallback_root: Optional[Path] = None) -> dict[str, str]:
    """Garante caminhos graváveis de cache antes do Docling/HF tentarem gravar pesos ou locks."""
    resolved: dict[str, str] = {}
    root = fallback_root or Path(tempfile.gettempdir()) / "toca-ocr-cache"
    home_cache = Path(os.path.expanduser("~")) / ".cache"

    for env_name, subdir in _CACHE_ENV_DEFAULTS.items():
        configured = Path(os.getenv(env_name, "").strip() or (home_cache / subdir))
        if _dir_is_writable(configured):
            try:
                configured.mkdir(parents=True, exist_ok=True)
                os.environ[env_name] = str(configured)
                resolved[env_name] = str(configured)
                continue
            except OSError:
                pass

        # Se o volume montado pertencer a outro UID (ex.: volume legado root:root),
        # usa cache temporário gravável pelo usuário app caso não haja artefatos prontos.
        if configured.exists() and any(configured.iterdir()):
            os.environ[env_name] = str(configured)
            resolved[env_name] = str(configured)
            continue

        fallback = root / subdir
        fallback.mkdir(parents=True, exist_ok=True)
        os.environ[env_name] = str(fallback)
        resolved[env_name] = str(fallback)
        logger.warning(
            "cache dir %s=%s sem permissão de escrita; usando fallback gravável %s",
            env_name,
            configured,
            fallback,
        )

    return resolved


def _docling_artifacts_ready(artifacts_dir: Path) -> bool:
    """Retorna True se os checkpoints de RapidOCR e layout existirem localmente."""
    rapid_dir = artifacts_dir / "RapidOcr"
    if not rapid_dir.is_dir():
        return False
    has_rapid = any(p.is_file() for ext in ("*.pth", "*.onnx") for p in rapid_dir.rglob(ext))
    if not has_rapid:
        return False
    return any(p.is_dir() and "layout" in p.name.lower() for p in artifacts_dir.iterdir())


def _ensure_docling_artifacts(artifacts_dir: Path) -> None:
    """Baixa modelos mínimos do Docling/RapidOCR quando ausentes em artifacts_dir.

    Builds locais com SKIP_MODEL_DOWNLOAD=1 ou volumes antigos deixam o diretório
    vazio/incompleto, fazendo o StandardPdfPipeline falhar na primeira conversão.
    """
    if _docling_artifacts_ready(artifacts_dir):
        return
    logger.info("artefatos Docling ausentes em %s; baixando modelos necessários", artifacts_dir)
    from docling.utils.model_downloader import download_models

    download_models(
        output_dir=artifacts_dir,
        with_layout=True,
        with_tableformer=True,
        with_rapidocr=True,
        with_form_field_classifier=False,
        with_code_formula=False,
        with_picture_classifier=False,
    )


def get_converter() -> Any:
    global _converter
    if _converter is not None:
        return _converter
    with _converter_lock:
        if _converter is None:
            resolved = _ensure_writable_cache_dirs()
            artifacts_dir = Path(resolved["DOCLING_ARTIFACTS_PATH"])
            _ensure_docling_artifacts(artifacts_dir)
            from docling.datamodel.base_models import InputFormat
            from docling.document_converter import DocumentConverter

            converter = DocumentConverter()
            # Pré-carrega o pipeline de imagem/PDF (usado inclusive por páginas rasterizadas).
            if hasattr(converter, "initialize_pipeline"):
                converter.initialize_pipeline(InputFormat.IMAGE)
            _converter = converter
    return _converter


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Aquece os modelos em background para a primeira requisição não pagar o
    # custo de carregamento. Não bloqueia o /health.
    async def _warm() -> None:
        global _converter_error
        try:
            await asyncio.to_thread(get_converter)
            _converter_error = None
            logger.info("docling converter aquecido")
        except Exception as exc:  # noqa: BLE001
            _converter_error = type(exc).__name__
            logger.exception("falha ao aquecer o conversor docling")

    task = asyncio.create_task(_warm())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(title="toca-ocr", version="1.0.0", lifespan=lifespan)


MAX_DOCUMENT_BYTES = int(os.getenv("OCR_MAX_DOCUMENT_BYTES", str(50 * 1024 * 1024)))
MAX_PDF_PAGES = max(1, int(os.getenv("OCR_MAX_PDF_PAGES", "30")))
OCR_CONVERSION_TIMEOUT_SECONDS = float(os.getenv("OCR_CONVERSION_TIMEOUT_SECONDS", "180"))
OCR_MAX_CONCURRENT = max(1, int(os.getenv("OCR_MAX_CONCURRENT", "1")))
_ocr_loop_semaphores: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore]" = (
    weakref.WeakKeyDictionary()
)


class PDFPageLimitError(ValueError):
    """Erro disparado quando um PDF ultrapassa o limite de páginas suportado."""

    def __init__(self, page_count: int, max_pages: int) -> None:
        super().__init__(f"PDF possui {page_count} páginas (limite: {max_pages})")
        self.page_count = page_count
        self.max_pages = max_pages


def _get_ocr_semaphore() -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()
    sem = _ocr_loop_semaphores.get(loop)
    if sem is None:
        sem = asyncio.Semaphore(OCR_MAX_CONCURRENT)
        _ocr_loop_semaphores[loop] = sem
    return sem


def _scan_clamav_bytes(addr: str, content: bytes) -> None:
    """Varre bytes via protocolo ClamAV INSTREAM TCP; falha fechado se configurado."""
    host, _, port_str = addr.strip().partition(":")
    if not host:
        raise HTTPException(status_code=503, detail="configuração antivírus inválida")
    try:
        port = int(port_str) if port_str else 3310
    except ValueError as exc:
        raise HTTPException(status_code=503, detail="configuração antivírus inválida") from exc

    try:
        with socket.create_connection((host, port), timeout=10.0) as sock:
            sock.settimeout(20.0)
            sock.sendall(b"zINSTREAM\x00")
            chunk_size = 64 * 1024
            for offset in range(0, len(content), chunk_size):
                chunk = content[offset : offset + chunk_size]
                sock.sendall(struct.pack("!I", len(chunk)) + chunk)
            sock.sendall(b"\x00\x00\x00\x00")

            chunks: list[bytes] = []
            while True:
                data = sock.recv(4096)
                if not data:
                    break
                chunks.append(data)
                if b"\x00" in data:
                    break
        verdict = b"".join(chunks).rstrip(b"\x00").decode("utf-8", errors="replace").strip()
    except OSError as exc:
        logger.warning("falha ao consultar ClamAV em %s: %s", addr, exc)
        raise HTTPException(status_code=503, detail="serviço antivírus indisponível") from exc

    if "FOUND" in verdict:
        raise HTTPException(status_code=422, detail="arquivo rejeitado pelo antivírus")
    if not verdict.endswith("OK"):
        logger.warning("veredito inesperado do ClamAV: %r", verdict)
        raise HTTPException(status_code=503, detail="serviço antivírus indisponível")


def _is_release_env() -> bool:
    env = os.getenv("APP_ENV", "").strip().lower()
    mode = os.getenv("APP_MODE", "").strip().lower()
    return env in {"prod", "production", "beta"} or mode == "release"


_SOURCE_HOST_ENV_KEYS = (
    "S3_ENDPOINT",
    "S3_PUBLIC_ENDPOINT",
    "MINIO_ENDPOINT",
    "MINIO_PUBLIC_URL",
    "SUPABASE_URL",
    "SUPABASE_PUBLIC_URL",
    "STORAGE_PUBLIC_URL",
)


@dataclass(frozen=True)
class _AllowedSourceEndpoint:
    scheme: Optional[str]  # None when env omits scheme (e.g. "minio:4566")
    host: str
    port: Optional[int]    # None when env specifies bare host without port


def _parse_allowed_endpoint(raw: str) -> Optional[_AllowedSourceEndpoint]:
    candidate = raw.strip()
    if not candidate:
        return None
    has_scheme = "://" in candidate
    if not has_scheme and ":" in candidate and candidate.count(":") > 1 and not candidate.startswith("["):
        candidate = f"[{candidate}]"
    parsed = urlparse(candidate if has_scheme else f"http://{candidate}")
    if not parsed.hostname:
        return None
    scheme = parsed.scheme.lower() if has_scheme and parsed.scheme else None
    port = parsed.port
    if port is None and scheme == "https":
        port = 443
    elif port is None and scheme == "http":
        port = 80
    return _AllowedSourceEndpoint(scheme=scheme, host=parsed.hostname.lower(), port=port)


def _allowed_source_endpoints() -> list[_AllowedSourceEndpoint]:
    endpoints: list[_AllowedSourceEndpoint] = []
    raw_list = os.getenv("OCR_ALLOWED_SOURCE_HOSTS", "")
    for item in raw_list.split(","):
        ep = _parse_allowed_endpoint(item)
        if ep:
            endpoints.append(ep)
    for env_key in _SOURCE_HOST_ENV_KEYS:
        ep = _parse_allowed_endpoint(os.getenv(env_key, ""))
        if ep:
            endpoints.append(ep)
    return endpoints


def _normalize_host(raw: str) -> Optional[str]:
    ep = _parse_allowed_endpoint(raw)
    return ep.host if ep else None


def _allowed_source_hosts() -> set[str]:
    return {ep.host for ep in _allowed_source_endpoints()}


def _matching_allowed_endpoint(scheme: str, host: str, port: int) -> Optional[_AllowedSourceEndpoint]:
    for ep in _allowed_source_endpoints():
        if ep.host != host:
            continue
        if ep.scheme is not None and ep.scheme != scheme:
            continue
        if ep.port is not None and ep.port != port:
            continue
        if ep.port is None and port not in (80, 443):
            continue
        return ep
    return None


def _is_disallowed_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str.split("%", 1)[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return (
        not ip.is_global
        or ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _is_always_blocked_ip(ip_str: str) -> bool:
    """IPs de metadados cloud, multicast ou não especificados são negados até em allowlist."""
    ip = ipaddress.ip_address(ip_str.split("%", 1)[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_link_local or ip.is_multicast or ip.is_unspecified


async def _resolve_host(host: str, port: int):
    loop = asyncio.get_running_loop()
    return await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)


async def _validate_and_resolve_source_url(url: str) -> tuple[str, dict[str, str], dict[str, Any]]:
    cleaned = url.strip()
    parsed = urlparse(cleaned)
    scheme = parsed.scheme.lower()
    allowed_schemes = {"https"} if _is_release_env() else {"http", "https"}
    host = (parsed.hostname or "").lower()

    if parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="source_url inválida")
    if not host:
        raise HTTPException(status_code=400, detail="source_url inválida")
    if scheme not in {"http", "https"}:
        raise HTTPException(status_code=400, detail="esquema de source_url não permitido")

    port = parsed.port or (443 if scheme == "https" else 80)
    matched_ep = _matching_allowed_endpoint(scheme, host, port)

    if matched_ep is not None:
        # Even for allowlisted endpoints, require HTTP in release only when explicitly
        # configured with http:// or bare internal host:port, and always block metadata IPs.
        if _is_release_env() and scheme == "http" and matched_ep.scheme == "https":
            raise HTTPException(status_code=400, detail="esquema de source_url não permitido")
        try:
            addr_infos = await _resolve_host(host, port)
        except OSError:
            return cleaned, {}, {}
        for _, _, _, _, sockaddr in addr_infos:
            candidate_ip = str(sockaddr[0]).split("%", 1)[0]
            if _is_always_blocked_ip(candidate_ip):
                raise HTTPException(status_code=400, detail="host de source_url não permitido")
        return cleaned, {}, {}

    if scheme not in allowed_schemes:
        raise HTTPException(status_code=400, detail="esquema de source_url não permitido")

    try:
        addr_infos = await _resolve_host(host, port)
    except OSError as exc:
        raise HTTPException(status_code=400, detail="host de source_url não resolvido") from exc

    if not addr_infos:
        raise HTTPException(status_code=400, detail="host de source_url não resolvido")

    pinned_ip: Optional[str] = None
    for _, _, _, _, sockaddr in addr_infos:
        candidate_ip = str(sockaddr[0]).split("%", 1)[0]
        if _is_disallowed_ip(candidate_ip):
            raise HTTPException(status_code=400, detail="host de source_url não permitido")
        if pinned_ip is None:
            pinned_ip = candidate_ip

    if not pinned_ip:
        raise HTTPException(status_code=400, detail="host de source_url não resolvido")

    # Conecta diretamente ao IP validado acima para evitar DNS rebinding (TOCTOU)
    # entre a validação e o download no httpx, preservando Host e SNI TLS originais.
    connect_host = f"[{pinned_ip}]" if ":" in pinned_ip else pinned_ip
    pinned_netloc = f"{connect_host}:{parsed.port}" if parsed.port else connect_host
    pinned_url = urlunparse(parsed._replace(netloc=pinned_netloc))
    headers = {"Host": parsed.netloc}
    extensions = {"sni_hostname": host} if scheme == "https" else {}
    return pinned_url, headers, extensions


# --------------------------------------------------------------------------- #
# Auth interna
# --------------------------------------------------------------------------- #
def _check_internal_key(provided: Optional[str]) -> None:
    expected = os.getenv("INTERNAL_API_KEY", "").strip()
    if expected == "":
        logger.error("INTERNAL_API_KEY ausente; recusando requisição (fail-closed)")
        raise HTTPException(status_code=401, detail="X-Internal-Key inválida ou ausente")
    if not provided or not hmac.compare_digest(provided.strip(), expected):
        raise HTTPException(status_code=401, detail="X-Internal-Key inválida ou ausente")


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _filename_from_url(url: str) -> str:
    name = os.path.basename(urlparse(url).path)
    return name or "document"


def _sanitize_url_credentials(text: str) -> str:
    """Remove query string de URLs pré-assinadas ao registrar falhas em log."""
    return re.sub(r"(https?://[^\s'\"<>?]+)\?[^\s'\"<>]+", r"\1?[redacted]", text)


async def _download(url: str) -> bytes:
    pinned_url, headers, extensions = await _validate_and_resolve_source_url(url)
    async with httpx.AsyncClient(timeout=60.0, follow_redirects=False) as client:
        async with client.stream("GET", pinned_url, headers=headers, extensions=extensions) as resp:
            if 300 <= resp.status_code < 400:
                raise HTTPException(status_code=400, detail="redirecionamento não permitido em source_url")
            resp.raise_for_status()
            content_length = resp.headers.get("content-length")
            if content_length and content_length.isdigit() and int(content_length) > MAX_DOCUMENT_BYTES:
                raise HTTPException(status_code=413, detail="documento excede o limite máximo permitido")
            chunks: list[bytes] = []
            total = 0
            async for chunk in resp.aiter_bytes():
                total += len(chunk)
                if total > MAX_DOCUMENT_BYTES:
                    raise HTTPException(status_code=413, detail="documento excede o limite máximo permitido")
                chunks.append(chunk)
            return b"".join(chunks)


def _num(v: Any) -> Optional[float]:
    """Converte para float tolerando None/NaN (docling usa NaN p/ score N/A)."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if f != f:  # NaN
        return None
    return f


def _extract_confidence(result: Any) -> tuple[Optional[float], list[dict]]:
    """Lê o ConfidenceReport do docling de forma tolerante a versão."""
    pages_out: list[dict] = []
    ocr_scores: list[float] = []

    conf = getattr(result, "confidence", None)
    if conf is None:
        return None, pages_out

    pages = getattr(conf, "pages", None) or {}
    try:
        items = list(pages.items())
    except AttributeError:
        items = []

    for page_no, grade in items:
        ocr = _num(getattr(grade, "ocr_score", None))
        overall = _num(getattr(grade, "mean_grade", None))
        if overall is None:
            overall = _num(getattr(grade, "overall_score", None))
        pages_out.append(
            {
                "page": page_no,
                "ocr_score": ocr,
                "layout_score": _num(getattr(grade, "layout_score", None)),
                "parse_score": _num(getattr(grade, "parse_score", None)),
                "table_score": _num(getattr(grade, "table_score", None)),
                "overall_score": overall,
            }
        )
        if ocr is not None:
            ocr_scores.append(ocr)

    if ocr_scores:
        overall_ocr: Optional[float] = sum(ocr_scores) / len(ocr_scores)
    else:
        # Fallback: nota média do relatório (texto nativo -> OCR não roda -> None).
        overall_ocr = _num(getattr(conf, "mean_grade", None))

    return overall_ocr, pages_out


def _close_quietly(obj: Any) -> None:
    close_fn = getattr(obj, "close", None)
    if callable(close_fn):
        with suppress(Exception):
            close_fn()


def _pdf_page_needs_raster(page: Any) -> bool:
    """Evita rasterizar 2.0x PDFs com texto nativo completo e sem imagens embutidas."""
    if os.getenv("OCR_ALWAYS_RASTERIZE_PDF", "").strip().lower() in {"1", "true", "yes"}:
        return True
    try:
        textpage = page.get_textpage()
        try:
            text_len = len((textpage.get_text_range() or "").strip())
        finally:
            _close_quietly(textpage)
        if text_len < 80:
            return True
        if hasattr(page, "get_objects"):
            for obj in page.get_objects():
                obj_type = getattr(obj, "type", None)
                if obj_type in (3, 4):  # Image or Shading/Form XObject
                    return True
        return False
    except Exception:  # noqa: BLE001
        return True


def _convert_pdf_direct(content: bytes, filename: str) -> dict:
    from docling.datamodel.base_models import DocumentStream

    converter = get_converter()
    stream = DocumentStream(name=filename, stream=io.BytesIO(content))
    result = converter.convert(stream)
    doc = result.document
    try:
        markdown = doc.export_to_markdown()
    except Exception as exc:  # noqa: BLE001
        logger.exception("export_to_markdown falhou (pdf direct)")
        raise RuntimeError("falha ao exportar markdown do documento PDF") from exc

    text = ""
    export_text = getattr(doc, "export_to_text", None)
    if callable(export_text):
        try:
            text = export_text()
        except Exception as exc:  # noqa: BLE001
            raise RuntimeError("falha ao exportar texto do documento PDF") from exc
    if not text:
        text = markdown

    ocr_confidence, pages = _extract_confidence(result)
    return {
        "markdown": markdown,
        "text": text,
        "pages": pages,
        "ocr_confidence": ocr_confidence,
        "provider": "docling",
    }


def _convert_pdf_pages(content: bytes, filename: str) -> dict:
    """Valida limite de páginas, evita rasterização 2.0x quando desnecessária e fecha recursos PDFium."""
    import pypdfium2 as pdfium
    from docling.datamodel.base_models import DocumentStream

    pdf = pdfium.PdfDocument(content)
    try:
        page_count = len(pdf)
        if page_count > MAX_PDF_PAGES:
            raise PDFPageLimitError(page_count, MAX_PDF_PAGES)

        needs_raster = False
        for index in range(page_count):
            page = pdf[index]
            try:
                if _pdf_page_needs_raster(page):
                    needs_raster = True
                    break
            finally:
                _close_quietly(page)

        if not needs_raster:
            return _convert_pdf_direct(content, filename)

        converter = get_converter()
        markdowns: list[str] = []
        texts: list[str] = []
        pages_out: list[dict] = []
        scores: list[float] = []

        for index in range(page_count):
            page = pdf[index]
            bitmap = None
            image = None
            image_buf = io.BytesIO()
            try:
                bitmap = page.render(scale=2.0)
                image = bitmap.to_pil()
                image.save(image_buf, format="PNG")
                image_buf.seek(0)
                result = converter.convert(
                    DocumentStream(name=f"{filename}.page-{index + 1}.png", stream=image_buf)
                )
            finally:
                image_buf.close()
                _close_quietly(image)
                _close_quietly(bitmap)
                _close_quietly(page)
            doc = result.document

            try:
                page_markdown = doc.export_to_markdown()
            except Exception as exc:  # noqa: BLE001
                logger.exception("export_to_markdown falhou (pdf raster page %s)", index + 1)
                raise RuntimeError(f"falha ao exportar markdown da página {index + 1}") from exc

            page_text = ""
            export_text = getattr(doc, "export_to_text", None)
            if callable(export_text):
                try:
                    page_text = export_text()
                except Exception as exc:  # noqa: BLE001
                    raise RuntimeError(f"falha ao exportar texto da página {index + 1}") from exc
            if not page_text:
                page_text = page_markdown

            markdowns.append(f"<!-- page {index + 1} -->\n{page_markdown}")
            texts.append(page_text)

            page_confidence, page_items = _extract_confidence(result)
            if page_confidence is not None:
                scores.append(page_confidence)
            for item in page_items:
                pages_out.append({**item, "page": index + 1})

        overall = sum(scores) / len(scores) if scores else None
        return {
            "markdown": "\n\n".join(markdowns),
            "text": "\n\n".join(texts),
            "pages": pages_out,
            "ocr_confidence": overall,
            "provider": "docling-raster",
        }
    finally:
        _close_quietly(pdf)


def _convert_bytes(content: bytes, filename: str) -> dict:
    """Síncrono e CPU-bound — executado em processo isolado/cancelável em produção."""
    from docling.datamodel.base_models import DocumentStream

    if content[:5] == b"%PDF-" or filename.lower().endswith(".pdf"):
        return _convert_pdf_pages(content, filename)

    converter = get_converter()
    stream = DocumentStream(name=filename, stream=io.BytesIO(content))
    result = converter.convert(stream)
    doc = result.document

    try:
        markdown = doc.export_to_markdown()
    except Exception as exc:  # noqa: BLE001
        logger.exception("export_to_markdown falhou")
        raise RuntimeError("falha ao exportar markdown do documento") from exc

    text = ""
    export_text = getattr(doc, "export_to_text", None)
    if callable(export_text):
        try:
            text = export_text()
        except Exception as exc:  # noqa: BLE001
            raise RuntimeError("falha ao exportar texto do documento") from exc
    if not text:
        text = markdown

    ocr_confidence, pages = _extract_confidence(result)

    return {
        "markdown": markdown,
        "text": text,
        "pages": pages,
        "ocr_confidence": ocr_confidence,
        "provider": "docling",
    }


_DEFAULT_TO_THREAD = asyncio.to_thread
_DEFAULT_CONVERT_BYTES = _convert_bytes


def _subprocess_ocr_worker(input_path: str, filename: str, conn: Any) -> None:
    try:
        data = Path(input_path).read_bytes()
        res = _convert_bytes(data, filename)
        conn.send(("ok", res))
    except PDFPageLimitError as exc:
        conn.send(("page_limit", (exc.page_count, exc.max_pages)))
    except Exception as exc:  # noqa: BLE001
        conn.send(("err", f"{type(exc).__name__}: {exc}"))
    finally:
        with suppress(Exception):
            conn.close()


async def _run_conversion_with_isolation(content: bytes, filename: str, timeout: float) -> dict:
    """Roda OCR em subprocesso cancelável no runtime real (matando no timeout sem vazar semáforo)."""
    if asyncio.to_thread is not _DEFAULT_TO_THREAD or _convert_bytes is not _DEFAULT_CONVERT_BYTES:
        return await asyncio.wait_for(asyncio.to_thread(_convert_bytes, content, filename), timeout=timeout)

    tmp_file = tempfile.NamedTemporaryFile(delete=False)
    try:
        tmp_file.write(content)
        tmp_file.close()

        ctx = multiprocessing.get_context("spawn")
        parent_conn, child_conn = ctx.Pipe(duplex=False)
        proc = ctx.Process(target=_subprocess_ocr_worker, args=(tmp_file.name, filename, child_conn))
        proc.start()
        child_conn.close()

        try:
            loop = asyncio.get_running_loop()
            deadline = loop.time() + timeout
            while proc.is_alive():
                if parent_conn.poll(0):
                    break
                if loop.time() >= deadline:
                    raise asyncio.TimeoutError()
                await asyncio.sleep(min(0.05, max(0.005, deadline - loop.time())))

            if not parent_conn.poll(0.05):
                proc.join(timeout=0.5)
                if proc.is_alive():
                    raise asyncio.TimeoutError()
                raise RuntimeError("subprocesso OCR encerrou sem resposta")

            status, payload = parent_conn.recv()
            proc.join(timeout=1.0)
            if status == "ok":
                return payload
            if status == "page_limit":
                raise PDFPageLimitError(payload[0], payload[1])
            raise RuntimeError(str(payload))
        except BaseException:
            if proc.is_alive():
                with suppress(Exception):
                    proc.terminate()
                proc.join(timeout=0.5)
                if proc.is_alive():
                    with suppress(Exception):
                        proc.kill()
                    proc.join(timeout=0.5)
            raise
        finally:
            with suppress(Exception):
                parent_conn.close()
    finally:
        with suppress(OSError):
            os.unlink(tmp_file.name)


# --------------------------------------------------------------------------- #
# Rotas
# --------------------------------------------------------------------------- #
@app.get("/health")
@app.get("/live")
@app.get("/health/live")
def health_live() -> dict:
    return {"status": "ok"}


@app.get("/ready")
@app.get("/health/ready")
def health_ready() -> Response:
    if _converter_error is not None:
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "reason": "model_load_failed"},
        )
    if _converter is None:
        return JSONResponse(
            status_code=503,
            content={"status": "warming_models"},
        )
    return JSONResponse(status_code=200, content={"status": "ok"})


@app.get("/metrics")
def metrics() -> Response:
    ready = 1 if _converter is not None and _converter_error is None else 0
    payload = (
        "# HELP toca_ocr_ready Whether the Docling converter is ready.\n"
        "# TYPE toca_ocr_ready gauge\n"
        f"toca_ocr_ready {ready}\n"
    )
    return Response(
        content=payload,
        media_type="text/plain; version=0.0.4; charset=utf-8",
    )


@app.post("/ocr/parse")
async def parse(
    request: Request,
    x_internal_key: Optional[str] = Header(default=None),
):
    _check_internal_key(x_internal_key)

    ctype = request.headers.get("content-type", "")
    if ctype.startswith("multipart/form-data"):
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "read"):
            raise HTTPException(status_code=400, detail="campo 'file' ausente no form")
        content = await upload.read(MAX_DOCUMENT_BYTES + 1)
        if len(content) > MAX_DOCUMENT_BYTES:
            raise HTTPException(status_code=413, detail="documento excede o limite máximo permitido")
        filename = getattr(upload, "filename", None) or "document"
    elif ctype.startswith("application/json"):
        body = await request.json()
        source_url = (body or {}).get("source_url")
        if not isinstance(source_url, str) or not source_url.strip():
            raise HTTPException(status_code=400, detail="'source_url' ausente no corpo JSON")
        filename = (body or {}).get("filename") or _filename_from_url(source_url)
        try:
            content = await _download(source_url)
        except HTTPException:
            raise
        except httpx.HTTPError as exc:
            logger.warning("falha ao baixar source_url: %s", _sanitize_url_credentials(str(exc)))
            raise HTTPException(status_code=502, detail="falha ao baixar source_url") from exc
    else:
        raise HTTPException(status_code=415, detail="content-type não suportado")

    if not content:
        raise HTTPException(status_code=400, detail="documento vazio")

    clamav_addr = os.getenv("CLAMAV_URL", "").strip()
    if clamav_addr:
        await asyncio.to_thread(_scan_clamav_bytes, clamav_addr, content)
    elif os.getenv("OCR_REQUIRE_CLAMAV", "").strip().lower() in {"1", "true", "yes"}:
        raise HTTPException(status_code=503, detail="serviço antivírus indisponível")

    sem = _get_ocr_semaphore()
    try:
        async with sem:
            out = await _run_conversion_with_isolation(content, filename, OCR_CONVERSION_TIMEOUT_SECONDS)
    except HTTPException:
        raise
    except PDFPageLimitError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except asyncio.TimeoutError as exc:
        logger.warning("tempo limite excedido na conversão OCR (%ss)", OCR_CONVERSION_TIMEOUT_SECONDS)
        raise HTTPException(status_code=504, detail="tempo limite do processamento OCR excedido") from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("falha na conversão OCR")
        raise HTTPException(status_code=502, detail="falha no processamento OCR") from exc

    return JSONResponse(out)
