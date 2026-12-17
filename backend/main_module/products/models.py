import uuid
from django.db import models
from django.conf import settings
from config.encrypted_fields import (
    EncryptedCharField, EncryptedSlugField, EncryptedTextField, EncryptedJSONField,
    EncryptedDecimalField, EncryptedIntegerField, EncryptedPositiveIntegerField,
    EncryptedPositiveSmallIntegerField, EncryptedBooleanField, EncryptedDateField, EncryptedDateTimeField,
)

class Collection(models.Model):
    name = EncryptedCharField(max_length=100, unique=True, deterministic=True)
    slug = EncryptedSlugField(max_length=100, unique=True, deterministic=True)
    description = EncryptedTextField(blank=True, null=True)
    created_at = EncryptedDateTimeField(auto_now_add=True)
    
    def __str__(self):
        return self.name

class Brand(models.Model):
    name = EncryptedCharField(max_length=100, unique=True, deterministic=True)
    slug = EncryptedSlugField(max_length=100, unique=True, deterministic=True)
    description = EncryptedTextField(blank=True, null=True)
    created_at = EncryptedDateTimeField(auto_now_add=True)
    
    def __str__(self):
        return self.name

class Category(models.Model):
    collection = models.ForeignKey(Collection, on_delete=models.SET_NULL, null=True, blank=True, related_name='categories')
    name = EncryptedCharField(max_length=100, unique=True, deterministic=True)
    slug = EncryptedSlugField(max_length=100, unique=True, deterministic=True)
    description = EncryptedTextField(blank=True, null=True)
    image_url = EncryptedCharField(max_length=500, blank=True, null=True, help_text="Public URL from Supabase products bucket")
    created_at = EncryptedDateTimeField(auto_now_add=True)
    
    class Meta:
        verbose_name_plural = 'Categories'
        
    def __str__(self):
        return self.name

class Product(models.Model):
    AVAILABILITY_CHOICES = (
        ('in_stock', 'In Stock'),
        ('ready_to_order', 'Ready to Order'),
        ('out_of_stock', 'Not in Stock'),
    )
    
    METAL_TYPE_CHOICES = (
        ('gold', 'Gold'),
        ('silver', 'Silver'),
        ('platinum', 'Platinum'),
    )
    
    category = models.ForeignKey(Category, on_delete=models.SET_NULL, null=True, blank=True, related_name='products')
    collections = models.ManyToManyField(Collection, related_name='direct_products', blank=True, help_text="Select multiple collections this product belongs to")
    brands = models.ManyToManyField(Brand, related_name='products', blank=True, help_text="Select one or multiple brands this product belongs to (e.g., IPMEX, Kundan)")
    title = EncryptedCharField(max_length=200, blank=True, default='')
    sku = EncryptedCharField(max_length=100, unique=True, null=True, blank=True, default=None, deterministic=True)
    tag = EncryptedCharField(max_length=100, unique=True, db_index=True, null=True, blank=True, deterministic=True, help_text="Unique product tag number / code")
    item = EncryptedCharField(max_length=150, blank=True, null=True, help_text="Item type / piece name e.g. Ring, Necklace, Bangle")
    vendor_code = EncryptedCharField(max_length=100, blank=True, null=True, help_text="Vendor / Supplier code")
    quantity = EncryptedPositiveIntegerField(default=1, blank=True, null=True, help_text="Stock quantity")
    slug = EncryptedSlugField(max_length=200, unique=True, null=True, blank=True, default=None, deterministic=True)
    metal_type = EncryptedCharField(deterministic=True, max_length=15, choices=METAL_TYPE_CHOICES, default='gold')
    short_description = EncryptedTextField(blank=True, null=True)
    description = EncryptedTextField(blank=True, default='')
    is_on_website = EncryptedBooleanField(default=False, db_index=True, help_text="Whether product is pushed to website")
    is_on_database = EncryptedBooleanField(default=True, db_index=True, help_text="Whether product is in stock database")
    addon_price = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00)
    availability_status = EncryptedCharField(deterministic=True, max_length=20, choices=AVAILABILITY_CHOICES, default='in_stock')
    availability_in_stock = EncryptedPositiveIntegerField(default=0, help_text="Number of items in stock (only used if status is in_stock)")
    gross_weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000, help_text="Gross weight in grams")
    weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000, help_text="Total / Net Weight in grams")
    purity = EncryptedCharField(max_length=50, blank=True, null=True, help_text="e.g., 24K, 999.9 Purity")
    IMAGE_STATUS_CHOICES = (
        ('not_taken', 'Not Taken'),
        ('taken_not_uploaded', 'Taken, Not Uploaded'),
        ('uploaded', 'Uploaded'),
    )
    image_status = EncryptedCharField(deterministic=True, max_length=30, choices=IMAGE_STATUS_CHOICES, default='not_taken', db_index=True, help_text="Image status: not_taken, taken_not_uploaded, uploaded")
    images = EncryptedJSONField(default=list, blank=True, help_text="Array of image URLs from Supabase")
    primary_image_url = EncryptedCharField(max_length=1000, blank=True, null=True, help_text="URL or path of the primary image")
    image_metadata = EncryptedJSONField(default=dict, blank=True, help_text="Metadata like zoom level for each image URL")
    additional_info = EncryptedJSONField(default=list, blank=True, help_text='Array of {"header": "...", "description": "..."}')
    is_active = EncryptedBooleanField(default=True, db_index=True)
    is_checked = EncryptedBooleanField(default=False, db_index=True, help_text="Whether the product is physically checked / verified in stock")
    checked_at = EncryptedDateTimeField(null=True, blank=True, help_text="When the product was last checked/verified")
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=['title'], name='product_title_idx'),
        ]
    
    def __str__(self):
        return self.title

    def sync_aggregate_fields(self):
        comps = self.components.all()
        if comps.exists():
            from decimal import Decimal
            unbilled_comps = comps.filter(is_billed=False)
            total_weight = sum((c.weight or Decimal('0')) for c in unbilled_comps)
            total_gross = sum((getattr(c, 'gross_weight', None) or c.weight or Decimal('0')) for c in unbilled_comps)
            total_addon = sum((c.addon_price or Decimal('0')) for c in unbilled_comps)
            self.weight = total_weight
            self.gross_weight = total_gross
            self.addon_price = total_addon
            first_comp = comps.first()
            if first_comp and first_comp.metal_type:
                self.metal_type = first_comp.metal_type
            if first_comp and first_comp.purity:
                self.purity = first_comp.purity
            Product.objects.filter(pk=self.pk).update(
                weight=self.weight,
                gross_weight=self.gross_weight,
                addon_price=self.addon_price,
                metal_type=self.metal_type,
                purity=self.purity
            )

    def save(self, *args, **kwargs):
        if self.item:
            import re
            clean_item = re.sub(r'\s+', ' ', str(self.item).strip())
            if clean_item:
                self.item = ' '.join(w.capitalize() for w in clean_item.split())
        super().save(*args, **kwargs)
        from .utils import increment_product_cache_version
        increment_product_cache_version()

    def delete(self, *args, **kwargs):
        from .utils import delete_local_image_file, increment_product_cache_version
        images = self.images if isinstance(self.images, list) else []
        if self.primary_image_url and self.primary_image_url not in images:
            images.append(self.primary_image_url)
        for url in images:
            delete_local_image_file(url)
        super().delete(*args, **kwargs)
        increment_product_cache_version()

class ProductComponent(models.Model):
    COMPONENT_TYPE_CHOICES = (
        ('necklace', 'Necklace'),
        ('bangle', 'Bangle'),
        ('bracelet', 'Bracelet'),
        ('earring', 'Earring'),
        ('ring', 'Ring'),
        ('locket', 'Locket'),
        ('pendant', 'Pendant'),
        ('chain', 'Chain'),
        ('maang_tikka', 'Maang Tikka'),
        ('other', 'Other'),
    )

    METAL_TYPE_CHOICES = (
        ('gold', 'Gold'),
        ('silver', 'Silver'),
        ('platinum', 'Platinum'),
    )

    MAKING_CHARGE_TYPE_CHOICES = (
        ('flat', 'Flat (INR)'),
        ('percent', 'Percentage (%)'),
        ('both', 'Both (Flat & %)'),
    )

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='components')
    tag = EncryptedCharField(max_length=100, blank=True, null=True, deterministic=True, help_text="Individual piece tag code, if tagged separately")
    name = EncryptedCharField(max_length=150, help_text="e.g., Necklace, Choker, Earrings, Bangle")
    component_type = EncryptedCharField(deterministic=True, max_length=50, choices=COMPONENT_TYPE_CHOICES, default='other', blank=True)
    metal_type = EncryptedCharField(deterministic=True, max_length=15, choices=METAL_TYPE_CHOICES, default='gold')
    purity = EncryptedCharField(max_length=50, blank=True, null=True, help_text="e.g., 24K, 22K, 18K, 14K, 999.9, 925")
    huid = EncryptedCharField(max_length=50, blank=True, null=True, help_text="Hallmark Unique ID e.g. KURP8E")
    gross_weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000, help_text="Gross weight in grams")
    weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000, help_text="Net Weight in grams")
    height = EncryptedDecimalField(max_digits=10, decimal_places=2, blank=True, null=True, help_text="Height / Length")
    height_unit = EncryptedCharField(max_length=10, default='mm', blank=True, null=True, help_text="Unit for height (mm, cm, in)")
    width = EncryptedDecimalField(max_digits=10, decimal_places=2, blank=True, null=True, help_text="Width / Breadth")
    width_unit = EncryptedCharField(max_length=10, default='mm', blank=True, null=True, help_text="Unit for width (mm, cm, in)")
    thickness = EncryptedDecimalField(max_digits=10, decimal_places=2, blank=True, null=True, help_text="Thickness")
    thickness_unit = EncryptedCharField(max_length=10, default='mm', blank=True, null=True, help_text="Unit for thickness (mm, cm, in)")
    making_charge_type = EncryptedCharField(deterministic=True, max_length=10, choices=MAKING_CHARGE_TYPE_CHOICES, default='flat')
    making_charge_percent = EncryptedDecimalField(max_digits=5, decimal_places=2, default=0.00, blank=True, null=True, help_text="Making charge % e.g. 16.00")
    addon_price = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="Making / Addon price in INR")
    sizes = EncryptedJSONField(default=list, blank=True, help_text="List of available sizes, e.g., ['2.4', '2.6', '2.8']")
    order = EncryptedPositiveSmallIntegerField(default=0)
    is_billed = EncryptedBooleanField(default=False, db_index=True, help_text="Whether this individual piece has been billed")
    bill_number = EncryptedCharField(max_length=100, blank=True, null=True, help_text="Invoice / bill number if billed")
    billed_at = EncryptedDateTimeField(null=True, blank=True, help_text="When this piece was billed")
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return f"{self.name} ({self.product.title})"

    def save(self, *args, **kwargs):
        if self.name:
            import re
            clean_name = re.sub(r'\s+', ' ', str(self.name).strip())
            if clean_name:
                self.name = ' '.join(w.capitalize() for w in clean_name.split())
        super().save(*args, **kwargs)
        from .utils import increment_product_cache_version
        increment_product_cache_version()

    def delete(self, *args, **kwargs):
        super().delete(*args, **kwargs)
        from .utils import increment_product_cache_version
        increment_product_cache_version()

class ProductStone(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='stones')
    component = models.ForeignKey(ProductComponent, on_delete=models.CASCADE, related_name='stones', null=True, blank=True)
    stone_name = EncryptedCharField(max_length=100, help_text="Name of gemstone e.g., Diamond, Emerald, Sapphire, Ruby")
    purity = EncryptedCharField(max_length=50, blank=True, null=True, help_text="Clarity / Purity e.g. VVS1, VS, SI, AAA")
    quantity = EncryptedPositiveIntegerField(default=1, help_text="Number of stones")
    WEIGHT_UNIT_CHOICES = (
        ('cts', 'Carats (cts)'),
        ('gm', 'Grams (gm)'),
    )
    weight = EncryptedDecimalField(max_digits=10, decimal_places=3, help_text="Weight in carats or grams")
    weight_unit = EncryptedCharField(max_length=5, choices=WEIGHT_UNIT_CHOICES, default='cts', help_text="Unit for stone weight: cts or gm")
    rate_per_carat = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, blank=True, null=True, help_text="Rate per carat in INR")
    flat_rate = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, blank=True, null=True, help_text="Flat rate in INR")
    price = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="Stone price / addon price")
    created_at = EncryptedDateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = 'Product Stone'
        verbose_name_plural = 'Product Stones'
        ordering = ['id']

    def __str__(self):
        return f"{self.stone_name} ({self.weight} cts) - ${self.price}"

class SystemSettings(models.Model):
    sales_active = EncryptedBooleanField(default=True)
    gold_custom_duty_pct = EncryptedDecimalField(max_digits=5, decimal_places=2, default=15.00)
    silver_custom_duty_pct = EncryptedDecimalField(max_digits=5, decimal_places=2, default=15.00)
    gold_buffer_pct = EncryptedDecimalField(max_digits=5, decimal_places=2, default=0.00)
    silver_buffer_pct = EncryptedDecimalField(max_digits=5, decimal_places=2, default=0.00)
    gst_pct = EncryptedDecimalField(max_digits=5, decimal_places=2, default=3.00)
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "System Settings"
        db_table = "config"
        managed = False

    @classmethod
    def get_settings(cls):
        from django.core.cache import cache
        cached = cache.get('system_settings')
        if cached is None:
            try:
                cached, _ = cls.objects.get_or_create(id=1)
            except Exception:
                cached = cls(id=1, sales_active=True, gst_pct=3.00, gold_custom_duty_pct=15.00, silver_custom_duty_pct=15.00)
            cache.set('system_settings', cached, timeout=300)
        return cached

    def save(self, *args, **kwargs):
        try:
            super().save(*args, **kwargs)
        except Exception:
            pass
        from django.core.cache import cache
        cache.delete('system_settings')


class PriceConfig(models.Model):
    gold_22k_pct = EncryptedDecimalField(max_digits=5, decimal_places=2, default=91.67, help_text="22K Gold purity percentage (e.g. 91.67)")
    gold_18k_pct = EncryptedDecimalField(max_digits=5, decimal_places=2, default=75.00, help_text="18K Gold purity percentage (e.g. 75.00)")
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Price Config"
        verbose_name_plural = "Price Configs"
        db_table = "price_config"
        managed = False

    @classmethod
    def get_config(cls):
        from django.core.cache import cache
        cached = cache.get('price_config')
        if cached is None:
            try:
                cached, _ = cls.objects.get_or_create(id=1)
            except Exception:
                cached = cls(id=1, gold_22k_pct=91.67, gold_18k_pct=75.00)
            cache.set('price_config', cached, timeout=300)
        return cached

    def save(self, *args, **kwargs):
        try:
            super().save(*args, **kwargs)
        except Exception:
            pass
        from django.core.cache import cache
        cache.delete('price_config')


class Store(models.Model):
    name = EncryptedCharField(max_length=150)
    store_key = EncryptedCharField(max_length=40, unique=True, db_index=True, deterministic=True)
    owner_email = EncryptedCharField(max_length=254, db_index=True, deterministic=True)
    gstin = EncryptedCharField(max_length=50, blank=True, default='')
    estimate_shop_name = EncryptedCharField(max_length=150, blank=True, default='')
    estimate_address = EncryptedTextField(blank=True, default='')
    is_active = models.BooleanField(default=True)
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.name} ({self.store_key})"


class StaffAccount(models.Model):
    ROLE_CHOICES = (
        ('owner', 'Owner'),
        ('staff', 'Staff'),
    )
    PERMISSION_CHOICES = (
        ('all', 'Full Access (Owner)'),
        ('view_only', 'View Only Products'),
        ('view_edit', 'View + Edit Products (Includes Categories & Collections)'),
    )

    store = models.ForeignKey(Store, on_delete=models.CASCADE, related_name='staff_accounts', null=True, blank=True)
    name = EncryptedCharField(max_length=150)
    email = EncryptedCharField(max_length=254, db_index=True, deterministic=True, blank=True, default='')
    username = EncryptedCharField(max_length=150, db_index=True, deterministic=True, blank=True, default='')
    password_hash = EncryptedCharField(max_length=255)
    role = EncryptedCharField(deterministic=True, max_length=20, choices=ROLE_CHOICES, default='staff')
    permission = EncryptedCharField(deterministic=True, max_length=30, choices=PERMISSION_CHOICES, default='view_only')
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    class Meta:
        ordering = ['-role', 'name']

    def set_password(self, raw_password):
        from django.contrib.auth.hashers import make_password
        self.password_hash = make_password(raw_password)

    def check_password(self, raw_password):
        from django.contrib.auth.hashers import check_password
        return check_password(raw_password, self.password_hash)

    def __str__(self):
        ident = self.email or self.username
        return f"{self.name} ({ident}) - {self.role} [{self.permission}]"


def ensure_default_owner():
    """Legacy no-op for SaaS mode; owners register via StoreRegisterView."""
    return None


class ProductVisualEmbedding(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='visual_embeddings')
    image_url = EncryptedCharField(max_length=500)
    embedding = EncryptedJSONField(help_text="Vector embedding list of floats")
    created_at = EncryptedDateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Embedding for Product #{self.product_id} ({self.image_url[:30]})"


class BilledItem(models.Model):
    product = models.ForeignKey(Product, on_delete=models.SET_NULL, null=True, blank=True, related_name='billed_records')
    diamond_product = models.ForeignKey('DiamondProduct', on_delete=models.SET_NULL, null=True, blank=True, related_name='billed_items')
    tag = EncryptedCharField(max_length=100, db_index=True, deterministic=True)
    bill_number = EncryptedCharField(max_length=100, deterministic=True)
    phone_number = EncryptedCharField(max_length=30)
    quantity = EncryptedPositiveIntegerField(default=1)
    product_title = EncryptedCharField(max_length=200)
    product_sku = EncryptedCharField(max_length=100)
    product_weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000)
    primary_image_url = EncryptedCharField(max_length=1000, blank=True, null=True)
    deducted_stock = EncryptedBooleanField(default=False)
    billed_pieces_detail = EncryptedJSONField(default=list, blank=True, help_text="Details of individual pieces billed: id, name, huid, gwt, nwt")
    ai_design_profile = EncryptedJSONField(null=True, blank=True, help_text="AI-dissected jewellery design JSON from rulebook")
    ai_analysis_status = EncryptedCharField(max_length=30, default='pending', blank=True, deterministic=True)
    ai_analysis_error = EncryptedTextField(blank=True, null=True)
    ai_analyzed_at = EncryptedDateTimeField(null=True, blank=True)
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    def __str__(self):
        return f"Bill #{self.bill_number} - Tag {self.tag}"


from django.db.models.signals import post_save
from django.dispatch import receiver


# Visual embedding auto-sync disabled per configuration
# @receiver(post_save, sender=Product)
# def product_auto_sync_visual_embeddings(sender, instance, **kwargs):
#     pass


class DailyMetalRate(models.Model):
    rate_date = EncryptedDateField(db_index=True, unique=True, help_text="Date for the metal rates")
    rate_24k = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="24K gold rate")
    rate_22k = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="22K gold rate")
    rate_18k = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="18K gold rate")
    rate_20k = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, blank=True, null=True, help_text="20K gold rate")
    notes = EncryptedCharField(max_length=255, blank=True, default='')
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    class Meta:
        ordering = ['-rate_date', '-created_at']
        verbose_name = 'Daily Metal Rate'
        verbose_name_plural = 'Daily Metal Rates'

    def __str__(self):
        return f"Rate {self.rate_date} - 24K: {self.rate_24k}, 22K: {self.rate_22k}, 18K: {self.rate_18k}"


# ═══════════════════════════════════════════════════════════════════════════
# DIAMOND INVENTORY MODELS (Completely separate tables - older data untouched)
# ═══════════════════════════════════════════════════════════════════════════

class DiamondProduct(models.Model):
    title = EncryptedCharField(max_length=200, blank=True, default='')
    tag = EncryptedCharField(max_length=100, unique=True, db_index=True, deterministic=True, help_text="Unique diamond tag (starts with D, e.g. D-101)")
    vendor_code = EncryptedCharField(max_length=100, blank=True, null=True, help_text="Vendor / Supplier code")
    quantity = EncryptedPositiveIntegerField(default=1, blank=True, null=True, help_text="Stock quantity")
    collections = models.ManyToManyField(Collection, related_name='diamond_products', blank=True)
    item = EncryptedCharField(max_length=150, blank=True, null=True, help_text="Item type / piece name e.g. Diamond Ring, Pendant")
    metal_type = EncryptedCharField(deterministic=True, max_length=15, default='gold', help_text="Metal type (Gold only for diamond pieces)")
    purity = EncryptedCharField(max_length=50, default='18K', help_text="18K or 14K")
    gross_weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000, help_text="Gross weight in grams (GWT)")
    weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000, help_text="Net metal weight in grams (NWT)")
    addon_price = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="Total calculated making charge in INR")
    certificate = EncryptedCharField(max_length=50, blank=True, null=True, help_text="Certificate: IGI, GIA, etc.")
    size = EncryptedCharField(max_length=50, blank=True, null=True, help_text="Size e.g. 14, 2.4, etc.")
    is_checked = EncryptedBooleanField(default=False, db_index=True, help_text="Checked in stock")
    checked_at = EncryptedDateTimeField(null=True, blank=True, help_text="When physically checked")
    is_on_website = EncryptedBooleanField(default=False, db_index=True, help_text="Pushed to website")
    is_active = EncryptedBooleanField(default=True, db_index=True)
    IMAGE_STATUS_CHOICES = (
        ('not_taken', 'Not Taken'),
        ('taken_not_uploaded', 'Taken, Not Uploaded'),
        ('uploaded', 'Uploaded'),
    )
    image_status = EncryptedCharField(deterministic=True, max_length=30, choices=IMAGE_STATUS_CHOICES, default='not_taken', db_index=True)
    images = EncryptedJSONField(default=list, blank=True)
    primary_image_url = EncryptedCharField(max_length=1000, blank=True, null=True)
    image_metadata = EncryptedJSONField(default=dict, blank=True)
    short_description = EncryptedTextField(blank=True, null=True)
    description = EncryptedTextField(blank=True, default='')
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']
        indexes = [
            models.Index(fields=['tag'], name='diamond_tag_idx'),
            models.Index(fields=['title'], name='diamond_title_idx'),
        ]

    def __str__(self):
        return f"{self.tag} - {self.title or self.item or 'Diamond Product'}"

    def sync_aggregate_fields(self):
        comps = self.components.all()
        if comps.exists():
            from decimal import Decimal
            unbilled_comps = comps.filter(is_billed=False)
            total_weight = sum((c.weight or Decimal('0')) for c in unbilled_comps)
            total_gross = sum((getattr(c, 'gross_weight', None) or c.weight or Decimal('0')) for c in unbilled_comps)
            total_addon = sum((c.addon_price or Decimal('0')) for c in unbilled_comps)
            self.weight = total_weight
            self.gross_weight = total_gross
            self.addon_price = total_addon
            first_comp = comps.first()
            if first_comp and first_comp.purity:
                self.purity = first_comp.purity
            if first_comp and first_comp.certificate:
                self.certificate = first_comp.certificate
            if first_comp and first_comp.size:
                self.size = first_comp.size
            DiamondProduct.objects.filter(pk=self.pk).update(
                weight=self.weight,
                gross_weight=self.gross_weight,
                addon_price=self.addon_price,
                purity=self.purity,
                certificate=self.certificate,
                size=self.size
            )

    def save(self, *args, **kwargs):
        if not self.tag:
            self.tag = DiamondProduct.generate_next_tag()
        elif not self.tag.upper().startswith('D'):
            self.tag = f"D{self.tag}"
        super().save(*args, **kwargs)

    @classmethod
    def generate_next_tag(cls):
        import re
        last_tags = cls.objects.values_list('tag', flat=True)
        max_num = 100
        for t in last_tags:
            if not t or not str(t).upper().startswith('D'):
                continue
            match = re.search(r'\d+', str(t))
            if match:
                try:
                    num = int(match.group())
                    if num > max_num:
                        max_num = num
                except ValueError:
                    pass
        return f"D-{max_num + 1}"


class DiamondComponent(models.Model):
    MAKING_TYPE_CHOICES = (
        ('percent', 'Making %'),
        ('per_gram', 'Making Per Gram (₹/g)'),
        ('flat', 'Making Flat (₹)'),
    )

    product = models.ForeignKey(DiamondProduct, on_delete=models.CASCADE, related_name='components')
    tag = EncryptedCharField(max_length=100, blank=True, null=True, deterministic=True, help_text="Individual piece tag code")
    name = EncryptedCharField(max_length=150, help_text="Piece name e.g. Ring, Pendant, Earring")
    component_type = EncryptedCharField(deterministic=True, max_length=50, default='other', blank=True)
    metal_type = EncryptedCharField(deterministic=True, max_length=15, default='gold', help_text="Gold only")
    purity = EncryptedCharField(max_length=50, default='18K', help_text="18K or 14K")
    gross_weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000, help_text="Gross weight in grams (GWT)")
    weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000, help_text="Net Weight in grams (NWT)")
    
    # Making charges: ONLY 1 of (percent, per_gram, flat) is active!
    making_type = EncryptedCharField(deterministic=True, max_length=20, choices=MAKING_TYPE_CHOICES, default='percent')
    making_percent = EncryptedDecimalField(max_digits=6, decimal_places=2, default=0.00, help_text="Making charge %")
    making_per_gram = EncryptedDecimalField(max_digits=10, decimal_places=2, default=0.00, help_text="Making charge ₹ per gram")
    making_flat = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="Making charge ₹ flat")
    addon_price = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="Total calculated making charge")

    # Multi-HUID support (comma-separated string e.g. "HUID1, HUID2")
    huid = EncryptedCharField(max_length=255, blank=True, null=True, help_text="Comma-separated HUIDs")

    # Measurements & Diamond specific specs
    certificate = EncryptedCharField(max_length=50, blank=True, null=True, help_text="Certificate: IGI / GIA")
    size = EncryptedCharField(max_length=50, blank=True, null=True, help_text="Size e.g. 14, 2.4")
    height = EncryptedDecimalField(max_digits=10, decimal_places=2, blank=True, null=True)
    height_unit = EncryptedCharField(max_length=10, default='mm', blank=True, null=True)
    width = EncryptedDecimalField(max_digits=10, decimal_places=2, blank=True, null=True)
    width_unit = EncryptedCharField(max_length=10, default='mm', blank=True, null=True)
    thickness = EncryptedDecimalField(max_digits=10, decimal_places=2, blank=True, null=True)
    thickness_unit = EncryptedCharField(max_length=10, default='mm', blank=True, null=True)

    order = EncryptedPositiveSmallIntegerField(default=0)
    is_billed = EncryptedBooleanField(default=False, db_index=True, help_text="Whether this individual piece has been billed")
    bill_number = EncryptedCharField(max_length=100, blank=True, null=True, help_text="Invoice / bill number if billed")
    billed_at = EncryptedDateTimeField(null=True, blank=True, help_text="When this piece was billed")
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return f"{self.name} ({self.product.tag})"


class DiamondStone(models.Model):
    product = models.ForeignKey(DiamondProduct, on_delete=models.CASCADE, related_name='stones')
    component = models.ForeignKey(DiamondComponent, on_delete=models.CASCADE, related_name='stones', null=True, blank=True)
    stone_name = EncryptedCharField(max_length=100, help_text="Name of gemstone e.g. Ruby, Emerald, Sapphire")
    purity = EncryptedCharField(max_length=50, blank=True, null=True, help_text="Clarity / Quality e.g. AAA, A+")
    quantity = EncryptedPositiveIntegerField(default=1, help_text="Number of stones")
    WEIGHT_UNIT_CHOICES = (
        ('cts', 'Carats (cts)'),
        ('gm', 'Grams (gm)'),
    )
    weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000, help_text="Weight")
    weight_unit = EncryptedCharField(max_length=5, choices=WEIGHT_UNIT_CHOICES, default='cts')
    rate_per_carat = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, blank=True, null=True)
    flat_rate = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, blank=True, null=True)
    price = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00)
    created_at = EncryptedDateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']

    def __str__(self):
        return f"{self.stone_name} ({self.weight} {self.weight_unit})"


class DiamondDetail(models.Model):
    DIAMOND_SHAPE_CHOICES = (
        ('Round', 'Round'),
        ('Princess', 'Princess'),
        ('Pears', 'Pears'),
        ('Baguette', 'Baguette'),
        ('Marquise', 'Marquise'),
        ('Oval', 'Oval'),
        ('Emerald', 'Emerald'),
        ('Heart', 'Heart'),
        ('Cushion', 'Cushion'),
        ('Other', 'Other'),
    )

    product = models.ForeignKey(DiamondProduct, on_delete=models.CASCADE, related_name='diamonds')
    component = models.ForeignKey(DiamondComponent, on_delete=models.CASCADE, related_name='diamonds', null=True, blank=True)
    shape = EncryptedCharField(deterministic=True, max_length=50, choices=DIAMOND_SHAPE_CHOICES, default='Round')
    clarity = EncryptedCharField(max_length=50, blank=True, null=True, help_text="Clarity e.g. VVS, VS, SI")
    color = EncryptedCharField(max_length=50, blank=True, null=True, help_text="Color e.g. D-F, G-H, I-J")
    pcs = EncryptedPositiveIntegerField(default=1, help_text="Pieces count")
    weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000, help_text="Weight in carats (cts)")
    rate_per_carat = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, blank=True, null=True, help_text="Rate per carat in INR")
    flat_rate = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, blank=True, null=True, help_text="Flat rate in INR")
    price = EncryptedDecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="Total diamond price")
    created_at = EncryptedDateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']

    def __str__(self):
        return f"{self.shape} Diamond ({self.pcs} pcs, {self.weight} cts)"


class BilledDiamondItem(models.Model):
    diamond_product = models.ForeignKey(DiamondProduct, on_delete=models.SET_NULL, null=True, blank=True, related_name='billed_records')
    tag = EncryptedCharField(max_length=100, db_index=True, deterministic=True)
    bill_number = EncryptedCharField(max_length=100, deterministic=True)
    phone_number = EncryptedCharField(max_length=30)
    quantity = EncryptedPositiveIntegerField(default=1)
    product_title = EncryptedCharField(max_length=200)
    gross_weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000)
    net_weight = EncryptedDecimalField(max_digits=10, decimal_places=3, default=0.000)
    primary_image_url = EncryptedCharField(max_length=1000, blank=True, null=True)
    deducted_stock = EncryptedBooleanField(default=False)
    ai_design_profile = EncryptedJSONField(null=True, blank=True, help_text="AI-dissected jewellery design JSON from rulebook")
    ai_analysis_status = EncryptedCharField(max_length=30, default='pending', blank=True, deterministic=True)
    ai_analysis_error = EncryptedTextField(blank=True, null=True)
    ai_analyzed_at = EncryptedDateTimeField(null=True, blank=True)
    created_at = EncryptedDateTimeField(auto_now_add=True)
    updated_at = EncryptedDateTimeField(auto_now=True)

    def __str__(self):
        return f"Diamond Bill #{self.bill_number} - Tag {self.tag}"


def ensure_ai_billed_columns():
    """Safely adds AI analysis columns to existing SQLite/Postgres tables without migrations."""
    from django.db import connection
    cols = (
        ("ai_design_profile", "TEXT"),
        ("ai_analysis_status", "VARCHAR(30)"),
        ("ai_analysis_error", "TEXT"),
        ("ai_analyzed_at", "TEXT"),
    )
    try:
        with connection.cursor() as cursor:
            for table in ("products_billeditem", "products_billeddiamonditem"):
                if connection.vendor == "sqlite":
                    cursor.execute(f"PRAGMA table_info({table})")
                    existing = {row[1] for row in cursor.fetchall()}
                    if not existing:
                        continue
                    for col_name, col_type in cols:
                        if col_name not in existing:
                            cursor.execute(f'ALTER TABLE "{table}" ADD COLUMN "{col_name}" {col_type}')
                else:
                    for col_name, col_type in cols:
                        cursor.execute(f'ALTER TABLE "{table}" ADD COLUMN IF NOT EXISTS "{col_name}" {col_type}')
    except Exception:
        pass





