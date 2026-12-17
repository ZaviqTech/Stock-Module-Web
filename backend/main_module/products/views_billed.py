import uuid
from decimal import Decimal
from rest_framework import viewsets, status
from rest_framework.decorators import api_view, permission_classes, action
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework import serializers

from .models import BilledItem, Product, ProductComponent, DiamondProduct, DiamondComponent


class BilledItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = BilledItem
        fields = '__all__'
def recalculate_complete_sets_stock(target_obj):
    """
    Recalculates quantity and availability for multi-piece products based on complete sets.
    If a product has components (e.g. Necklace + Earring):
    - Groups unbilled components by piece type.
    - complete_sets = min(unbilled counts of each piece type).
    - If complete_sets > 0: quantity = complete_sets, status = 'in_stock'.
    - If complete_sets == 0 but unbilled loose pieces exist: quantity = 0, status = 'in_stock'.
    - If no unbilled pieces exist: quantity = 0, status = 'out_of_stock'.
    Returns (quantity, availability_status).
    """
    all_comps = list(target_obj.components.all())
    if not all_comps:
        q = target_obj.quantity if target_obj.quantity is not None else 1
        st = 'out_of_stock' if q <= 0 else 'in_stock'
        return q, st

    unbilled_comps = [c for c in all_comps if not c.is_billed]
    if not unbilled_comps:
        return 0, 'out_of_stock'

    all_types = set((c.component_type or c.name or 'piece').strip().lower() for c in all_comps)
    if len(all_types) > 1:
        type_counts = {}
        for c in unbilled_comps:
            t = (c.component_type or c.name or 'piece').strip().lower()
            type_counts[t] = type_counts.get(t, 0) + 1
        complete_sets = min(type_counts.get(t, 0) for t in all_types)
    else:
        complete_sets = len(unbilled_comps)

    return complete_sets, 'in_stock'


class BilledItemViewSet(viewsets.ModelViewSet):
    queryset = BilledItem.objects.all()
    serializer_class = BilledItemSerializer
    permission_classes = [AllowAny]

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        items = sorted(
            queryset,
            key=lambda b: (b.created_at.timestamp() if b.created_at else 0, b.id),
            reverse=True,
        )
        page = self.paginate_queryset(items)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = self.get_serializer(items, many=True)
        return Response(serializer.data)

    def create(self, request, *args, **kwargs):
        try:
            data = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)
            tag = str(data.get('tag') or '').strip()
            phone_number = str(data.get('phone_number') or '').strip()
            try:
                qty = max(1, int(data.get('quantity') or 1))
            except (ValueError, TypeError):
                qty = 1

            if not tag:
                return Response({'error': 'Tag number is required'}, status=status.HTTP_400_BAD_REQUEST)

            # Lookup product or diamond product by id/tag/sku/component tag
            product = None
            diamond_product = None
            product_id = data.get('product_id')
            is_diamond = data.get('is_diamond')

            if product_id and is_diamond:
                try:
                    diamond_product = DiamondProduct.objects.filter(id=int(product_id)).first()
                except (ValueError, TypeError):
                    diamond_product = None

            if not product and not diamond_product and product_id:
                try:
                    product = Product.objects.filter(id=int(product_id)).first()
                except (ValueError, TypeError):
                    product = None

            if not product and not diamond_product and tag:
                product = Product.objects.filter(tag__iexact=tag).first()
            if not product and not diamond_product and tag:
                product = Product.objects.filter(sku__iexact=tag).first()
            if not product and not diamond_product and tag:
                comp = ProductComponent.objects.filter(tag__iexact=tag).first()
                if comp:
                    product = comp.product

            # Also check DiamondProduct and DiamondComponent
            if not product and not diamond_product and tag:
                diamond_product = DiamondProduct.objects.filter(tag__iexact=tag).first()
            if not product and not diamond_product and tag:
                d_comp = DiamondComponent.objects.filter(tag__iexact=tag).first()
                if d_comp:
                    diamond_product = d_comp.product

            if not product and not diamond_product:
                return Response({'error': f'Product or Diamond with tag "{tag}" not found in stock.'}, status=status.HTTP_404_NOT_FOUND)

            target_obj = diamond_product if diamond_product else product

            # Require bill_number from user input
            bill_number = data.get('bill_number')
            if not bill_number or not str(bill_number).strip():
                return Response({'error': 'Bill number is required.'}, status=status.HTTP_400_BAD_REQUEST)
            bill_number = str(bill_number).strip()

            # Deduct quantity toggle
            deduct_param = data.get('deduct_quantity')
            should_deduct = False
            if isinstance(deduct_param, bool):
                should_deduct = deduct_param
            elif str(deduct_param).strip().lower() in ('true', '1', 'yes', 'on'):
                should_deduct = True

            # Check if specific pieces/components were chosen for billing
            raw_comp_ids = data.get('selected_component_ids')
            selected_comp_ids = []
            if isinstance(raw_comp_ids, list):
                for cid in raw_comp_ids:
                    try:
                        selected_comp_ids.append(int(cid))
                    except (ValueError, TypeError):
                        pass

            from django.utils import timezone
            billed_pieces_detail = []
            billed_nwt = Decimal('0.000')
            billed_gwt = Decimal('0.000')

            if selected_comp_ids:
                if diamond_product:
                    target_comps = list(diamond_product.components.filter(id__in=selected_comp_ids, is_billed=False))
                else:
                    target_comps = list(product.components.filter(id__in=selected_comp_ids, is_billed=False))

                if not target_comps:
                    return Response({'error': 'Selected piece(s) are already billed or do not exist.'}, status=status.HTTP_400_BAD_REQUEST)

                # Mark selected components as billed
                for c in target_comps:
                    c.is_billed = True
                    c.bill_number = bill_number
                    c.billed_at = timezone.now()
                    c.save()
                    c_nwt = c.weight or Decimal('0.000')
                    c_gwt = getattr(c, 'gross_weight', None) or c_nwt
                    billed_nwt += c_nwt
                    billed_gwt += c_gwt
                    billed_pieces_detail.append({
                        'id': c.id,
                        'name': c.name,
                        'huid': c.huid or '',
                        'gross_weight': float(c_gwt),
                        'weight': float(c_nwt),
                        'tag': c.tag or '',
                    })

                billed_qty = len(target_comps)

                # Deduct billed net weight and gross weight from product strictly based on remaining unbilled pieces
                if diamond_product:
                    all_comps = list(diamond_product.components.all())
                    unbilled_comps = [c for c in all_comps if not c.is_billed]
                    if not unbilled_comps:
                        diamond_product.weight = Decimal('0.000')
                        diamond_product.gross_weight = Decimal('0.000')
                        diamond_product.quantity = 0
                        diamond_product.availability_status = 'out_of_stock'
                    else:
                        diamond_product.weight = sum((c.weight or Decimal('0.000')) for c in unbilled_comps)
                        diamond_product.gross_weight = sum((getattr(c, 'gross_weight', None) or c.weight or Decimal('0.000')) for c in unbilled_comps)
                        all_types = set((c.component_type or c.name or 'piece').strip().lower() for c in all_comps)
                        if len(all_types) > 1:
                            type_counts = {}
                            for c in unbilled_comps:
                                t = (c.component_type or c.name or 'piece').strip().lower()
                                type_counts[t] = type_counts.get(t, 0) + 1
                            diamond_product.quantity = min(type_counts.get(t, 0) for t in all_types)
                        else:
                            diamond_product.quantity = len(unbilled_comps)
                        diamond_product.availability_status = 'in_stock'

                    diamond_product.is_active = True  # ALWAYS keep in system even if quantity is 0
                    diamond_product.save()
                    new_qty = diamond_product.quantity
                else:
                    all_comps = list(product.components.all())
                    unbilled_comps = [c for c in all_comps if not c.is_billed]
                    if not unbilled_comps:
                        product.weight = Decimal('0.000')
                        product.gross_weight = Decimal('0.000')
                        product.quantity = 0
                        product.availability_in_stock = 0
                        product.availability_status = 'out_of_stock'
                    else:
                        product.weight = sum((c.weight or Decimal('0.000')) for c in unbilled_comps)
                        product.gross_weight = sum((getattr(c, 'gross_weight', None) or c.weight or Decimal('0.000')) for c in unbilled_comps)
                        all_types = set((c.component_type or c.name or 'piece').strip().lower() for c in all_comps)
                        if len(all_types) > 1:
                            type_counts = {}
                            for c in unbilled_comps:
                                t = (c.component_type or c.name or 'piece').strip().lower()
                                type_counts[t] = type_counts.get(t, 0) + 1
                            product.quantity = min(type_counts.get(t, 0) for t in all_types)
                        else:
                            product.quantity = len(unbilled_comps)
                        product.availability_in_stock = product.quantity
                        product.availability_status = 'in_stock'

                    product.is_active = True  # ALWAYS keep in system even if quantity is 0
                    product.save()
                    new_qty = product.quantity

                should_deduct = True
                qty = billed_qty
                weight_val = billed_nwt
            else:
                # Billing entire product or without component breakdown
                target_weight = target_obj.weight or Decimal('0.000')
                target_gwt = getattr(target_obj, 'gross_weight', None) or target_weight

                if diamond_product:
                    current_qty = diamond_product.quantity if diamond_product.quantity is not None else 1
                    new_qty = current_qty
                    if current_qty > 1:
                        unit_nwt = target_weight / Decimal(str(current_qty))
                        unit_gwt = target_gwt / Decimal(str(current_qty))
                        billed_nwt = unit_nwt * Decimal(str(min(qty, current_qty)))
                        billed_gwt = unit_gwt * Decimal(str(min(qty, current_qty)))
                    else:
                        billed_nwt = target_weight
                        billed_gwt = target_gwt

                    weight_val = billed_nwt
                    if should_deduct:
                        new_qty = max(0, current_qty - qty)
                        diamond_product.quantity = new_qty
                        if new_qty == 0:
                            diamond_product.weight = Decimal('0.000')
                            diamond_product.gross_weight = Decimal('0.000')
                            diamond_product.availability_status = 'out_of_stock'
                        else:
                            diamond_product.weight = max(Decimal('0.000'), target_weight - billed_nwt)
                            diamond_product.gross_weight = max(Decimal('0.000'), target_gwt - billed_gwt)
                            diamond_product.availability_status = 'in_stock'
                        diamond_product.is_active = True
                        diamond_product.save()
                else:
                    current_qty = product.quantity
                    if current_qty is None:
                        current_qty = product.availability_in_stock if (product.availability_in_stock and product.availability_in_stock > 0) else 1
                    new_qty = current_qty

                    if current_qty > 1:
                        unit_nwt = target_weight / Decimal(str(current_qty))
                        unit_gwt = target_gwt / Decimal(str(current_qty))
                        billed_nwt = unit_nwt * Decimal(str(min(qty, current_qty)))
                        billed_gwt = unit_gwt * Decimal(str(min(qty, current_qty)))
                    else:
                        billed_nwt = target_weight
                        billed_gwt = target_gwt

                    weight_val = billed_nwt
                    if should_deduct:
                        new_qty = max(0, current_qty - qty)
                        product.quantity = new_qty
                        product.availability_in_stock = new_qty
                        if new_qty == 0:
                            product.weight = Decimal('0.000')
                            product.gross_weight = Decimal('0.000')
                            product.availability_status = 'out_of_stock'
                        else:
                            product.weight = max(Decimal('0.000'), target_weight - billed_nwt)
                            product.gross_weight = max(Decimal('0.000'), target_gwt - billed_gwt)
                            product.availability_status = 'in_stock'
                        product.is_active = True
                        product.save()

            from .utils import increment_product_cache_version
            increment_product_cache_version()

            # Create billed record
            from .models import ensure_ai_billed_columns
            ensure_ai_billed_columns()
            imgs_fallback = target_obj.images if isinstance(getattr(target_obj, 'images', None), list) else []
            resolved_img = target_obj.primary_image_url or (imgs_fallback[0] if imgs_fallback else '') or ''

            billed_item = BilledItem.objects.create(
                product=product,
                diamond_product=diamond_product,
                tag=tag or target_obj.tag or '',
                bill_number=bill_number,
                phone_number=phone_number,
                quantity=qty,
                product_title=target_obj.title or target_obj.tag or ('Diamond Jewellery' if diamond_product else 'Billed Product'),
                product_sku=getattr(target_obj, 'sku', '') or getattr(target_obj, 'vendor_code', '') or '',
                product_weight=weight_val,
                primary_image_url=resolved_img,
                deducted_stock=should_deduct,
                billed_pieces_detail=billed_pieces_detail,
                ai_analysis_status='pending' if resolved_img else 'no_image',
            )

            # AI Design Analysis pipeline disabled for now (kept in place for later activation)
            # try:
            #     from ai import enqueue_billed_analysis
            #     _bid = billed_item.id
            #     transaction.on_commit(lambda: enqueue_billed_analysis(_bid, model_kind="main"))
            # except Exception:
            #     pass

            serializer = self.get_serializer(billed_item)
            action_desc = "Stock deducted" if should_deduct else "Stock kept unchanged"
            return Response({
                'success': True,
                'message': f'Successfully billed {qty} item(s) for Tag {billed_item.tag}. Bill #{bill_number} ({action_desc}).',
                'billed_item': serializer.data,
                'remaining_stock': new_qty,
                'deducted_stock': should_deduct
            }, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'error': f'Billing error: {str(e)}'}, status=status.HTTP_400_BAD_REQUEST)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        # Restore stock quantity and pieces ONLY if it was previously deducted
        if getattr(instance, 'deducted_stock', False):
            # If specific pieces were billed, restore piece is_billed status
            if instance.billed_pieces_detail and isinstance(instance.billed_pieces_detail, list):
                for p_info in instance.billed_pieces_detail:
                    cid = p_info.get('id')
                    if cid:
                        ProductComponent.objects.filter(id=cid, bill_number=instance.bill_number).update(
                            is_billed=False,
                            bill_number=None,
                            billed_at=None
                        )
                        DiamondComponent.objects.filter(id=cid, bill_number=instance.bill_number).update(
                            is_billed=False,
                            bill_number=None,
                            billed_at=None
                        )

            if instance.diamond_product:
                d = instance.diamond_product
                if d.components.exists():
                    unbilled = [c for c in d.components.all() if not c.is_billed]
                    d.weight = sum((c.weight or Decimal('0.000')) for c in unbilled)
                    d.gross_weight = sum((getattr(c, 'gross_weight', None) or c.weight or Decimal('0.000')) for c in unbilled)
                elif instance.product_weight:
                    d.weight = (d.weight or Decimal('0.000')) + Decimal(str(instance.product_weight))
                new_q, new_st = recalculate_complete_sets_stock(d)
                d.quantity = new_q
                d.availability_status = new_st
                d.is_active = True
                d.save()
            elif instance.product:
                p = instance.product
                if p.components.exists():
                    unbilled = [c for c in p.components.all() if not c.is_billed]
                    p.weight = sum((c.weight or Decimal('0.000')) for c in unbilled)
                    p.gross_weight = sum((getattr(c, 'gross_weight', None) or c.weight or Decimal('0.000')) for c in unbilled)
                elif instance.product_weight:
                    p.weight = (p.weight or Decimal('0.000')) + Decimal(str(instance.product_weight))
                new_q, new_st = recalculate_complete_sets_stock(p)
                p.quantity = new_q
                p.availability_in_stock = new_q
                p.availability_status = new_st
                p.is_active = True
                p.save()
            elif instance.tag:
                d = DiamondProduct.objects.filter(tag__iexact=instance.tag).first()
                if d:
                    if d.components.exists():
                        unbilled = [c for c in d.components.all() if not c.is_billed]
                        d.weight = sum((c.weight or Decimal('0.000')) for c in unbilled)
                        d.gross_weight = sum((getattr(c, 'gross_weight', None) or c.weight or Decimal('0.000')) for c in unbilled)
                    elif instance.product_weight:
                        d.weight = (d.weight or Decimal('0.000')) + Decimal(str(instance.product_weight))
                    new_q, new_st = recalculate_complete_sets_stock(d)
                    d.quantity = new_q
                    d.availability_status = new_st
                    d.is_active = True
                    d.save()
                else:
                    p = Product.objects.filter(tag__iexact=instance.tag).first()
                    if p:
                        if p.components.exists():
                            unbilled = [c for c in p.components.all() if not c.is_billed]
                            p.weight = sum((c.weight or Decimal('0.000')) for c in unbilled)
                            p.gross_weight = sum((getattr(c, 'gross_weight', None) or c.weight or Decimal('0.000')) for c in unbilled)
                        elif instance.product_weight:
                            p.weight = (p.weight or Decimal('0.000')) + Decimal(str(instance.product_weight))
                        new_q, new_st = recalculate_complete_sets_stock(p)
                        p.quantity = new_q
                        p.availability_in_stock = new_q
                        p.availability_status = new_st
                        p.is_active = True
                        p.save()

            try:
                from .utils import increment_product_cache_version
                increment_product_cache_version()
            except Exception:
                pass

        return super().destroy(request, *args, **kwargs)


@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def lookup_product_by_tag(request):
    """
    Look up an active product by tag code.
    Accepts tag as query parameter or body parameter.
    """
    tag = request.GET.get('tag') or request.data.get('tag')
    if not tag:
        return Response({'success': False, 'message': 'Tag is required', 'error': 'Tag is required'}, status=status.HTTP_400_BAD_REQUEST)

    tag_clean = str(tag).strip()
    tag_low = tag_clean.lower()
    product = Product.objects.filter(tag__iexact=tag_clean).first()
    if not product:
        product = Product.objects.filter(sku__iexact=tag_clean).first()

    if not product:
        comp = ProductComponent.objects.filter(tag__iexact=tag_clean).first()
        if comp:
            product = comp.product

    # Fallback scan on decrypted tags/skus (handles any whitespace/mixed plaintext rows)
    if not product:
        for p in Product.objects.all():
            if (p.tag or '').strip().lower() == tag_low or (p.sku or '').strip().lower() == tag_low:
                product = p
                break
        if not product:
            for c in ProductComponent.objects.select_related('product').all():
                if (c.tag or '').strip().lower() == tag_low and c.product:
                    product = c.product
                    break

    diamond_product = None
    if not product:
        diamond_product = DiamondProduct.objects.filter(tag__iexact=tag_clean).first()
        if not diamond_product:
            d_comp = DiamondComponent.objects.filter(tag__iexact=tag_clean).first()
            if d_comp:
                diamond_product = d_comp.product
        if not diamond_product:
            for dp in DiamondProduct.objects.all():
                if (dp.tag or '').strip().lower() == tag_low:
                    diamond_product = dp
                    break
        if not diamond_product:
            for dc in DiamondComponent.objects.select_related('product').all():
                if (dc.tag or '').strip().lower() == tag_low and dc.product:
                    diamond_product = dc.product
                    break

    if not product and not diamond_product:
        return Response({'success': False, 'message': f'Product or Diamond with tag "{tag_clean}" not found in stock.'}, status=status.HTTP_404_NOT_FOUND)

    if diamond_product:
        effective_qty = diamond_product.quantity if diamond_product.quantity is not None else 1
        comps_list = [
            {
                'id': c.id,
                'name': c.name,
                'huid': c.huid or '',
                'gross_weight': float(getattr(c, 'gross_weight', None) or c.weight or 0),
                'weight': float(c.weight or 0),
                'metal_type': c.metal_type or 'gold',
                'purity': c.purity or '18K',
                'tag': c.tag or '',
                'is_billed': getattr(c, 'is_billed', False),
                'bill_number': getattr(c, 'bill_number', '') or '',
            }
            for c in diamond_product.components.all().order_by('order', 'id')
        ]

        prod_data = {
            'id': diamond_product.id,
            'title': diamond_product.title or diamond_product.tag or 'Diamond Jewellery',
            'sku': diamond_product.vendor_code or '',
            'tag': diamond_product.tag or tag_clean,
            'weight': float(diamond_product.weight or 0),
            'gross_weight': float(diamond_product.gross_weight or 0),
            'metal_type': diamond_product.metal_type or 'gold',
            'purity': diamond_product.purity or '18K',
            'addon_price': float(diamond_product.addon_price or 0),
            'primary_image_url': diamond_product.primary_image_url or '',
            'quantity': effective_qty,
            'availability_status': 'in_stock' if effective_qty > 0 else 'out_of_stock',
            'is_diamond': True,
            'components': comps_list,
        }
    else:
        effective_qty = product.quantity
        if effective_qty is None or effective_qty == 0:
            effective_qty = product.availability_in_stock if (product.availability_in_stock and product.availability_in_stock > 0) else 1

        comps_list = [
            {
                'id': c.id,
                'name': c.name,
                'huid': c.huid or '',
                'gross_weight': float(getattr(c, 'gross_weight', None) or c.weight or 0),
                'weight': float(c.weight or 0),
                'metal_type': c.metal_type or 'gold',
                'purity': c.purity or '',
                'tag': c.tag or '',
                'is_billed': getattr(c, 'is_billed', False),
                'bill_number': getattr(c, 'bill_number', '') or '',
            }
            for c in product.components.all().order_by('order', 'id')
        ]

        prod_data = {
            'id': product.id,
            'title': product.title or product.tag or 'Jewellery Item',
            'sku': product.sku or '',
            'tag': product.tag or tag_clean,
            'weight': float(product.weight or 0),
            'gross_weight': float(product.gross_weight or 0),
            'metal_type': product.metal_type or 'gold',
            'purity': product.purity or '',
            'addon_price': float(product.addon_price or 0),
            'primary_image_url': product.primary_image_url or '',
            'quantity': effective_qty,
            'availability_status': product.availability_status or 'in_stock',
            'is_diamond': False,
            'components': comps_list,
        }

    return Response({
        'success': True,
        'message': 'Product found',
        'data': {
            'product': prod_data,
            'success': True
        },
        'product': prod_data
    })


@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def check_tag_unique(request):
    """
    Check if a tag code already exists across all products and components (General and Diamond).
    """
    tag = request.GET.get('tag') or request.data.get('tag')
    exclude_id = request.GET.get('exclude_id') or request.data.get('exclude_id')

    if not tag:
        return Response({
            'success': True,
            'exists': False,
            'unique': True,
            'tag': '',
            'message': '',
            'data': {'exists': False, 'unique': True, 'tag': '', 'message': ''}
        })

    tag_clean = str(tag).strip()
    qs = Product.objects.filter(tag__iexact=tag_clean)
    if exclude_id:
        try:
            qs = qs.exclude(id=int(exclude_id))
        except (ValueError, TypeError):
            pass

    exists = qs.exists()
    comp_qs = ProductComponent.objects.none()
    if not exists:
        comp_qs = ProductComponent.objects.filter(tag__iexact=tag_clean)
        if exclude_id:
            try:
                comp_qs = comp_qs.exclude(product_id=int(exclude_id))
            except (ValueError, TypeError):
                pass
        exists = comp_qs.exists()

    existing_product = None
    if exists:
        existing_product = qs.first()
        if not existing_product and comp_qs.exists():
            comp = comp_qs.first()
            if comp:
                existing_product = comp.product

    duplicate_info = None
    if existing_product:
        duplicate_info = {
            'id': existing_product.id,
            'title': existing_product.title or existing_product.item or f"Item #{existing_product.id}",
            'tag': existing_product.tag,
            'sku': existing_product.sku,
            'weight': float(existing_product.weight or 0),
            'gross_weight': float(existing_product.gross_weight or 0),
            'purity': existing_product.purity or '',
            'metal_type': existing_product.metal_type or '',
            'item': existing_product.item or '',
        }
        msg = f"Duplicate found on Item #{existing_product.id} ({existing_product.tag})"
    elif not exists:
        # Cross-check Diamond products & components
        d_qs = DiamondProduct.objects.filter(tag__iexact=tag_clean)
        if d_qs.exists():
            exists = True
            dp = d_qs.first()
            duplicate_info = {
                'id': dp.id,
                'title': dp.title or dp.item or f"Diamond #{dp.id}",
                'tag': dp.tag,
                'weight': float(dp.weight or 0),
                'gross_weight': float(dp.gross_weight or 0),
                'purity': dp.purity or '',
                'metal_type': dp.metal_type or '',
                'item': dp.item or '',
            }
            msg = f"Duplicate found on Diamond #{dp.id} ({dp.tag})"
        else:
            d_comp_qs = DiamondComponent.objects.filter(tag__iexact=tag_clean).select_related('product')
            if d_comp_qs.exists():
                exists = True
                d_comp = d_comp_qs.first()
                dp = d_comp.product
                duplicate_info = {
                    'id': dp.id if dp else d_comp.id,
                    'title': dp.title if dp else f"Diamond Component #{d_comp.id}",
                    'tag': d_comp.tag,
                    'weight': float(d_comp.weight or 0),
                    'gross_weight': float(d_comp.gross_weight or 0),
                    'purity': d_comp.purity or '',
                    'metal_type': d_comp.metal_type or '',
                    'item': d_comp.name or '',
                }
                msg = f"Duplicate found on Diamond Component in #{dp.id if dp else ''} ({d_comp.tag})"
            else:
                msg = 'Tag code is available'
    else:
        msg = 'Tag code is duplicate'

    return Response({
        'success': True,
        'message': msg,
        'exists': exists,
        'unique': not exists,
        'tag': tag_clean,
        'duplicate_product': duplicate_info,
        'data': {
            'exists': exists,
            'unique': not exists,
            'tag': tag_clean,
            'message': msg,
            'duplicate_product': duplicate_info
        }
    })


@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def check_bill_number_unique(request):
    """
    Check if a bill number already exists.
    """
    bill_number = request.GET.get('bill_number') or request.data.get('bill_number')
    if not bill_number:
        return Response({
            'success': True,
            'exists': False,
            'unique': True,
            'bill_number': '',
            'message': '',
            'data': {'exists': False, 'unique': True, 'bill_number': '', 'message': ''}
        })

    bill_num_clean = str(bill_number).strip()
    exists = BilledItem.objects.filter(bill_number__iexact=bill_num_clean).exists()
    msg = 'Bill number is duplicate' if exists else 'Bill number is available'
    return Response({
        'success': True,
        'message': msg,
        'exists': exists,
        'unique': not exists,
        'bill_number': bill_num_clean,
        'data': {
            'exists': exists,
            'unique': not exists,
            'bill_number': bill_num_clean,
            'message': msg
        }
    })


@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def check_huid_unique(request):
    """
    Check if an HUID already exists in components across all products.
    Uses exact token matching for comma-separated or single HUIDs.
    """
    huid = request.GET.get('huid') or request.data.get('huid')
    exclude_product_id = request.GET.get('exclude_product_id') or request.GET.get('product_id') or request.data.get('exclude_product_id') or request.data.get('product_id')

    if not huid:
        return Response({
            'success': True,
            'exists': False,
            'unique': True,
            'huid': '',
            'message': 'No HUID provided',
            'data': {'exists': False, 'unique': True, 'huid': '', 'message': 'No HUID provided'}
        })

    huid_clean = str(huid).strip().upper()
    candidates = ProductComponent.objects.exclude(huid__isnull=True).exclude(huid='').select_related('product')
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
        prod_title = prod.tag or prod.title or f"Product #{prod.id}"
        msg = f"HUID '{huid_clean}' is already assigned to {prod_title}"
        return Response({
            'success': True,
            'message': msg,
            'exists': True,
            'unique': False,
            'huid': huid_clean,
            'product_id': prod.id,
            'product_title': prod_title,
            'data': {
                'exists': True,
                'unique': False,
                'huid': huid_clean,
                'product_id': prod.id,
                'product_title': prod_title,
                'message': msg
            }
        })

    # Cross-check DiamondComponent
    diamond_candidates = DiamondComponent.objects.exclude(huid__isnull=True).exclude(huid='').select_related('product')
    d_conflict = None
    for cand in diamond_candidates:
        tokens = [t.strip().upper() for t in (cand.huid or '').replace(';', ',').split(',') if t.strip()]
        if huid_clean in tokens:
            d_conflict = cand
            break

    if d_conflict and d_conflict.product:
        prod = d_conflict.product
        prod_title = prod.tag or prod.title or f"Diamond #{prod.id}"
        msg = f"HUID '{huid_clean}' is already assigned to {prod_title}"
        return Response({
            'success': True,
            'message': msg,
            'exists': True,
            'unique': False,
            'huid': huid_clean,
            'product_id': prod.id,
            'product_title': prod_title,
            'data': {
                'exists': True,
                'unique': False,
                'huid': huid_clean,
                'product_id': prod.id,
                'product_title': prod_title,
                'message': msg
            }
        })

    msg = 'HUID is available'
    return Response({
        'success': True,
        'message': msg,
        'exists': False,
        'unique': True,
        'huid': huid_clean,
        'data': {
            'exists': False,
            'unique': True,
            'huid': huid_clean,
            'message': msg
        }
    })


def _resolve_gold_purity_rate(purity_str, rate_obj, default_karat='22K'):
    """Resolve per-gram gold rate from DailyMetalRate based on purity label."""
    from decimal import Decimal
    p = (purity_str or default_karat or '22K').upper().strip()
    r24 = Decimal(str(rate_obj.rate_24k or 0))
    r22 = Decimal(str(rate_obj.rate_22k or 0))
    r18 = Decimal(str(rate_obj.rate_18k or 0))
    r20 = Decimal(str(getattr(rate_obj, 'rate_20k', 0) or 0))

    if '24K' in p or '999' in p:
        return r24, '24K'
    if '22K' in p or '916' in p:
        return r22, '22K'
    if '20K' in p or '833' in p:
        if r20 > 0:
            return r20, '20K'
        return (r24 * Decimal('20') / Decimal('24')) if r24 > 0 else Decimal('0'), '20K'
    if '18K' in p or '750' in p:
        return r18, '18K'
    if '14K' in p or '585' in p:
        if r24 > 0:
            return r24 * Decimal('14') / Decimal('24'), '14K'
        if r18 > 0:
            return r18 * Decimal('14') / Decimal('18'), '14K'
        return Decimal('0'), '14K'

    # Fallback by default_karat
    if default_karat == '18K':
        return r18, '18K'
    return r22, '22K'


@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def estimate_lookup_by_tag(request):
    """
    Look up a product or individual piece by design/tag code and calculate
    an estimate using today's entered DailyMetalRate.
    """
    from datetime import date
    from decimal import Decimal, ROUND_HALF_UP
    from .models import DailyMetalRate, ProductStone, DiamondStone, DiamondDetail

    tag = (request.GET.get('tag') or request.data.get('tag') or '').strip()
    if not tag:
        return Response({
            'success': False,
            'code': 'MISSING_TAG',
            'message': 'Design / Tag code is required.'
        }, status=status.HTTP_400_BAD_REQUEST)

    from django.utils import timezone
    target_date = timezone.localdate()
    today_strs = {target_date.isoformat(), date.today().isoformat()}
    all_rates = sorted(DailyMetalRate.objects.all(), key=lambda x: x.id, reverse=True)
    today_rate = next(
        (
            r for r in all_rates
            if (r.rate_date.isoformat() if hasattr(r.rate_date, 'isoformat') else str(r.rate_date or '')[:10]) in today_strs
        ),
        None,
    )
    if not today_rate:
        return Response({
            'success': False,
            'code': 'NO_TODAY_RATE',
            'message': "Today's metal rate has not been entered yet. Please enter today's rates before creating an estimate."
        }, status=status.HTTP_400_BAD_REQUEST)
    is_today_rate = True

    def q2(val):
        return float(Decimal(str(val)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))

    def q3(val):
        return float(Decimal(str(val)).quantize(Decimal('0.001'), rounding=ROUND_HALF_UP))

    item_name = ''
    resolved_tag = tag
    is_diamond = False
    purity_label = '22K'
    metal_type_label = 'gold'
    total_gwt = Decimal('0')
    total_nwt = Decimal('0')
    total_stw = Decimal('0')
    total_dtw = Decimal('0')
    total_metal_val = Decimal('0')
    total_making_val = Decimal('0')
    total_stone_val = Decimal('0')
    total_diamond_val = Decimal('0')
    applied_rate = Decimal('0')
    stones_list = []
    diamonds_list = []

    def sum_stones(stones_qs):
        w_cts = Decimal('0')
        p_inr = Decimal('0')
        for s in stones_qs:
            sw = Decimal(str(s.weight or 0))
            if (s.weight_unit or 'cts').lower() == 'gm':
                sw_cts = sw * Decimal('5')
            else:
                sw_cts = sw
            w_cts += sw_cts
            sp = Decimal(str(s.price or 0))
            p_inr += sp
            stones_list.append({
                'name': s.stone_name or 'Stone',
                'purity': s.purity or '-',
                'wt': q3(sw_cts),
                'unit': 'cts',
                'rate': q2(s.rate_per_carat or 0),
                'value': q2(sp),
            })
        return w_cts, p_inr

    def sum_diamonds(diamonds_qs):
        w_cts = Decimal('0')
        p_inr = Decimal('0')
        for d in diamonds_qs:
            dw = Decimal(str(d.weight or 0))
            dp_v = Decimal(str(d.price or 0))
            w_cts += dw
            p_inr += dp_v
            purity_parts = [x for x in [d.clarity, d.color] if x]
            d_purity = ' / '.join(purity_parts) if purity_parts else '-'
            d_rate = Decimal(str(d.rate_per_carat or 0))
            flat_r = Decimal(str(getattr(d, 'flat_rate', 0) or 0))
            if d_rate <= 0 and flat_r <= 0 and dw > 0 and dp_v > 0:
                d_rate = dp_v / dw
            diamonds_list.append({
                'name': f"{d.shape or 'Round'} Diamond",
                'shape': d.shape or 'Round',
                'quality': d_purity,
                'clarity': d.clarity or '',
                'color': d.color or '',
                'purity': d_purity,
                'pcs': int(d.pcs or 1),
                'wt': q3(dw),
                'rate': q2(d_rate),
                'rate_per_carat': q2(d_rate),
                'flat_rate': q2(flat_r),
                'value': q2(dp_v),
            })
        return w_cts, p_inr

    def find_by_tag_ci(model_cls, base_qs):
        for candidate in dict.fromkeys([tag, tag.upper(), tag.lower()]):
            obj = base_qs.filter(tag=candidate).first()
            if obj:
                return obj
        tag_lower = tag.lower()
        for obj in model_cls.objects.filter(tag__isnull=False).only('id', 'tag'):
            if (obj.tag or '').strip().lower() == tag_lower:
                return base_qs.filter(pk=obj.pk).first()
        return None

    # 1. Check regular Product strictly by non-empty tag
    prod = find_by_tag_ci(Product, Product.objects.prefetch_related('components__stones', 'stones'))

    if prod:
        resolved_tag = (prod.tag or '').strip()
        item_name = prod.item or prod.title or resolved_tag
        comps = list(prod.components.all())
        if comps:
            for c in comps:
                c_metal = (c.metal_type or prod.metal_type or 'gold').lower()
                metal_type_label = c_metal
                nwt = Decimal(str(c.weight or 0))
                gwt = Decimal(str(c.gross_weight or 0)) if Decimal(str(c.gross_weight or 0)) > 0 else nwt
                total_nwt += nwt
                total_gwt += gwt

                rate_val = Decimal('0')
                if c_metal == 'gold':
                    rate_val, p_lbl = _resolve_gold_purity_rate(c.purity or prod.purity, today_rate, '22K')
                    purity_label = p_lbl
                    if rate_val <= 0:
                        return Response({
                            'success': False,
                            'code': 'NO_TODAY_RATE',
                            'message': f"Today's {p_lbl} gold rate is missing or 0. Please enter today's rate values first."
                        }, status=status.HTTP_400_BAD_REQUEST)
                    applied_rate = rate_val

                m_val = nwt * rate_val
                total_metal_val += m_val

                mkg_type = (c.making_charge_type or 'flat').lower()
                mkg_pct = Decimal(str(c.making_charge_percent or 0))
                addon = Decimal(str(c.addon_price or 0))
                if mkg_type == 'percent':
                    total_making_val += m_val * (mkg_pct / Decimal('100'))
                elif mkg_type == 'both':
                    total_making_val += (m_val * (mkg_pct / Decimal('100'))) + addon
                else:
                    total_making_val += addon

                sw, sp = sum_stones(c.stones.all())
                total_stw += sw
                total_stone_val += sp

            # Include any product-level unlinked stones
            sw_unlinked, sp_unlinked = sum_stones(prod.stones.filter(component__isnull=True))
            total_stw += sw_unlinked
            total_stone_val += sp_unlinked
        else:
            c_metal = (prod.metal_type or 'gold').lower()
            metal_type_label = c_metal
            nwt = Decimal(str(prod.weight or 0))
            gwt = Decimal(str(getattr(prod, 'gross_weight', 0) or 0))
            if gwt <= 0:
                gwt = nwt
            total_nwt = nwt
            total_gwt = gwt
            rate_val = Decimal('0')
            if c_metal == 'gold':
                rate_val, p_lbl = _resolve_gold_purity_rate(prod.purity, today_rate, '22K')
                purity_label = p_lbl
                if rate_val <= 0:
                    return Response({
                        'success': False,
                        'code': 'NO_TODAY_RATE',
                        'message': f"Today's {p_lbl} gold rate is missing or 0. Please enter today's rate values first."
                    }, status=status.HTTP_400_BAD_REQUEST)
                applied_rate = rate_val
            total_metal_val = nwt * rate_val
            total_making_val = Decimal(str(prod.addon_price or 0))
            sw, sp = sum_stones(prod.stones.all())
            total_stw = sw
            total_stone_val = sp

    else:
        # 2. Check ProductComponent by tag
        comp = find_by_tag_ci(ProductComponent, ProductComponent.objects.select_related('product').prefetch_related('stones'))
        if comp:
            prod = comp.product
            resolved_tag = comp.tag or tag
            item_name = f"{prod.item or prod.title} - {comp.name}" if (prod and (prod.item or prod.title)) else comp.name
            c_metal = (comp.metal_type or (prod.metal_type if prod else 'gold') or 'gold').lower()
            metal_type_label = c_metal
            nwt = Decimal(str(comp.weight or 0))
            gwt = Decimal(str(comp.gross_weight or 0)) if Decimal(str(comp.gross_weight or 0)) > 0 else nwt
            total_nwt = nwt
            total_gwt = gwt
            rate_val = Decimal('0')
            if c_metal == 'gold':
                rate_val, p_lbl = _resolve_gold_purity_rate(comp.purity or (prod.purity if prod else '22K'), today_rate, '22K')
                purity_label = p_lbl
                if rate_val <= 0:
                    return Response({
                        'success': False,
                        'code': 'NO_TODAY_RATE',
                        'message': f"Today's {p_lbl} gold rate is missing or 0. Please enter today's rate values first."
                    }, status=status.HTTP_400_BAD_REQUEST)
                applied_rate = rate_val
            m_val = nwt * rate_val
            total_metal_val = m_val
            mkg_type = (comp.making_charge_type or 'flat').lower()
            mkg_pct = Decimal(str(comp.making_charge_percent or 0))
            addon = Decimal(str(comp.addon_price or 0))
            if mkg_type == 'percent':
                total_making_val = m_val * (mkg_pct / Decimal('100'))
            elif mkg_type == 'both':
                total_making_val = (m_val * (mkg_pct / Decimal('100'))) + addon
            else:
                total_making_val = addon
            total_stw, total_stone_val = sum_stones(comp.stones.all())

        else:
            # 3. Check DiamondProduct by tag
            dprod = find_by_tag_ci(DiamondProduct, DiamondProduct.objects.prefetch_related('components__stones', 'components__diamonds', 'stones', 'diamonds'))
            if dprod:
                is_diamond = True
                resolved_tag = dprod.tag or tag
                item_name = dprod.item or dprod.title or resolved_tag
                dcomps = list(dprod.components.all())
                if dcomps:
                    for dc in dcomps:
                        c_metal = (dc.metal_type or dprod.metal_type or 'gold').lower()
                        metal_type_label = c_metal
                        nwt = Decimal(str(dc.weight or 0))
                        gwt = Decimal(str(dc.gross_weight or 0)) if Decimal(str(dc.gross_weight or 0)) > 0 else nwt
                        total_nwt += nwt
                        total_gwt += gwt
                        rate_val = Decimal('0')
                        if c_metal == 'gold':
                            rate_val, p_lbl = _resolve_gold_purity_rate(dc.purity or dprod.purity, today_rate, '18K')
                            purity_label = p_lbl
                            if rate_val <= 0:
                                return Response({
                                    'success': False,
                                    'code': 'NO_TODAY_RATE',
                                    'message': f"Today's {p_lbl} gold rate is missing or 0. Please enter today's rate values first."
                                }, status=status.HTTP_400_BAD_REQUEST)
                            applied_rate = rate_val
                        m_val = nwt * rate_val
                        total_metal_val += m_val

                        m_type = (dc.making_type or 'percent').lower()
                        if m_type == 'percent':
                            total_making_val += m_val * (Decimal(str(dc.making_percent or 0)) / Decimal('100'))
                        elif m_type == 'per_gram':
                            total_making_val += Decimal(str(dc.making_per_gram or 0)) * nwt
                        elif m_type == 'flat':
                            mf = Decimal(str(dc.making_flat or 0))
                            total_making_val += mf if mf > 0 else Decimal(str(dc.addon_price or 0))
                        else:
                            total_making_val += Decimal(str(dc.addon_price or 0))

                        sw, sp = sum_stones(dc.stones.all())
                        total_stw += sw
                        total_stone_val += sp

                        dw, dp_val = sum_diamonds(dc.diamonds.all())
                        total_dtw += dw
                        total_diamond_val += dp_val

                    sw_u, sp_u = sum_stones(dprod.stones.filter(component__isnull=True))
                    total_stw += sw_u
                    total_stone_val += sp_u
                    dw_u, dp_u = sum_diamonds(dprod.diamonds.filter(component__isnull=True))
                    total_dtw += dw_u
                    total_diamond_val += dp_u
                else:
                    c_metal = (dprod.metal_type or 'gold').lower()
                    metal_type_label = c_metal
                    nwt = Decimal(str(dprod.weight or 0))
                    gwt = Decimal(str(dprod.gross_weight or 0)) if Decimal(str(dprod.gross_weight or 0)) > 0 else nwt
                    total_nwt = nwt
                    total_gwt = gwt
                    rate_val = Decimal('0')
                    if c_metal == 'gold':
                        rate_val, p_lbl = _resolve_gold_purity_rate(dprod.purity, today_rate, '18K')
                        purity_label = p_lbl
                        if rate_val <= 0:
                            return Response({
                                'success': False,
                                'code': 'NO_TODAY_RATE',
                                'message': f"Today's {p_lbl} gold rate is missing or 0. Please enter today's rate values first."
                            }, status=status.HTTP_400_BAD_REQUEST)
                        applied_rate = rate_val
                    total_metal_val = nwt * rate_val
                    total_making_val = Decimal(str(dprod.addon_price or 0))
                    total_stw, total_stone_val = sum_stones(dprod.stones.all())
                    total_dtw, total_diamond_val = sum_diamonds(dprod.diamonds.all())
            else:
                # 4. Check DiamondComponent by tag
                dcomp = find_by_tag_ci(DiamondComponent, DiamondComponent.objects.select_related('product').prefetch_related('stones', 'diamonds'))
                if dcomp:
                    is_diamond = True
                    dprod = dcomp.product
                    resolved_tag = dcomp.tag or tag
                    item_name = f"{dprod.item or dprod.title} - {dcomp.name}" if (dprod and (dprod.item or dprod.title)) else dcomp.name
                    c_metal = (dcomp.metal_type or (dprod.metal_type if dprod else 'gold') or 'gold').lower()
                    metal_type_label = c_metal
                    nwt = Decimal(str(dcomp.weight or 0))
                    gwt = Decimal(str(dcomp.gross_weight or 0)) if Decimal(str(dcomp.gross_weight or 0)) > 0 else nwt
                    total_nwt = nwt
                    total_gwt = gwt
                    rate_val = Decimal('0')
                    if c_metal == 'gold':
                        rate_val, p_lbl = _resolve_gold_purity_rate(dcomp.purity or (dprod.purity if dprod else '18K'), today_rate, '18K')
                        purity_label = p_lbl
                        if rate_val <= 0:
                            return Response({
                                'success': False,
                                'code': 'NO_TODAY_RATE',
                                'message': f"Today's {p_lbl} gold rate is missing or 0. Please enter today's rate values first."
                            }, status=status.HTTP_400_BAD_REQUEST)
                        applied_rate = rate_val
                    m_val = nwt * rate_val
                    total_metal_val = m_val
                    m_type = (dcomp.making_type or 'percent').lower()
                    if m_type == 'percent':
                        total_making_val = m_val * (Decimal(str(dcomp.making_percent or 0)) / Decimal('100'))
                    elif m_type == 'per_gram':
                        total_making_val = Decimal(str(dcomp.making_per_gram or 0)) * nwt
                    elif m_type == 'flat':
                        mf = Decimal(str(dcomp.making_flat or 0))
                        total_making_val = mf if mf > 0 else Decimal(str(dcomp.addon_price or 0))
                    else:
                        total_making_val = Decimal(str(dcomp.addon_price or 0))
                    total_stw, total_stone_val = sum_stones(dcomp.stones.all())
                    total_dtw, total_diamond_val = sum_diamonds(dcomp.diamonds.all())
                else:
                    return Response({
                        'success': False,
                        'code': 'NOT_FOUND',
                        'message': f'No product or piece found with design/tag code "{tag}".'
                    }, status=status.HTTP_404_NOT_FOUND)

    pre_tax_total = total_metal_val + total_making_val + total_stone_val + total_diamond_val
    pre_tax_q = pre_tax_total.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    gst = (pre_tax_q * Decimal('0.03')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    bill_amount = pre_tax_q + gst

    return Response({
        'success': True,
        'data': {
            'item_name': item_name,
            'tag_code': resolved_tag,
            'is_diamond': is_diamond,
            'metal_type': metal_type_label,
            'purity': purity_label,
            'applied_rate_per_gm': q2(applied_rate),
            'rate_date': today_rate.rate_date.isoformat(),
            'is_today_rate': is_today_rate,
            'today_rates': {
                'rate_24k': q2(today_rate.rate_24k or 0),
                'rate_22k': q2(today_rate.rate_22k or 0),
                'rate_18k': q2(today_rate.rate_18k or 0),
            },
            'gwt': q3(total_gwt),
            'nwt': q3(total_nwt),
            'stw': q3(total_stw),
            'dtw': q3(total_dtw),
            'metal_value': q2(total_metal_val),
            'making_value': q2(total_making_val),
            'stone_value': q2(total_stone_val),
            'other_charges': q2(total_stone_val),
            'diamond_value': q2(total_diamond_val),
            'diamond_attached': len(diamonds_list) > 0,
            'diamonds': diamonds_list,
            'stones': stones_list,
            'total': float(pre_tax_q),
            'gst_percent': 3.00,
            'gst': float(gst),
            'bill_amount': float(bill_amount),
        }
    })


@api_view(['GET'])
@permission_classes([AllowAny])
def estimate_suggest_tags(request):
    """
    Auto-suggest design/tag codes across both regular Products/ProductComponents
    and DiamondProducts/DiamondComponents.
    """
    q = (request.GET.get('q') or '').strip()
    if not q:
        return Response({'success': True, 'data': []})

    q_lower = q.lower()
    prefix_matches = []
    substring_matches = []
    seen = set()

    def add_item(tag_val, item_name, kind, purity='', weight=0):
        t = (tag_val or '').strip()
        if not t:
            return
        name_clean = (item_name or t).strip()
        t_lower = t.lower()
        n_lower = name_clean.lower()
        is_prefix = t_lower.startswith(q_lower)
        is_sub = (q_lower in t_lower) or (q_lower in n_lower)
        if not is_prefix and not is_sub:
            return
        if t_lower in seen:
            return
        seen.add(t_lower)
        entry = {
            'tag': t,
            'item_name': name_clean,
            'kind': kind,
            'purity': purity or '',
            'weight': float(weight or 0),
        }
        if is_prefix:
            prefix_matches.append(entry)
        else:
            substring_matches.append(entry)

    # 1. Regular Products (decrypt tag in Python since tag is EncryptedCharField)
    for p in Product.objects.filter(tag__isnull=False).only('id', 'tag', 'item', 'title', 'purity', 'weight'):
        add_item(p.tag, p.item or p.title, 'Gold', p.purity, p.weight)

    # 2. Regular ProductComponents (tagged pieces)
    for c in ProductComponent.objects.filter(tag__isnull=False).select_related('product').only(
        'id', 'tag', 'name', 'purity', 'weight', 'product__item', 'product__title'
    ):
        p_name = f"{c.product.item or c.product.title} - {c.name}" if c.product else c.name
        add_item(c.tag, p_name, 'Gold', c.purity, c.weight)

    # 3. Diamond Products
    for dp in DiamondProduct.objects.filter(tag__isnull=False).only('id', 'tag', 'item', 'title', 'purity', 'weight'):
        add_item(dp.tag, dp.item or dp.title, 'Diamond', dp.purity, dp.weight)

    # 4. Diamond Components (tagged pieces)
    for dc in DiamondComponent.objects.filter(tag__isnull=False).select_related('product').only(
        'id', 'tag', 'name', 'purity', 'weight', 'product__item', 'product__title'
    ):
        d_name = f"{dc.product.item or dc.product.title} - {dc.name}" if dc.product else dc.name
        add_item(dc.tag, d_name, 'Diamond', dc.purity, dc.weight)

    prefix_matches.sort(key=lambda x: x['tag'].lower())
    substring_matches.sort(key=lambda x: x['tag'].lower())

    return Response({
        'success': True,
        'data': (prefix_matches + substring_matches)[:15],
    })


@api_view(['GET'])
def ai_analysis_status_view(request):
    from .models import ensure_ai_billed_columns
    ensure_ai_billed_columns()
    counts = {'pending': 0, 'processing': 0, 'completed': 0, 'failed': 0, 'no_image': 0}
    for st in BilledItem.objects.values_list('ai_analysis_status', flat=True):
        key = (st or 'pending').strip().lower()
        counts[key] = counts.get(key, 0) + 1
    from ai.analyzer import get_gemini_api_key
    return Response({
        'success': True,
        'api_key_configured': bool(get_gemini_api_key()),
        'counts': counts,
    })


@api_view(['POST'])
def ai_retry_pending_view(request):
    from ai import retry_pending_billed_analyses
    from ai.analyzer import get_gemini_api_key
    if not get_gemini_api_key():
        return Response({
            'success': False,
            'message': 'GEMINI_API_KEY is not configured in server_config.json or .env',
            'queued': 0,
        }, status=status.HTTP_400_BAD_REQUEST)
    queued = retry_pending_billed_analyses(limit=50)
    return Response({'success': True, 'queued': queued})


@api_view(['POST'])
def nimo_query_view(request):
    from ai.nimo import run_nimo_query
    from .views_auth import get_authenticated_staff

    caller = get_authenticated_staff(request)
    if not caller or not caller.store_id:
        return Response({'success': False, 'error': 'Authentication required.'}, status=status.HTTP_401_UNAUTHORIZED)

    question = (request.data.get('question') or '').strip()
    history = request.data.get('history') or []
    try:
        result = run_nimo_query(
            question,
            history=history,
            store_id=caller.store_id,
            store_name=caller.store.name if caller.store else None,
        )
        return Response({'success': True, **result})
    except ValueError as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except RuntimeError as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({'success': False, 'error': f'Nimo error: {str(e)}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET', 'POST'])
def nimo_settings_view(request):
    from ai.nimo import ALLOWED_OPENAI_MODELS, get_openai_config, save_openai_config
    from .views_auth import get_authenticated_staff

    caller = get_authenticated_staff(request)
    if not caller or not caller.store_id:
        return Response({'success': False, 'error': 'Authentication required.'}, status=status.HTTP_401_UNAUTHORIZED)
    if request.method == 'POST' and (caller.role or '').lower() != 'owner':
        return Response({'success': False, 'error': 'Only the Store Owner can update Nimo settings.'}, status=status.HTTP_403_FORBIDDEN)
    if request.method == 'GET':
        key, model = get_openai_config()
        masked = f"sk-...{key[-4:]}" if len(key) > 8 else ("configured" if key else "")
        return Response({
            'success': True,
            'apiKeyConfigured': bool(key),
            'maskedKey': masked,
            'model': model,
            'allowedModels': ALLOWED_OPENAI_MODELS,
        })

    api_key = request.data.get('apiKey')
    model = request.data.get('model')
    key, saved_model = save_openai_config(api_key=api_key, model=model)
    masked = f"sk-...{key[-4:]}" if len(key) > 8 else ("configured" if key else "")
    return Response({
        'success': True,
        'apiKeyConfigured': bool(key),
        'maskedKey': masked,
        'model': saved_model,
        'allowedModels': ALLOWED_OPENAI_MODELS,
    })




