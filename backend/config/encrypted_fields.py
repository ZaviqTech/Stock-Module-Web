import datetime
import json
import sqlite3
from decimal import Decimal
from django.db import models
from django.db.models.lookups import Exact, IExact
from .encryption import decrypt_value, encrypt_deterministic, encrypt_value

# Ensure Django's sqlite3 PARSE_DECLTYPES converters pass ENC1::/ENCD:: ciphertext
# through as strings instead of returning None on DateField/DateTimeField columns.
try:
    import django.db.backends.sqlite3.base  # noqa: F401
    for _conv_key in ("datetime", "DATETIME", "date", "DATE", "timestamp", "TIMESTAMP", "bool", "BOOL"):
        if _conv_key in sqlite3.converters:
            _orig_sqlite_conv = sqlite3.converters[_conv_key]

            def _enc_passthrough_conv(val, _orig=_orig_sqlite_conv):
                if isinstance(val, (bytes, bytearray)) and val.startswith((b"ENC1::", b"ENCD::")):
                    return val.decode("utf-8")
                return _orig(val)

            sqlite3.converters[_conv_key] = _enc_passthrough_conv
except Exception:
    pass


class _DeterministicExactMixin:
    def get_prep_lookup(self):
        val = super().get_prep_lookup()
        if (
            getattr(self.lhs.output_field, "deterministic", False)
            and isinstance(val, str)
            and val != ""
            and not val.startswith(("ENC1::", "ENCD::"))
        ):
            return encrypt_deterministic(val)
        return val


class DeterministicExact(_DeterministicExactMixin, Exact):
    pass


class DeterministicIExact(_DeterministicExactMixin, IExact):
    lookup_name = "iexact"

    def as_sql(self, compiler, connection):
        # In deterministic mode, encrypted ciphertext already canonicalizes case in its nonce,
        # so exact equality on the encrypted token matches iexact!
        lhs, lhs_params = self.process_lhs(compiler, connection)
        rhs, rhs_params = self.process_rhs(compiler, connection)
        params = list(lhs_params) + list(rhs_params)
        return f"{lhs} = {rhs}", params


class EncryptedCharField(models.CharField):
    def __init__(self, *args, deterministic=False, **kwargs):
        self.deterministic = deterministic
        super().__init__(*args, **kwargs)

    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        kwargs.pop("deterministic", None)
        return name, "django.db.models.CharField", args, kwargs

    def from_db_value(self, value, expression, connection):
        return decrypt_value(value)

    def to_python(self, value):
        if isinstance(value, str):
            return decrypt_value(value)
        return super().to_python(value)

    def get_prep_value(self, value):
        val = super().get_prep_value(value)
        if val is None or val == "":
            return val
        return encrypt_deterministic(val) if self.deterministic else encrypt_value(val)


EncryptedCharField.register_lookup(DeterministicExact)
EncryptedCharField.register_lookup(DeterministicIExact)


class EncryptedSlugField(models.SlugField):
    def __init__(self, *args, deterministic=True, **kwargs):
        self.deterministic = deterministic
        super().__init__(*args, **kwargs)

    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        kwargs.pop("deterministic", None)
        return name, "django.db.models.SlugField", args, kwargs

    def from_db_value(self, value, expression, connection):
        return decrypt_value(value)

    def to_python(self, value):
        if isinstance(value, str):
            return decrypt_value(value)
        return super().to_python(value)

    def get_prep_value(self, value):
        val = super().get_prep_value(value)
        if val is None or val == "":
            return val
        return encrypt_deterministic(val) if self.deterministic else encrypt_value(val)


EncryptedSlugField.register_lookup(DeterministicExact)
EncryptedSlugField.register_lookup(DeterministicIExact)


class EncryptedTextField(models.TextField):
    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        return name, "django.db.models.TextField", args, kwargs

    def from_db_value(self, value, expression, connection):
        return decrypt_value(value)

    def to_python(self, value):
        if isinstance(value, str):
            return decrypt_value(value)
        return super().to_python(value)

    def get_prep_value(self, value):
        val = super().get_prep_value(value)
        if val is None or val == "":
            return val
        return encrypt_value(val)


class EncryptedJSONField(models.JSONField):
    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        return name, "django.db.models.JSONField", args, kwargs

    def _decrypt_json_raw(self, value):
        if value is None:
            return value
        if isinstance(value, (list, dict)):
            return value
        if isinstance(value, str):
            # Unwrap JSON-encoded ciphertext literal ('"ENC1::..."') if present
            candidate = value
            if candidate.startswith('"') and candidate.endswith('"'):
                try:
                    unwrapped = json.loads(candidate)
                    if isinstance(unwrapped, str):
                        candidate = unwrapped
                except Exception:
                    pass
            dec = decrypt_value(candidate)
            if isinstance(dec, str):
                try:
                    return json.loads(dec)
                except Exception:
                    return dec
            return dec
        return value

    def from_db_value(self, value, expression, connection):
        return self._decrypt_json_raw(value)

    def to_python(self, value):
        return self._decrypt_json_raw(value)

    def get_prep_value(self, value):
        if value is None:
            return None
        if isinstance(value, str):
            # Already JSON-wrapped ciphertext or raw ciphertext
            if value.startswith(('"ENC1::', '"ENCD::')):
                return value
            if value.startswith(("ENC1::", "ENCD::")):
                return json.dumps(value)
        raw_json = json.dumps(value, ensure_ascii=False)
        return json.dumps(encrypt_value(raw_json))

    def get_db_prep_save(self, value, connection):
        return self.get_prep_value(value)


class EncryptedDecimalField(models.DecimalField):
    def get_internal_type(self):
        return "TextField"

    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        return name, "django.db.models.DecimalField", args, kwargs

    def get_db_converters(self, connection):
        return [self.from_db_value]

    def from_db_value(self, value, expression, connection):
        if value is None or isinstance(value, Decimal):
            return value
        if isinstance(value, str):
            dec = decrypt_value(value)
            if dec == "" or dec is None:
                return None
            return Decimal(str(dec))
        return super().to_python(value)

    def to_python(self, value):
        if value is None or isinstance(value, Decimal):
            return value
        if isinstance(value, str):
            dec = decrypt_value(value)
            if dec == "" or dec is None:
                return None
            return super().to_python(dec)
        return super().to_python(value)

    def get_prep_value(self, value):
        if value is None:
            return None
        if isinstance(value, str) and value.startswith(("ENC1::", "ENCD::")):
            return value
        val = super().get_prep_value(value)
        if val is None:
            return None
        return encrypt_value(str(val))

    def get_db_prep_save(self, value, connection):
        return self.get_prep_value(value)


class _EncryptedIntFieldMixin:
    def get_internal_type(self):
        return "TextField"

    @property
    def validators(self):
        # IntegerField.validators looks up integer_field_range(get_internal_type()),
        # which raises KeyError('TextField') because encrypted ints are stored as TextField.
        from django.core import validators as django_validators
        base_validators = list(self.default_validators) + list(self._validators)
        if isinstance(self, (models.PositiveIntegerField, models.PositiveSmallIntegerField)):
            base_validators.append(django_validators.MinValueValidator(0))
        return base_validators

    def get_db_converters(self, connection):
        return [self.from_db_value]

    def from_db_value(self, value, expression, connection):
        if value is None:
            return None
        if isinstance(value, int) and not isinstance(value, bool):
            return value
        if isinstance(value, str):
            dec = decrypt_value(value)
            if dec == "" or dec is None:
                return None
            return int(float(dec)) if "." in str(dec) else int(dec)
        return int(value)

    def to_python(self, value):
        if value is None:
            return None
        if isinstance(value, int) and not isinstance(value, bool):
            return value
        if isinstance(value, str):
            dec = decrypt_value(value)
            if dec == "" or dec is None:
                return None
            return super().to_python(int(float(dec)) if "." in str(dec) else int(dec))
        return super().to_python(value)

    def get_prep_value(self, value):
        if value is None:
            return None
        if isinstance(value, str) and value.startswith(("ENC1::", "ENCD::")):
            return value
        val = super().get_prep_value(value)
        if val is None:
            return None
        return encrypt_value(str(int(val)))

    def get_db_prep_save(self, value, connection):
        return self.get_prep_value(value)


class EncryptedIntegerField(_EncryptedIntFieldMixin, models.IntegerField):
    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        return name, "django.db.models.IntegerField", args, kwargs


class EncryptedPositiveIntegerField(_EncryptedIntFieldMixin, models.PositiveIntegerField):
    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        return name, "django.db.models.PositiveIntegerField", args, kwargs


class EncryptedPositiveSmallIntegerField(_EncryptedIntFieldMixin, models.PositiveSmallIntegerField):
    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        return name, "django.db.models.PositiveSmallIntegerField", args, kwargs


class EncryptedBooleanField(models.BooleanField):
    def get_internal_type(self):
        return "TextField"

    def __init__(self, *args, deterministic=True, **kwargs):
        self.deterministic = deterministic
        super().__init__(*args, **kwargs)

    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        kwargs.pop("deterministic", None)
        return name, "django.db.models.BooleanField", args, kwargs

    def get_db_converters(self, connection):
        return [self.from_db_value]

    def _decode_bool(self, value):
        if value is None:
            return None
        if isinstance(value, bool):
            return value
        if isinstance(value, int):
            return bool(value)
        if isinstance(value, str):
            dec = decrypt_value(value)
            if dec in ("1", "true", "True"):
                return True
            if dec in ("0", "false", "False"):
                return False
            return super().to_python(dec)
        return super().to_python(value)

    def from_db_value(self, value, expression, connection):
        return self._decode_bool(value)

    def to_python(self, value):
        return self._decode_bool(value)

    def get_prep_value(self, value):
        if value is None:
            return None
        if isinstance(value, str) and value.startswith(("ENC1::", "ENCD::")):
            return value
        val = super().get_prep_value(value)
        if val is None:
            return None
        canonical = "1" if bool(val) else "0"
        return encrypt_deterministic(canonical) if self.deterministic else encrypt_value(canonical)

    def get_db_prep_save(self, value, connection):
        return self.get_prep_value(value)


EncryptedBooleanField.register_lookup(DeterministicExact)


class EncryptedDateField(models.DateField):
    def get_internal_type(self):
        return "TextField"

    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        return name, "django.db.models.DateField", args, kwargs

    def get_db_converters(self, connection):
        return [self.from_db_value]

    def from_db_value(self, value, expression, connection):
        if value is None:
            return None
        if isinstance(value, datetime.date) and not isinstance(value, datetime.datetime):
            return value
        if isinstance(value, str):
            dec = decrypt_value(value)
            return super().to_python(dec)
        return super().to_python(value)

    def to_python(self, value):
        if value is None:
            return None
        if isinstance(value, datetime.date) and not isinstance(value, datetime.datetime):
            return value
        if isinstance(value, str):
            dec = decrypt_value(value)
            return super().to_python(dec)
        return super().to_python(value)

    def get_prep_value(self, value):
        if value is None:
            return None
        if isinstance(value, str) and value.startswith(("ENC1::", "ENCD::")):
            return value
        val = super().get_prep_value(value)
        if val is None:
            return None
        return encrypt_value(val.isoformat() if hasattr(val, "isoformat") else str(val))

    def get_db_prep_save(self, value, connection):
        return self.get_prep_value(value)


class EncryptedDateTimeField(models.DateTimeField):
    def get_internal_type(self):
        return "TextField"

    def deconstruct(self):
        name, _, args, kwargs = super().deconstruct()
        return name, "django.db.models.DateTimeField", args, kwargs

    def get_db_converters(self, connection):
        return [self.from_db_value]

    def from_db_value(self, value, expression, connection):
        if value is None or isinstance(value, datetime.datetime):
            return value
        if isinstance(value, str):
            dec = decrypt_value(value)
            return super().to_python(dec)
        return super().to_python(value)

    def to_python(self, value):
        if value is None or isinstance(value, datetime.datetime):
            return value
        if isinstance(value, str):
            dec = decrypt_value(value)
            return super().to_python(dec)
        return super().to_python(value)

    def get_prep_value(self, value):
        if value is None:
            return None
        if isinstance(value, str) and value.startswith(("ENC1::", "ENCD::")):
            return value
        val = super().get_prep_value(value)
        if val is None:
            return None
        return encrypt_value(val.isoformat() if hasattr(val, "isoformat") else str(val))

    def get_db_prep_save(self, value, connection):
        return self.get_prep_value(value)


def _extract_attr_values(obj, path_parts):
    """Recursively extracts string values across FK and reverse M2M/FK relations."""
    if obj is None:
        return []
    if not path_parts:
        return [str(obj)]
    part = path_parts[0]
    rest = path_parts[1:]
    val = getattr(obj, part, None)
    if val is None:
        return []
    # Reverse relation / ManyToMany manager
    if hasattr(val, "all"):
        out = []
        for child in val.all():
            out.extend(_extract_attr_values(child, rest))
        return out
    if rest:
        return _extract_attr_values(val, rest)
    return [str(val)]


from rest_framework.filters import BaseFilterBackend


from django.db.models.signals import post_save, post_delete


def _bump_enc_search_ver(sender, **kwargs):
    from django.core.cache import cache
    try:
        cache.incr("enc_search_ver")
    except ValueError:
        cache.set("enc_search_ver", 2, timeout=None)


post_save.connect(_bump_enc_search_ver)
post_delete.connect(_bump_enc_search_ver)


class EncryptedSearchFilter(BaseFilterBackend):
    """Drop-in replacement for DRF SearchFilter that searches across decrypted fields in Python,
    using an in-memory per-version search index for sub-millisecond repeated searches."""

    def filter_queryset(self, request, queryset, view):
        search = (request.query_params.get("search") or "").strip().lower()
        if not search:
            return queryset
        search_fields = getattr(view, "search_fields", None) or []
        if not search_fields:
            return queryset

        terms = [t for t in search.split() if t]
        if not terms:
            return queryset

        from django.core.cache import cache
        ver = cache.get("enc_search_ver") or 1
        model_cls = queryset.model
        cache_key = f"enc_search_idx::{model_cls._meta.label_lower}::v{ver}"
        idx = cache.get(cache_key)

        candidate_pks = list(queryset.values_list("pk", flat=True))
        if not candidate_pks:
            return queryset.none()

        if idx is None:
            idx = {}

        missing_pks = [pk for pk in candidate_pks if pk not in idx]
        if missing_pks:
            # Hydrate only missing rows using view's prefetch/select_related when available
            base_qs = model_cls.objects.filter(pk__in=missing_pks)
            if hasattr(queryset, "_prefetch_related_lookups") and queryset._prefetch_related_lookups:
                base_qs = base_qs.prefetch_related(*queryset._prefetch_related_lookups)
            if getattr(queryset.query, "select_related", False) and isinstance(queryset.query.select_related, dict):
                base_qs = base_qs.select_related(*queryset.query.select_related.keys())
            for obj in base_qs:
                haystack_parts = []
                for field_path in search_fields:
                    clean_path = field_path.lstrip("^=@$")
                    haystack_parts.extend(_extract_attr_values(obj, clean_path.split("__")))
                idx[obj.pk] = " ".join(haystack_parts).lower()
            cache.set(cache_key, idx, timeout=300)

        matched_pks = [
            pk for pk in candidate_pks
            if all(term in idx.get(pk, "") for term in terms)
        ]

        if not matched_pks:
            return queryset.none()
        return queryset.filter(pk__in=matched_pks)
