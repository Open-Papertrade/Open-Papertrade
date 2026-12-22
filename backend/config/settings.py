"""
Django settings for paper-trading backend.
"""

import hashlib
import os
import sys
import tempfile
from pathlib import Path
from datetime import timedelta
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent

# Off unless asked for: a server started without its settings must not run in debug mode.
DEBUG = os.getenv('DEBUG', 'False').lower() == 'true'

# Signs logins and encrypts stored secrets (model API keys, 2FA secrets), so it must be
# set, and kept, on a real server. Development falls back to a fixed key.
_PLACEHOLDER_KEYS = {'', 'django-insecure-dev-key', 'your-secret-key-change-in-production',
                     'change-this-to-a-long-random-string', '<any-long-random-string>'}
SECRET_KEY = os.getenv('SECRET_KEY', '').strip()
if SECRET_KEY in _PLACEHOLDER_KEYS:
    if not DEBUG:
        raise ValueError(
            'SECRET_KEY must be set to a long random string when DEBUG=False. '
            'Generate one with: python -c "import secrets; print(secrets.token_urlsafe(50))"'
        )
    SECRET_KEY = 'django-insecure-dev-key'

# Earlier keys, comma-separated, kept after SECRET_KEY is changed so that secrets
# encrypted with them (model API keys, 2FA secrets) can still be read. People will
# have to sign in again: logins are signed with SECRET_KEY alone.
SECRET_KEY_FALLBACKS = [k.strip() for k in os.getenv('SECRET_KEY_FALLBACKS', '').split(',') if k.strip()]

ALLOWED_HOSTS = os.getenv('ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')

INSTALLED_APPS = [
    'unfold',
    'unfold.contrib.filters',
    'unfold.contrib.forms',
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    # Third party
    'rest_framework',
    'corsheaders',
    # Local
    'stocks',
    'users',
    'filings',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'config.middleware.TrailingSlashMiddleware',
    'users.maintenance_middleware.MaintenanceMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    # CsrfViewMiddleware removed: using SameSite=Lax cookies + CORS for CSRF protection
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'

import dj_database_url

if DEBUG:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'db.sqlite3',
        }
    }
else:
    DATABASE_URL = os.getenv('DATABASE_URL')
    if not DATABASE_URL:
        raise ValueError(
            'DATABASE_URL environment variable is required when DEBUG=False. '
            'Set it to your Supabase PostgreSQL connection string.'
        )
    DATABASES = {
        'default': dj_database_url.parse(
            DATABASE_URL,
            conn_max_age=600,
            conn_health_checks=True,
        )
    }

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

STATIC_URL = 'static/'
STATICFILES_DIRS = [BASE_DIR / 'static']

MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

# Supabase Storage (used when DEBUG=False)
SUPABASE_URL = os.getenv('SUPABASE_URL', '')
SUPABASE_SERVICE_ROLE_KEY = os.getenv('SUPABASE_SERVICE_ROLE_KEY', '')
SUPABASE_STORAGE_BUCKET = os.getenv('SUPABASE_STORAGE_BUCKET', 'avatars')

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# CORS Settings
CORS_ALLOWED_ORIGINS = os.getenv('CORS_ALLOWED_ORIGINS', 'http://localhost:3000').split(',')
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = [
    'accept',
    'authorization',
    'content-type',
    'origin',
    'x-user-id',
]

# REST Framework Settings
REST_FRAMEWORK = {
    'DEFAULT_RENDERER_CLASSES': [
        'rest_framework.renderers.JSONRenderer',
    ],
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'users.authentication.CookieJWTAuthentication',
    ],
    'DEFAULT_THROTTLE_CLASSES': [
        'rest_framework.throttling.AnonRateThrottle',
    ],
    'DEFAULT_THROTTLE_RATES': {
        'anon': '100/minute',
    }
}

# JWT Settings
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=30),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=7),
    'ROTATE_REFRESH_TOKENS': True,
    'USER_ID_FIELD': 'id',
    'USER_ID_CLAIM': 'user_id',
}

# JWT Cookie Settings
JWT_COOKIE_SECURE = not DEBUG
JWT_COOKIE_ACCESS_NAME = 'access_token'
JWT_COOKIE_REFRESH_NAME = 'refresh_token'
JWT_COOKIE_AUTH_ACTIVE_NAME = 'auth_active'
JWT_COOKIE_ACCESS_MAX_AGE = 1800       # 30 minutes
JWT_COOKIE_REFRESH_MAX_AGE = 604800    # 7 days
JWT_COOKIE_AUTH_ACTIVE_MAX_AGE = 604800  # 7 days
JWT_COOKIE_ACCESS_PATH = '/api'
JWT_COOKIE_REFRESH_PATH = '/api/auth'
JWT_COOKIE_SAMESITE = 'Lax'

CSRF_TRUSTED_ORIGINS = CORS_ALLOWED_ORIGINS

# Stock API Settings
FINNHUB_API_KEY = os.getenv('FINNHUB_API_KEY', '')

# Currency Exchange API Settings
OPEN_EXCHANGE_API_KEY = os.getenv('OPEN_EXCHANGE_API_KEY', '')
EXCHANGERATE_API_KEY = os.getenv('EXCHANGERATE_API_KEY', '')

# Prices shown in the app are cached for this many seconds. Orders never use the
# cache: every fill fetches a fresh quote.
STOCK_CACHE_TTL = int(os.getenv('STOCK_CACHE_TTL', '60'))

# One cache for every process (web workers and the background worker), so they share
# quotes, exchange rates, rate limits and failed-login counts.
#   REDIS_URL set        -> Redis (for several servers)
#   otherwise, Postgres  -> a table in the database
#   otherwise (SQLite)   -> files in a folder on this machine
# Tests use a private in-memory cache.
REDIS_URL = os.getenv('REDIS_URL', '').strip()
_TESTING = len(sys.argv) > 1 and sys.argv[1] == 'test'
if _TESTING:
    CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}}
elif REDIS_URL:
    CACHES = {'default': {'BACKEND': 'django.core.cache.backends.redis.RedisCache', 'LOCATION': REDIS_URL}}
elif DATABASES['default']['ENGINE'].endswith('postgresql'):
    CACHES = {'default': {'BACKEND': 'django.core.cache.backends.db.DatabaseCache',
                          'LOCATION': 'django_cache', 'OPTIONS': {'MAX_ENTRIES': 20000}}}
else:
    _cache_dir = os.getenv('CACHE_DIR') or os.path.join(
        tempfile.gettempdir(), 'open-papertrade-cache-' + hashlib.sha256(str(BASE_DIR).encode()).hexdigest()[:12])
    CACHES = {'default': {'BACKEND': 'django.core.cache.backends.filebased.FileBasedCache',
                          'LOCATION': _cache_dir, 'OPTIONS': {'MAX_ENTRIES': 5000}}}

# The global leaderboard ranks an account once it has made this many trades and its
# first trade is this many days old. Friends' leaderboards show everyone.
LEADERBOARD_MIN_TRADES = int(os.getenv('LEADERBOARD_MIN_TRADES', '5'))
LEADERBOARD_MIN_DAYS = int(os.getenv('LEADERBOARD_MIN_DAYS', '7'))
# Accounts made by the seed_demo_* commands are left off the leaderboard unless this is on.
SHOW_DEMO_ACCOUNTS = os.getenv('SHOW_DEMO_ACCOUNTS', 'False').lower() == 'true'

# Signing in: after this many wrong passwords or codes for one account (or from one
# address) within LOGIN_LOCKOUT_SECONDS, further attempts are refused until it passes.
LOGIN_MAX_FAILURES = int(os.getenv('LOGIN_MAX_FAILURES', '5'))
LOGIN_MAX_FAILURES_PER_IP = int(os.getenv('LOGIN_MAX_FAILURES_PER_IP', '30'))
LOGIN_LOCKOUT_SECONDS = int(os.getenv('LOGIN_LOCKOUT_SECONDS', '900'))

# SEC filings / research analyst
SEC_EDGAR_USER_AGENT = os.getenv(
    'SEC_EDGAR_USER_AGENT',
    'Open-Papertrade Research (contact@example.com)'
)
FILINGS_EMBEDDING_MODEL = os.getenv(
    'FILINGS_EMBEDDING_MODEL',
    'sentence-transformers/all-MiniLM-L6-v2'
)
FILINGS_CHUNK_TOKENS = int(os.getenv('FILINGS_CHUNK_TOKENS', '400'))
FILINGS_CHUNK_OVERLAP = int(os.getenv('FILINGS_CHUNK_OVERLAP', '50'))
LLM_PROVIDER = os.getenv('LLM_PROVIDER', 'anthropic')

# LangGraph agent budget — hard cap on ReAct loop iterations. Guards against
# a stuck loop (e.g., the model repeatedly calling a broken tool) from burning
# tokens indefinitely. Raise for very complex multi-hop research; lower for
# strict latency budgets.
FILINGS_AGENT_MAX_ITERATIONS = int(os.getenv('FILINGS_AGENT_MAX_ITERATIONS', '12'))

# LangSmith tracing — optional. When LANGSMITH_API_KEY is set, LangChain's
# chat models automatically push a trace of every LLM call, tool invocation,
# and state transition to smith.langchain.com under LANGSMITH_PROJECT. This
# does phone home; leave the key unset for fully-offline deployments.
LANGSMITH_API_KEY = os.getenv('LANGSMITH_API_KEY', '')
LANGSMITH_PROJECT = os.getenv('LANGSMITH_PROJECT', 'open-papertrade-filings')
LANGSMITH_TRACING = os.getenv('LANGSMITH_TRACING', '').lower() in ('true', '1', 'yes')
if LANGSMITH_API_KEY:
    # LangChain reads from the LANGCHAIN_* env vars, not the LANGSMITH_* ones.
    # We normalize here so users only need to set the LANGSMITH_* names.
    os.environ.setdefault('LANGCHAIN_API_KEY', LANGSMITH_API_KEY)
    os.environ.setdefault('LANGCHAIN_PROJECT', LANGSMITH_PROJECT)
    if LANGSMITH_TRACING:
        os.environ.setdefault('LANGCHAIN_TRACING_V2', 'true')

# Unfold Admin Configuration
from django.templatetags.static import static
from django.urls import reverse_lazy

UNFOLD = {
    "SITE_TITLE": "Open Papertrade",
    "SITE_HEADER": "Open Papertrade",
    "SITE_LOGO": lambda request: "/static/img/logo.png",
    "SHOW_HISTORY": True,
    "SHOW_VIEW_ON_SITE": False,
    "COLORS": {
        "primary": {
            "50": "#fff7ed",
            "100": "#ffedd5",
            "200": "#fed7aa",
            "300": "#fdba74",
            "400": "#fb923c",
            "500": "#FF5C00",
            "600": "#ea580c",
            "700": "#c2410c",
            "800": "#9a3412",
            "900": "#7c2d12",
            "950": "#431407",
        },
    },
    "SIDEBAR": {
        "show_search": True,
        "show_all_applications": True,
        "navigation": [
            {
                "title": "Dashboard",
                "separator": True,
                "items": [
                    {
                        "title": "Dashboard",
                        "icon": "dashboard",
                        "link": reverse_lazy("admin:index"),
                    },
                ],
            },
            {
                "title": "Users",
                "separator": True,
                "items": [
                    {
                        "title": "User Profiles",
                        "icon": "person",
                        "link": reverse_lazy("admin:users_userprofile_changelist"),
                    },
                    {
                        "title": "User Settings",
                        "icon": "settings",
                        "link": reverse_lazy("admin:users_usersettings_changelist"),
                    },
                    {
                        "title": "Achievements",
                        "icon": "emoji_events",
                        "link": reverse_lazy("admin:users_achievement_changelist"),
                    },
                ],
            },
            {
                "title": "Trading",
                "separator": True,
                "items": [
                    {
                        "title": "Trades",
                        "icon": "swap_horiz",
                        "link": reverse_lazy("admin:users_trade_changelist"),
                    },
                    {
                        "title": "Holdings",
                        "icon": "account_balance_wallet",
                        "link": reverse_lazy("admin:users_holding_changelist"),
                    },
                    {
                        "title": "Watchlist",
                        "icon": "visibility",
                        "link": reverse_lazy("admin:users_watchlist_changelist"),
                    },
                    {
                        "title": "Price Alerts",
                        "icon": "notifications",
                        "link": reverse_lazy("admin:users_pricealert_changelist"),
                    },
                ],
            },
            {
                "title": "Configuration",
                "separator": True,
                "items": [
                    {
                        "title": "Site Settings",
                        "icon": "tune",
                        "link": reverse_lazy("admin:users_sitesettings_changelist"),
                    },
                ],
            },
        ],
    },
}
