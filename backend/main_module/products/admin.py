from django.contrib import admin
from .models import Collection, Category, Brand, Product, ProductStone, ProductComponent, SystemSettings, PriceConfig

class ProductStoneInline(admin.TabularInline):
    model = ProductStone
    extra = 1

class ProductComponentInline(admin.TabularInline):
    model = ProductComponent
    extra = 1

@admin.register(Collection)
class CollectionAdmin(admin.ModelAdmin):
    list_display = ('name', 'slug', 'created_at')
    prepopulated_fields = {'slug': ('name',)}

@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ('name', 'slug', 'image_url', 'created_at')
    prepopulated_fields = {'slug': ('name',)}

@admin.register(Brand)
class BrandAdmin(admin.ModelAdmin):
    list_display = ('name', 'slug', 'created_at')
    prepopulated_fields = {'slug': ('name',)}

@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ('title', 'sku', 'category', 'availability_in_stock', 'is_active')
    list_filter = ('is_active', 'category', 'collections')
    search_fields = ('title', 'sku', 'description')
    prepopulated_fields = {'slug': ('title',)}
    filter_horizontal = ('collections', 'brands')
    inlines = [ProductComponentInline, ProductStoneInline]

@admin.register(ProductStone)
class ProductStoneAdmin(admin.ModelAdmin):
    list_display = ('stone_name', 'product', 'weight', 'price', 'created_at')
    list_filter = ('stone_name',)
    search_fields = ('stone_name', 'product__title')

@admin.register(SystemSettings)
class SystemSettingsAdmin(admin.ModelAdmin):
    list_display = ('sales_active', 'gold_custom_duty_pct', 'silver_custom_duty_pct', 'gst_pct')

@admin.register(PriceConfig)
class PriceConfigAdmin(admin.ModelAdmin):
    list_display = ('gold_22k_pct', 'gold_18k_pct')
