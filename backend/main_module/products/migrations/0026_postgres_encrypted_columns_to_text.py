from django.db import migrations


ENCRYPTED_TEXT_FIELD_NAMES = {
    'EncryptedCharField',
    'EncryptedSlugField',
    'EncryptedTextField',
    'EncryptedDecimalField',
    'EncryptedIntegerField',
    'EncryptedPositiveIntegerField',
    'EncryptedPositiveSmallIntegerField',
    'EncryptedBooleanField',
    'EncryptedDateField',
    'EncryptedDateTimeField',
}


def convert_encrypted_columns_to_text(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return

    from django.apps import apps as live_apps
    products_app = live_apps.get_app_config('products')
    with schema_editor.connection.cursor() as cursor:
        for model in products_app.get_models():
            table = model._meta.db_table
            for field in model._meta.local_fields:
                if type(field).__name__ not in ENCRYPTED_TEXT_FIELD_NAMES:
                    continue
                col = field.column
                # Drop any check constraints referencing this column (e.g. PositiveIntegerField >= 0)
                cursor.execute(
                    """
                    SELECT con.conname
                    FROM pg_constraint con
                    JOIN pg_class rel ON rel.oid = con.conrelid
                    JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(con.conkey)
                    WHERE rel.relname = %s AND att.attname = %s AND con.contype = 'c';
                    """,
                    [table, col],
                )
                for (conname,) in cursor.fetchall():
                    cursor.execute(f'ALTER TABLE "{table}" DROP CONSTRAINT IF EXISTS "{conname}";')

                # Convert column type to TEXT if not already text
                cursor.execute(
                    """
                    SELECT data_type
                    FROM information_schema.columns
                    WHERE table_name = %s AND column_name = %s;
                    """,
                    [table, col],
                )
                row = cursor.fetchone()
                if row and row[0] != 'text':
                    cursor.execute(
                        f'ALTER TABLE "{table}" ALTER COLUMN "{col}" TYPE text USING "{col}"::text;'
                    )


class Migration(migrations.Migration):

    dependencies = [
        ('products', '0025_store_and_saas_staff'),
    ]

    operations = [
        migrations.RunPython(convert_encrypted_columns_to_text, migrations.RunPython.noop),
    ]
