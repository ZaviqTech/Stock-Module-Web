import importlib
import config.encrypted_fields
from django.db import migrations

_m0026 = importlib.import_module('main_module.products.migrations.0026_postgres_encrypted_columns_to_text')


class Migration(migrations.Migration):

    dependencies = [
        ('products', '0028_postgres_sync_encrypted_text'),
    ]

    operations = [
        migrations.AddField(
            model_name='store',
            name='gstin',
            field=config.encrypted_fields.EncryptedCharField(blank=True, default='', max_length=50),
        ),
        migrations.RunPython(_m0026.convert_encrypted_columns_to_text, migrations.RunPython.noop),
    ]
