from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('products', '0015_product_checked_at'),
    ]

    operations = [
        migrations.AddField(
            model_name='productstone',
            name='weight_unit',
            field=models.CharField(
                choices=[('cts', 'Carats (cts)'), ('gm', 'Grams (gm)')],
                default='cts',
                help_text='Unit for stone weight: cts or gm',
                max_length=5,
            ),
        ),
    ]
