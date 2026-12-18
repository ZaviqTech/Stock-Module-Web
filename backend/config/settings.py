import sys
from pathlib import Path
import os
import dj_database_url
from dotenv import load_dotenv

if getattr(sys, 'frozen', False):
    EXE_DIR = Path(sys.executable).parent
    BASE_DIR = Path(sys._MEIPASS)
else:
    EXE_DIR = Path(__file__).resolve().parent.parent
    BASE_DIR = EXE_DIR

# Ensure BASE_DIR is on sys.path
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

# Custom data directory if specified via environment variable or config file
DATA_DIR_ENV = os.environ.get('STOCK_DATA_DIR')
if DATA_DIR_ENV and os.path.isdir(DATA_DIR_ENV):
    DATA_DIR = Path(DATA_DIR_ENV).resolve()
else:
    config_file = EXE_DIR / 'server_config.json'
    if config_file.exists():
        try:
            import json
            with open(config_file, 'r', encoding='utf-8') as f:
                cfg = json.load(f)
                d = cfg.get('data_dir')
                if d and os.path.isdir(d):
                    DATA_DIR = Path(d).resolve()
                else:
                    DATA_DIR = EXE_DIR
        except Exception:
            DATA_DIR = EXE_DIR
    else:
        DATA_DIR = EXE_DIR

# Prioritize .env in data folder, executable folder, then bundled .env
if (DATA_DIR / '.env').exists():
    load_dotenv(DATA_DIR / '.env', override=True)
elif (EXE_DIR / '.env').exists():
    load_dotenv(EXE_DIR / '.env', override=True)
else:
    load_dotenv(BASE_DIR / '.env', override=True)

SECRET_KEY = os.environ.get('SECRET_KEY', 'django-insecure-stock-module-dev-key-change-in-prod-xyz123')
FERNET_ENCRYPTION_KEY = os.environ.get('FERNET_ENCRYPTION_KEY')
SUPABASE_URL = os.environ.get("SUPABASE_URL", "")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", "")
SUPABASE_JWT_SECRET = os.environ.get('SUPABASE_JWT_SECRET')
SUPABASE_STORAGE_BUCKET = os.environ.get("SUPABASE_STORAGE_BUCKET", "products")

DEBUG = str(os.environ.get('DEBUG', 'True')).lower() == 'true'

ALLOWED_HOSTS = ['api.bullionkart.com', '13.233.121.24', 'localhost', '127.0.0.1', '*']

# Cross-origin cookie settings
# Use None/False for LAN (HTTP) deployments so cookies work without HTTPS
SESSION_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SAMESITE = 'Lax'
CSRF_COOKIE_SECURE = False

CSRF_TRUSTED_ORIGINS = [
    'https://HomeStockModule.bullionkart.com',
    'https://homestockmodule.bullionkart.com',
    'https://*.bullionkart.com',
    'https://HomeStockModule.bullionkart.in',
    'https://homestockmodule.bullionkart.in',
    'https://*.bullionkart.in',
    'https://reappear-wiring-yo-yo.ngrok-free.dev',
    'https://reappear-wiring-yo-yo.ngrok-free.app',
    'https://*.ngrok-free.dev',
    'https://*.ngrok-free.app',
    'http://localhost:1947',
    'http://127.0.0.1:1947',
    'http://localhost:8002',
    'http://127.0.0.1:8002',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://tauri.localhost',
    'tauri://localhost',
]

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    
    # Third party apps
    'rest_framework',
    'corsheaders',
    'django_filters',

    # Custom Module Apps
    'main_module.products',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'main_module.products.middleware.DeviceSecurityMiddleware',
    'django.middleware.common.CommonMiddleware',
    'config.middleware.ApiCsrfExemptMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'main_module.products.middleware.ActiveDeviceTrackerMiddleware',
]

# Allow frontend origins for CORS with credentials
CORS_ALLOW_ALL_ORIGINS = True
CORS_ALLOWED_ORIGINS = [
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost:3002',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
    'http://127.0.0.1:3002',
    'http://localhost:1947',
    'http://127.0.0.1:1947',
    'http://tauri.localhost',
    'tauri://localhost',
    'https://HomeStockModule.bullionkart.com',
    'https://homestockmodule.bullionkart.com',
    'https://HomeStockModule.bullionkart.in',
    'https://homestockmodule.bullionkart.in',
    'https://bullion-kart-zk82.vercel.app',
    'https://bullion-kart.vercel.app',
    'https://bullionkart.com',
    'https://www.bullionkart.com',
    'https://reappear-wiring-yo-yo.ngrok-free.dev',
]
CORS_ALLOW_CREDENTIALS = True

from corsheaders.defaults import default_headers
CORS_ALLOW_HEADERS = list(default_headers) + [
    'x-device-uuid',
    'x-app-version',
    'x-admin-id',
    'x-webhook-signature',
    'x-webhook-event',
    'x-webhook-timestamp',
    'cache-control',
    'pragma',
]

CORS_EXPOSE_HEADERS = [
    'x-server-version',
    'x-min-app-version',
    'x-device-uuid',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'

# ── Database Configuration (Supabase Postgres via DATABASE_URL, SQLite fallback) ──
_DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
_DB_SCHEMA = os.environ.get("DB_SCHEMA", "").strip()
if _DATABASE_URL and "[YOUR-DATABASE-PASSWORD]" not in _DATABASE_URL:
    _pg_cfg = dj_database_url.parse(
        _DATABASE_URL,
        conn_max_age=600,
        ssl_require=True,
    )
    if _DB_SCHEMA:
        _pg_opts = dict(_pg_cfg.get('OPTIONS') or {})
        _pg_opts['options'] = f'-c search_path={_DB_SCHEMA}'
        _pg_cfg['OPTIONS'] = _pg_opts
    DATABASES = {
        'default': _pg_cfg
    }
else:
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
    except Exception:
        pass

    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': str(DATA_DIR / 'stock_module.sqlite3'),
            'OPTIONS': {
                'timeout': 30,
            },
        },
    }

from django.db.backends.signals import connection_created

def _configure_sqlite_pragmas(sender, connection, **kwargs):
    if connection.vendor == 'sqlite':
        with connection.cursor() as cursor:
            cursor.execute('PRAGMA journal_mode=WAL;')
            cursor.execute('PRAGMA synchronous=NORMAL;')
            cursor.execute('PRAGMA busy_timeout=30000;')
            cursor.execute('PRAGMA foreign_keys=ON;')

connection_created.connect(_configure_sqlite_pragmas)

AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]

LANGUAGE_CODE = 'en-us'

TIME_ZONE = 'UTC'

USE_I18N = True

USE_TZ = True

STATIC_URL = 'static/'
STATIC_ROOT = os.path.join(EXE_DIR, 'staticfiles')

MEDIA_URL = '/media/'
MEDIA_ROOT = os.path.join(DATA_DIR, 'media')
try:
    os.makedirs(MEDIA_ROOT, exist_ok=True)
except Exception:
    pass

SUPABASE_URL = os.environ.get("SUPABASE_URL", "")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", "")
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
SUPABASE_JWT_SECRET = os.environ.get("SUPABASE_JWT_SECRET", "super-secret-jwt-token-with-at-least-32-characters-long")

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [],
    'DEFAULT_RENDERER_CLASSES': (
        'config.renderers.CustomJSONRenderer',
    )
}

# METALS LIVE PRICE API & WEBHOOK
METALS_API_URL = os.environ.get("METALS_API_URL", "http://metals.bullionkart.com/jewelry_fetch_price")
METALS_WEBHOOK_SECRET = os.environ.get("METALS_WEBHOOK_SECRET", "")

# UPLOAD SIZE LIMITS (50MB)
DATA_UPLOAD_MAX_MEMORY_SIZE = 52428800
FILE_UPLOAD_MAX_MEMORY_SIZE = 52428800


# WEBSITE / STOREFRONT SYNC (Connecting to website backend)
WEBSITE_API_URL = os.environ.get("WEBSITE_API_URL", "https://backend.szaveri.com/api/products/sync-from-stock/")
