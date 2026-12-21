import base64
import json
import logging
import os
import secrets
import time
import urllib.error
import urllib.request
from django.core import signing
from django.db import transaction
from django.db.models import Q
from rest_framework.views import APIView
from rest_framework import viewsets, status
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, BasePermission

from .models import Store, StaffAccount

logger = logging.getLogger(__name__)

TOKEN_SALT = 'saas-staff-auth-v1'
TOKEN_MAX_AGE_SECONDS = 30 * 24 * 3600  # 30 days
STORE_KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'


class IsStaffOrOwnerWithEditPermission(BasePermission):
    """
    Read actions (GET, HEAD, OPTIONS) are allowed for authenticated users.
    Mutating actions (POST, PUT, PATCH, DELETE) require owner or staff with 'view_edit' permission.
    """
    def has_permission(self, request, view):
        if request.method in ('GET', 'HEAD', 'OPTIONS'):
            return True
        caller = get_authenticated_staff(request)
        if caller and (caller.permission or '').lower() == 'view_only':
            return False
        return True


_STAFF_TABLE_ENSURED = False
_STAFF_AUTH_CACHE = {}  # (uid, sid) -> (expires_at, account)
_STAFF_AUTH_TTL_SECONDS = 30


def ensure_staff_table():
    global _STAFF_TABLE_ENSURED
    if _STAFF_TABLE_ENSURED:
        return
    from django.db import connection
    try:
        with connection.cursor() as cursor:
            if connection.vendor == 'postgresql':
                cursor.execute("""
                    CREATE TABLE IF NOT EXISTS products_store (
                        id SERIAL PRIMARY KEY,
                        name VARCHAR(150) NOT NULL,
                        store_key VARCHAR(40) UNIQUE NOT NULL,
                        owner_email VARCHAR(254) NOT NULL,
                        gstin TEXT NOT NULL DEFAULT '',
                        is_active BOOLEAN NOT NULL DEFAULT TRUE,
                        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                    );
                """)
                cursor.execute("ALTER TABLE products_store ADD COLUMN IF NOT EXISTS gstin TEXT NOT NULL DEFAULT '';")
                cursor.execute("""
                    CREATE TABLE IF NOT EXISTS products_staffaccount (
                        id SERIAL PRIMARY KEY,
                        store_id INTEGER REFERENCES products_store(id) ON DELETE CASCADE,
                        name VARCHAR(150) NOT NULL,
                        email VARCHAR(254) NOT NULL DEFAULT '',
                        username VARCHAR(150) NOT NULL DEFAULT '',
                        password_hash VARCHAR(255) NOT NULL DEFAULT '',
                        role VARCHAR(20) NOT NULL DEFAULT 'staff',
                        permission VARCHAR(30) NOT NULL DEFAULT 'view_only',
                        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                    );
                """)
                cursor.execute("ALTER TABLE products_staffaccount ADD COLUMN IF NOT EXISTS store_id INTEGER REFERENCES products_store(id) ON DELETE CASCADE;")
                cursor.execute("ALTER TABLE products_staffaccount ADD COLUMN IF NOT EXISTS email VARCHAR(254) NOT NULL DEFAULT '';")
                cursor.execute("ALTER TABLE products_staffaccount ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255) DEFAULT '';")
                cursor.execute("ALTER TABLE products_staffaccount ADD COLUMN IF NOT EXISTS permission VARCHAR(30) DEFAULT 'view_only';")
                cursor.execute("ALTER TABLE products_staffaccount ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'staff';")
                cursor.execute("ALTER TABLE products_staffaccount DROP CONSTRAINT IF EXISTS products_staffaccount_username_key;")
            else:
                cursor.execute("""
                    CREATE TABLE IF NOT EXISTS products_store (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        name VARCHAR(150) NOT NULL,
                        store_key VARCHAR(40) UNIQUE NOT NULL,
                        owner_email VARCHAR(254) NOT NULL,
                        is_active INTEGER NOT NULL DEFAULT 1,
                        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                    );
                """)
                cursor.execute("""
                    CREATE TABLE IF NOT EXISTS products_staffaccount (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        store_id INTEGER REFERENCES products_store(id) ON DELETE CASCADE,
                        name VARCHAR(150) NOT NULL,
                        email VARCHAR(254) NOT NULL DEFAULT '',
                        username VARCHAR(150) NOT NULL DEFAULT '',
                        password_hash VARCHAR(255) NOT NULL DEFAULT '',
                        role VARCHAR(20) NOT NULL DEFAULT 'staff',
                        permission VARCHAR(30) NOT NULL DEFAULT 'view_only',
                        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                    );
                """)
                cursor.execute("PRAGMA table_info(products_staffaccount);")
                existing_cols = {row[1] for row in cursor.fetchall()}
                if 'store_id' not in existing_cols:
                    cursor.execute("ALTER TABLE products_staffaccount ADD COLUMN store_id INTEGER;")
                if 'email' not in existing_cols:
                    cursor.execute("ALTER TABLE products_staffaccount ADD COLUMN email VARCHAR(254) NOT NULL DEFAULT '';")
        _STAFF_TABLE_ENSURED = True
    except Exception as e:
        logger.warning(f"ensure_staff_table warning: {e}")


def generate_unique_store_key() -> str:
    for _ in range(20):
        code = ''.join(secrets.choice(STORE_KEY_ALPHABET) for _ in range(6))
        candidate = f"SZ-{code}"
        if not Store.objects.filter(store_key__iexact=candidate).exists():
            return candidate
    raise RuntimeError("Could not generate unique store key.")


def generate_staff_token(account: StaffAccount) -> str:
    payload = {
        "uid": account.id,
        "sid": account.store_id,
        "skey": (account.store.store_key or "").upper() if account.store else "",
        "role": (account.role or "staff").lower(),
        "perm": (account.permission or "view_only").lower(),
    }
    encoded = base64.urlsafe_b64encode(json.dumps(payload, separators=(',', ':')).encode('utf-8')).decode('utf-8')
    signer = signing.TimestampSigner(salt=TOKEN_SALT)
    return signer.sign(encoded)


def verify_staff_token(token: str) -> dict | None:
    try:
        signer = signing.TimestampSigner(salt=TOKEN_SALT)
        encoded = signer.unsign(token, max_age=TOKEN_MAX_AGE_SECONDS)
        data = json.loads(base64.urlsafe_b64decode(encoded.encode('utf-8')).decode('utf-8'))
        if isinstance(data, dict) and data.get("uid") and data.get("sid"):
            return data
    except Exception:
        return None
    return None


def _serialize_user_and_store(account: StaffAccount) -> tuple[dict, dict | None]:
    store = account.store
    store_data = (
        {
            "id": store.id,
            "name": store.name,
            "store_key": store.store_key,
            "gstin": store.gstin or "",
            "estimate_shop_name": store.estimate_shop_name or "",
            "estimate_address": store.estimate_address or "",
        }
        if store
        else None
    )
    user_data = {
        "id": account.id,
        "name": account.name,
        "email": (account.email or account.username or "").lower(),
        "username": (account.username or account.email or "").lower(),
        "role": (account.role or "staff").lower(),
        "permission": (account.permission or "view_only").lower(),
        "store_id": store.id if store else None,
        "store_key": (store.store_key or "").upper() if store else None,
        "store_name": store.name if store else None,
        "store_gstin": (store.gstin or "") if store else "",
        "estimate_shop_name": (store.estimate_shop_name or "") if store else "",
        "estimate_address": (store.estimate_address or "") if store else "",
    }
    return user_data, store_data


def get_authenticated_staff(request) -> StaffAccount | None:
    if hasattr(request, '_cached_staff_resolved'):
        return request._cached_staff

    auth_header = request.headers.get('Authorization', '')
    token = None
    if auth_header.startswith('Bearer ') or auth_header.startswith('Token '):
        token = auth_header.split(' ', 1)[1].strip()
    elif request.COOKIES.get('staff_token'):
        token = request.COOKIES.get('staff_token')

    if not token or str(token).lower() in ('', 'null', 'undefined', 'none'):
        request._cached_staff = None
        request._cached_staff_resolved = True
        return None

    claims = verify_staff_token(token)
    if not claims:
        request._cached_staff = None
        request._cached_staff_resolved = True
        return None

    cache_key = (int(claims['uid']), int(claims['sid']))
    now = time.time()
    cached = _STAFF_AUTH_CACHE.get(cache_key)
    if cached and cached[0] > now:
        request._cached_staff = cached[1]
        request._cached_staff_resolved = True
        return cached[1]

    try:
        ensure_staff_table()
        account = (
            StaffAccount.objects.select_related('store')
            .filter(id=cache_key[0], store_id=cache_key[1], store__is_active=True)
            .first()
        )
        _STAFF_AUTH_CACHE[cache_key] = (now + _STAFF_AUTH_TTL_SECONDS, account)
        request._cached_staff = account
        request._cached_staff_resolved = True
        return account
    except Exception:
        return None


class StoreRegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        return Response(
            {
                "success": False,
                "error": "Account creation is managed via ZavIQ Auth (auth.zaviq.tech).",
            },
            status=status.HTTP_403_FORBIDDEN,
        )


class ZavIQSsoLoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        sso_token = str(request.data.get('token') or '').strip()
        if not sso_token:
            return Response(
                {"success": False, "error": "Missing ZavIQ Auth token."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        auth_api_url = (os.getenv('ZAVIQ_AUTH_API_URL') or 'http://localhost:4000').strip().rstrip('/')
        verify_url = f"{auth_api_url}/api/auth/verify-access?product=stock"

        try:
            req = urllib.request.Request(
                verify_url,
                headers={"Authorization": f"Bearer {sso_token}"},
                method="GET",
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                auth_data = json.loads(resp.read().decode('utf-8'))
        except urllib.error.HTTPError as exc:
            try:
                err_payload = json.loads(exc.read().decode('utf-8'))
                err_msg = err_payload.get("error", {}).get("message") or "Access denied."
            except Exception:
                err_msg = "Access to Stock Module is not enabled for this account."
            return Response(
                {"success": False, "error": err_msg},
                status=exc.code if exc.code in (401, 403) else status.HTTP_403_FORBIDDEN,
            )
        except Exception as exc:
            logger.error(f"ZavIQ SSO verification error: {exc}")
            return Response(
                {"success": False, "error": "Could not reach ZavIQ Auth server."},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        profile = auth_data.get("profile") or {}
        user_info = auth_data.get("user") or {}
        email = str(profile.get("email") or user_info.get("email") or "").strip().lower()
        store_key = str(profile.get("store_id") or "").strip().upper()
        store_name = str(profile.get("store_name") or profile.get("name") or email.split('@')[0] or "My Store").strip()
        owner_name = str(profile.get("name") or store_name).strip()
        gstin = str(profile.get("gstin") or "").strip().upper()

        if not email or not store_key:
            return Response(
                {"success": False, "error": "Incomplete store profile from ZavIQ Auth."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            ensure_staff_table()
            with transaction.atomic():
                store = Store.objects.filter(store_key=store_key).first()
                if not store:
                    store = next(
                        (s for s in Store.objects.all() if str(s.store_key or '').strip().upper() == store_key),
                        None,
                    )
                if not store:
                    store = Store.objects.filter(owner_email=email).first() or Store.objects.filter(owner_email__iexact=email).first()
                    if store:
                        store.store_key = store_key
                        if store_name:
                            store.name = store_name
                        if gstin:
                            store.gstin = gstin
                        store.is_active = True
                        store.save()
                    else:
                        store = Store.objects.create(
                            name=store_name,
                            store_key=store_key,
                            owner_email=email,
                            gstin=gstin,
                            is_active=True,
                        )

                owner = (
                    StaffAccount.objects.filter(store=store, role='owner')
                    .order_by('id')
                    .first()
                )
                if not owner:
                    owner = (
                        StaffAccount.objects.filter(store=store, email=email)
                        .order_by('id')
                        .first()
                    )
                if not owner:
                    owner = next(
                        (
                            acc for acc in StaffAccount.objects.filter(store=store).order_by('id')
                            if str(acc.role or '').strip().lower() == 'owner'
                            or str(acc.email or '').strip().lower() == email
                        ),
                        None,
                    )
                if not owner:
                    owner = StaffAccount(
                        store=store,
                        name=owner_name,
                        email=email,
                        username=email,
                        role='owner',
                        permission='all',
                    )
                    owner.set_password(secrets.token_urlsafe(16))
                    owner.save()

            token = generate_staff_token(owner)
            user_data, store_data = _serialize_user_and_store(owner)
            resp = Response(
                {
                    "success": True,
                    "token": token,
                    "store": store_data,
                    "user": user_data,
                },
                status=status.HTTP_200_OK,
            )
            resp.set_cookie('staff_token', token, httponly=False, samesite='Lax', max_age=TOKEN_MAX_AGE_SECONDS)
            return resp
        except Exception as exc:
            logger.error(f"ZavIQ SSO local store sync error: {exc}")
            return Response(
                {"success": False, "error": "Failed to sign in to Store."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class StaffLoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        store_key = str(request.data.get('store_key', '')).strip().upper()
        identifier = str(request.data.get('email') or request.data.get('username') or '').strip().lower()
        password = str(request.data.get('password', '')).strip()

        if not store_key or not identifier or not password:
            return Response(
                {"success": False, "error": "Store key, email, and password are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            ensure_staff_table()
            store = Store.objects.filter(store_key=store_key, is_active=True).first()
            if not store:
                store = next(
                    (s for s in Store.objects.filter(is_active=True) if str(s.store_key or '').strip().upper() == store_key),
                    None,
                )
            if not store:
                return Response(
                    {"success": False, "error": "Invalid store key, email, or password."},
                    status=status.HTTP_401_UNAUTHORIZED,
                )

            account = (
                StaffAccount.objects.select_related('store')
                .filter(store=store)
                .filter(Q(email=identifier) | Q(username=identifier))
                .first()
            )
            if not account:
                account = next(
                    (
                        acc for acc in StaffAccount.objects.select_related('store').filter(store=store)
                        if str(acc.email or '').strip().lower() == identifier
                        or str(acc.username or '').strip().lower() == identifier
                    ),
                    None,
                )
            if not account or not account.check_password(password):
                return Response(
                    {"success": False, "error": "Invalid store key, email, or password."},
                    status=status.HTTP_401_UNAUTHORIZED,
                )

            token = generate_staff_token(account)
            user_data, store_data = _serialize_user_and_store(account)
            resp = Response({
                "success": True,
                "token": token,
                "store": store_data,
                "user": user_data,
            })
            resp.set_cookie('staff_token', token, httponly=False, samesite='Lax', max_age=TOKEN_MAX_AGE_SECONDS)
            return resp
        except Exception as e:
            logger.error(f"Login error: {e}")
            return Response(
                {"success": False, "error": "Invalid store key, email, or password."},
                status=status.HTTP_401_UNAUTHORIZED,
            )


class StaffMeView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        account = get_authenticated_staff(request)
        if not account:
            return Response(
                {"authenticated": False, "user": None, "store": None},
                status=status.HTTP_200_OK,
            )

        user_data, store_data = _serialize_user_and_store(account)
        return Response({
            "authenticated": True,
            "user": user_data,
            "store": store_data,
        })

    def patch(self, request):
        account = get_authenticated_staff(request)
        if not account or not account.store:
            return Response(
                {"error": "Authentication required."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        store = account.store
        updated_fields = []
        if "estimate_shop_name" in request.data:
            store.estimate_shop_name = str(request.data.get("estimate_shop_name") or "").strip()
            updated_fields.append("estimate_shop_name")
        if "estimate_address" in request.data:
            store.estimate_address = str(request.data.get("estimate_address") or "").strip()
            updated_fields.append("estimate_address")

        if updated_fields:
            updated_fields.append("updated_at")
            store.save(update_fields=updated_fields)

        user_data, store_data = _serialize_user_and_store(account)
        return Response({
            "authenticated": True,
            "user": user_data,
            "store": store_data,
        })


class StaffViewSet(viewsets.ViewSet):
    permission_classes = [AllowAny]

    def _require_owner(self, request):
        caller = get_authenticated_staff(request)
        if not caller or not caller.store_id:
            return None, Response({"error": "Authentication required."}, status=status.HTTP_401_UNAUTHORIZED)
        if (caller.role or '').lower() != 'owner':
            return None, Response({"error": "Only the Store Owner can manage staff accounts."}, status=status.HTTP_403_FORBIDDEN)
        return caller, None

    def list(self, request):
        """List all staff accounts belonging to the caller's store."""
        caller, err_resp = self._require_owner(request)
        if err_resp:
            return err_resp

        ensure_staff_table()
        accounts = StaffAccount.objects.filter(store_id=caller.store_id).order_by('-role', 'name')
        data = [
            {
                "id": a.id,
                "name": a.name,
                "email": (a.email or a.username or "").lower(),
                "username": (a.username or a.email or "").lower(),
                "role": (a.role or "staff").lower(),
                "permission": (a.permission or "view_only").lower(),
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in accounts
        ]
        return Response({
            "success": True,
            "store_key": caller.store.store_key,
            "store_name": caller.store.name,
            "store_gstin": caller.store.gstin or "",
            "results": data,
            "count": len(data),
        })

    def create(self, request):
        """Add new staff member to the caller's store."""
        caller, err_resp = self._require_owner(request)
        if err_resp:
            return err_resp

        ensure_staff_table()

        email = str(request.data.get('email') or request.data.get('username') or '').strip().lower()
        password = str(request.data.get('password', '')).strip()
        name = str(request.data.get('name', '')).strip() or (email.split('@')[0] if '@' in email else email)
        permission = str(request.data.get('permission', 'view_only')).strip()

        if not email or not password:
            return Response({"error": "Email and password are required."}, status=status.HTTP_400_BAD_REQUEST)

        if '@' not in email or '.' not in email.split('@')[-1]:
            return Response({"error": "Please enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST)

        if len(password) < 6:
            return Response({"error": "Password must be at least 6 characters."}, status=status.HTTP_400_BAD_REQUEST)

        if permission not in ('view_only', 'view_edit'):
            permission = 'view_only'

        exists = (
            StaffAccount.objects.filter(store_id=caller.store_id)
            .filter(Q(email=email) | Q(username=email))
            .exists()
        ) or any(
            str(acc.email or '').strip().lower() == email or str(acc.username or '').strip().lower() == email
            for acc in StaffAccount.objects.filter(store_id=caller.store_id)
        )
        if exists:
            return Response({"error": f"'{email}' already exists in this store."}, status=status.HTTP_400_BAD_REQUEST)

        staff = StaffAccount(
            store_id=caller.store_id,
            name=name,
            email=email,
            username=email,
            role='staff',
            permission=permission,
        )
        staff.set_password(password)
        staff.save()

        return Response(
            {
                "success": True,
                "message": f"Staff member '{name}' created successfully.",
                "user": {
                    "id": staff.id,
                    "name": staff.name,
                    "email": staff.email,
                    "username": staff.username,
                    "role": staff.role,
                    "permission": staff.permission,
                },
            },
            status=status.HTTP_201_CREATED,
        )

    def update(self, request, pk=None):
        """Update staff member belonging to the caller's store."""
        caller, err_resp = self._require_owner(request)
        if err_resp:
            return err_resp

        ensure_staff_table()

        staff = StaffAccount.objects.filter(pk=pk, store_id=caller.store_id).first()
        if not staff:
            return Response({"error": "Staff account not found."}, status=status.HTTP_404_NOT_FOUND)

        name = request.data.get('name')
        if name:
            staff.name = str(name).strip()

        new_email = request.data.get('email')
        if new_email is not None and (staff.role or '').lower() != 'owner':
            clean_email = str(new_email).strip().lower()
            if not clean_email or '@' not in clean_email:
                return Response({"error": "Please enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST)
            duplicate = (
                StaffAccount.objects.filter(store_id=caller.store_id)
                .exclude(pk=staff.pk)
                .filter(Q(email=clean_email) | Q(username=clean_email))
                .exists()
            ) or any(
                str(acc.email or '').strip().lower() == clean_email
                or str(acc.username or '').strip().lower() == clean_email
                for acc in StaffAccount.objects.filter(store_id=caller.store_id).exclude(pk=staff.pk)
            )
            if duplicate:
                return Response({"error": f"'{clean_email}' already exists in this store."}, status=status.HTTP_400_BAD_REQUEST)
            staff.email = clean_email
            staff.username = clean_email

        permission = request.data.get('permission')
        if permission and (staff.role or '').lower() != 'owner':
            if permission in ('view_only', 'view_edit'):
                staff.permission = permission

        new_password = str(request.data.get('password', '')).strip()
        if new_password:
            if len(new_password) < 6:
                return Response({"error": "Password must be at least 6 characters."}, status=status.HTTP_400_BAD_REQUEST)
            staff.set_password(new_password)

        staff.save()

        return Response({
            "success": True,
            "message": "Staff member updated successfully.",
            "user": {
                "id": staff.id,
                "name": staff.name,
                "email": (staff.email or staff.username or "").lower(),
                "username": (staff.username or staff.email or "").lower(),
                "role": (staff.role or "staff").lower(),
                "permission": (staff.permission or "view_only").lower(),
            },
        })

    def destroy(self, request, pk=None):
        """Delete non-owner staff member belonging to the caller's store."""
        caller, err_resp = self._require_owner(request)
        if err_resp:
            return err_resp

        staff = StaffAccount.objects.filter(pk=pk, store_id=caller.store_id).first()
        if not staff:
            return Response({"error": "Staff account not found."}, status=status.HTTP_404_NOT_FOUND)

        if (staff.role or '').lower() == 'owner':
            return Response({"error": "Cannot delete the Store Owner account."}, status=status.HTTP_400_BAD_REQUEST)

        staff_name = staff.name
        staff.delete()

        return Response({"success": True, "message": f"Staff member '{staff_name}' deleted."})


class StaffLogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        resp = Response({"success": True, "message": "Logged out successfully."})
        resp.delete_cookie('staff_token', path='/')
        resp.delete_cookie('staff_token')
        return resp
