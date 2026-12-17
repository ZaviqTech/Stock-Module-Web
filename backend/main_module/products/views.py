import uuid
import json
import logging
import requests
from decimal import Decimal

from django.conf import settings
from django.db.models import F, Case, When, DecimalField, Value, Count, Q, Sum, BigIntegerField
from django.db.models.functions import Length, Cast
from django.http import HttpResponse
from django.core.cache import cache

from rest_framework import viewsets, filters, status
from rest_framework.views import APIView
from rest_framework.permissions import AllowAny
from rest_framework.pagination import PageNumberPagination
from rest_framework.decorators import action
from rest_framework.response import Response

import django_filters.rest_framework
from django_filters import rest_framework as drf_filters

from supabase import create_client, Client

from config.encrypted_fields import EncryptedSearchFilter
from .models import Collection, Category, Brand, Product, SystemSettings, PriceConfig, ProductComponent, ProductStone, DiamondStone, DiamondDetail
from .serializers import (
    CollectionSerializer,
    CategorySerializer,
    BrandSerializer,
    ProductSerializer,
    ProductListSerializer,
    AdminProductSerializer,
    SystemSettingsSerializer,
    PriceConfigSerializer,
)
from .utils import (
    annotate_product_prices,
    apply_live_prices,
    increment_product_cache_version,
    delete_local_image_file,
    delete_image_from_supabase,
    fetch_live_rates,
    enrich_jewelry_rates_payload,
    CACHE_KEY_LIVE_RATES,
    CACHE_KEY_LAST_KNOWN,
    METALS_REQUEST_HEADERS,
)
from .views_auth import IsStaffOrOwnerWithEditPermission


logger = logging.getLogger(__name__)


def _is_silver_product(p):
    if (p.metal_type or '').strip().lower() == 'silver':
        return True
    if any((c.metal_type or '').strip().lower() == 'silver' for c in p.components.all()):
        return True
    p_pur = (p.purity or '').lower()
    if any(k in p_pur for k in ('silver', '925', 'sterling')):
        return True
    if any(any(k in (c.purity or '').lower() for k in ('silver', '925', 'sterling')) for c in p.components.all()):
        return True
    if 'silver' in (p.item or '').lower() or 'silver' in (p.title or '').lower():
        return True
    if p.category and 'silver' in (p.category.name or '').lower():
        return True
    return False


def _is_gold_product(p):
    if _is_silver_product(p):
        return False
    if (p.metal_type or '').strip().lower() == 'gold':
        return True
    if any((c.metal_type or '').strip().lower() == 'gold' for c in p.components.all()):
        return True
    p_pur = (p.purity or '').lower()
    if any(k in p_pur for k in ('24k', '22k', '18k', '916', '750')):
        return True
    if any(any(k in (c.purity or '').lower() for k in ('24k', '22k', '18k', '916', '750')) for c in p.components.all()):
        return True
    return False


def _matches_purity(p, val: str, metal: str = None):
    if not val:
        if metal:
            m = str(metal).strip().lower()
            if m == 'silver':
                return _is_silver_product(p)
            if m == 'gold':
                return _is_gold_product(p)
            return (p.metal_type or '').strip().lower() == m or any((c.metal_type or '').strip().lower() == m for c in p.components.all())
        return True

    v = str(val).strip().upper()
    metal_lower = str(metal).strip().lower() if metal else None
    p_pur = (p.purity or '').upper()
    c_purs = [(c.purity or '').upper() for c in p.components.all()]
    has_any = lambda *tokens: any(t in p_pur or any(t in cp for cp in c_purs) for t in tokens)

    if '925' in v or 'STERLING' in v:
        return _is_silver_product(p) and has_any('925', 'STERLING')
    if '999' in v:
        if metal_lower == 'silver' or 'SILVER' in v:
            return _is_silver_product(p) and has_any('999')
        if metal_lower == 'gold' or 'GOLD' in v or '24' in v:
            return _is_gold_product(p) and has_any('999', '24')
        return has_any('999')
    if '24' in v:
        return _is_gold_product(p) and has_any('24', '999')
    if '22' in v or '916' in v:
        return _is_gold_product(p) and has_any('22', '916')
    if '18' in v or '750' in v:
        return _is_gold_product(p) and has_any('18', '750')
    if v == 'OTHER':
        if metal_lower == 'silver':
            return _is_silver_product(p) and not has_any('999', '99.9', '925', 'STERLING')
        if metal_lower == 'gold':
            return _is_gold_product(p) and not has_any('24', '999', '22', '916', '18', '750')
        return True

    v_low = str(val).strip().lower()
    matched = v_low in (p.purity or '').lower() or any(v_low in (c.purity or '').lower() for c in p.components.all())
    if not matched:
        return False
    if metal_lower == 'silver':
        return _is_silver_product(p)
    if metal_lower == 'gold':
        return _is_gold_product(p)
    if metal_lower:
        return (p.metal_type or '').strip().lower() == metal_lower or any((c.metal_type or '').strip().lower() == metal_lower for c in p.components.all())
    return True


class NaturalTagOrderingFilter(filters.OrderingFilter):
    """
    Ensures natural alphanumeric sort for tag codes (e.g. 2 < 37 < 115 < 1001 < A1)
    starting from small to big, instead of pure lexicographical string order (where 1001 < 2).
    """
    def _natural_tag_key(self, obj):
        t = (getattr(obj, 'tag', None) or '').strip()
        if not t:
            return (2, 0, '', obj.id)
        if t.isdigit():
            return (0, int(t), '', obj.id)
        return (1, len(t), t.lower(), obj.id)

    def filter_queryset(self, request, queryset, view):
        if getattr(view, 'action', None) != 'list':
            return queryset
        ordering = self.get_ordering(request, queryset, view)
        if ordering:
            if 'tag' in ordering or '-tag' in ordering:
                items = list(queryset)
                reverse = '-tag' in ordering
                items.sort(key=self._natural_tag_key, reverse=reverse)
                return items
            return queryset.order_by(*ordering)
        items = list(queryset)
        items.sort(key=self._natural_tag_key)
        return items


class StandardResultsSetPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 200


class CollectionViewSet(viewsets.ModelViewSet):
    queryset = Collection.objects.annotate(products_count=Count('categories__products', distinct=True)).order_by('-created_at')
    serializer_class = CollectionSerializer
    pagination_class = StandardResultsSetPagination
    permission_classes = [IsStaffOrOwnerWithEditPermission]


class CategoryViewSet(viewsets.ModelViewSet):
    queryset = Category.objects.annotate(products_count=Count('products')).order_by('-created_at')
    serializer_class = CategorySerializer
    pagination_class = StandardResultsSetPagination
    permission_classes = [IsStaffOrOwnerWithEditPermission]


class BrandViewSet(viewsets.ModelViewSet):
    queryset = Brand.objects.annotate(products_count=Count('products', filter=Q(products__is_active=True))).order_by('name')
    serializer_class = BrandSerializer
    pagination_class = StandardResultsSetPagination
    permission_classes = [IsStaffOrOwnerWithEditPermission]


class NumberInFilter(drf_filters.BaseInFilter, drf_filters.NumberFilter):
    pass


def format_serializer_errors(errors):
    """
    Format DRF serializer errors into short, simple, crisp messages.
    e.g. 'Tag code is duplicate', 'SKU is duplicate', 'Title is required'.
    """
    if not errors:
        return 'An error occurred while saving.'
    if isinstance(errors, str):
        err_lower = errors.lower()
        if 'tag' in err_lower and ('exist' in err_lower or 'unique' in err_lower or 'duplicate' in err_lower):
            return 'Tag code is duplicate'
        if 'sku' in err_lower and ('exist' in err_lower or 'unique' in err_lower or 'duplicate' in err_lower):
            return 'SKU is duplicate'
        return errors

    if isinstance(errors, list):
        formatted_list = [format_serializer_errors(e) for e in errors if e]
        if not formatted_list:
            return 'Validation error'
        if len(formatted_list) == 1:
            return formatted_list[0]
        return ", ".join(formatted_list)

    if isinstance(errors, dict):
        parts = []
        for field, err_val in errors.items():
            err_str = str(err_val).lower()
            field_str = str(field)
            if isinstance(field, int) or field_str.isdigit():
                field_clean = f"Piece {int(field) + 1}"
            else:
                field_clean = field_str.replace('_', ' ').lower()

            if isinstance(err_val, (dict, list)):
                child_msg = format_serializer_errors(err_val)
                parts.append(f'{field_clean.capitalize()}: {child_msg}')
                continue
            if 'unique' in err_str or 'already exists' in err_str or 'duplicate' in err_str or 'exists' in err_str:
                if 'tag' in field_clean:
                    parts.append('Tag code is duplicate')
                elif 'sku' in field_clean:
                    parts.append('SKU is duplicate')
                elif 'bill' in field_clean:
                    parts.append('Bill number is duplicate')
                elif 'slug' in field_clean:
                    parts.append('Slug is duplicate')
                else:
                    parts.append(f'{field_clean.capitalize()} is duplicate')
            elif 'required' in err_str or 'may not be blank' in err_str or 'may not be null' in err_str:
                if 'tag' in field_clean:
                    parts.append('Tag code is required')
                elif 'title' in field_clean:
                    parts.append('Title is required')
                else:
                    parts.append(f'{field_clean.capitalize()} is required')
            else:
                msg = format_serializer_errors(err_val)
                parts.append(f'{field_clean.capitalize()}: {msg}')
        return " | ".join(parts) if parts else 'Validation error'

    return str(errors)


class ProductFilter(drf_filters.FilterSet):
    ids = NumberInFilter(field_name='id', lookup_expr='in')
    min_price = drf_filters.NumberFilter(field_name="calculated_final_price", lookup_expr='gte')
    max_price = drf_filters.NumberFilter(field_name="calculated_final_price", lookup_expr='lte')
    min_weight = drf_filters.NumberFilter(method='filter_min_weight')
    max_weight = drf_filters.NumberFilter(method='filter_max_weight')
    weight = drf_filters.CharFilter(method='filter_exact_weight')
    collections = drf_filters.NumberFilter(field_name="collections", lookup_expr='exact')
    brands = NumberInFilter(field_name="brands", lookup_expr='in')
    brand = drf_filters.CharFilter(field_name="brands__slug", lookup_expr='iexact')
    brand_name = drf_filters.CharFilter(method='filter_brand_name')
    tag = drf_filters.CharFilter(method='filter_tag')
    purity = drf_filters.CharFilter(method='filter_purity')
    metal_type = drf_filters.CharFilter(method='filter_metal')
    stone = drf_filters.CharFilter(method='filter_stone')
    huid = drf_filters.CharFilter(method='filter_huid')

    is_checked = django_filters.BooleanFilter()
    is_on_website = django_filters.BooleanFilter()

    class Meta:
        model = Product
        fields = [
            'category', 'collections', 'brands', 'brand', 'metal_type', 'is_active',
            'availability_status', 'weight', 'image_status',
            'tag', 'min_weight', 'max_weight', 'purity', 'stone', 'huid', 'is_checked', 'is_on_website'
        ]

    def filter_tag(self, queryset, name, value):
        if not value:
            return queryset
        val = str(value).strip().lower()
        matching_ids = []
        for p in queryset.prefetch_related('components'):
            if val in (p.tag or '').lower() or any(val in (c.tag or '').lower() for c in p.components.all()):
                matching_ids.append(p.id)
        return queryset.filter(id__in=matching_ids)

    def filter_min_weight(self, queryset, name, value):
        if value is None:
            return queryset
        val = Decimal(str(value))
        return queryset.filter(id__in=[p.id for p in queryset if (p.weight or Decimal('0')) >= val])

    def filter_max_weight(self, queryset, name, value):
        if value is None:
            return queryset
        val = Decimal(str(value))
        return queryset.filter(id__in=[p.id for p in queryset if (p.weight or Decimal('0')) <= val])

    def filter_exact_weight(self, queryset, name, value):
        if not value:
            return queryset
        try:
            val = Decimal(str(value))
        except Exception:
            return queryset.none()
        return queryset.filter(id__in=[p.id for p in queryset if p.weight == val])

    def filter_brand_name(self, queryset, name, value):
        if not value:
            return queryset
        val = str(value).strip().lower()
        return queryset.filter(id__in=[
            p.id for p in queryset.prefetch_related('brands')
            if any(val in (b.name or '').lower() for b in p.brands.all())
        ])

    def filter_metal(self, queryset, name, value):
        if not value:
            return queryset
        val = str(value).strip().lower()
        qs_pre = queryset.select_related('category').prefetch_related('components')
        if val == 'silver':
            return queryset.filter(id__in=[p.id for p in qs_pre if _is_silver_product(p)])
        elif val == 'gold':
            return queryset.filter(id__in=[p.id for p in qs_pre if _is_gold_product(p)])
        return queryset.filter(Q(metal_type__iexact=val) | Q(components__metal_type__iexact=val)).distinct()

    def filter_purity(self, queryset, name, value):
        if not value:
            return queryset
        metal_val = self.data.get('metal_type') or self.data.get('metal')
        qs_pre = queryset.select_related('category').prefetch_related('components')
        return queryset.filter(id__in=[p.id for p in qs_pre if _matches_purity(p, value, metal_val)])

    def filter_stone(self, queryset, name, value):
        if not value:
            return queryset
        val = str(value).strip().lower()
        matching_ids = []
        for p in queryset.prefetch_related('stones', 'components__stones'):
            if any(val in (s.stone_name or '').lower() for s in p.stones.all()) or any(
                val in (s.stone_name or '').lower()
                for c in p.components.all()
                for s in c.stones.all()
            ):
                matching_ids.append(p.id)
        return queryset.filter(id__in=matching_ids)

    def filter_huid(self, queryset, name, value):
        if not value:
            return queryset
        val = str(value).strip().lower()
        matching_ids = []
        for p in queryset.prefetch_related('components'):
            if any(val in (c.huid or '').lower() for c in p.components.all()):
                matching_ids.append(p.id)
        return queryset.filter(id__in=matching_ids)


class ProductViewSet(viewsets.ModelViewSet):
    queryset = Product.objects.all().order_by('id')
    pagination_class = StandardResultsSetPagination
    permission_classes = [IsStaffOrOwnerWithEditPermission]
    filter_backends = [EncryptedSearchFilter, django_filters.rest_framework.DjangoFilterBackend, NaturalTagOrderingFilter]
    search_fields = [
        'title',
        'sku',
        'tag',
        'components__tag',
        'components__huid',
        'vendor_code',
        'description',
        'slug',
        'category__name',
        'collections__name',
        'components__name',
        'components__component_type',
        'components__stones__stone_name',
        'stones__stone_name',
    ]
    filterset_class = ProductFilter
    ordering_fields = ['tag', 'calculated_final_price', 'addon_price', 'created_at', 'id']
    ordering = ['tag', 'id']

    def get_queryset(self):
        qs = Product.objects.select_related('category').prefetch_related(
            'components', 'components__stones', 'stones', 'collections', 'brands', 'billed_records'
        )
        if getattr(self, 'action', None) == 'list':
            qs = qs.defer(
                'images', 'primary_image_url', 'description',
                'short_description', 'image_metadata', 'additional_info',
            )
        qs = qs.all().order_by('id')

        slug = self.request.query_params.get('slug', None)
        product_id = self.request.query_params.get('id', None)

        if slug:
            if str(slug).isdigit():
                qs = qs.filter(Q(slug=slug) | Q(id=int(slug)))
            else:
                qs = qs.filter(slug=slug)
        elif product_id:
            try:
                qs = qs.filter(id=int(product_id))
            except (ValueError, TypeError):
                pass

        # Query param filters
        tag_param = self.request.query_params.get('tag')
        if tag_param:
            t_val = tag_param.strip().lower()
            matching_ids = [
                p.id for p in qs
                if t_val in (p.tag or '').lower() or any(t_val in (c.tag or '').lower() for c in p.components.all())
            ]
            qs = qs.filter(id__in=matching_ids)

        min_w = self.request.query_params.get('min_weight')
        if min_w:
            try:
                min_dec = Decimal(str(min_w))
                qs = qs.filter(id__in=[p.id for p in qs if (p.weight or Decimal('0')) >= min_dec])
            except Exception:
                pass

        max_w = self.request.query_params.get('max_weight')
        if max_w:
            try:
                max_dec = Decimal(str(max_w))
                qs = qs.filter(id__in=[p.id for p in qs if (p.weight or Decimal('0')) <= max_dec])
            except Exception:
                pass

        metal_param = (self.request.query_params.get('metal_type') or self.request.query_params.get('metal') or '').strip().lower()
        if metal_param == 'silver':
            qs = qs.filter(id__in=[p.id for p in qs if _is_silver_product(p)])
        elif metal_param == 'gold':
            qs = qs.filter(id__in=[p.id for p in qs if _is_gold_product(p)])
        elif metal_param:
            qs = qs.filter(Q(metal_type__iexact=metal_param) | Q(components__metal_type__iexact=metal_param))

        purity_param = self.request.query_params.get('purity')
        if purity_param:
            qs = qs.filter(id__in=[p.id for p in qs if _matches_purity(p, purity_param, metal_param)])

        stone_param = self.request.query_params.get('stone')
        if stone_param:
            s_val = stone_param.strip().lower()
            matching_ids = [
                p.id for p in qs
                if any(s_val in (s.stone_name or '').lower() for s in p.stones.all()) or any(
                    s_val in (s.stone_name or '').lower()
                    for c in p.components.all()
                    for s in c.stones.all()
                )
            ]
            qs = qs.filter(id__in=matching_ids)

        huid_param = self.request.query_params.get('huid')
        if huid_param:
            h_val = huid_param.strip().lower()
            matching_ids = [
                p.id for p in qs
                if any(h_val in (c.huid or '').lower() for c in p.components.all())
            ]
            qs = qs.filter(id__in=matching_ids)

        is_checked_param = self.request.query_params.get('is_checked')
        if is_checked_param is not None and is_checked_param != '':
            if is_checked_param.lower() in ('true', '1'):
                qs = qs.filter(is_checked=True)
            elif is_checked_param.lower() in ('false', '0'):
                qs = qs.filter(is_checked=False)

        is_website_param = self.request.query_params.get('is_on_website') or self.request.query_params.get('is_pushed_to_website') or self.request.query_params.get('website')
        if is_website_param is not None and is_website_param != '':
            if is_website_param.lower() in ('true', '1', 'pushed', 'yes'):
                qs = qs.filter(is_on_website=True)
            elif is_website_param.lower() in ('false', '0', 'not_pushed', 'no'):
                qs = qs.filter(is_on_website=False)

        item_param = self.request.query_params.get('item') or self.request.query_params.get('type')
        if item_param:
            import re
            clean_item = re.sub(r'\s+', ' ', str(item_param).strip())
            words = [re.escape(w) for w in clean_item.split() if w]
            if words:
                regex = re.compile(r'\s+'.join(words), re.IGNORECASE)
                matched_ids = [
                    p.id for p in qs
                    if regex.search(p.item or '') or any(
                        regex.search(c.name or '') or regex.search(c.component_type or '')
                        for c in p.components.all()
                    )
                ]
            else:
                low_item = clean_item.lower()
                matched_ids = [
                    p.id for p in qs
                    if low_item in (p.item or '').lower() or any(
                        low_item in (c.name or '').lower() or low_item in (c.component_type or '').lower()
                        for c in p.components.all()
                    )
                ]
            qs = qs.filter(id__in=matched_ids)

        if self.request.query_params.get('search') or tag_param or purity_param or stone_param or huid_param or metal_param or item_param:
            qs = qs.distinct()

        return qs

    def get_serializer_class(self):
        if self.request.query_params.get('autocomplete') == 'true':
            from .serializers import ProductAutocompleteSerializer
            return ProductAutocompleteSerializer
        if getattr(self, 'action', None) == 'list':
            from .serializers import AdminProductListSerializer
            return AdminProductListSerializer
        return AdminProductSerializer

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        try:
            if isinstance(response.data, dict) and 'results' in response.data:
                response.data['results'] = apply_live_prices(response.data['results'], request.query_params)
            elif isinstance(response.data, list):
                response.data = apply_live_prices(response.data, request.query_params)
        except Exception as e:
            logger.warning(f"Failed to apply live prices: {e}")
        return response

    def retrieve(self, request, *args, **kwargs):
        response = super().retrieve(request, *args, **kwargs)
        try:
            if isinstance(response.data, dict):
                enriched = apply_live_prices([response.data], request.query_params)
                if enriched:
                    response.data = enriched[0]
        except Exception as e:
            logger.warning(f"Failed to apply live prices on retrieve: {e}")
        return response

    def _upload_images(self, request):
        files = request.FILES.getlist('images')
        if not files:
            return []

        from .utils import upload_image_to_supabase_bucket
        from .views_auth import get_authenticated_staff

        caller = get_authenticated_staff(request)
        user_or_store_id = str(caller.store_id or caller.id) if caller else 'shared'
        prod_tag = request.data.get('tag') or request.data.get('sku') or request.data.get('title') or 'general'

        image_urls = []
        for file in files:
            url = upload_image_to_supabase_bucket(file, user_or_store_id, prod_tag)
            image_urls.append(url)

        return image_urls

    def _parse_product_payload(self, request, instance=None):
        data = {}
        for key in request.data.keys():
            if key == 'images':
                continue
            if key in ('collections', 'brands'):
                raw_list = request.data.getlist(key)
                cleaned = []
                for x in raw_list:
                    if isinstance(x, str) and (x.strip().startswith('[') or ',' in x):
                        import json
                        try:
                            parsed = json.loads(x)
                            if isinstance(parsed, list):
                                cleaned.extend([item for item in parsed if str(item).strip() and str(item).strip().lower() not in ('null', 'undefined', '', 'none')])
                                continue
                        except Exception:
                            pass
                        parts = [p.strip() for p in x.split(',') if p.strip() and p.strip().lower() not in ('null', 'undefined', '', 'none')]
                        cleaned.extend(parts)
                    elif x is not None and str(x).strip() and str(x).strip().lower() not in ('null', 'undefined', '', 'none'):
                        cleaned.append(x)
                data[key] = cleaned
            else:
                data[key] = request.data.get(key)

        if 'sku' in data and (data['sku'] is None or str(data['sku']).strip() == ''):
            data['sku'] = None
        if 'slug' in data and (data['slug'] is None or str(data['slug']).strip() == ''):
            data['slug'] = None
        if 'title' in data and data['title'] is None:
            data['title'] = ''
        if 'description' in data and data['description'] is None:
            data['description'] = ''

        try:
            new_urls = self._upload_images(request)

            if instance:
                existing_images_str = request.data.get('existing_images', '[]')
                try:
                    frontend_existing_images = json.loads(existing_images_str)
                except Exception:
                    frontend_existing_images = instance.images if isinstance(instance.images, list) else []

                current_images = instance.images if isinstance(instance.images, list) else []
                removed_images = [img for img in current_images if img not in frontend_existing_images]

                if removed_images:
                    for url in removed_images:
                        delete_local_image_file(url)
                        delete_image_from_supabase(url)

                combined_images = frontend_existing_images + new_urls
                data['images'] = combined_images
            else:
                data['images'] = new_urls

            images = data.get('images', [])
            primary_image_index = request.data.get('primary_image_index', 0)
            try:
                primary_image_index = int(primary_image_index)
            except (ValueError, TypeError):
                primary_image_index = 0

            if images and 0 <= primary_image_index < len(images):
                data['primary_image_url'] = images[primary_image_index]
            elif images:
                data['primary_image_url'] = images[0]
            else:
                data['primary_image_url'] = None

        except Exception as e:
            raise Exception(f"Image upload failed: {str(e)}")

        status_val = data.get('availability_status', 'in_stock')
        if status_val != 'in_stock':
            data['availability_in_stock'] = 0

        for bool_field in ['is_on_website', 'is_on_database', 'is_active', 'is_checked']:
            if bool_field in data:
                val = data[bool_field]
                if isinstance(val, str):
                    data[bool_field] = val.lower() in ('true', '1', 'yes')
                elif val is not None:
                    data[bool_field] = bool(val)

        # Brand new products being created must stay offline (is_on_website=False)
        # unless push_website_now is explicitly set to True
        if instance is None and str(request.data.get('push_website_now', '')).lower() not in ('true', '1', 'yes'):
            data['is_on_website'] = False

        from django.utils import timezone
        if 'is_checked' in data:
            if data['is_checked']:
                check_again = str(request.data.get('check_again', '')).lower() in ('true', '1', 'yes')
                if check_again or (instance and not instance.is_checked) or (not instance):
                    data['checked_at'] = timezone.now()
            else:
                data['checked_at'] = None

        for json_field in ['additional_info', 'image_metadata', 'stones', 'components']:
            field_val = data.get(json_field)
            if field_val and isinstance(field_val, str):
                try:
                    data[json_field] = json.loads(field_val)
                except Exception:
                    pass
            elif field_val is None or field_val == '' or str(field_val).strip().lower() in ('null', 'none'):
                data.pop(json_field, None)

        return data

    def create(self, request, *args, **kwargs):
        try:
            data = self._parse_product_payload(request)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        serializer = self.get_serializer(data=data)
        try:
            serializer.is_valid(raise_exception=True)
            self.perform_create(serializer)
            prod_instance = serializer.instance
            if prod_instance:
                if hasattr(prod_instance, '_prefetched_objects_cache'):
                    prod_instance._prefetched_objects_cache.clear()
                try:
                    prod_instance.refresh_from_db()
                except Exception:
                    pass

            headers = self.get_success_headers(serializer.data)
            increment_product_cache_version()
            return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)
        except Exception as e:
            if hasattr(serializer, 'errors') and serializer.errors:
                try:
                    err_msg = format_serializer_errors(serializer.errors)
                except Exception:
                    err_msg = str(serializer.errors)
            else:
                err_msg = str(e)
            return Response({'error': err_msg}, status=status.HTTP_400_BAD_REQUEST)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()

        try:
            data = self._parse_product_payload(request, instance)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        serializer = self.get_serializer(instance, data=data, partial=partial)
        try:
            serializer.is_valid(raise_exception=True)
            self.perform_update(serializer)
            prod_instance = serializer.instance
            if prod_instance:
                if hasattr(prod_instance, '_prefetched_objects_cache'):
                    prod_instance._prefetched_objects_cache.clear()
                try:
                    prod_instance.refresh_from_db()
                except Exception:
                    pass
            was_on_website = getattr(instance, 'is_on_website', False)
            push_requested = str(request.data.get('push_website_now', '')).lower() in ('true', '1', 'yes')
            # Only auto-sync update if product was ALREADY on the website before this update,
            # or if explicitly requested with push_website_now=True.
            # Offline/draft products will NEVER be auto-pushed to website during a normal save.
            if (was_on_website or push_requested) and prod_instance and getattr(prod_instance, 'is_on_website', False):
                import threading
                from .website_sync import push_products_to_website
                prod_id = prod_instance.id
                def _bg_push_update(pid):
                    try:
                        push_products_to_website(pid, update_db=False)
                    except Exception as ex:
                        logger.warning(f"Auto-push to website failed during update: {ex}")
                threading.Thread(target=_bg_push_update, args=(prod_id,), daemon=True).start()

            increment_product_cache_version()
            return Response(serializer.data)
        except Exception as e:
            if hasattr(serializer, 'errors') and serializer.errors:
                try:
                    err_msg = format_serializer_errors(serializer.errors)
                except Exception:
                    err_msg = str(serializer.errors)
            else:
                err_msg = str(e)
            return Response(
                {'error': err_msg},
                status=status.HTTP_400_BAD_REQUEST
            )

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        images = instance.images if isinstance(instance.images, list) else []
        if instance.primary_image_url and instance.primary_image_url not in images:
            images.append(instance.primary_image_url)
        for url in images:
            delete_local_image_file(url)
            delete_image_from_supabase(url)

        increment_product_cache_version()
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=['post'], url_path='bulk-push-website')
    def bulk_push_website(self, request):
        ids = request.data.get('ids') or request.data.get('product_ids') or []
        status_flag = request.data.get('is_on_website', True)
        if isinstance(status_flag, str):
            status_flag = status_flag.lower() in ('true', '1', 'yes')

        from .website_sync import push_products_to_website, remove_products_from_website
        if status_flag:
            result = push_products_to_website(ids, request=request, update_db=True)
            return Response(result)
        else:
            result = remove_products_from_website(ids, request=request, update_db=True)
            return Response(result)

    @action(detail=True, methods=['post'], url_path='push-website')
    def push_website(self, request, pk=None):
        instance = self.get_object()
        from .website_sync import push_products_to_website
        result = push_products_to_website(instance, request=request, update_db=True)
        return Response(result)

    @action(detail=True, methods=['post'], url_path='remove-website')
    def remove_website(self, request, pk=None):
        instance = self.get_object()
        from .website_sync import remove_products_from_website
        result = remove_products_from_website(instance, request=request, update_db=True)
        return Response(result)

    @action(detail=False, methods=['post'], url_path='verify-website-existence')
    def verify_website_existence(self, request):
        ids = request.data.get('ids') or request.data.get('product_ids') or []
        tags = request.data.get('tags') or []
        from .website_sync import verify_products_existence_on_website
        items = ids if ids else (tags if tags else Product.objects.filter(is_active=True))
        result = verify_products_existence_on_website(items, request=request, update_db=True)
        return Response(result)

    @action(detail=True, methods=['get', 'post'], url_path='verify-website')
    def verify_website(self, request, pk=None):
        instance = self.get_object()
        from .website_sync import verify_products_existence_on_website
        result = verify_products_existence_on_website(instance, request=request, update_db=True)
        return Response(result)

    @action(detail=True, methods=['post', 'patch'], url_path='toggle-checked')
    def toggle_checked(self, request, pk=None):
        from django.utils import timezone
        instance = self.get_object()
        action_type = request.data.get('action')
        is_checked_param = request.data.get('is_checked')

        if action_type == 'revert' or is_checked_param is False:
            instance.is_checked = False
            instance.checked_at = None
        else:
            instance.is_checked = True
            instance.checked_at = timezone.now()

        instance.save(update_fields=['is_checked', 'checked_at'])
        increment_product_cache_version()
        return Response({
            'success': True,
            'id': instance.id,
            'is_checked': instance.is_checked,
            'checked_at': instance.checked_at.isoformat() if instance.checked_at else None
        })

    @action(detail=False, methods=['get'], url_path='filter-options')
    def filter_options(self, request):
        from django.core.cache import cache
        cache_ver = cache.get('product_cache_version') or 1
        cache_key = f'products_filter_options_v{cache_ver}'
        cached_payload = cache.get(cache_key)
        if cached_payload is not None:
            return Response(cached_payload)

        purities = list(Product.objects.filter(is_active=True).exclude(purity__isnull=True).exclude(purity='').values_list('purity', flat=True).distinct())
        metals = list(Product.objects.filter(is_active=True).exclude(metal_type__isnull=True).exclude(metal_type='').values_list('metal_type', flat=True).distinct())
        comp_purities = list(ProductComponent.objects.filter(product__is_active=True).exclude(purity__isnull=True).exclude(purity='').values_list('purity', flat=True).distinct())
        comp_metals = list(ProductComponent.objects.filter(product__is_active=True).exclude(metal_type__isnull=True).exclude(metal_type='').values_list('metal_type', flat=True).distinct())
        all_purities = sorted(list(set(str(p).strip() for p in purities + comp_purities if p and str(p).strip())))
        all_metals = sorted(list(set(str(m).strip() for m in metals + comp_metals if m and str(m).strip())))

        all_active = Product.objects.filter(is_active=True).exclude(availability_status='out_of_stock').select_related('category').prefetch_related('components').defer(
            'images', 'primary_image_url', 'description', 'short_description', 'image_metadata', 'additional_info'
        )
        in_stock_list = [
            p for p in all_active
            if ((p.weight or Decimal('0')) > 0 or (p.gross_weight or Decimal('0')) > 0)
            and not ((p.quantity or 0) == 0 and (p.availability_in_stock or 0) == 0 and not any(not c.is_billed for c in p.components.all()))
        ]

        def calc_weight(items):
            return sum(
                (p.weight if (p.weight or Decimal('0')) > 0 else (p.gross_weight if (p.gross_weight or Decimal('0')) > 0 else Decimal('0.000')))
                for p in items
            ) or Decimal('0.000')

        def has_pur(p, *tokens):
            p_pur = (p.purity or '').lower()
            if any(t in p_pur for t in tokens):
                return True
            return any(not c.is_billed and any(t in (c.purity or '').lower() for t in tokens) for c in p.components.all())

        # Gold stats (strictly in stock)
        all_gold = [p for p in in_stock_list if _is_gold_product(p)]
        q_24k = [p for p in all_gold if has_pur(p, '24', '999')]
        q_22k = [p for p in all_gold if has_pur(p, '22', '916')]
        q_18k = [p for p in all_gold if has_pur(p, '18', '750')]

        count_24k = len(q_24k)
        count_22k = len(q_22k)
        count_18k = len(q_18k)
        weight_24k = calc_weight(q_24k)
        weight_22k = calc_weight(q_22k)
        weight_18k = calc_weight(q_18k)
        gold_total_count = len(all_gold)
        gold_total_weight = calc_weight(all_gold)

        # Silver stats (strictly in stock)
        all_silver = [p for p in in_stock_list if _is_silver_product(p)]
        q_s_999 = [p for p in all_silver if has_pur(p, '999', '99.9')]
        q_s_925 = [p for p in all_silver if has_pur(p, '925', 'sterling')]
        s_ids_known = {p.id for p in q_s_999} | {p.id for p in q_s_925}
        q_s_other = [p for p in all_silver if p.id not in s_ids_known]

        count_s_999 = len(q_s_999)
        count_s_925 = len(q_s_925)
        count_s_other = len(q_s_other)
        weight_s_999 = calc_weight(q_s_999)
        weight_s_925 = calc_weight(q_s_925)
        weight_s_other = calc_weight(q_s_other)
        silver_total_count = len(all_silver)
        silver_total_weight = calc_weight(all_silver)

        # Gemstone names and purities from other products
        defaults = [
            'Natural Diamond', 'Lab Grown Diamond', 'Moissanite', 'Emerald',
            'Ruby', 'Blue Sapphire', 'Yellow Sapphire', 'Polki', 'Pearl',
            'Cubic Zirconia (CZ)', 'Navratna', 'Topaz', 'Amethyst'
        ]
        try:
            stone_names = list(ProductStone.objects.exclude(stone_name__isnull=True).exclude(stone_name='').values_list('stone_name', flat=True).distinct())
            all_stones = sorted(list(set(defaults + [str(s).strip() for s in stone_names if s and str(s).strip()])))
        except Exception:
            all_stones = defaults

        try:
            raw_purities = list(ProductStone.objects.exclude(purity__isnull=True).exclude(purity='').values_list('purity', flat=True)) + \
                           list(DiamondStone.objects.exclude(purity__isnull=True).exclude(purity='').values_list('purity', flat=True))
            db_purities = sorted(list(set(str(p).strip() for p in raw_purities if p and str(p).strip())))
            all_stone_purities = db_purities if db_purities else ['A+', 'A', 'B+', 'B', 'Polki']
        except Exception:
            all_stone_purities = ['A+', 'A', 'B+', 'B', 'Polki']

        all_active_for_pur = list(Product.objects.filter(is_active=True).select_related('category').prefetch_related('components').defer(
            'images', 'primary_image_url', 'description', 'short_description', 'image_metadata', 'additional_info'
        ))
        gold_purities = sorted(list(set(
            str(pur).strip() for p in all_active_for_pur if _is_gold_product(p)
            for pur in ([p.purity] + [c.purity for c in p.components.all()]) if pur and str(pur).strip()
        )))
        silver_purities = sorted(list(set(
            str(pur).strip() for p in all_active_for_pur if _is_silver_product(p)
            for pur in ([p.purity] + [c.purity for c in p.components.all()]) if pur and str(pur).strip()
        )))

        items = list(Product.objects.filter(is_active=True).exclude(item__isnull=True).exclude(item='').values_list('item', flat=True).distinct())
        comp_items = list(ProductComponent.objects.filter(product__is_active=True).exclude(name__isnull=True).exclude(name='').values_list('name', flat=True).distinct())
        
        import re
        item_map = {}
        for it in items + comp_items:
            if not it:
                continue
            clean = re.sub(r'\s+', ' ', str(it).strip())
            if not clean:
                continue
            canonical = ' '.join(w.capitalize() for w in clean.split())
            key = canonical.lower()
            if key not in item_map:
                item_map[key] = canonical

        all_items = sorted(list(item_map.values()))

        payload = {
            'success': True,
            'purities': all_purities,
            'gold_purities': gold_purities,
            'silver_purities': silver_purities,
            'metals': all_metals,
            'stones': all_stones,
            'stone_purities': all_stone_purities,
            'items': all_items,
            'types': all_items,
            'gold': {
                'purity_counts': {
                    '24K': count_24k,
                    '22K': count_22k,
                    '18K': count_18k,
                },
                'purity_weights': {
                    '24K': round(float(weight_24k), 3),
                    '22K': round(float(weight_22k), 3),
                    '18K': round(float(weight_18k), 3),
                },
                'total_count': gold_total_count,
                'total_net_weight': round(float(gold_total_weight), 3),
            },
            'silver': {
                'purity_counts': {
                    '999': count_s_999,
                    '925': count_s_925,
                    'Other': count_s_other,
                },
                'purity_weights': {
                    '999': round(float(weight_s_999), 3),
                    '925': round(float(weight_s_925), 3),
                    'Other': round(float(weight_s_other), 3),
                },
                'total_count': silver_total_count,
                'total_net_weight': round(float(silver_total_weight), 3),
            },
            'purity_counts': {
                '24K': count_24k,
                '22K': count_22k,
                '18K': count_18k,
            },
            'purity_weights': {
                '24K': round(float(weight_24k), 3),
                '22K': round(float(weight_22k), 3),
                '18K': round(float(weight_18k), 3),
            },
            'total_count': gold_total_count,
            'total_net_weight': round(float(gold_total_weight), 3),
        }
        cache.set(cache_key, payload, 60)
        return Response(payload)

    @action(detail=False, methods=['get'], url_path='purity-counts')
    def purity_counts_api(self, request):
        from django.core.cache import cache
        params = getattr(request, 'query_params', None)
        if params is None:
            params = getattr(request, 'GET', {})
        metal_param = (params.get('metal_type') or params.get('metal') or '').strip().lower()

        cache_ver = cache.get('product_cache_version') or 1
        cache_key = f'products_purity_counts_{metal_param}_v{cache_ver}'
        cached_payload = cache.get(cache_key)
        if cached_payload is not None:
            return Response(cached_payload)

        all_active = Product.objects.filter(is_active=True).exclude(availability_status='out_of_stock').select_related('category').prefetch_related('components').defer(
            'images', 'primary_image_url', 'description', 'short_description', 'image_metadata', 'additional_info'
        )
        in_stock_list = [
            p for p in all_active
            if ((p.weight or Decimal('0')) > 0 or (p.gross_weight or Decimal('0')) > 0)
            and not ((p.quantity or 0) == 0 and (p.availability_in_stock or 0) == 0 and not any(not c.is_billed for c in p.components.all()))
        ]

        def calc_weight(items):
            return sum(
                (p.weight if (p.weight or Decimal('0')) > 0 else (p.gross_weight if (p.gross_weight or Decimal('0')) > 0 else Decimal('0.000')))
                for p in items
            ) or Decimal('0.000')

        def has_pur(p, *tokens):
            p_pur = (p.purity or '').lower()
            if any(t in p_pur for t in tokens):
                return True
            return any(not c.is_billed and any(t in (c.purity or '').lower() for t in tokens) for c in p.components.all())

        # Gold stats (strictly in stock)
        all_gold = [p for p in in_stock_list if _is_gold_product(p)]
        q_24k = [p for p in all_gold if has_pur(p, '24', '999')]
        q_22k = [p for p in all_gold if has_pur(p, '22', '916')]
        q_18k = [p for p in all_gold if has_pur(p, '18', '750')]

        count_24k = len(q_24k)
        count_22k = len(q_22k)
        count_18k = len(q_18k)
        weight_24k = calc_weight(q_24k)
        weight_22k = calc_weight(q_22k)
        weight_18k = calc_weight(q_18k)
        gold_total_count = len(all_gold)
        gold_total_weight = calc_weight(all_gold)

        # Silver stats (strictly in stock)
        all_silver = [p for p in in_stock_list if _is_silver_product(p)]
        q_s_999 = [p for p in all_silver if has_pur(p, '999', '99.9')]
        q_s_925 = [p for p in all_silver if has_pur(p, '925', 'sterling')]
        s_ids_known = {p.id for p in q_s_999} | {p.id for p in q_s_925}
        q_s_other = [p for p in all_silver if p.id not in s_ids_known]

        count_s_999 = len(q_s_999)
        count_s_925 = len(q_s_925)
        count_s_other = len(q_s_other)
        weight_s_999 = calc_weight(q_s_999)
        weight_s_925 = calc_weight(q_s_925)
        weight_s_other = calc_weight(q_s_other)
        silver_total_count = len(all_silver)
        silver_total_weight = calc_weight(all_silver)

        payload = {
            'success': True,
            'gold': {
                'purity_counts': {
                    '24K': count_24k,
                    '22K': count_22k,
                    '18K': count_18k,
                },
                'purity_weights': {
                    '24K': round(float(weight_24k), 3),
                    '22K': round(float(weight_22k), 3),
                    '18K': round(float(weight_18k), 3),
                },
                'total_count': gold_total_count,
                'total_net_weight': round(float(gold_total_weight), 3),
            },
            'silver': {
                'purity_counts': {
                    '999': count_s_999,
                    '925': count_s_925,
                    'Other': count_s_other,
                },
                'purity_weights': {
                    '999': round(float(weight_s_999), 3),
                    '925': round(float(weight_s_925), 3),
                    'Other': round(float(weight_s_other), 3),
                },
                'total_count': silver_total_count,
                'total_net_weight': round(float(silver_total_weight), 3),
            },
            'purity_counts': {
                '999': count_s_999,
                '925': count_s_925,
                'Other': count_s_other,
            } if metal_param == 'silver' else {
                '24K': count_24k,
                '22K': count_22k,
                '18K': count_18k,
            },
            'purity_weights': {
                '999': round(float(weight_s_999), 3),
                '925': round(float(weight_s_925), 3),
                'Other': round(float(weight_s_other), 3),
            } if metal_param == 'silver' else {
                '24K': round(float(weight_24k), 3),
                '22K': round(float(weight_22k), 3),
                '18K': round(float(weight_18k), 3),
            },
            'total_count': silver_total_count if metal_param == 'silver' else gold_total_count,
            'total_net_weight': round(float(silver_total_weight), 3) if metal_param == 'silver' else round(float(gold_total_weight), 3),
        }
        cache.set(cache_key, payload, 60)
        return Response(payload)

    @action(detail=False, methods=['get'], url_path='stone-suggestions')
    def stone_suggestions(self, request):
        """
        Returns list of existing gemstone names, purities, and stone rate presets from other products.
        """
        stone_names = list(ProductStone.objects.exclude(stone_name__isnull=True).exclude(stone_name='').values_list('stone_name', flat=True).distinct())
        dia_stone_names = list(DiamondStone.objects.exclude(stone_name__isnull=True).exclude(stone_name='').values_list('stone_name', flat=True).distinct())
        defaults = [
            'Natural Diamond', 'Lab Grown Diamond', 'Moissanite', 'Emerald',
            'Ruby', 'Blue Sapphire', 'Yellow Sapphire', 'Polki', 'Pearl',
            'Cubic Zirconia (CZ)', 'Navratna', 'Topaz', 'Amethyst'
        ]
        all_stones = sorted(list(set(defaults + [str(s).strip() for s in (stone_names + dia_stone_names) if s and str(s).strip()])))

        # Gemstone purities strictly from database saved data
        raw_db_purities = list(ProductStone.objects.exclude(purity__isnull=True).exclude(purity='').values_list('purity', flat=True)) + \
                           list(DiamondStone.objects.exclude(purity__isnull=True).exclude(purity='').values_list('purity', flat=True))
        all_stone_purities = sorted(list(set(str(p).strip() for p in raw_db_purities if p and str(p).strip())))

        # Diamond clarities / qualities strictly from database saved data
        dia_clarities = list(DiamondDetail.objects.exclude(clarity__isnull=True).exclude(clarity='').values_list('clarity', flat=True))
        diamond_qualities = sorted(list(set(str(c).strip() for c in dia_clarities if c and str(c).strip())))

        recent_presets = []
        recent_qs = ProductStone.objects.exclude(stone_name='').values('stone_name', 'purity', 'rate_per_carat', 'flat_rate').distinct()[:60]
        for item in recent_qs:
            recent_presets.append({
                'stone_name': item['stone_name'],
                'purity': item['purity'] or '',
                'rate_per_carat': str(item['rate_per_carat'] or '') if item.get('rate_per_carat') else '',
                'flat_rate': str(item.get('flat_rate') or '') if item.get('flat_rate') else '',
            })

        return Response({
            'success': True,
            'stone_names': all_stones,
            'purities': all_stone_purities,
            'diamond_qualities': diamond_qualities,
            'presets': recent_presets
        })


class LiveRatesProxyView(APIView):
    """
    Returns live jewelry metal rates and price config.
    """
    permission_classes = [AllowAny]

    def get(self, request):
        target_date = request.query_params.get('date')
        cache_key = f"{CACHE_KEY_LIVE_RATES}_{target_date}" if target_date else CACHE_KEY_LIVE_RATES
        fallback_key = f"{CACHE_KEY_LAST_KNOWN}_{target_date}" if target_date else CACHE_KEY_LAST_KNOWN

        cached_data = cache.get(cache_key)
        if cached_data:
            return HttpResponse(cached_data, content_type='application/json')

        metals_url = getattr(settings, 'METALS_API_URL', 'http://metals.bullionkart.com/jewelry_fetch_price')
        params = {}
        if target_date:
            params['date'] = target_date

        try:
            response = requests.get(metals_url, params=params, headers=METALS_REQUEST_HEADERS, timeout=6)
            response.raise_for_status()
            raw_data = response.json()
            enriched_data = enrich_jewelry_rates_payload(raw_data)
            content = json.dumps(enriched_data).encode('utf-8')
            ttl = 86400 if target_date else 30
            cache.set(cache_key, content, timeout=ttl)
            cache.set(fallback_key, content, timeout=86400)
            return HttpResponse(content, content_type='application/json')
        except Exception as e:
            logger.warning(f"Error fetching live rates: {e}")
            fallback_data = cache.get(fallback_key)
            if fallback_data:
                return HttpResponse(fallback_data, content_type='application/json')

            # Minimum fallback rates payload so the frontend never crashes
            fallback_payload = {
                'success': True,
                'rates': {
                    '24K': {'rate_per_gram': 7200, 'rate_per_10g': 72000},
                    '22K': {'rate_per_gram': 6600, 'rate_per_10g': 66000},
                    '18K': {'rate_per_gram': 5400, 'rate_per_10g': 54000},
                    '999': {'rate_per_gram': 85, 'rate_per_10g': 850},
                },
                'price_config': {
                    'gold_22k_pct': 91.67,
                    'gold_18k_pct': 75.00,
                }
            }
            return Response(fallback_payload)


class PriceSettingsView(APIView):
    """
    Get or update SystemSettings and PriceConfig.
    """
    permission_classes = [AllowAny]

    def get(self, request):
        settings_obj = SystemSettings.get_settings()
        price_cfg = PriceConfig.get_config()
        return Response({
            'success': True,
            'system_settings': SystemSettingsSerializer(settings_obj).data,
            'price_config': PriceConfigSerializer(price_cfg).data,
        })

    def post(self, request):
        data = request.data
        settings_obj = SystemSettings.get_settings()
        price_cfg = PriceConfig.get_config()

        if 'gold_custom_duty_pct' in data:
            settings_obj.gold_custom_duty_pct = Decimal(str(data['gold_custom_duty_pct']))
        if 'silver_custom_duty_pct' in data:
            settings_obj.silver_custom_duty_pct = Decimal(str(data['silver_custom_duty_pct']))
        if 'gold_buffer_pct' in data:
            settings_obj.gold_buffer_pct = Decimal(str(data['gold_buffer_pct']))
        if 'silver_buffer_pct' in data:
            settings_obj.silver_buffer_pct = Decimal(str(data['silver_buffer_pct']))
        if 'gst_pct' in data:
            settings_obj.gst_pct = Decimal(str(data['gst_pct']))
        settings_obj.save()

        if 'gold_22k_pct' in data:
            price_cfg.gold_22k_pct = Decimal(str(data['gold_22k_pct']))
        if 'gold_18k_pct' in data:
            price_cfg.gold_18k_pct = Decimal(str(data['gold_18k_pct']))
        price_cfg.save()

        increment_product_cache_version()
        return Response({
            'success': True,
            'message': 'Price settings updated',
            'system_settings': SystemSettingsSerializer(settings_obj).data,
            'price_config': PriceConfigSerializer(price_cfg).data,
        })
