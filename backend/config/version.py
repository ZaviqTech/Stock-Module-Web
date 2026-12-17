import os
import sys
import json
import re

SERVER_VERSION = "1.0.0"
DEFAULT_MIN_APP_VERSION = "1.0.0"

def parse_version(v_str):
    """
    Parses a version string like '1.0.0' or 'v1.2.3' into a tuple of integers for comparison.
    E.g. '1.0.0' -> (1, 0, 0)
    """
    if not v_str:
        return (0, 0, 0)
    clean = re.sub(r'^[^\d]*', '', str(v_str).strip())
    parts = []
    for part in clean.split('.'):
        digits = re.match(r'^\d+', part)
        if digits:
            parts.append(int(digits.group(0)))
        else:
            parts.append(0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])

def is_version_compatible(client_version, min_required_version):
    """
    Returns True if client_version >= min_required_version.
    """
    client_tuple = parse_version(client_version)
    min_tuple = parse_version(min_required_version)
    return client_tuple >= min_tuple

def get_server_config_path():
    if getattr(sys, 'frozen', False):
        return os.path.join(os.path.dirname(sys.executable), 'server_config.json')
    dev_apps = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'apps', 'server_config.json'))
    if os.path.isfile(dev_apps):
        return dev_apps
    backend_cfg = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'server_config.json'))
    if os.path.isfile(backend_cfg):
        return backend_cfg
    return dev_apps

def get_version_info():
    """
    Returns (server_version, min_app_version).
    Allows min_app_version to be configured in server_config.json if desired.
    """
    min_app = DEFAULT_MIN_APP_VERSION
    cfg_path = get_server_config_path()
    if os.path.isfile(cfg_path):
        try:
            with open(cfg_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
                custom_min = data.get('min_app_version')
                if custom_min:
                    min_app = str(custom_min).strip()
        except Exception:
            pass
    return SERVER_VERSION, min_app
