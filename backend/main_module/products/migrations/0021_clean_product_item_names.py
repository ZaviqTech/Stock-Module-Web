import re
from django.db import migrations


def clean_names(apps, schema_editor):
    Product = apps.get_model('products', 'Product')
    ProductComponent = apps.get_model('products', 'ProductComponent')

    for p in Product.objects.exclude(item__isnull=True).exclude(item=''):
        clean = re.sub(r'\s+', ' ', str(p.item).strip())
        if clean:
            canonical = ' '.join(w.capitalize() for w in clean.split())
            if p.item != canonical:
                p.item = canonical
                p.save(update_fields=['item'])

    for c in ProductComponent.objects.exclude(name__isnull=True).exclude(name=''):
        clean = re.sub(r'\s+', ' ', str(c.name).strip())
        if clean:
            canonical = ' '.join(w.capitalize() for w in clean.split())
            if c.name != canonical:
                c.name = canonical
                c.save(update_fields=['name'])


class Migration(migrations.Migration):

    dependencies = [
        ('products', '0020_alter_productbulkuploaditem_unique_together_and_more'),
    ]

    operations = [
        migrations.RunPython(clean_names, migrations.RunPython.noop),
    ]
