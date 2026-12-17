import importlib
from django.db import migrations

_m0026 = importlib.import_module('main_module.products.migrations.0026_postgres_encrypted_columns_to_text')


class Migration(migrations.Migration):

    dependencies = [
        ('products', '0027_remove_brand_logo_remove_category_image_and_more'),
    ]

    operations = [
        migrations.RunPython(_m0026.convert_encrypted_columns_to_text, migrations.RunPython.noop),
    ]
