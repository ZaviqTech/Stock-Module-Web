import base64
import io
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

import requests
from PIL import Image, ImageOps

from .rulebook import get_category_rules, validate_ai_profile

GEMINI_MODEL = "gemini-2.5-flash"
GEMINI_ENDPOINT = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"


class OfflineError(Exception):
    """Raised when network/internet is unavailable so the item stays pending for later retry."""


class NoApiKeyError(Exception):
    """Raised when GEMINI_API_KEY is not configured yet."""


class AnalysisError(Exception):
    """Raised on non-retryable or API-level failures."""


def _candidate_config_dirs():
    dirs = []
    if getattr(sys, "frozen", False):
        dirs.append(Path(sys.executable).resolve().parent)
    here = Path(__file__).resolve()
    backend_dir = here.parent.parent
    root_dir = backend_dir.parent
    dirs.extend([root_dir / "apps", backend_dir, Path.cwd(), Path.cwd() / "apps"])
    try:
        from django.conf import settings
        if getattr(settings, "DATA_DIR", None):
            dirs.append(Path(settings.DATA_DIR))
    except Exception:
        pass
    seen = set()
    out = []
    for d in dirs:
        s = str(d)
        if s not in seen:
            seen.add(s)
            out.append(d)
    return out


def get_gemini_api_key() -> str:
    env_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if env_key:
        return env_key

    for d in _candidate_config_dirs():
        cfg_file = d / "server_config.json"
        if cfg_file.is_file():
            try:
                data = json.loads(cfg_file.read_text(encoding="utf-8"))
                k = (data.get("gemini_api_key") or "").strip()
                if k:
                    return k
            except Exception:
                pass
        env_file = d / ".env"
        if env_file.is_file():
            try:
                for line in env_file.read_text(encoding="utf-8").splitlines():
                    line = line.strip()
                    if line.startswith("GEMINI_API_KEY="):
                        k = line.split("=", 1)[1].strip().strip('"').strip("'")
                        if k:
                            return k
            except Exception:
                pass
    return ""


def _resolve_local_media_path(image_source: str) -> Path | None:
    if not image_source:
        return None
    s = str(image_source).strip()

    # Local filesystem path directly
    if os.path.isfile(s):
        return Path(s)

    # Strip localhost/LAN URL prefix down to /media/...
    if s.startswith(("http://", "https://")):
        parsed = urlparse(s)
        if "/media/" in parsed.path:
            s = parsed.path
        else:
            return None

    rel = s.lstrip("/")
    if rel.startswith("media/"):
        rel = rel[len("media/"):]

    try:
        from django.conf import settings
        roots = [getattr(settings, "MEDIA_ROOT", None)]
    except Exception:
        roots = []

    for r in roots:
        if r:
            cand = Path(r) / rel
            if cand.is_file():
                return cand
    return None


def load_and_compress_image(image_source: str, max_dim: int = 1280, quality: int = 88) -> tuple[bytes, str]:
    """
    Loads an image from local media or remote URL and compresses it to crisp WebP
    (resizing only if > max_dim) without losing jewellery design/craftsmanship detail.
    """
    if not image_source or not str(image_source).strip():
        raise FileNotFoundError("No image URL provided")

    local_path = _resolve_local_media_path(image_source)
    if local_path is not None:
        raw_bytes = local_path.read_bytes()
    else:
        src = str(image_source).strip()
        if not src.startswith(("http://", "https://")):
            raise FileNotFoundError(f"Image file not found: {src}")
        try:
            resp = requests.get(src, timeout=15)
            resp.raise_for_status()
            raw_bytes = resp.content
        except (requests.ConnectionError, requests.Timeout) as e:
            raise OfflineError(f"Network unreachable fetching image: {e}") from e
        except requests.RequestException as e:
            raise AnalysisError(f"Failed to download image: {e}") from e

    with Image.open(io.BytesIO(raw_bytes)) as img:
        img = ImageOps.exif_transpose(img)
        if img.mode in ("RGBA", "LA", "P"):
            bg = Image.new("RGB", img.size, (255, 255, 255))
            if img.mode == "P":
                img = img.convert("RGBA")
            bg.paste(img, mask=img.split()[-1] if "A" in img.mode else None)
            img = bg
        elif img.mode != "RGB":
            img = img.convert("RGB")

        if max(img.size) > max_dim:
            img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

        buf = io.BytesIO()
        try:
            img.save(buf, format="WEBP", quality=quality, method=4)
            return buf.getvalue(), "image/webp"
        except Exception:
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=quality, optimize=True)
            return buf.getvalue(), "image/jpeg"


def analyze_jewellery_image(image_bytes: bytes, mime_type: str, context: dict) -> dict:
    """
    Calls Gemini Vision (`gemini-2.5-flash`) with the product's compressed image,
    passed stock specs, and category-specific rulebook options.
    Returns validated AI design profile dict.
    """
    api_key = get_gemini_api_key()
    if not api_key:
        raise NoApiKeyError("GEMINI_API_KEY is not configured.")

    item_name = context.get("item") or context.get("title") or ""
    category, rules = get_category_rules(item_name)

    prompt = (
        "You are an expert Indian retail jewellery merchandiser inspecting a product photo.\n"
        "Use the provided stock metadata and inspect the image carefully (embroidery, craft work, motif, finish, metal tone, stone look, sub-type).\n"
        f"Resolved Category: {category}\n"
        f"Stock Metadata: {json.dumps(context, ensure_ascii=False)}\n\n"
        "Return ONLY a valid JSON object matching these exact keys and selecting strictly from the allowed values for each key "
        "(for 'craft_work', return a JSON array of 1 to 2 matching values from its allowed list):\n"
        f"{json.dumps(rules, indent=2, ensure_ascii=False)}\n"
    )

    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {
                        "inline_data": {
                            "mime_type": mime_type,
                            "data": base64.b64encode(image_bytes).decode("ascii"),
                        }
                    },
                ]
            }
        ],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.1,
        },
    }

    try:
        resp = requests.post(
            f"{GEMINI_ENDPOINT}?key={api_key}",
            json=payload,
            timeout=35,
        )
    except (requests.ConnectionError, requests.Timeout) as e:
        raise OfflineError(f"Network unavailable during AI call: {e}") from e
    except requests.RequestException as e:
        raise AnalysisError(f"AI HTTP request failed: {e}") from e

    if resp.status_code >= 500 or resp.status_code == 429:
        raise OfflineError(f"Temporary AI service status {resp.status_code}")
    if resp.status_code != 200:
        raise AnalysisError(f"Gemini API error {resp.status_code}: {resp.text[:250]}")

    try:
        body = resp.json()
        text = body["candidates"][0]["content"]["parts"][0]["text"]
        raw_json = json.loads(text)
    except Exception as e:
        raise AnalysisError(f"Invalid JSON from Gemini API: {e}") from e

    validated = validate_ai_profile(item_name, raw_json)
    validated["_meta"] = {
        "model": GEMINI_MODEL,
        "compressed_bytes": len(image_bytes),
        "mime_type": mime_type,
    }
    return validated
