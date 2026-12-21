import os
import sys
import json
import time
import logging
from django.http import JsonResponse
from .views_auth import get_authenticated_staff
from config.version import get_version_info, is_version_compatible

logger = logging.getLogger('active_devices')

# In-memory dictionary tracking active client devices
# Format: { client_ip: { 'user': username, 'role': role, 'last_seen': timestamp, 'user_agent': str } }
ACTIVE_CLIENTS = {}
_LAST_PRINTED_COUNT = -1

_CONFIG_CACHE = {
    'mtime': 0,
    'allowed_devices': set()
}

def get_canonical_config_path():
    if getattr(sys, 'frozen', False):
        return os.path.join(os.path.dirname(sys.executable), 'server_config.json')
    try:
        from django.conf import settings
        data_cfg = os.path.join(str(settings.DATA_DIR), 'server_config.json')
        if os.path.isfile(data_cfg):
            return data_cfg
        exe_cfg = os.path.join(str(settings.EXE_DIR), 'server_config.json')
        if os.path.isfile(exe_cfg):
            return exe_cfg
        apps_cfg = os.path.abspath(os.path.join(str(settings.BASE_DIR), '..', 'apps', 'server_config.json'))
        if os.path.isfile(apps_cfg):
            return apps_cfg
    except Exception:
        pass
    candidates = [
        os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'apps', 'server_config.json')),
        os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'apps', 'server_config.json')),
        os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'server_config.json')),
    ]
    for c in candidates:
        if os.path.isfile(c):
            return c
    return candidates[0]

def extract_device_entries(raw):
    """
    Parses allowed_devices in any format:
    - list of dicts: [{"name": "This Server PC", "uuid": "0cdf6702-..."}]
    - list of strings: ["0cdf6702-..."] (legacy support)
    - dict: {"0cdf6702-...": "This Server PC"} (legacy support)
    Returns a list of dicts: [{'name': '...', 'uuid': '...'}]
    """
    entries = []
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, dict):
                u = str(item.get('uuid') or item.get('id') or '').strip().lower()
                n = str(item.get('name') or item.get('device') or item.get('device_name') or '').strip()
                if u:
                    entries.append({'name': n, 'uuid': u})
            elif isinstance(item, str):
                line = item.strip()
                if not line:
                    continue
                sep = None
                for candidate in ('=', ':', '#'):
                    if candidate in line:
                        sep = candidate
                        break
                if sep:
                    parts = line.split(sep, 1)
                    p0, p1 = parts[0].strip(), parts[1].strip()
                    if '-' in p0 or p0.startswith('dev-') or len(p0) >= 16:
                        entries.append({'name': p1, 'uuid': p0.lower()})
                    else:
                        entries.append({'name': p0, 'uuid': p1.lower()})
                else:
                    entries.append({'name': '', 'uuid': line.lower()})
    elif isinstance(raw, dict):
        for k, v in raw.items():
            k_str, v_str = str(k).strip(), str(v).strip()
            if '-' in k_str or k_str.startswith('dev-') or len(k_str) >= 16:
                entries.append({'name': v_str, 'uuid': k_str.lower()})
            elif '-' in v_str or v_str.startswith('dev-') or len(v_str) >= 16:
                entries.append({'name': k_str, 'uuid': v_str.lower()})
            else:
                entries.append({'name': v_str, 'uuid': k_str.lower()})
    return entries

def get_allowed_device_uuids():
    global _CONFIG_CACHE
    cfg_path = get_canonical_config_path()

    if not os.path.isfile(cfg_path):
        return _CONFIG_CACHE['allowed_devices']

    try:
        mtime = os.path.getmtime(cfg_path)
        if mtime != _CONFIG_CACHE['mtime']:
            with open(cfg_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
                raw = data.get('allowed_devices', [])
                entries = extract_device_entries(raw)
                uuids = {e['uuid'] for e in entries if e['uuid']}
                _CONFIG_CACHE['mtime'] = mtime
                _CONFIG_CACHE['allowed_devices'] = uuids
    except Exception as e:
        logger.warning(f"Error reading server_config.json for allowed_devices: {e}")

    return _CONFIG_CACHE['allowed_devices']

class DeviceSecurityMiddleware:
    """
    Validates X-Device-UUID against allowed_devices in server_config.json.
    Every API request must have a valid X-Device-UUID header that matches an entry in allowed_devices.
    If allowed_devices has no entries, or the device UUID is missing or not in allowed_devices,
    it returns HTTP 403 Forbidden with code DEVICE_NOT_ALLOWED.
    """
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path

        # Always allow CORS OPTIONS preflight requests
        if request.method == 'OPTIONS':
            return self.get_response(request)

        server_ver, min_app_ver = get_version_info()

        # Ignore non-API routes, static files, and media
        if path.startswith('/api/'):
            # Allow public uuid inspection, ping, and version endpoints
            if path not in ('/api/get-uuid/', '/api/ping/', '/api/version/'):
                # 1. Version Compatibility Check
                raw_app_ver = request.META.get('HTTP_X_APP_VERSION') or request.headers.get('X-App-Version', '')
                clean_app_ver = str(raw_app_ver).strip()
                if clean_app_ver and not is_version_compatible(clean_app_ver, min_app_ver):
                    resp = JsonResponse({
                        "success": False,
                        "error": "Update Required",
                        "code": "VERSION_MISMATCH",
                        "message": f"A newer version of the app is required. (App: v{clean_app_ver}, Required: >= v{min_app_ver})",
                        "server_version": server_ver,
                        "min_app_version": min_app_ver,
                        "app_version": clean_app_ver
                    }, status=426)
                    resp['X-Server-Version'] = server_ver
                    resp['X-Min-App-Version'] = min_app_ver
                    return resp

                # 2. Device UUID Security Check (disabled by default for Cloud SaaS web access)
                if os.environ.get('ENFORCE_DEVICE_WHITELIST', 'false').lower() == 'true':
                    allowed = get_allowed_device_uuids()
                    raw_uuid = request.META.get('HTTP_X_DEVICE_UUID') or request.headers.get('X-Device-UUID', '')
                    clean_uuid = str(raw_uuid).strip().lower()

                    if not clean_uuid or clean_uuid not in allowed:
                        resp = JsonResponse({
                            "success": False,
                            "error": "Access Denied",
                            "code": "DEVICE_NOT_ALLOWED",
                            "message": "Access Denied: This device is not authorized to access this server.",
                            "device_uuid": clean_uuid
                        }, status=403)
                        resp['X-Server-Version'] = server_ver
                        resp['X-Min-App-Version'] = min_app_ver
                        return resp

        response = self.get_response(request)
        if path.startswith('/api/'):
            response['X-Server-Version'] = server_ver
            response['X-Min-App-Version'] = min_app_ver
        return response

class ActiveDeviceTrackerMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        # Determine client IP (handles reverse proxy / cloudflare / direct)
        x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
        if x_forwarded_for:
            ip = x_forwarded_for.split(',')[0].strip()
        else:
            ip = request.META.get('REMOTE_ADDR', '127.0.0.1')

        # Ignore internal noise / static files / favicon / ping
        path = request.path
        if not path.startswith('/static/') and not path.startswith('/favicon.ico') and not path.endswith('/ping/'):
            caller = get_authenticated_staff(request)
            username = caller.username if caller else 'Guest/Anonymous'
            role = caller.role if caller else 'unauthenticated'
            now = time.time()

            # Record active client
            is_new = ip not in ACTIVE_CLIENTS
            ACTIVE_CLIENTS[ip] = {
                'ip': ip,
                'user': username,
                'role': role,
                'last_seen': now,
                'path': path
            }

            # Prune clients inactive for > 3 minutes (180 seconds)
            stale_ips = [k for k, v in ACTIVE_CLIENTS.items() if now - v['last_seen'] > 180]
            for k in stale_ips:
                del ACTIVE_CLIENTS[k]

            active_devices_count = len(ACTIVE_CLIENTS)
            unique_users = len(set(v['user'] for v in ACTIVE_CLIENTS.values() if v['user'] != 'Guest/Anonymous'))

            global _LAST_PRINTED_COUNT
            if is_new or active_devices_count != _LAST_PRINTED_COUNT or caller:
                _LAST_PRINTED_COUNT = active_devices_count
                tag = f"[{caller.role.upper()} - {caller.username}]" if caller else "[DEVICE]"
                print(f"[*] {tag} Active from {ip} -> {request.method} {path} | Total Active Devices: {active_devices_count} | Active Users: {unique_users}")

        response = self.get_response(request)
        return response
