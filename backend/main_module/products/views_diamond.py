import re
from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from rest_framework import viewsets, status, serializers
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.pagination import PageNumberPagination

from .models import (
    Collection,
    DiamondProduct,
    DiamondComponent,
    DiamondStone,
    DiamondDetail,
    BilledDiamondItem,
    Product,
    ProductComponent,
)
from .utils import increment_product_cache_version


# =============================================================================
# SERIALIZERS
# =============================================================================

class DiamondDetailSerializer(serializers.ModelSerializer):
    class Meta:
        model = DiamondDetail
        fields = [
            'id', 'product', 'component', 'shape', 'clarity', 'color',
            'pcs', 'weight', 'rate_per_carat', 'flat_rate', 'price', 'created_at'
        ]
        read_only_fields = ['id', 'product', 'component', 'created_at']


class DiamondStoneSerializer(serializers.ModelSerializer):
    class Meta:
        model = DiamondStone
        fields = [
            'id', 'product', 'component', 'stone_name', 'purity',
            'quantity', 'weight', 'weight_unit', 'rate_per_carat', 'flat_rate',
            'price', 'created_at'
        ]
        read_only_fields = ['id', 'product', 'component', 'created_at']


class DiamondComponentSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(required=False, allow_null=True)
    stones = DiamondStoneSerializer(many=True, required=False)
    diamonds = DiamondDetailSerializer(many=True, required=False)

    class Meta:
        model = DiamondComponent
        fields = [
            'id', 'product', 'tag', 'name', 'component_type', 'metal_type', 'purity',
            'gross_weight', 'weight', 'making_type', 'making_percent', 'making_per_gram',
            'making_flat', 'addon_price', 'huid', 'certificate', 'size',
            'height', 'height_unit', 'width', 'width_unit', 'thickness', 'thickness_unit',
            'order', 'stones', 'diamonds', 'is_billed', 'bill_number', 'billed_at', 'created_at', 'updated_at'
        ]
        read_only_fields = ['product', 'is_billed', 'bill_number', 'billed_at', 'created_at', 'updated_at']

    def validate(self, attrs):
        gwt = attrs.get('gross_weight')
        nwt = attrs.get('weight')
        if gwt is not None and gwt <= 0:
            raise serializers.ValidationError({'gross_weight': 'Gross weight must be greater than 0.'})
        if nwt is not None and nwt <= 0:
            raise serializers.ValidationError({'weight': 'Net weight must be greater than 0.'})
        if gwt is not None and nwt is not None and nwt > gwt:
            raise serializers.ValidationError({'weight': 'Net weight cannot exceed gross weight.'})
        return attrs

    def to_representation(self, instance):
        if not instance or getattr(instance, 'pk', None) is None:
            return {}
        return super().to_representation(instance)


class BilledDiamondItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = BilledDiamondItem
        fields = '__all__'


class DiamondProductSerializer(serializers.ModelSerializer):
    components = DiamondComponentSerializer(many=True, required=False)
    stones = DiamondStoneSerializer(many=True, required=False, read_only=True)
    diamonds = DiamondDetailSerializer(many=True, required=False, read_only=True)
    collections_data = serializers.SerializerMethodField()
    billed_records = BilledDiamondItemSerializer(many=True, required=False, read_only=True)

    class Meta:
        model = DiamondProduct
        fields = [
            'id', 'title', 'tag', 'vendor_code', 'quantity', 'collections', 'collections_data',
            'item', 'metal_type', 'purity', 'gross_weight', 'weight', 'addon_price',
            'certificate', 'size', 'is_checked', 'checked_at', 'is_on_website', 'is_active',
            'images', 'primary_image_url', 'image_status', 'image_metadata',
            'short_description', 'description', 'components', 'stones', 'diamonds',
            'billed_records', 'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_collections_data(self, obj):
        return [{'id': c.id, 'name': c.name, 'slug': c.slug} for c in obj.collections.all()]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        import re
        DIAMOND_TAG_REGEX = re.compile(r'^D-?\d+([A-Za-z]|-\d+)?$', re.IGNORECASE)
        tag = attrs.get('tag')
        components_data = attrs.get('components')
        prod_id = self.instance.id if self.instance else None

        clean_tag = str(tag or '').strip()
        seen_piece_tags = set()
        piece_tags = []

        if components_data:
            for c_idx, c in enumerate(components_data):
                c_tag = str(c.get('tag') or '').strip()
                if not c_tag or c_tag.upper() in ['D', 'D-']:
                    continue
                if not DIAMOND_TAG_REGEX.match(c_tag):
                    raise serializers.ValidationError({
                        'tag': f"Invalid format for piece tag '{c_tag}'. Diamond piece tags must start with D followed by numbers (e.g. D-101, D-101A, D-101-1)."
                    })
                c_tag_upper = c_tag.upper()
                if c_tag_upper in seen_piece_tags:
                    raise serializers.ValidationError({
                        'tag': f"Duplicate Tag Code '{c_tag}' detected across pieces in this product. Each piece tag must be unique."
                    })
                seen_piece_tags.add(c_tag_upper)
                piece_tags.append((c_tag, c_idx + 1))

        # Check top-level tag
        if clean_tag and clean_tag.upper() not in ['D', 'D-']:
            if not DIAMOND_TAG_REGEX.match(clean_tag):
                raise serializers.ValidationError({
                    'tag': f"Invalid format for tag code '{clean_tag}'. Diamond tags must start with D followed by numbers (e.g. D-101, D-101A, D-101-1)."
                })
            dp_qs = DiamondProduct.objects.filter(tag__iexact=clean_tag)
            if prod_id:
                dp_qs = dp_qs.exclude(id=prod_id)
            if dp_qs.exists():
                conflict = dp_qs.first()
                raise serializers.ValidationError({
                    'tag': f"Tag code '{clean_tag}' is already in use by Diamond Product #{conflict.id}."
                })

            dc_qs = DiamondComponent.objects.filter(tag__iexact=clean_tag)
            if prod_id:
                dc_qs = dc_qs.exclude(product_id=prod_id)
            if dc_qs.exists():
                conflict = dc_qs.first()
                raise serializers.ValidationError({
                    'tag': f"Tag code '{clean_tag}' is already used by a piece in Diamond Product #{conflict.product_id}."
                })

            # Cross-check general products
            from .models import Product, ProductComponent
            p_qs = Product.objects.filter(tag__iexact=clean_tag)
            if p_qs.exists():
                conflict = p_qs.first()
                raise serializers.ValidationError({
                    'tag': f"Tag code '{clean_tag}' is already in use by Product #{conflict.id}."
                })
            pc_qs = ProductComponent.objects.filter(tag__iexact=clean_tag)
            if pc_qs.exists():
                conflict = pc_qs.first()
                raise serializers.ValidationError({
                    'tag': f"Tag code '{clean_tag}' is already used by a piece in Product #{conflict.product_id}."
                })

        # Check piece tags
        for p_tag, piece_no in piece_tags:
            dp_qs = DiamondProduct.objects.filter(tag__iexact=p_tag)
            if prod_id:
                dp_qs = dp_qs.exclude(id=prod_id)
            if dp_qs.exists():
                conflict = dp_qs.first()
                raise serializers.ValidationError({
                    'tag': f"Piece #{piece_no} tag code '{p_tag}' is already used by Diamond Product #{conflict.id}."
                })

            dc_qs = DiamondComponent.objects.filter(tag__iexact=p_tag)
            if prod_id:
                dc_qs = dc_qs.exclude(product_id=prod_id)
            if dc_qs.exists():
                conflict = dc_qs.first()
                raise serializers.ValidationError({
                    'tag': f"Piece #{piece_no} tag code '{p_tag}' is already used by a piece in Diamond Product #{conflict.product_id}."
                })

            from .models import Product, ProductComponent
            p_qs = Product.objects.filter(tag__iexact=p_tag)
            if p_qs.exists():
                conflict = p_qs.first()
                raise serializers.ValidationError({
                    'tag': f"Piece #{piece_no} tag code '{p_tag}' is already used by Product #{conflict.id}."
                })
            pc_qs = ProductComponent.objects.filter(tag__iexact=p_tag)
            if pc_qs.exists():
                conflict = pc_qs.first()
                raise serializers.ValidationError({
                    'tag': f"Piece #{piece_no} tag code '{p_tag}' is already used by a piece in Product #{conflict.product_id}."
                })

        return attrs

    def create(self, validated_data):
        components_data = validated_data.pop('components', [])
        collections = validated_data.pop('collections', [])

        with transaction.atomic():
            product = DiamondProduct.objects.create(**validated_data)
            if collections:
                product.collections.set(collections)

            for comp_idx, comp_dict in enumerate(components_data):
                stones_data = comp_dict.pop('stones', [])
                diamonds_data = comp_dict.pop('diamonds', [])
                comp_dict['order'] = comp_idx
                comp = DiamondComponent.objects.create(product=product, **comp_dict)

                for st in stones_data:
                    DiamondStone.objects.create(product=product, component=comp, **st)

                for dm in diamonds_data:
                    DiamondDetail.objects.create(product=product, component=comp, **dm)

            product.sync_aggregate_fields()
            increment_product_cache_version()

        return product

    def update(self, instance, validated_data):
        components_data = validated_data.pop('components', None)
        collections = validated_data.pop('collections', None)

        with transaction.atomic():
            for attr, val in validated_data.items():
                setattr(instance, attr, val)
            instance.save()

            if collections is not None:
                instance.collections.set(collections)

            if components_data is not None:
                existing_comps = {c.id: c for c in instance.components.all()}
                incoming_ids = set()
                for c_data in components_data:
                    cid = c_data.get('id')
                    if cid:
                        try:
                            incoming_ids.add(int(cid))
                        except (ValueError, TypeError):
                            pass

                # Delete only unbilled components that were removed
                for cid, comp in existing_comps.items():
                    if not getattr(comp, 'is_billed', False):
                        if cid not in incoming_ids:
                            comp.delete()

                for comp_idx, comp_dict in enumerate(components_data):
                    c_id = comp_dict.get('id')
                    existing_comp = existing_comps.get(int(c_id)) if c_id else None

                    # If billed, preserve as-is, just update order
                    if existing_comp and getattr(existing_comp, 'is_billed', False):
                        existing_comp.order = comp_dict.get('order', comp_idx)
                        existing_comp.save(update_fields=['order'])
                        continue

                    stones_data = comp_dict.pop('stones', [])
                    diamonds_data = comp_dict.pop('diamonds', [])
                    comp_dict['order'] = comp_idx

                    clean_dict = {k: v for k, v in comp_dict.items() if k not in ('id', 'is_billed', 'bill_number', 'billed_at', 'created_at', 'updated_at', 'product')}
                    if existing_comp:
                        for k, v in clean_dict.items():
                            setattr(existing_comp, k, v)
                        existing_comp.save()
                        comp = existing_comp
                        comp.stones.all().delete()
                        comp.diamonds.all().delete()
                    else:
                        comp = DiamondComponent.objects.create(product=instance, **clean_dict)

                    for st in stones_data:
                        DiamondStone.objects.create(product=instance, component=comp, **st)

                    for dm in diamonds_data:
                        DiamondDetail.objects.create(product=instance, component=comp, **dm)

            instance.sync_aggregate_fields()
            increment_product_cache_version()

        if hasattr(instance, '_prefetched_objects_cache'):
            instance._prefetched_objects_cache.clear()
        instance.refresh_from_db()
        return instance


# =============================================================================
# PAGINATION
# =============================================================================

class DiamondPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 200

    def get_paginated_response(self, data):
        return Response({
            'success': True,
            'count': self.page.paginator.count,
            'total_pages': self.page.paginator.num_pages,
            'current_page': self.page.number,
            'results': data
        })


# =============================================================================
# VIEWSET
# =============================================================================

class DiamondProductListSerializer(DiamondProductSerializer):
    """Lightweight list serializer that omits heavy image/description payloads."""
    class Meta(DiamondProductSerializer.Meta):
        fields = [
            'id', 'title', 'tag', 'vendor_code', 'quantity', 'collections', 'collections_data',
            'item', 'metal_type', 'purity', 'gross_weight', 'weight', 'addon_price',
            'certificate', 'size', 'is_checked', 'checked_at', 'is_on_website', 'is_active',
            'image_status', 'components', 'stones', 'diamonds',
            'billed_records', 'created_at', 'updated_at'
        ]


class DiamondProductViewSet(viewsets.ModelViewSet):
    queryset = DiamondProduct.objects.filter(is_active=True).prefetch_related(
        'collections',
        'components',
        'components__stones',
        'components__diamonds',
        'stones',
        'diamonds',
        'billed_records'
    ).order_by('id')
    serializer_class = DiamondProductSerializer
    pagination_class = DiamondPagination
    permission_classes = [AllowAny]

    def get_serializer_class(self):
        if getattr(self, 'action', None) == 'list':
            return DiamondProductListSerializer
        return DiamondProductSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        if getattr(self, 'action', None) == 'list':
            qs = qs.defer('images', 'primary_image_url', 'image_metadata', 'short_description', 'description')
        params = self.request.query_params

        # General search (tag, vendor_code, title, huid, item, certificate)
        q = params.get('q') or params.get('search')
        if q:
            q_val = q.strip().lower()
            matched_ids = []
            for p in qs:
                haystack = [
                    p.tag or '',
                    p.vendor_code or '',
                    p.title or '',
                    p.item or '',
                    p.certificate or '',
                ]
                for c in p.components.all():
                    haystack.append(c.huid or '')
                    haystack.append(c.tag or '')
                for d in p.diamonds.all():
                    haystack.append(d.shape or '')
                if any(q_val in h.lower() for h in haystack if h):
                    matched_ids.append(p.id)
            qs = qs.filter(id__in=matched_ids)

        # Specific filters
        tag = params.get('tag')
        if tag:
            t_val = tag.strip().lower()
            matched_ids = [
                p.id for p in qs
                if t_val in (p.tag or '').lower() or any(t_val in (c.tag or '').lower() for c in p.components.all())
            ]
            qs = qs.filter(id__in=matched_ids)

        item = params.get('item')
        if item:
            i_val = item.strip().lower()
            qs = qs.filter(id__in=[p.id for p in qs if (p.item or '').strip().lower() == i_val])

        purity = params.get('purity')
        if purity:
            p_val = purity.strip().lower()
            qs = qs.filter(id__in=[p.id for p in qs if (p.purity or '').strip().lower() == p_val])

        collection_id = params.get('collection') or params.get('collection_id')
        if collection_id:
            qs = qs.filter(collections__id=collection_id)

        shape = params.get('shape')
        if shape:
            s_val = shape.strip().lower()
            qs = qs.filter(id__in=[
                p.id for p in qs
                if any((d.shape or '').strip().lower() == s_val for d in p.diamonds.all())
            ])

        certificate = params.get('certificate')
        if certificate:
            qs = qs.filter(certificate__iexact=certificate.strip())

        is_checked = params.get('is_checked')
        if is_checked is not None and is_checked != '':
            if is_checked.lower() in ('true', '1'):
                qs = qs.filter(is_checked=True)
            elif is_checked.lower() in ('false', '0'):
                qs = qs.filter(is_checked=False)

        is_on_website = params.get('is_on_website')
        if is_on_website is not None and is_on_website != '':
            if is_on_website.lower() in ('true', '1'):
                qs = qs.filter(is_on_website=True)
            elif is_on_website.lower() in ('false', '0'):
                qs = qs.filter(is_on_website=False)

        return qs.order_by('id')

    @action(detail=False, methods=['get'], url_path='next-tag')
    def next_tag(self, request):
        """Returns the next suggested diamond tag starting with D (e.g. D-101)"""
        tag = DiamondProduct.generate_next_tag()
        return Response({'success': True, 'tag': tag, 'next_tag': tag})

    @action(detail=False, methods=['get', 'post'], url_path='check-tag')
    def check_tag(self, request):
        """Validates if tag code is unique across all products and components (General and Diamond)"""
        tag = request.GET.get('tag') or request.data.get('tag')
        exclude_id = request.GET.get('exclude_id') or request.data.get('exclude_id')

        if not tag:
            return Response({'success': True, 'exists': False, 'unique': True, 'tag': '', 'message': 'No tag provided'})

        tag_clean = str(tag).strip()
        import re
        DIAMOND_TAG_REGEX = re.compile(r'^D-?\d+([A-Za-z]|-\d+)?$', re.IGNORECASE)
        if not DIAMOND_TAG_REGEX.match(tag_clean):
            return Response({
                'success': True,
                'exists': False,
                'unique': False,
                'is_unique': False,
                'valid': False,
                'tag': tag_clean,
                'message': 'Invalid format. Diamond tag code must start with D followed by numbers (e.g. D-101, D-101A, D-101-1).'
            })

        qs = DiamondProduct.objects.filter(tag__iexact=tag_clean)
        if exclude_id:
            try:
                qs = qs.exclude(id=int(exclude_id))
            except (ValueError, TypeError):
                pass

        exists = qs.exists()
        existing_info = None
        msg = 'Tag is available'

        if exists:
            p = qs.first()
            existing_info = {
                'id': p.id,
                'tag': p.tag,
                'title': p.title or p.item or f"Diamond #{p.id}",
                'purity': p.purity,
                'gross_weight': float(p.gross_weight or 0),
                'weight': float(p.weight or 0),
            }
            msg = f"Duplicate tag '{tag_clean}' already assigned to Diamond #{existing_info['id']}"
        else:
            # Check DiamondComponent
            comp_qs = DiamondComponent.objects.filter(tag__iexact=tag_clean).select_related('product')
            if exclude_id:
                try:
                    comp_qs = comp_qs.exclude(product_id=int(exclude_id))
                except (ValueError, TypeError):
                    pass
            if comp_qs.exists():
                exists = True
                d_comp = comp_qs.first()
                dp = d_comp.product
                existing_info = {
                    'id': dp.id if dp else d_comp.id,
                    'tag': d_comp.tag,
                    'title': dp.title if dp else f"Diamond Component #{d_comp.id}",
                    'purity': d_comp.purity,
                    'gross_weight': float(d_comp.gross_weight or 0),
                    'weight': float(d_comp.weight or 0),
                }
                msg = f"Duplicate tag '{tag_clean}' assigned to Diamond Component in #{dp.id if dp else ''}"
            else:
                # Cross-check general Product
                g_qs = Product.objects.filter(tag__iexact=tag_clean)
                if g_qs.exists():
                    exists = True
                    gp = g_qs.first()
                    existing_info = {
                        'id': gp.id,
                        'tag': gp.tag,
                        'title': gp.title or gp.item or f"Product #{gp.id}",
                        'purity': gp.purity,
                        'gross_weight': float(gp.gross_weight or 0),
                        'weight': float(gp.weight or 0),
                    }
                    msg = f"Duplicate tag '{tag_clean}' already assigned to Product #{gp.id}"
                else:
                    # Cross-check general ProductComponent
                    gc_qs = ProductComponent.objects.filter(tag__iexact=tag_clean).select_related('product')
                    if gc_qs.exists():
                        exists = True
                        gc = gc_qs.first()
                        gp = gc.product
                        existing_info = {
                            'id': gp.id if gp else gc.id,
                            'tag': gc.tag,
                            'title': gp.title if gp else f"Component #{gc.id}",
                            'purity': gc.purity,
                            'gross_weight': float(gc.gross_weight or 0),
                            'weight': float(gc.weight or 0),
                        }
                        msg = f"Duplicate tag '{tag_clean}' assigned to Component in Product #{gp.id if gp else ''}"

        return Response({
            'success': True,
            'exists': exists,
            'unique': not exists,
            'tag': tag_clean,
            'message': msg,
            'duplicate_product': existing_info
        })

    @action(detail=False, methods=['get', 'post'], url_path='check-huid')
    def check_huid(self, request):
        """Validates HUID uniqueness across all products (Diamond and General)"""
        huid = request.GET.get('huid') or request.data.get('huid')
        exclude_product_id = request.GET.get('exclude_product_id') or request.data.get('exclude_product_id')

        if not huid:
            return Response({'success': True, 'exists': False, 'unique': True, 'huid': '', 'message': 'No HUID provided'})

        huid_clean = str(huid).strip().upper()

        # Check DiamondComponent
        candidates = DiamondComponent.objects.exclude(huid__isnull=True).exclude(huid='').select_related('product')
        if exclude_product_id:
            try:
                candidates = candidates.exclude(product_id=int(exclude_product_id))
            except (ValueError, TypeError):
                pass

        conflict = None
        for cand in candidates:
            tokens = [t.strip().upper() for t in (cand.huid or '').replace(';', ',').split(',') if t.strip()]
            if huid_clean in tokens:
                conflict = cand
                break

        if conflict and conflict.product:
            prod = conflict.product
            msg = f"HUID '{huid_clean}' is already assigned to Diamond #{prod.id} ({prod.tag})"
            return Response({
                'success': True,
                'exists': True,
                'unique': False,
                'huid': huid_clean,
                'message': msg,
                'product_id': prod.id,
                'product_tag': prod.tag
            })

        # Cross-check general ProductComponent
        gen_candidates = ProductComponent.objects.exclude(huid__isnull=True).exclude(huid='').select_related('product')
        g_conflict = None
        for cand in gen_candidates:
            tokens = [t.strip().upper() for t in (cand.huid or '').replace(';', ',').split(',') if t.strip()]
            if huid_clean in tokens:
                g_conflict = cand
                break

        if g_conflict and g_conflict.product:
            prod = g_conflict.product
            msg = f"HUID '{huid_clean}' is already assigned to Product #{prod.id} ({prod.tag})"
            return Response({
                'success': True,
                'exists': True,
                'unique': False,
                'huid': huid_clean,
                'message': msg,
                'product_id': prod.id,
                'product_tag': prod.tag
            })

        return Response({
            'success': True,
            'exists': False,
            'unique': True,
            'huid': huid_clean,
            'message': 'HUID is available'
        })

    @action(detail=True, methods=['post', 'patch'], url_path='toggle-checked')
    def toggle_checked(self, request, pk=None):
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

    @action(detail=False, methods=['post'], url_path='bulk-push-website')
    def bulk_push_website(self, request):
        ids = request.data.get('product_ids', [])
        is_on_web = bool(request.data.get('is_on_website', True))
        if not ids:
            return Response({'error': 'No product IDs provided'}, status=status.HTTP_400_BAD_REQUEST)
        from .website_sync import push_products_to_website, remove_products_from_website
        prods = list(DiamondProduct.objects.filter(id__in=ids))
        if is_on_web:
            result = push_products_to_website(prods, request=request, update_db=True)
        else:
            result = remove_products_from_website(prods, request=request, update_db=True)
        return Response(result)

    @action(detail=False, methods=['post'], url_path='verify-website-existence')
    def verify_website_existence(self, request):
        ids = request.data.get('ids') or request.data.get('product_ids') or []
        tags = request.data.get('tags') or []
        from .website_sync import verify_products_existence_on_website
        items = ids if ids else (tags if tags else DiamondProduct.objects.filter(is_active=True))
        result = verify_products_existence_on_website(items, request=request, update_db=True)
        return Response(result)

    @action(detail=False, methods=['get'], url_path='filter-options')
    def filter_options(self, request):
        items = list(DiamondProduct.objects.filter(is_active=True).values_list('item', flat=True).distinct())
        items = [i for i in items if i]

        shapes = list(DiamondDetail.objects.values_list('shape', flat=True).distinct())
        shapes = [s for s in shapes if s]

        certificates = list(DiamondProduct.objects.filter(is_active=True).values_list('certificate', flat=True).distinct())
        certificates = [c for c in certificates if c]

        collections = list(Collection.objects.values('id', 'name', 'slug'))

        return Response({
            'success': True,
            'items': sorted(set(items)),
            'shapes': sorted(set(shapes)),
            'certificates': sorted(set(certificates)),
            'purities': ['18K', '14K'],
            'collections': collections
        })
