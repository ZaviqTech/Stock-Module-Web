from decimal import Decimal
from django.db import transaction
from rest_framework import serializers
from .models import Collection, Category, Brand, Product, ProductComponent, ProductStone, SystemSettings, PriceConfig, BilledItem, DailyMetalRate

def get_product_billed_records(obj):
    records = []
    if hasattr(obj, 'billed_records'):
        try:
            records = list(obj.billed_records.all().order_by('-created_at'))
        except Exception:
            records = []
    
    if not records and getattr(obj, 'tag', None):
        try:
            records = list(BilledItem.objects.filter(tag__iexact=str(obj.tag).strip()).order_by('-created_at'))
        except Exception:
            records = []

    return [
        {
            'id': r.id,
            'bill_number': r.bill_number,
            'tag': r.tag,
            'phone_number': r.phone_number or '',
            'quantity': r.quantity or 1,
            'created_at': r.created_at.strftime('%Y-%m-%d %H:%M:%S') if r.created_at else None,
        }
        for r in records
    ]

class ProductStoneSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(required=False, allow_null=True)
    stone_name = serializers.CharField(max_length=100, required=False, default='Stone', allow_blank=True)
    quantity = serializers.IntegerField(required=False, default=1, allow_null=True)
    weight = serializers.DecimalField(max_digits=10, decimal_places=3, required=False, default=Decimal('0.000'), allow_null=True)
    weight_unit = serializers.CharField(max_length=5, required=False, default='cts', allow_blank=True, allow_null=True)
    rate_per_carat = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True, default=Decimal('0.00'))
    flat_rate = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True, default=Decimal('0.00'))
    price = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=Decimal('0.00'), allow_null=True)

    class Meta:
        model = ProductStone
        fields = ['id', 'stone_name', 'purity', 'quantity', 'weight', 'weight_unit', 'rate_per_carat', 'flat_rate', 'price', 'component', 'created_at']
        read_only_fields = ['created_at']

    def to_representation(self, instance):
        if not instance or getattr(instance, 'pk', None) is None:
            return {}
        return super().to_representation(instance)

    def to_internal_value(self, data):
        if isinstance(data, dict):
            data = data.copy()
            for dec_field in ['weight', 'rate_per_carat', 'flat_rate', 'price']:
                v = data.get(dec_field)
                if v is None or str(v).strip() == '' or str(v).strip().lower() in ('none', 'null'):
                    data[dec_field] = Decimal('0.000' if dec_field == 'weight' else '0.00')
            q = data.get('quantity')
            if q is None or str(q).strip() == '' or str(q).strip().lower() in ('none', 'null'):
                data['quantity'] = 1
            sn = data.get('stone_name')
            if sn is None or str(sn).strip() == '':
                data['stone_name'] = 'Stone'
        return super().to_internal_value(data)

    def validate(self, attrs):
        if attrs.get('weight') is None:
            attrs['weight'] = Decimal('0.000')
        if attrs.get('quantity') is None or attrs.get('quantity') <= 0:
            attrs['quantity'] = 1
        if attrs.get('rate_per_carat') is None:
            attrs['rate_per_carat'] = Decimal('0.00')
        if attrs.get('flat_rate') is None:
            attrs['flat_rate'] = Decimal('0.00')
        if attrs.get('price') is None:
            attrs['price'] = Decimal('0.00')
        if not attrs.get('stone_name'):
            attrs['stone_name'] = 'Stone'
        return attrs

class ProductComponentSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(required=False, allow_null=True)
    name = serializers.CharField(max_length=150, required=False, allow_blank=True, default='Piece')
    stones = ProductStoneSerializer(many=True, required=False)
    component_type = serializers.CharField(max_length=50, required=False, default='other', allow_blank=True)
    gross_weight = serializers.DecimalField(max_digits=10, decimal_places=3, required=False, default=Decimal('0.000'), allow_null=True)
    weight = serializers.DecimalField(max_digits=10, decimal_places=3, required=False, default=Decimal('0.000'), allow_null=True)
    addon_price = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=Decimal('0.00'), allow_null=True)
    making_charge_percent = serializers.DecimalField(max_digits=5, decimal_places=2, required=False, default=Decimal('0.00'), allow_null=True)
    metal_type = serializers.CharField(max_length=15, required=False, default='gold', allow_blank=True, allow_null=True)
    purity = serializers.CharField(max_length=50, required=False, allow_blank=True, allow_null=True)
    huid = serializers.CharField(max_length=50, required=False, allow_blank=True, allow_null=True)
    tag = serializers.CharField(max_length=100, required=False, allow_blank=True, allow_null=True)
    height = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, allow_null=True)
    height_unit = serializers.CharField(max_length=10, required=False, default='mm', allow_blank=True, allow_null=True)
    width = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, allow_null=True)
    width_unit = serializers.CharField(max_length=10, required=False, default='mm', allow_blank=True, allow_null=True)
    thickness = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, allow_null=True)
    thickness_unit = serializers.CharField(max_length=10, required=False, default='mm', allow_blank=True, allow_null=True)
    making_charge_type = serializers.CharField(max_length=10, required=False, default='flat', allow_blank=True, allow_null=True)
    sizes = serializers.ListField(required=False, allow_empty=True, default=list)

    class Meta:
        model = ProductComponent
        fields = [
            'id', 'tag', 'name', 'component_type', 'metal_type', 'purity', 'huid',
            'gross_weight', 'weight', 'height', 'height_unit', 'width', 'width_unit',
            'thickness', 'thickness_unit', 'making_charge_type', 'making_charge_percent', 'addon_price',
            'sizes', 'order', 'stones', 'is_billed', 'bill_number', 'billed_at', 'created_at', 'updated_at'
        ]
        read_only_fields = ['is_billed', 'bill_number', 'billed_at', 'created_at', 'updated_at']

    def to_representation(self, instance):
        if not instance or getattr(instance, 'pk', None) is None:
            return {}
        return super().to_representation(instance)

    def to_internal_value(self, data):
        if isinstance(data, dict):
            data = data.copy()
            # If weight is None/empty, default to 0.000
            w = data.get('weight')
            if w is None or str(w).strip() == '' or str(w).strip().lower() in ('none', 'null'):
                data['weight'] = Decimal('0.000')

            # If gross_weight is None/empty, default to weight or 0.000
            gw = data.get('gross_weight')
            if gw is None or str(gw).strip() == '' or str(gw).strip().lower() in ('none', 'null'):
                data['gross_weight'] = data.get('weight') or Decimal('0.000')

            ap = data.get('addon_price')
            if ap is None or str(ap).strip() == '' or str(ap).strip().lower() in ('none', 'null'):
                data['addon_price'] = Decimal('0.00')

            mcp = data.get('making_charge_percent')
            if mcp is None or str(mcp).strip() == '' or str(mcp).strip().lower() in ('none', 'null'):
                data['making_charge_percent'] = Decimal('0.00')

            raw_name = str(data.get('name') or '').strip()
            raw_type = str(data.get('component_type', '')).lower().strip()
            ctype_mapping = {
                'necklaces': 'necklace',
                'necklace': 'necklace',
                'bangles': 'bangle',
                'bangle': 'bangle',
                'bracelets': 'bracelet',
                'bracelet': 'bracelet',
                'earrings': 'earring',
                'earring': 'earring',
                'rings': 'ring',
                'ring': 'ring',
                'pendants': 'pendant',
                'pendant': 'pendant',
                'chains': 'chain',
                'chain': 'chain',
                'maang_tikka': 'maang_tikka',
                'maang tikka': 'maang_tikka',
                'other': 'other',
            }
            if raw_type in ctype_mapping:
                data['component_type'] = ctype_mapping[raw_type]
            elif not raw_type:
                data['component_type'] = 'other'
            else:
                data['component_type'] = raw_type
            if not raw_name:
                data['name'] = str(data['component_type']).replace('_', ' ').capitalize() if data.get('component_type') else 'Piece'
        return super().to_internal_value(data)

    def validate(self, attrs):
        if attrs.get('weight') is None:
            attrs['weight'] = Decimal('0.000')
        if attrs.get('gross_weight') is None:
            attrs['gross_weight'] = attrs.get('weight') or Decimal('0.000')
        if attrs.get('addon_price') is None:
            attrs['addon_price'] = Decimal('0.00')
        if attrs.get('making_charge_percent') is None:
            attrs['making_charge_percent'] = Decimal('0.00')
        if not attrs.get('metal_type') or attrs.get('metal_type') not in ('gold', 'silver', 'platinum'):
            attrs['metal_type'] = 'gold'
        if not attrs.get('making_charge_type') or attrs.get('making_charge_type') not in ('flat', 'percent', 'both'):
            attrs['making_charge_type'] = 'flat'
        if not attrs.get('name'):
            ctype = attrs.get('component_type') or 'other'
            attrs['name'] = ctype.replace('_', ' ').capitalize()

        gwt = attrs.get('gross_weight')
        nwt = attrs.get('weight')
        if gwt is not None and gwt <= 0:
            raise serializers.ValidationError({'gross_weight': 'Gross weight must be greater than 0.'})
        if nwt is not None and nwt <= 0:
            raise serializers.ValidationError({'weight': 'Net weight must be greater than 0.'})
        if gwt is not None and nwt is not None and nwt > gwt:
            raise serializers.ValidationError({'weight': 'Net weight cannot exceed gross weight.'})

        return attrs

def _validate_components_and_stones_huids(product_id, components_data):
    if not components_data:
        return
    seen_huids = set()
    for c in components_data:
        huid_raw = c.get('huid')
        if not huid_raw:
            continue
        # Support single or multiple comma-separated HUIDs (e.g. for earrings pair: KURP8E, KURP8F)
        raw_parts = [h.strip().upper() for h in str(huid_raw).replace(';', ',').split(',') if h.strip()]
        for huid_clean in raw_parts:
            if huid_clean in seen_huids:
                raise serializers.ValidationError({
                    'huid': f"Duplicate HUID '{huid_clean}' detected across pieces in this product. Each piece must have a unique HUID."
                })
            seen_huids.add(huid_clean)

            # Query non-empty HUID components and verify exact token equality after decryption
            candidates = ProductComponent.objects.exclude(huid__isnull=True).exclude(huid='').select_related('product')
            if product_id:
                candidates = candidates.exclude(product_id=product_id)

            conflict = None
            for cand in candidates:
                cand_tokens = [tok.strip().upper() for tok in (cand.huid or '').replace(';', ',').split(',') if tok.strip()]
                if huid_clean in cand_tokens:
                    conflict = cand
                    break

            if conflict and conflict.product:
                other_p = conflict.product
                other_title = other_p.tag or other_p.title or f"Product #{other_p.id}"
                raise serializers.ValidationError({
                    'huid': f"HUID '{huid_clean}' is already assigned to {other_title}. HUID must be unique across all products."
                })


def _validate_product_and_components_tags(product_id, tag, components_data):
    """
    Validate uniqueness of Product Tag and Component Piece Tags across:
    - Sibling pieces inside the current product
    - Existing Product & ProductComponent records (excluding product_id)
    - Existing DiamondProduct & DiamondComponent records
    """
    from .models import DiamondProduct, DiamondComponent

    clean_tag = str(tag or '').strip()
    seen_piece_tags = set()
    piece_tags = []

    if components_data:
        for c_idx, c in enumerate(components_data):
            c_tag = str(c.get('tag') or '').strip()
            if not c_tag:
                continue
            c_tag_upper = c_tag.upper()
            if c_tag_upper in seen_piece_tags:
                raise serializers.ValidationError({
                    'tag': f"Duplicate Tag Code '{c_tag}' detected across pieces in this product. Each piece tag must be unique."
                })
            seen_piece_tags.add(c_tag_upper)
            piece_tags.append((c_tag, c_idx + 1))

    # 1. Validate top-level Product Tag
    if clean_tag:
        # Check against Product
        p_qs = Product.objects.filter(tag__iexact=clean_tag)
        if product_id:
            p_qs = p_qs.exclude(id=product_id)
        if p_qs.exists():
            conflict = p_qs.first()
            raise serializers.ValidationError({
                'tag': f"Tag code '{clean_tag}' is already in use by Product #{conflict.id} ({conflict.title or conflict.item or 'Item'})."
            })

        # Check against ProductComponent
        pc_qs = ProductComponent.objects.filter(tag__iexact=clean_tag)
        if product_id:
            pc_qs = pc_qs.exclude(product_id=product_id)
        if pc_qs.exists():
            conflict = pc_qs.first()
            raise serializers.ValidationError({
                'tag': f"Tag code '{clean_tag}' is already used by a component piece in Product #{conflict.product_id}."
            })

        # Check against DiamondProduct & DiamondComponent
        dp_qs = DiamondProduct.objects.filter(tag__iexact=clean_tag)
        if dp_qs.exists():
            conflict = dp_qs.first()
            raise serializers.ValidationError({
                'tag': f"Tag code '{clean_tag}' is already in use by Diamond Product #{conflict.id} ({conflict.title or conflict.item or 'Diamond'})."
            })
        dc_qs = DiamondComponent.objects.filter(tag__iexact=clean_tag)
        if dc_qs.exists():
            conflict = dc_qs.first()
            raise serializers.ValidationError({
                'tag': f"Tag code '{clean_tag}' is already used by a piece in Diamond Product #{conflict.product_id}."
            })

    # 2. Validate Component Piece Tags
    for p_tag, piece_no in piece_tags:
        # Check against Product
        p_qs = Product.objects.filter(tag__iexact=p_tag)
        if product_id:
            p_qs = p_qs.exclude(id=product_id)
        if p_qs.exists():
            conflict = p_qs.first()
            raise serializers.ValidationError({
                'tag': f"Piece #{piece_no} tag code '{p_tag}' is already used as a product tag on Product #{conflict.id}."
            })

        # Check against ProductComponent
        pc_qs = ProductComponent.objects.filter(tag__iexact=p_tag)
        if product_id:
            pc_qs = pc_qs.exclude(product_id=product_id)
        if pc_qs.exists():
            conflict = pc_qs.first()
            raise serializers.ValidationError({
                'tag': f"Piece #{piece_no} tag code '{p_tag}' is already used by a component piece in Product #{conflict.product_id}."
            })

        # Check against DiamondProduct & DiamondComponent
        dp_qs = DiamondProduct.objects.filter(tag__iexact=p_tag)
        if dp_qs.exists():
            conflict = dp_qs.first()
            raise serializers.ValidationError({
                'tag': f"Piece #{piece_no} tag code '{p_tag}' is already used by Diamond Product #{conflict.id}."
            })
        dc_qs = DiamondComponent.objects.filter(tag__iexact=p_tag)
        if dc_qs.exists():
            conflict = dc_qs.first()
            raise serializers.ValidationError({
                'tag': f"Piece #{piece_no} tag code '{p_tag}' is already used by a piece in Diamond Product #{conflict.product_id}."
            })

def _validate_tags_uniqueness(product_id, main_tag, components_data):
    """
    Ensure tag codes are globally unique across Product, ProductComponent, DiamondProduct, DiamondComponent,
    and unique among pieces within this submission.
    """
    seen_tags = set()
    cleaned_main_tag = str(main_tag or '').strip()
    if cleaned_main_tag:
        seen_tags.add(cleaned_main_tag.upper())
        # Check against existing Products
        p_qs = Product.objects.filter(tag__iexact=cleaned_main_tag)
        if product_id:
            p_qs = p_qs.exclude(id=product_id)
        if p_qs.exists():
            conflict = p_qs.first()
            raise serializers.ValidationError({'tag': f"Tag code '{cleaned_main_tag}' already exists on Item #{conflict.id} ({conflict.tag})."})

        # Check against existing ProductComponents
        pc_qs = ProductComponent.objects.filter(tag__iexact=cleaned_main_tag)
        if product_id:
            pc_qs = pc_qs.exclude(product_id=product_id)
        if pc_qs.exists():
            conflict = pc_qs.first()
            prod_id_label = f" #{conflict.product_id}" if conflict.product_id else ""
            raise serializers.ValidationError({'tag': f"Tag code '{cleaned_main_tag}' is already assigned to a piece in Product{prod_id_label}."})

        # Check against DiamondProduct & DiamondComponent
        dp_qs = DiamondProduct.objects.filter(tag__iexact=cleaned_main_tag)
        if dp_qs.exists():
            conflict = dp_qs.first()
            raise serializers.ValidationError({'tag': f"Tag code '{cleaned_main_tag}' already exists on Diamond #{conflict.id}."})
        dc_qs = DiamondComponent.objects.filter(tag__iexact=cleaned_main_tag)
        if dc_qs.exists():
            conflict = dc_qs.first()
            raise serializers.ValidationError({'tag': f"Tag code '{cleaned_main_tag}' already exists on a Diamond piece #{conflict.id}."})

    if components_data:
        for idx, c in enumerate(components_data):
            c_tag = str(c.get('tag') or '').strip()
            if not c_tag:
                continue
            c_tag_upper = c_tag.upper()
            if c_tag_upper in seen_tags:
                raise serializers.ValidationError({
                    'components': f"Duplicate tag code '{c_tag}' detected. Each piece and set must have a unique tag code."
                })
            seen_tags.add(c_tag_upper)

            # Check against other Products
            p_qs = Product.objects.filter(tag__iexact=c_tag)
            if product_id:
                p_qs = p_qs.exclude(id=product_id)
            if p_qs.exists():
                conflict = p_qs.first()
                raise serializers.ValidationError({
                    'components': f"Piece tag '{c_tag}' is already assigned to Product #{conflict.id} ({conflict.tag})."
                })

            # Check against other ProductComponents
            c_id = c.get('id')
            pc_qs = ProductComponent.objects.filter(tag__iexact=c_tag)
            if product_id:
                pc_qs = pc_qs.exclude(product_id=product_id)
            elif c_id:
                pc_qs = pc_qs.exclude(id=c_id)
            if pc_qs.exists():
                conflict = pc_qs.first()
                prod_label = f" #{conflict.product_id}" if conflict.product_id else ""
                raise serializers.ValidationError({
                    'components': f"Piece tag '{c_tag}' is already assigned to a piece in Product{prod_label}."
                })

            # Check against DiamondProduct & DiamondComponent
            dp_qs = DiamondProduct.objects.filter(tag__iexact=c_tag)
            if dp_qs.exists():
                conflict = dp_qs.first()
                raise serializers.ValidationError({
                    'components': f"Piece tag '{c_tag}' already exists on Diamond #{conflict.id}."
                })
            dc_qs = DiamondComponent.objects.filter(tag__iexact=c_tag)
            if dc_qs.exists():
                conflict = dc_qs.first()
                raise serializers.ValidationError({
                    'components': f"Piece tag '{c_tag}' already exists on a Diamond piece #{conflict.id}."
                })

def _handle_components_and_stones(product, components_data, stones_data=None):
    if components_data is not None:
        _validate_components_and_stones_huids(product.id, components_data)

        existing_comps = {c.id: c for c in product.components.all() if getattr(c, 'id', None)}
        incoming_ids = set()
        for c_data in components_data:
            cid = c_data.get('id')
            if cid:
                try:
                    incoming_ids.add(int(cid))
                except (ValueError, TypeError):
                    pass

        # Only delete unbilled components that were explicitly removed
        for cid, comp in list(existing_comps.items()):
            if not getattr(comp, 'is_billed', False):
                if cid not in incoming_ids:
                    comp.delete()
                    existing_comps.pop(cid, None)

        for c_idx, c_data in enumerate(components_data):
            c_id = c_data.get('id')
            existing_comp = None
            if c_id:
                try:
                    existing_comp = existing_comps.get(int(c_id))
                except (ValueError, TypeError):
                    pass

            # Billed components: preserve data and billing status, only update ordering
            if existing_comp and getattr(existing_comp, 'is_billed', False):
                existing_comp.order = c_data.get('order', c_idx)
                existing_comp.save(update_fields=['order'])
                continue

            if c_data.get('huid'):
                raw_parts = [h.strip().upper() for h in str(c_data['huid']).replace(';', ',').split(',') if h.strip()]
                c_data['huid'] = ', '.join(raw_parts) if raw_parts else None
            c_stones = c_data.pop('stones', [])
            c_data['order'] = c_data.get('order', c_idx)
            if c_data.get('gross_weight') is None:
                c_data['gross_weight'] = c_data.get('weight') or Decimal('0.000')
            if c_data.get('weight') is None:
                c_data['weight'] = Decimal('0.000')
            if c_data.get('addon_price') is None:
                c_data['addon_price'] = Decimal('0.00')
            if not c_data.get('name'):
                ctype = c_data.get('component_type') or 'other'
                c_data['name'] = ctype.replace('_', ' ').capitalize()

            pct_val = float(c_data.get('making_charge_percent') or 0)
            mkg_val = float(c_data.get('addon_price') or 0)
            if pct_val > 0 and mkg_val > 0:
                c_data['making_charge_type'] = 'both'
            elif pct_val > 0:
                c_data['making_charge_type'] = 'percent'
            elif mkg_val > 0:
                c_data['making_charge_type'] = 'flat'

            clean_fields = {k: v for k, v in c_data.items() if k not in ('id', 'is_billed', 'bill_number', 'billed_at', 'created_at', 'updated_at', 'product', 'stones')}
            if existing_comp and getattr(existing_comp, 'pk', None):
                for k, v in clean_fields.items():
                    setattr(existing_comp, k, v)
                existing_comp.save()
                component = existing_comp
                try:
                    component.stones.all().delete()
                except Exception:
                    pass
            else:
                component = ProductComponent.objects.create(product=product, **clean_fields)

            if c_stones and component and getattr(component, 'pk', None):
                for s in c_stones:
                    s_copy = {k: v for k, v in s.items() if k not in ('id', 'component', 'product')}
                    try:
                        f_rate = float(s_copy.get('flat_rate') or 0)
                        s_copy['flat_rate'] = f_rate
                    except Exception:
                        s_copy['flat_rate'] = 0.0

                    try:
                        r_carat = float(s_copy.get('rate_per_carat') or 0)
                        s_copy['rate_per_carat'] = r_carat
                    except Exception:
                        s_copy['rate_per_carat'] = 0.0

                    try:
                        w_val = float(s_copy.get('weight') or 0)
                        s_copy['weight'] = w_val
                    except Exception:
                        s_copy['weight'] = 0.0

                    s_copy['weight_unit'] = str(s_copy.get('weight_unit') or 'cts').strip().lower()
                    if s_copy['weight_unit'] not in ('cts', 'gm'):
                        s_copy['weight_unit'] = 'cts'

                    if s_copy['flat_rate'] > 0:
                        s_copy['price'] = s_copy['flat_rate']
                    elif s_copy.get('price') is not None and float(s_copy.get('price') or 0) > 0:
                        s_copy['price'] = float(s_copy['price'])
                    elif s_copy['weight'] > 0 and s_copy['rate_per_carat'] > 0:
                        s_copy['price'] = round(s_copy['weight'] * s_copy['rate_per_carat'], 2)
                    else:
                        s_copy['price'] = 0.0

                    ProductStone.objects.create(product=product, component=component, **s_copy)

        product.sync_aggregate_fields()
    elif stones_data is not None:
        product.stones.filter(component__isnull=True).delete()
        for s in stones_data:
            s_copy = {k: v for k, v in s.items() if k not in ('id', 'component', 'product')}
            try:
                f_rate = float(s_copy.get('flat_rate') or 0)
                s_copy['flat_rate'] = f_rate
            except Exception:
                s_copy['flat_rate'] = 0.0

            try:
                r_carat = float(s_copy.get('rate_per_carat') or 0)
                s_copy['rate_per_carat'] = r_carat
            except Exception:
                s_copy['rate_per_carat'] = 0.0

            try:
                w_val = float(s_copy.get('weight') or 0)
                s_copy['weight'] = w_val
            except Exception:
                s_copy['weight'] = 0.0

            if s_copy['flat_rate'] > 0:
                s_copy['price'] = s_copy['flat_rate']
            elif s_copy.get('price') is not None and float(s_copy.get('price') or 0) > 0:
                s_copy['price'] = float(s_copy['price'])
            elif s_copy['weight'] > 0 and s_copy['rate_per_carat'] > 0:
                s_copy['price'] = round(s_copy['weight'] * s_copy['rate_per_carat'], 2)
            else:
                s_copy['price'] = 0.0

            ProductStone.objects.create(product=product, **s_copy)

    product.sync_aggregate_fields()

class CollectionSerializer(serializers.ModelSerializer):
    products_count = serializers.IntegerField(read_only=True)
    slug = serializers.SlugField(required=False, allow_blank=True)
    
    class Meta:
        model = Collection
        fields = ['id', 'name', 'slug', 'description', 'created_at', 'products_count']

    def validate(self, attrs):
        if not attrs.get('slug') and attrs.get('name'):
            from django.utils.text import slugify
            import uuid
            base_slug = slugify(attrs['name']) or f"col-{uuid.uuid4().hex[:6]}"
            slug = base_slug
            counter = 1
            while Collection.objects.filter(slug=slug).exclude(pk=self.instance.pk if self.instance else None).exists():
                slug = f"{base_slug}-{counter}"
                counter += 1
            attrs['slug'] = slug
        return attrs

class CategorySerializer(serializers.ModelSerializer):
    products_count = serializers.IntegerField(read_only=True)
    collection_name = serializers.CharField(source='collection.name', read_only=True)
    
    class Meta:
        model = Category
        fields = ['id', 'name', 'slug', 'description', 'image_url', 'collection', 'collection_name', 'created_at', 'products_count']

class BrandSerializer(serializers.ModelSerializer):
    products_count = serializers.IntegerField(read_only=True)
    
    class Meta:
        model = Brand
        fields = ['id', 'name', 'slug', 'description', 'created_at', 'products_count']

class SystemSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = SystemSettings
        fields = '__all__'

class PriceConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = PriceConfig
        fields = '__all__'

class ProductListSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)
    brand_names = serializers.SerializerMethodField()
    brands = BrandSerializer(many=True, read_only=True)
    stones = ProductStoneSerializer(many=True, read_only=True)
    components = ProductComponentSerializer(many=True, read_only=True)
    billed_records = serializers.SerializerMethodField()
    is_billed = serializers.SerializerMethodField()
    bill_numbers = serializers.SerializerMethodField()
    latest_bill_number = serializers.SerializerMethodField()
    
    class Meta:
        model = Product
        fields = [
            'id', 'title', 'sku', 'tag', 'item', 'vendor_code', 'is_on_database',
            'quantity', 'slug', 'addon_price', 'gross_weight', 'weight',
            'primary_image_url', 'images', 'image_metadata', 'image_status', 'category', 'category_name',
            'metal_type', 'purity', 'is_active',
            'is_checked', 'checked_at',
            'created_at', 'collections', 'brands', 'brand_names', 'stones', 'components',
            'billed_records', 'is_billed', 'bill_numbers', 'latest_bill_number'
        ]

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        if ret.get('sku') is None:
            ret['sku'] = ''
        if ret.get('slug') is None:
            ret['slug'] = ''
        return ret

    def _get_cached_billed_records(self, obj):
        cached = getattr(obj, '_cached_billed_records', None)
        if cached is None:
            cached = get_product_billed_records(obj)
            obj._cached_billed_records = cached
        return cached

    def get_brand_names(self, obj):
        return [b.name for b in obj.brands.all()]

    def get_billed_records(self, obj):
        return self._get_cached_billed_records(obj)

    def get_is_billed(self, obj):
        return len(self._get_cached_billed_records(obj)) > 0

    def get_bill_numbers(self, obj):
        recs = self._get_cached_billed_records(obj)
        numbers = []
        seen = set()
        for r in recs:
            b_num = str(r.get('bill_number') or '').strip()
            if b_num and b_num not in seen:
                seen.add(b_num)
                numbers.append(b_num)
        return numbers

    def get_latest_bill_number(self, obj):
        recs = self._get_cached_billed_records(obj)
        return recs[0]['bill_number'] if recs else None

def _attach_website_measurements(ret, instance):
    measurements = None
    add_info = getattr(instance, 'additional_info', None)
    if isinstance(add_info, list):
        for item in add_info:
            if isinstance(item, dict) and (item.get('type') == 'measurements' or item.get('header') == 'Measurements & Specifications'):
                measurements = item
                break
    if measurements:
        raw = measurements.get('raw') or {}
        ret['website_measurements'] = measurements
        ret['length'] = raw.get('length') or measurements.get('length') or None
        ret['length_unit'] = raw.get('length_unit', 'cm')
        ret['breadth'] = raw.get('breadth') or measurements.get('breadth') or None
        ret['breadth_unit'] = raw.get('breadth_unit', 'mm')
        ret['height'] = raw.get('height') or measurements.get('height') or None
        ret['height_unit'] = raw.get('height_unit', 'mm')
        ret['thickness'] = raw.get('thickness') or measurements.get('thickness') or None
        ret['thickness_unit'] = raw.get('thickness_unit', 'mm')
        ret['custom_measurements'] = raw.get('custom', [])
    else:
        ret['website_measurements'] = None
        ret['length'] = getattr(instance, 'length', None)
        ret['length_unit'] = 'cm'
        ret['breadth'] = getattr(instance, 'breadth', None)
        ret['breadth_unit'] = 'mm'
        ret['height'] = getattr(instance, 'height', None)
        ret['height_unit'] = 'mm'
        ret['thickness'] = getattr(instance, 'thickness', None)
        ret['thickness_unit'] = 'mm'
        ret['custom_measurements'] = []
    return ret

class AdminProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)
    brand_names = serializers.SerializerMethodField()
    title = serializers.CharField(required=False, allow_blank=True, default='')
    sku = serializers.CharField(required=False, allow_blank=True, allow_null=True, default=None)
    slug = serializers.CharField(required=False, allow_blank=True, allow_null=True, default=None)
    primary_image_url = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    metal_type = serializers.CharField(max_length=15, required=False, default='gold', allow_blank=True, allow_null=True)
    description = serializers.CharField(required=False, allow_blank=True, default='')

    def validate_metal_type(self, value):
        val = str(value or 'gold').strip().lower()
        return val if val in ('gold', 'silver', 'platinum') else 'gold'
    collections = serializers.PrimaryKeyRelatedField(many=True, queryset=Collection.objects.all(), required=False, allow_empty=True)
    brands = serializers.PrimaryKeyRelatedField(many=True, queryset=Brand.objects.all(), required=False, allow_empty=True)
    stones = ProductStoneSerializer(many=True, required=False)
    components = ProductComponentSerializer(many=True, required=False, allow_null=True)
    gross_weight = serializers.DecimalField(max_digits=10, decimal_places=3, required=False, default=Decimal('0.000'), allow_null=True)
    weight = serializers.DecimalField(max_digits=10, decimal_places=3, required=False, default=Decimal('0.000'), allow_null=True)
    addon_price = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=Decimal('0.00'), allow_null=True)
    quantity = serializers.IntegerField(required=False, default=1, allow_null=True)
    billed_records = serializers.SerializerMethodField()
    is_billed = serializers.SerializerMethodField()
    bill_numbers = serializers.SerializerMethodField()
    latest_bill_number = serializers.SerializerMethodField()
    
    class Meta:
        model = Product
        fields = '__all__'

    def _get_cached_billed_records(self, obj):
        cached = getattr(obj, '_cached_billed_records', None)
        if cached is None:
            cached = get_product_billed_records(obj)
            obj._cached_billed_records = cached
        return cached

    def get_brand_names(self, obj):
        return [b.name for b in obj.brands.all()]

    def get_billed_records(self, obj):
        return self._get_cached_billed_records(obj)

    def get_is_billed(self, obj):
        return len(self._get_cached_billed_records(obj)) > 0

    def get_bill_numbers(self, obj):
        recs = self._get_cached_billed_records(obj)
        numbers = []
        seen = set()
        for r in recs:
            b_num = str(r.get('bill_number') or '').strip()
            if b_num and b_num not in seen:
                seen.add(b_num)
                numbers.append(b_num)
        return numbers

    def get_latest_bill_number(self, obj):
        recs = self._get_cached_billed_records(obj)
        return recs[0]['bill_number'] if recs else None

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        if ret.get('sku') is None:
            ret['sku'] = ''
        if ret.get('slug') is None:
            ret['slug'] = ''
        if ret.get('title') is None:
            ret['title'] = ''
        if ret.get('short_description') is None:
            ret['short_description'] = ''
        if ret.get('description') is None:
            ret['description'] = ''
        return _attach_website_measurements(ret, instance)

    def to_internal_value(self, data):
        if hasattr(data, '_mutable'):
            data._mutable = True
        if isinstance(data, dict):
            for null_field in ['sku', 'slug']:
                if null_field in data:
                    v = data.get(null_field)
                    if v is None or str(v).strip() == '' or str(v).strip().lower() in ('none', 'null'):
                        data[null_field] = None

            for blank_field in ['title', 'short_description', 'description']:
                if blank_field in data:
                    v = data.get(blank_field)
                    if v is None or str(v).strip().lower() in ('none', 'null'):
                        data[blank_field] = ''

            if 'collections' in data:
                cols = data.getlist('collections') if hasattr(data, 'getlist') else data.get('collections')
                if isinstance(cols, str):
                    if cols.strip().startswith('['):
                        import json
                        try:
                            cols = json.loads(cols)
                        except Exception:
                            cols = [cols]
                    else:
                        cols = [c.strip() for c in cols.split(',') if c.strip()]
                if not isinstance(cols, list):
                    cols = [cols] if cols else []
                clean_cols = [c for c in cols if c is not None and str(c).strip() and str(c).strip().lower() not in ('', 'null', 'none', 'undefined')]
                if hasattr(data, 'setlist'):
                    data.setlist('collections', clean_cols)
                else:
                    data['collections'] = clean_cols

            if 'brands' in data:
                brs = data.getlist('brands') if hasattr(data, 'getlist') else data.get('brands')
                if isinstance(brs, str):
                    if brs.strip().startswith('['):
                        import json
                        try:
                            brs = json.loads(brs)
                        except Exception:
                            brs = [brs]
                    else:
                        brs = [b.strip() for b in brs.split(',') if b.strip()]
                if not isinstance(brs, list):
                    brs = [brs] if brs else []
                clean_brs = [b for b in brs if b is not None and str(b).strip() and str(b).strip().lower() not in ('', 'null', 'none', 'undefined')]
                if hasattr(data, 'setlist'):
                    data.setlist('brands', clean_brs)
                else:
                    data['brands'] = clean_brs

            for dec_field in ['gross_weight', 'weight', 'addon_price']:
                if dec_field in data:
                    v = data.get(dec_field)
                    if v is None or str(v).strip() == '' or str(v).strip().lower() in ('none', 'null'):
                        data[dec_field] = Decimal('0.000' if 'weight' in dec_field else '0.00')

            if 'quantity' in data:
                q = data.get('quantity')
                if q is None or str(q).strip() == '' or str(q).strip().lower() in ('none', 'null'):
                    data['quantity'] = 1

            import json
            for field in ['components', 'stones', 'additional_info', 'image_metadata', 'images']:
                if field in data:
                    val = data.getlist(field)[0] if hasattr(data, 'getlist') and data.getlist(field) else data.get(field)
                    if isinstance(val, str):
                        try:
                            parsed = json.loads(val)
                            if isinstance(parsed, str):
                                try:
                                    parsed = json.loads(parsed)
                                except Exception:
                                    pass
                            if field in ('components', 'stones', 'additional_info', 'images'):
                                if isinstance(parsed, dict):
                                    parsed = [parsed]
                                elif not isinstance(parsed, list):
                                    parsed = []
                            if hasattr(data, 'setlist'):
                                data.setlist(field, parsed if isinstance(parsed, list) else [parsed])
                            else:
                                data[field] = parsed
                        except Exception:
                            pass
                    elif isinstance(val, dict) and field in ('components', 'stones', 'additional_info', 'images'):
                        if hasattr(data, 'setlist'):
                            data.setlist(field, [val])
                        else:
                            data[field] = [val]

        return super().to_internal_value(data)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if attrs.get('weight') is None:
            attrs['weight'] = Decimal('0.000')
        if attrs.get('gross_weight') is None:
            attrs['gross_weight'] = attrs.get('weight') or Decimal('0.000')
        if attrs.get('addon_price') is None:
            attrs['addon_price'] = Decimal('0.00')
        if attrs.get('quantity') is None:
            attrs['quantity'] = 1
        components_data = attrs.get('components')
        prod_id = self.instance.id if self.instance else None
        tag_val = attrs.get('tag')
        _validate_product_and_components_tags(prod_id, tag_val, components_data)
        if components_data:
            _validate_components_and_stones_huids(prod_id, components_data)
        return attrs

    def create(self, validated_data):
        components_data = validated_data.pop('components', None)
        stones_data = validated_data.pop('stones', None)
        with transaction.atomic():
            product = super().create(validated_data)
            _handle_components_and_stones(product, components_data, stones_data)
        if hasattr(product, '_prefetched_objects_cache'):
            product._prefetched_objects_cache.clear()
        product.refresh_from_db()
        return product

    def update(self, instance, validated_data):
        components_data = validated_data.pop('components', None)
        stones_data = validated_data.pop('stones', None)
        with transaction.atomic():
            product = super().update(instance, validated_data)
            _handle_components_and_stones(product, components_data, stones_data)
        if hasattr(product, '_prefetched_objects_cache'):
            product._prefetched_objects_cache.clear()
        product.refresh_from_db()
        return product


class AdminProductListSerializer(AdminProductSerializer):
    """Lightweight list serializer that omits heavy image/description payloads."""
    primary_image_url = None
    description = None

    class Meta:
        model = Product
        exclude = (
            'images',
            'primary_image_url',
            'description',
            'short_description',
            'image_metadata',
            'additional_info',
        )


class ProductAutocompleteSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)
    components = serializers.SerializerMethodField()
    calculated_final_price = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, read_only=True)

    class Meta:
        model = Product
        fields = ['id', 'title', 'tag', 'item', 'sku', 'slug', 'addon_price', 'calculated_final_price', 'weight', 'primary_image_url', 'images', 'category_name', 'metal_type', 'purity', 'components']

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        if ret.get('sku') is None:
            ret['sku'] = ''
        if ret.get('slug') is None:
            ret['slug'] = ''
        return ret

    def get_components(self, obj):
        return [
            {
                'id': c.id,
                'name': c.name,
                'component_type': c.component_type,
                'metal_type': c.metal_type,
                'purity': c.purity,
                'weight': str(c.weight),
                'sizes': c.sizes,
                'stones': [{'name': s.stone_name, 'quantity': s.quantity} for s in c.stones.all()]
            }
            for c in obj.components.all()
        ]

class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)
    brands = BrandSerializer(many=True, read_only=True)
    brand_names = serializers.SerializerMethodField()
    title = serializers.CharField(required=False, allow_blank=True, default='')
    sku = serializers.CharField(required=False, allow_blank=True, allow_null=True, default=None)
    slug = serializers.CharField(required=False, allow_blank=True, allow_null=True, default=None)
    primary_image_url = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    metal_type = serializers.CharField(max_length=15, required=False, default='gold', allow_blank=True, allow_null=True)
    description = serializers.CharField(required=False, allow_blank=True, default='')

    def validate_metal_type(self, value):
        val = str(value or 'gold').strip().lower()
        return val if val in ('gold', 'silver', 'platinum') else 'gold'
    collections = serializers.PrimaryKeyRelatedField(many=True, queryset=Collection.objects.all(), required=False, allow_empty=True)
    stones = ProductStoneSerializer(many=True, required=False)
    components = ProductComponentSerializer(many=True, required=False, allow_null=True)
    billed_records = serializers.SerializerMethodField()
    is_billed = serializers.SerializerMethodField()
    latest_bill_number = serializers.SerializerMethodField()
    
    def get_brand_names(self, obj):
        return [b.name for b in obj.brands.all()]

    def get_billed_records(self, obj):
        return get_product_billed_records(obj)

    def get_is_billed(self, obj):
        return len(get_product_billed_records(obj)) > 0

    def get_latest_bill_number(self, obj):
        recs = get_product_billed_records(obj)
        return recs[0]['bill_number'] if recs else None

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        if ret.get('sku') is None:
            ret['sku'] = ''
        if ret.get('slug') is None:
            ret['slug'] = ''
        return _attach_website_measurements(ret, instance)
    
    def to_internal_value(self, data):
        if hasattr(data, '_mutable'):
            data._mutable = True
        # Handle collections if it comes as a string or list of strings
        if 'collections' in data:
            cols = data.getlist('collections') if hasattr(data, 'getlist') else data.get('collections')
            if isinstance(cols, str):
                if cols.strip().startswith('['):
                    import json
                    try:
                        cols = json.loads(cols)
                    except Exception:
                        cols = [cols]
                else:
                    cols = [c.strip() for c in cols.split(',') if c.strip()]
            if not isinstance(cols, list):
                cols = [cols] if cols else []
            clean_cols = [c for c in cols if c is not None and str(c).strip() and str(c).strip().lower() not in ('', 'null', 'none', 'undefined')]
            data.setlist('collections', clean_cols) if hasattr(data, 'setlist') else data.__setitem__('collections', clean_cols)
            
        # Handle brands if it comes as a string or list of strings
        if 'brands' in data:
            brs = data.getlist('brands') if hasattr(data, 'getlist') else data.get('brands')
            if isinstance(brs, str):
                if brs.strip().startswith('['):
                    import json
                    try:
                        brs = json.loads(brs)
                    except Exception:
                        brs = [brs]
                else:
                    brs = [b.strip() for b in brs.split(',') if b.strip()]
            if not isinstance(brs, list):
                brs = [brs] if brs else []
            clean_brs = [b for b in brs if b is not None and str(b).strip() and str(b).strip().lower() not in ('', 'null', 'none', 'undefined')]
            data.setlist('brands', clean_brs) if hasattr(data, 'setlist') else data.__setitem__('brands', clean_brs)

        import json
        for field in ['images', 'image_metadata', 'additional_info', 'stones', 'components']:
            if field in data:
                val = data.getlist(field)[0] if hasattr(data, 'getlist') and data.getlist(field) else data.get(field)
                if isinstance(val, str):
                    try:
                        parsed = json.loads(val)
                        data.setlist(field, [parsed]) if hasattr(data, 'setlist') else data.__setitem__(field, parsed)
                    except Exception:
                        pass
                        
        return super().to_internal_value(data)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        components_data = attrs.get('components')
        prod_id = self.instance.id if self.instance else None
        if components_data:
            _validate_components_and_stones_huids(prod_id, components_data)
        _validate_product_and_components_tags(prod_id, attrs.get('tag'), components_data)
        return attrs

    def create(self, validated_data):
        components_data = validated_data.pop('components', None)
        stones_data = validated_data.pop('stones', None)
        with transaction.atomic():
            product = super().create(validated_data)
            _handle_components_and_stones(product, components_data, stones_data)
        if hasattr(product, '_prefetched_objects_cache'):
            product._prefetched_objects_cache.clear()
        product.refresh_from_db()
        return product

    def update(self, instance, validated_data):
        components_data = validated_data.pop('components', None)
        stones_data = validated_data.pop('stones', None)
        with transaction.atomic():
            product = super().update(instance, validated_data)
            _handle_components_and_stones(product, components_data, stones_data)
        if hasattr(product, '_prefetched_objects_cache'):
            product._prefetched_objects_cache.clear()
        product.refresh_from_db()
        return product

    class Meta:
        model = Product
        fields = '__all__'


class DailyMetalRateSerializer(serializers.ModelSerializer):
    class Meta:
        model = DailyMetalRate
        fields = '__all__'

