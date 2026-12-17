from django.db import migrations, models
import django.db.models.deletion
import config.encrypted_fields


class Migration(migrations.Migration):

    dependencies = [
        ('products', '0024_billeditem_billed_pieces_detail_and_more'),
    ]

    operations = [
        migrations.CreateModel(
            name='Store',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', config.encrypted_fields.EncryptedCharField(max_length=150)),
                ('store_key', config.encrypted_fields.EncryptedCharField(db_index=True, deterministic=True, max_length=40, unique=True)),
                ('owner_email', config.encrypted_fields.EncryptedCharField(db_index=True, deterministic=True, max_length=254)),
                ('is_active', models.BooleanField(default=True)),
                ('created_at', config.encrypted_fields.EncryptedDateTimeField(auto_now_add=True)),
                ('updated_at', config.encrypted_fields.EncryptedDateTimeField(auto_now=True)),
            ],
            options={
                'ordering': ['-created_at'],
            },
        ),
        migrations.AddField(
            model_name='staffaccount',
            name='email',
            field=config.encrypted_fields.EncryptedCharField(blank=True, db_index=True, default='', deterministic=True, max_length=254),
        ),
        migrations.AddField(
            model_name='staffaccount',
            name='store',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='staff_accounts', to='products.store'),
        ),
        migrations.AlterField(
            model_name='staffaccount',
            name='username',
            field=config.encrypted_fields.EncryptedCharField(blank=True, db_index=True, default='', deterministic=True, max_length=150),
        ),
    ]
