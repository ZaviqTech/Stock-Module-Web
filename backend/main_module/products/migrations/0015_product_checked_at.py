from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('products', '0014_product_is_checked'),
    ]

    operations = [
        migrations.AddField(
            model_name='product',
            name='checked_at',
            field=models.DateTimeField(blank=True, help_text='When the product was last checked/verified', null=True),
        ),
    ]
