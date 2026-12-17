import base64
import hashlib
import hmac
import json
import os
import sys
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ENC_PREFIX = "ENC1::"
DENC_PREFIX = "ENCD::"

_KEY_CACHE = None
_AESGCM_CACHE = None


def _get_aesgcm():
    global _AESGCM_CACHE
    if _AESGCM_CACHE is None:
        _AESGCM_CACHE = AESGCM(get_encryption_key())
    return _AESGCM_CACHE


def _candidate_config_paths():
    paths = []
    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        paths.append(exe_dir / "server_config.json")
        paths.append(exe_dir / "apps" / "server_config.json")
    here = Path(__file__).resolve()
    backend_dir = here.parent.parent
    root_dir = backend_dir.parent
    paths.append(root_dir / "apps" / "server_config.json")
    paths.append(backend_dir / "server_config.json")
    paths.append(Path.cwd() / "server_config.json")
    paths.append(Path.cwd() / "apps" / "server_config.json")
    # Deduplicate preserving order
    seen = set()
    out = []
    for p in paths:
        s = str(p)
        if s not in seen:
            seen.add(s)
            out.append(p)
    return out


def get_encryption_key():
    """
    Loads the 32-byte (256-bit) AES key from:
      1. DB_ENCRYPTION_KEY env var
      2. server_config.json ('encryption_key')
      3. apps/.env (DB_ENCRYPTION_KEY)
    If no key exists yet, generates one and persists it to server_config.json.
    """
    global _KEY_CACHE
    if _KEY_CACHE is not None:
        return _KEY_CACHE

    env_key = os.environ.get("DB_ENCRYPTION_KEY", "").strip()
    if env_key:
        _KEY_CACHE = base64.urlsafe_b64decode(env_key.encode("ascii"))
        return _KEY_CACHE

    cfg_path = None
    for cand in _candidate_config_paths():
        if cand.is_file():
            cfg_path = cand
            try:
                with open(cand, "r", encoding="utf-8") as f:
                    data = json.load(f)
                k_str = (data.get("encryption_key") or "").strip()
                if k_str:
                    _KEY_CACHE = base64.urlsafe_b64decode(k_str.encode("ascii"))
                    return _KEY_CACHE
            except Exception:
                pass

    # Check apps/.env
    for cand in _candidate_config_paths():
        env_file = cand.parent / ".env"
        if env_file.is_file():
            try:
                for line in env_file.read_text(encoding="utf-8").splitlines():
                    line = line.strip()
                    if line.startswith("DB_ENCRYPTION_KEY="):
                        k_str = line.split("=", 1)[1].strip().strip('"').strip("'")
                        if k_str:
                            _KEY_CACHE = base64.urlsafe_b64decode(k_str.encode("ascii"))
                            return _KEY_CACHE
            except Exception:
                pass

    # Generate new 256-bit key and persist into server_config.json
    new_key = os.urandom(32)
    b64_key = base64.urlsafe_b64encode(new_key).decode("ascii")
    target_cfg = cfg_path or (Path(__file__).resolve().parent.parent / "server_config.json")
    try:
        with open(target_cfg, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        data = {}
    data["encryption_key"] = b64_key
    try:
        with open(target_cfg, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
    except Exception:
        pass

    _KEY_CACHE = new_key
    return _KEY_CACHE


def is_encrypted(value):
    return isinstance(value, str) and (value.startswith(ENC_PREFIX) or value.startswith(DENC_PREFIX))


def encrypt_value(plaintext):
    """Encrypts a string with AES-256-GCM (random 96-bit nonce)."""
    if plaintext is None:
        return None
    s = str(plaintext)
    if s == "":
        return ""
    if is_encrypted(s):
        return s
    nonce = os.urandom(12)
    ct = _get_aesgcm().encrypt(nonce, s.encode("utf-8"), None)
    token = base64.urlsafe_b64encode(nonce + ct).decode("ascii")
    return ENC_PREFIX + token


def encrypt_deterministic(plaintext):
    """
    Encrypts a string with AES-256-GCM using an HMAC-SHA256-derived 96-bit nonce
    (case-insensitive, trimmed) so exact/iexact lookups & UNIQUE indexes still work in SQLite.
    """
    if plaintext is None:
        return None
    s = str(plaintext).strip()
    if s == "":
        return ""
    if is_encrypted(s):
        return s
    key = get_encryption_key()
    canonical = s.upper()
    canonical_bytes = canonical.encode("utf-8")
    nonce = hmac.new(key, b"det_nonce:" + canonical_bytes, hashlib.sha256).digest()[:12]
    ct = _get_aesgcm().encrypt(nonce, canonical_bytes, None)
    token = base64.urlsafe_b64encode(nonce + ct).decode("ascii")
    return DENC_PREFIX + token


def decrypt_value(value):
    """Decrypts ENC1:: or ENCD:: strings; passes through legacy plaintext unchanged."""
    if value is None or not isinstance(value, str):
        return value
    if value.startswith(ENC_PREFIX):
        b64 = value[len(ENC_PREFIX):]
    elif value.startswith(DENC_PREFIX):
        b64 = value[len(DENC_PREFIX):]
    else:
        return value

    try:
        raw = base64.urlsafe_b64decode(b64.encode("ascii"))
        nonce, ct = raw[:12], raw[12:]
        return _get_aesgcm().decrypt(nonce, ct, None).decode("utf-8")
    except Exception:
        return value
