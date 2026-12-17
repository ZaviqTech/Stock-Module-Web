import copy
import json
from django.apps import apps
from django.core import serializers
from django.core.management.color import no_style
from django.db import connections, models, transaction
from django.utils import timezone


MODEL_TIERS = {
    'products.collection': 0,
    'products.brand': 0,
    'products.category': 0,
    'products.staffaccount': 0,
    'products.dailymetalrate': 0,
    'products.product': 1,
    'products.diamondproduct': 1,
    'products.productcomponent': 2,
    'products.diamondcomponent': 2,
}

LOOKUP_MODELS = {
    'products.collection',
    'products.brand',
    'products.category',
    'products.staffaccount',
    'products.dailymetalrate',
}


def _describe_record(model_label, fields, old_pk):
    """Returns a short human-readable identifier for reporting."""
    for key in ('tag', 'name', 'title', 'bill_number', 'username', 'rate_date', 'slug', 'sku'):
        val = fields.get(key)
        if val not in (None, ''):
            return f"{key}={val}"
    return f"id={old_pk}"


def _reset_sequences(db_alias, app_label):
    """Resets PostgreSQL SERIAL/IDENTITY sequences after explicit-PK or bulk imports."""
    conn = connections[db_alias]
    app_models = [m for m in apps.get_app_config(app_label).get_models() if m._meta.managed]
    sql_list = conn.ops.sequence_reset_sql(no_style(), app_models)
    if sql_list:
        with conn.cursor() as cursor:
            for sql in sql_list:
                cursor.execute(sql)


def _find_existing_lookup(model_cls, db_alias, fields):
    """Finds an existing lookup/reference record by unique natural key."""
    qs = model_cls.objects.using(db_alias)
    for key in ('slug', 'name', 'username'):
        val = (fields.get(key) or '').strip() if isinstance(fields.get(key), str) else fields.get(key)
        if val:
            found = qs.filter(**{f"{key}__iexact": val}).first()
            if found:
                return found
    if fields.get('rate_date'):
        found = qs.filter(rate_date=fields['rate_date']).first()
        if found:
            return found
    if fields.get('bill_number'):
        found = qs.filter(bill_number__iexact=str(fields['bill_number']).strip()).first()
        if found:
            return found
    return None


def _find_entity_conflict(model_cls, db_alias, fields):
    """
    Checks unique business keys (tag, sku, slug, bill_number).
    Returns (existing_obj, conflict_reason) or (None, None).
    """
    qs = model_cls.objects.using(db_alias)

    tag_val = fields.get('tag')
    if tag_val is not None and str(tag_val).strip():
        clean_tag = str(tag_val).strip()
        existing = qs.filter(tag__iexact=clean_tag).first()
        if existing:
            return existing, f"Duplicate Tag Code '{clean_tag}' already exists in database (ID #{existing.pk})"

    for unique_field, label in (('sku', 'SKU'), ('slug', 'Slug'), ('bill_number', 'Bill Number')):
        val = fields.get(unique_field)
        if val is not None and str(val).strip():
            clean_val = str(val).strip()
            existing = qs.filter(**{f"{unique_field}__iexact": clean_val}).first()
            if existing:
                return existing, f"Duplicate {label} '{clean_val}' already exists in database (ID #{existing.pk})"

    return None, None


def _summarize_obj(obj):
    """Compact human-readable summary of an existing DB model instance."""
    parts = []
    for attr, label in (
        ('title', 'Title'),
        ('name', 'Name'),
        ('item', 'Item'),
        ('purity', 'Purity'),
        ('gross_weight', 'G.Wt'),
        ('weight', 'N.Wt'),
        ('net_weight', 'N.Wt'),
        ('quantity', 'Qty'),
        ('total_amount', 'Total'),
    ):
        if hasattr(obj, attr):
            val = getattr(obj, attr)
            if val not in (None, ''):
                parts.append(f"{label}: {val}")
    return " | ".join(parts[:5]) if parts else f"ID #{obj.pk}"


def _summarize_fields(fields):
    """Compact human-readable summary of backup JSON fields."""
    parts = []
    for attr, label in (
        ('title', 'Title'),
        ('name', 'Name'),
        ('item', 'Item'),
        ('purity', 'Purity'),
        ('gross_weight', 'G.Wt'),
        ('weight', 'N.Wt'),
        ('net_weight', 'N.Wt'),
        ('quantity', 'Qty'),
        ('total_amount', 'Total'),
    ):
        val = fields.get(attr)
        if val not in (None, ''):
            parts.append(f"{label}: {val}")
    return " | ".join(parts[:5]) if parts else "Backup record"


def _compute_field_diffs(existing_obj, backup_fields, model_cls):
    """Computes human-readable field differences between Main DB and Backup."""
    skip_fields = {'id', 'created_at', 'updated_at', 'checked_at'}
    diffs = []
    for f in model_cls._meta.fields:
        if f.name in skip_fields or f.is_relation:
            continue
        if f.name not in backup_fields:
            continue
        main_val = getattr(existing_obj, f.attname, None)
        bkp_val = backup_fields.get(f.name)
        m_str = "" if main_val is None else str(main_val).strip()
        b_str = "" if bkp_val is None else str(bkp_val).strip()
        # Compare numeric decimals cleanly (e.g. 5.000 vs 5.0)
        if isinstance(f, (models.DecimalField, models.FloatField)):
            try:
                if float(m_str or 0) == float(b_str or 0):
                    continue
            except (ValueError, TypeError):
                pass
        if m_str != b_str:
            diffs.append(f"{f.name}: {m_str or '(empty)'} -> {b_str or '(empty)'}")
    return diffs


def _remap_and_filter_record(model_cls, raw_item, pk_map, rejected_pks):
    """
    Filters unknown fields (for cross-version compatibility) and remaps FK/M2M PKs.
    Returns (cleaned_item, skip_reason).
    """
    item = copy.deepcopy(raw_item)
    fields = item.get('fields') or {}

    valid_field_names = {f.name for f in model_cls._meta.fields}
    valid_m2m_names = {f.name for f in model_cls._meta.many_to_many}
    allowed = valid_field_names | valid_m2m_names

    cleaned_fields = {}
    for k, v in fields.items():
        if k in allowed:
            cleaned_fields[k] = v

    # Remap ForeignKey / OneToOne fields
    for f in model_cls._meta.fields:
        if f.is_relation and f.name in cleaned_fields and cleaned_fields[f.name] is not None:
            rel_label = f.related_model._meta.label_lower
            old_fk = cleaned_fields[f.name]
            if isinstance(old_fk, (int, str)):
                if (rel_label, old_fk) in rejected_pks:
                    return None, f"Parent {f.related_model.__name__} (#{old_fk}) was skipped due to a conflict"
                if (rel_label, old_fk) in pk_map:
                    cleaned_fields[f.name] = pk_map[(rel_label, old_fk)]

    # Remap ManyToMany fields
    for m2m in model_cls._meta.many_to_many:
        if m2m.name in cleaned_fields and isinstance(cleaned_fields[m2m.name], list):
            rel_label = m2m.related_model._meta.label_lower
            new_list = []
            for old_val in cleaned_fields[m2m.name]:
                if (rel_label, old_val) in rejected_pks:
                    continue
                new_list.append(pk_map.get((rel_label, old_val), old_val))
            cleaned_fields[m2m.name] = new_list

    item['fields'] = cleaned_fields
    return item, None


def preview_json_merge(json_path, db_alias, app_label):
    """
    Dry-run scan of a backup JSON against PostgreSQL (writes nothing).
    Returns summary counts and detailed conflict list for interactive user resolution.
    """
    with open(json_path, 'r', encoding='utf-8') as f:
        raw_records = json.load(f)

    if not isinstance(raw_records, list):
        raise ValueError(f"Invalid backup JSON format in {json_path}")

    sorted_records = sorted(
        enumerate(raw_records),
        key=lambda pair: (MODEL_TIERS.get((pair[1].get('model') or '').lower(), 3), pair[0])
    )

    preview = {
        'total_checked': len(sorted_records),
        'ready_new': 0,
        'linked_existing': 0,
        'conflicts': [],
    }
    conflict_pks = set()

    for _, raw_item in sorted_records:
        model_label = (raw_item.get('model') or '').lower()
        old_pk = raw_item.get('pk')
        raw_fields = raw_item.get('fields') or {}

        try:
            model_cls = apps.get_model(model_label)
        except LookupError:
            continue

        if not model_cls._meta.managed:
            continue

        # Check if this is a child of an already-conflicting parent
        is_child_of_conflict = False
        for f in model_cls._meta.fields:
            if f.is_relation and f.name in raw_fields and raw_fields[f.name] is not None:
                rel_label = f.related_model._meta.label_lower
                if (rel_label, raw_fields[f.name]) in conflict_pks:
                    is_child_of_conflict = True
                    break
        if is_child_of_conflict:
            conflict_pks.add((model_label, old_pk))
            continue

        if model_label in LOOKUP_MODELS:
            existing = _find_existing_lookup(model_cls, db_alias, raw_fields)
            if existing is not None:
                preview['linked_existing'] += 1
                continue

        existing, reason = _find_entity_conflict(model_cls, db_alias, raw_fields)
        if existing is not None:
            conflict_pks.add((model_label, old_pk))
            tag_or_id = raw_fields.get('tag') or raw_fields.get('bill_number') or raw_fields.get('sku') or f"#{old_pk}"
            diffs = _compute_field_diffs(existing, raw_fields, model_cls)
            preview['conflicts'].append({
                'conflict_key': f"{db_alias}:{model_label}:{old_pk}",
                'db': db_alias,
                'model': model_cls.__name__,
                'model_label': model_label,
                'old_pk': old_pk,
                'existing_pk': existing.pk,
                'tag_code': str(tag_or_id),
                'main_summary': _summarize_obj(existing),
                'backup_summary': _summarize_fields(raw_fields),
                'changes': "; ".join(diffs) if diffs else "Identical core fields (already in sync)",
                'is_identical': len(diffs) == 0,
                'reason': reason,
            })
        else:
            preview['ready_new'] += 1

    return preview


def _clear_existing_children_for_overwrite(existing_obj, model_label, db_alias):
    """Deletes existing child rows before replacing an entity with the backup's version."""
    if model_label == 'products.product':
        existing_obj.components.using(db_alias).all().delete()
        existing_obj.stones.using(db_alias).all().delete()
    elif model_label == 'products.diamondproduct':
        existing_obj.components.using(db_alias).all().delete()


def merge_json_backup(json_path, db_alias, app_label, resolutions=None):
    """
    Safely merges a Django dumpdata JSON file into PostgreSQL.
    - resolutions: optional dict { conflict_key: 'main' | 'backup' }.
      * 'main' (default): keeps existing DB record untouched and skips backup record + children.
      * 'backup': overwrites that specific existing DB record (and its children) with backup data.
    """
    resolutions = resolutions or {}

    with open(json_path, 'r', encoding='utf-8') as f:
        raw_records = json.load(f)

    if not isinstance(raw_records, list):
        raise ValueError(f"Invalid backup JSON format in {json_path}")

    sorted_records = sorted(
        enumerate(raw_records),
        key=lambda pair: (MODEL_TIERS.get((pair[1].get('model') or '').lower(), 3), pair[0])
    )

    pk_map = {}
    rejected_pks = set()

    stats = {
        'total_checked': len(sorted_records),
        'written': 0,
        'overwritten_from_backup': 0,
        'kept_main': 0,
        'linked_existing': 0,
        'failed': 0,
        'failures': [],
    }

    for _, raw_item in sorted_records:
        model_label = (raw_item.get('model') or '').lower()
        old_pk = raw_item.get('pk')
        raw_fields = raw_item.get('fields') or {}
        ident = _describe_record(model_label, raw_fields, old_pk)

        try:
            model_cls = apps.get_model(model_label)
        except LookupError:
            stats['failed'] += 1
            stats['failures'].append({
                'db': db_alias,
                'model': model_label,
                'identifier': ident,
                'reason': f"Unknown model '{model_label}' (incompatible version)",
            })
            continue

        if not model_cls._meta.managed:
            continue

        cleaned_item, skip_reason = _remap_and_filter_record(model_cls, raw_item, pk_map, rejected_pks)
        if skip_reason:
            rejected_pks.add((model_label, old_pk))
            if "was skipped due to a conflict" in skip_reason and resolutions:
                stats['kept_main'] += 1
            else:
                stats['failed'] += 1
                stats['failures'].append({
                    'db': db_alias,
                    'model': model_cls.__name__,
                    'identifier': ident,
                    'reason': skip_reason,
                })
            continue

        cleaned_fields = cleaned_item['fields']

        # 1. Lookup tables: reuse matching existing record if present
        if model_label in LOOKUP_MODELS:
            existing = _find_existing_lookup(model_cls, db_alias, cleaned_fields)
            if existing is not None:
                pk_map[(model_label, old_pk)] = existing.pk
                stats['linked_existing'] += 1
                continue

        # 2. Check business-key conflicts (Tag Code, SKU, Slug, Bill Number)
        existing_conflict, conflict_reason = _find_entity_conflict(model_cls, db_alias, cleaned_fields)
        if existing_conflict is not None:
            c_key = f"{db_alias}:{model_label}:{old_pk}"
            choice = resolutions.get(c_key, 'main')
            if choice == 'backup':
                try:
                    with transaction.atomic(using=db_alias):
                        _clear_existing_children_for_overwrite(existing_conflict, model_label, db_alias)
                        cleaned_item['pk'] = existing_conflict.pk
                        deserialized_list = list(
                            serializers.deserialize('json', json.dumps([cleaned_item]), ignorenonexistent=True)
                        )
                        if not deserialized_list:
                            raise ValueError("Empty deserialization result")
                        d_obj = deserialized_list[0]
                        for f in model_cls._meta.fields:
                            if isinstance(f, (models.DateTimeField, models.DateField)) and (getattr(f, 'auto_now', False) or getattr(f, 'auto_now_add', False)):
                                if getattr(d_obj.object, f.attname, None) is None:
                                    setattr(d_obj.object, f.attname, timezone.now() if isinstance(f, models.DateTimeField) else timezone.localdate())
                        d_obj.save(using=db_alias)
                        pk_map[(model_label, old_pk)] = existing_conflict.pk
                        stats['overwritten_from_backup'] += 1
                except Exception as exc:
                    rejected_pks.add((model_label, old_pk))
                    stats['failed'] += 1
                    stats['failures'].append({
                        'db': db_alias,
                        'model': model_cls.__name__,
                        'identifier': ident,
                        'reason': f"Failed overwriting with backup: {str(exc).strip()}",
                    })
                continue
            else:
                rejected_pks.add((model_label, old_pk))
                if resolutions:
                    stats['kept_main'] += 1
                else:
                    stats['failed'] += 1
                    stats['failures'].append({
                        'db': db_alias,
                        'model': model_cls.__name__,
                        'identifier': ident,
                        'reason': conflict_reason,
                    })
                continue

        # 3. Allocate new PK if old_pk already exists in target PostgreSQL DB
        if old_pk is not None and model_cls.objects.using(db_alias).filter(pk=old_pk).exists():
            cleaned_item['pk'] = None

        # 4. Save inside per-record savepoint so one failure never aborts others
        try:
            with transaction.atomic(using=db_alias):
                deserialized_list = list(
                    serializers.deserialize('json', json.dumps([cleaned_item]), ignorenonexistent=True)
                )
                if not deserialized_list:
                    raise ValueError("Empty deserialization result")
                d_obj = deserialized_list[0]
                if cleaned_item.get('pk') is None:
                    d_obj.object.pk = None
                for f in model_cls._meta.fields:
                    if isinstance(f, (models.DateTimeField, models.DateField)) and (getattr(f, 'auto_now', False) or getattr(f, 'auto_now_add', False)):
                        if getattr(d_obj.object, f.attname, None) is None:
                            setattr(d_obj.object, f.attname, timezone.now() if isinstance(f, models.DateTimeField) else timezone.localdate())
                d_obj.save(using=db_alias)
                pk_map[(model_label, old_pk)] = d_obj.object.pk
                stats['written'] += 1
        except Exception as exc:
            rejected_pks.add((model_label, old_pk))
            stats['failed'] += 1
            stats['failures'].append({
                'db': db_alias,
                'model': model_cls.__name__,
                'identifier': ident,
                'reason': str(exc).strip(),
            })

    _reset_sequences(db_alias, app_label)
    return stats


def backup_sqlite_file(src_path, dst_path):
    """Safely hot-copies a live SQLite database (including WAL frames) to dst_path."""
    import os
    import sqlite3
    if not src_path or not os.path.isfile(src_path):
        return False
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    src_conn = sqlite3.connect(src_path, timeout=30)
    try:
        dst_conn = sqlite3.connect(dst_path)
        try:
            src_conn.backup(dst_conn)
        finally:
            dst_conn.close()
    finally:
        src_conn.close()
    return True


def replace_json_backup(json_path, db_alias, app_label):
    """
    Replaces all managed app data in the target database (SQLite or PostgreSQL)
    with the backup JSON, then resets ID sequences.
    """
    with open(json_path, 'r', encoding='utf-8') as f:
        raw_records = json.load(f)

    if not isinstance(raw_records, list):
        raise ValueError(f"Invalid backup JSON format in {json_path}")

    sorted_records = sorted(
        enumerate(raw_records),
        key=lambda pair: (MODEL_TIERS.get((pair[1].get('model') or '').lower(), 3), pair[0])
    )

    app_models = [m for m in apps.get_app_config(app_label).get_models() if m._meta.managed]
    conn = connections[db_alias]

    written = 0
    with transaction.atomic(using=db_alias):
        if conn.vendor == 'postgresql':
            table_names = [f'"{m._meta.db_table}"' for m in app_models]
            if table_names:
                with conn.cursor() as cursor:
                    cursor.execute(f"TRUNCATE TABLE {', '.join(table_names)} RESTART IDENTITY CASCADE;")
        else:
            # SQLite: delete M2M tables first, then model tables in reverse dependency order
            reverse_models = sorted(
                app_models,
                key=lambda m: MODEL_TIERS.get(m._meta.label_lower, 3),
                reverse=True,
            )
            with conn.cursor() as cursor:
                for m in reverse_models:
                    for m2m in m._meta.many_to_many:
                        cursor.execute(f'DELETE FROM "{m2m.m2m_db_table()}";')
                for m in reverse_models:
                    cursor.execute(f'DELETE FROM "{m._meta.db_table}";')
                    try:
                        cursor.execute('DELETE FROM sqlite_sequence WHERE name = %s;', [m._meta.db_table])
                    except Exception:
                        pass

        for _, raw_item in sorted_records:
            model_label = (raw_item.get('model') or '').lower()
            try:
                model_cls = apps.get_model(model_label)
            except LookupError:
                continue
            if not model_cls._meta.managed:
                continue

            deserialized_list = list(
                serializers.deserialize('json', json.dumps([raw_item]), ignorenonexistent=True)
            )
            if deserialized_list:
                d_obj = deserialized_list[0]
                for f in model_cls._meta.fields:
                    if isinstance(f, (models.DateTimeField, models.DateField)) and (getattr(f, 'auto_now', False) or getattr(f, 'auto_now_add', False)):
                        if getattr(d_obj.object, f.attname, None) is None:
                            setattr(d_obj.object, f.attname, timezone.now() if isinstance(f, models.DateTimeField) else timezone.localdate())
                d_obj.save(using=db_alias)
                written += 1

    _reset_sequences(db_alias, app_label)
    return written
