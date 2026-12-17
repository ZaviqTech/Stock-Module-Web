import logging
import json
from django.conf import settings
from .models import Product, DiamondProduct

logger = logging.getLogger(__name__)

def _to_float(val, default=0.0):
    if val is None or val == '':
        return default
    try:
        return float(val)
    except (ValueError, TypeError):
        return default

def _to_int(val, default=0):
    if val is None or val == '':
        return default
    try:
        return int(val)
    except (ValueError, TypeError):
        return default

import os
import shutil

def _find_local_media_file(rel_path):
    """Locates a local media image file across all candidate storage roots."""
    if not rel_path:
        return None
    import os
    from django.conf import settings
    clean = str(rel_path).strip().lstrip('/')
    if clean.startswith('media/'):
        clean = clean[6:]

    candidates = []
    if getattr(settings, 'MEDIA_ROOT', None):
        candidates.append(os.path.join(settings.MEDIA_ROOT, clean.replace('/', os.sep)))
    if getattr(settings, 'DATA_DIR', None):
        candidates.append(os.path.join(settings.DATA_DIR, 'media', clean.replace('/', os.sep)))
    env_dir = os.environ.get('STOCK_DATA_DIR')
    if env_dir:
        candidates.append(os.path.join(env_dir, 'media', clean.replace('/', os.sep)))
    candidates.append(os.path.join(r'C:\Users\INTEL\Desktop\Pratik\stock_Module\DATA\Data\media', clean.replace('/', os.sep)))
    candidates.append(os.path.join(r'C:\Users\INTEL\Desktop\Pratik\Jwellery Module\stock_Module\backend\media', clean.replace('/', os.sep)))

    for path in candidates:
        if os.path.isfile(path):
            return path
    return None


def upload_local_image_to_supabase(image_url, product_tag='general'):
    """
    Ensures images sent to the website are hosted on Supabase Storage 'products' bucket
    so they are permanent, secure public HTTPS URLs that never appear broken.
    If image_url is already a public Supabase URL, returns it immediately.
    """
    if not image_url:
        return None
    url_str = str(image_url).strip()
    if 'supabase.co' in url_str:
        return url_str

    clean_rel = url_str
    if clean_rel.startswith('http://') or clean_rel.startswith('https://'):
        if ':1947' in clean_rel:
            clean_rel = clean_rel.split(':1947')[-1]
        elif 'localhost' in clean_rel or '127.0.0.1' in clean_rel:
            clean_rel = clean_rel.split('/media/')[-1]
            clean_rel = f'media/{clean_rel}'
        else:
            return url_str

    file_path = _find_local_media_file(clean_rel)
    if not file_path or not os.path.isfile(file_path):
        return _build_full_media_url(url_str)

    try:
        from supabase import create_client
        sb_url = getattr(settings, 'SUPABASE_URL', '') or os.environ.get('SUPABASE_URL', '')
        sb_key = getattr(settings, 'SUPABASE_SERVICE_ROLE_KEY', '') or os.environ.get('SUPABASE_SERVICE_ROLE_KEY', '')
        if not sb_url or not sb_key:
            return _build_full_media_url(url_str)
        sb = create_client(sb_url, sb_key)

        tag_str = str(product_tag or 'general').strip().replace(' ', '_')
        import re
        tag_str = re.sub(r'[^a-zA-Z0-9_-]', '_', tag_str)
        filename = os.path.basename(file_path)
        clean_filename = re.sub(r'[^a-zA-Z0-9_.-]', '_', filename)
        storage_path = f"{tag_str}/{clean_filename}"

        content_type = 'image/jpeg'
        lower = filename.lower()
        if lower.endswith('.webp'):
            content_type = 'image/webp'
        elif lower.endswith('.png'):
            content_type = 'image/png'
        elif lower.endswith('.gif'):
            content_type = 'image/gif'

        with open(file_path, 'rb') as f:
            file_bytes = f.read()

        sb.storage.from_('products').upload(
            path=storage_path,
            file=file_bytes,
            file_options={'content-type': content_type, 'upsert': 'true'}
        )
        return sb.storage.from_('products').get_public_url(storage_path)
    except Exception as e:
        logger.warning(f"Failed to upload image {image_url} to Supabase: {e}")
        return _build_full_media_url(url_str)


def _build_full_media_url(url, request=None):
    if not url:
        return None
    url_str = str(url).strip()
    if url_str.startswith('http://') or url_str.startswith('https://') or url_str.startswith('data:'):
        return url_str
    if request:
        try:
            return request.build_absolute_uri(url_str)
        except Exception:
            pass
    base = getattr(settings, 'BACKEND_PUBLIC_URL', None) or getattr(settings, 'BASE_URL', None) or 'http://127.0.0.1:1947'
    if base:
        base = base.rstrip('/')
        path = url_str if url_str.startswith('/') else f'/{url_str}'
        return f'{base}{path}'
    return url_str


def _sync_local_media_files(product):
    """Uploaded to Supabase Storage dynamically per-image."""
    pass


def format_product_for_website(product, request=None):
    """
    Transforms a Product instance into a comprehensive website payload.
    Passes all data (category, components, stones, dimensions, images, pricing, etc.)
    EXCEPT `vendor_code` which is strictly excluded for confidentiality.
    """
    if isinstance(product, (int, str)):
        try:
            product = Product.objects.prefetch_related(
                'category', 'collections', 'brands', 'components', 'components__stones'
            ).get(id=int(product))
        except Product.DoesNotExist:
            product = DiamondProduct.objects.prefetch_related(
                'collections', 'components', 'components__stones', 'components__diamonds', 'stones', 'diamonds'
            ).get(id=int(product))

    # Category Details
    category_data = None
    if getattr(product, 'category', None):
        category_data = {
            'id': product.category.id,
            'name': product.category.name,
            'slug': product.category.slug,
            'image_url': _build_full_media_url(product.category.image_url, request),
        }

    # Collections Details
    collections_data = [
        {
            'id': col.id,
            'name': col.name,
            'slug': col.slug,
            'description': col.description or '',
        }
        for col in product.collections.all()
    ] if hasattr(product, 'collections') else []

    # Brands Details
    brands_data = [
        {
            'id': b.id,
            'name': b.name,
            'slug': b.slug,
            'logo': None,
        }
        for b in product.brands.all()
    ] if hasattr(product, 'brands') else []

    # Images formatting - upload local media to Supabase Storage so website receives live public HTTPS URLs
    images_list = product.images if isinstance(product.images, list) else []
    tag_val = getattr(product, 'tag', None) or getattr(product, 'sku', None) or getattr(product, 'id', 'item')
    full_images = []
    for img in images_list:
        if img:
            pub_url = upload_local_image_to_supabase(img, tag_val)
            if pub_url:
                full_images.append(pub_url)
    primary_image = upload_local_image_to_supabase(product.primary_image_url, tag_val) if product.primary_image_url else None
    if not primary_image and full_images:
        primary_image = full_images[0]

    # Components, Stones, and Diamonds
    components_data = []
    all_stones_list = []
    all_diamonds_list = []
    
    comp_qs = product.components.all()
    if hasattr(comp_qs, 'order_by'):
        try:
            comp_qs = comp_qs.order_by('order', 'id')
        except Exception:
            comp_qs = comp_qs.order_by('id')

    for c in comp_qs:
        comp_stones = []
        if getattr(c, 'pk', None) and hasattr(c, 'stones'):
            try:
                for s in c.stones.all():
                    st_data = {
                        'id': s.id,
                        'stone_name': s.stone_name,
                        'purity': getattr(s, 'purity', '') or '',
                        'quantity': s.quantity,
                        'weight': _to_float(s.weight),
                        'weight_unit': s.weight_unit or 'cts',
                        'rate_per_carat': _to_float(getattr(s, 'rate_per_carat', 0)),
                        'flat_rate': _to_float(getattr(s, 'flat_rate', 0)),
                        'price': _to_float(s.price),
                    }
                    comp_stones.append(st_data)
                    all_stones_list.append({
                        **st_data,
                        'component_name': c.name,
                        'component_id': c.id,
                    })
            except Exception:
                pass

        comp_diamonds = []
        if getattr(c, 'pk', None) and hasattr(c, 'diamonds'):
            try:
                for d in c.diamonds.all():
                    dia_data = {
                        'id': d.id,
                        'shape': d.shape,
                        'pcs': d.pcs,
                        'weight': _to_float(d.weight),
                        'rate_per_carat': _to_float(d.rate_per_carat),
                        'flat_rate': _to_float(d.flat_rate),
                        'amount': _to_float(d.amount),
                    }
                    comp_diamonds.append(dia_data)
                    all_diamonds_list.append({
                        **dia_data,
                        'component_name': c.name,
                        'component_id': c.id,
                    })
            except Exception:
                pass

        components_data.append({
            'id': c.id,
            'tag': c.tag or '',
            'name': c.name,
            'component_type': c.component_type,
            'metal_type': c.metal_type,
            'purity': c.purity,
            'huid': c.huid or '',
            'gross_weight': _to_float(c.gross_weight),
            'weight': _to_float(c.weight),
            'length': _to_float(getattr(c, 'length', None)) if getattr(c, 'length', None) is not None else None,
            'length_unit': getattr(c, 'length_unit', 'cm') or 'cm',
            'breadth': _to_float(getattr(c, 'breadth', None)) if getattr(c, 'breadth', None) is not None else None,
            'breadth_unit': getattr(c, 'breadth_unit', 'mm') or 'mm',
            'height': _to_float(getattr(c, 'height', None)) if getattr(c, 'height', None) is not None else None,
            'height_unit': getattr(c, 'height_unit', 'mm') or 'mm',
            'width': _to_float(getattr(c, 'width', None)) if getattr(c, 'width', None) is not None else None,
            'width_unit': getattr(c, 'width_unit', 'mm') or 'mm',
            'thickness': _to_float(getattr(c, 'thickness', None)) if getattr(c, 'thickness', None) is not None else None,
            'thickness_unit': getattr(c, 'thickness_unit', 'mm') or 'mm',
            'making_charge_type': getattr(c, 'making_charge_type', 'flat'),
            'making_charge_percent': _to_float(getattr(c, 'making_charge_percent', 0.0)),
            'making_charge_per_gram': _to_float(getattr(c, 'making_charge_per_gram', 0.0)),
            'addon_price': _to_float(getattr(c, 'addon_price', 0.0)),
            'sizes': getattr(c, 'sizes', []) if isinstance(getattr(c, 'sizes', None), list) else [],
            'custom_measurements': getattr(c, 'custom_measurements', []) if isinstance(getattr(c, 'custom_measurements', None), list) else [],
            'stones': comp_stones,
            'diamonds': comp_diamonds,
        })

    # Legacy / Root stones support (only standalone stones not already included in a component)
    if hasattr(product, 'stones') and product.stones.exists():
        for s in product.stones.filter(component__isnull=True):
            st_data = {
                'id': s.id,
                'stone_name': s.stone_name,
                'quantity': s.quantity,
                'weight': _to_float(s.weight),
                'weight_unit': s.weight_unit or 'cts',
                'price': _to_float(s.price),
            }
            all_stones_list.append(st_data)

    # Root diamonds support (only standalone diamonds not already included in a component)
    if hasattr(product, 'diamonds') and product.diamonds.exists():
        for d in product.diamonds.filter(component__isnull=True):
            dia_data = {
                'id': d.id,
                'shape': d.shape,
                'pcs': d.pcs,
                'weight': _to_float(d.weight),
                'rate_per_carat': _to_float(d.rate_per_carat),
                'flat_rate': _to_float(d.flat_rate),
                'amount': _to_float(d.amount),
            }
            all_diamonds_list.append(dia_data)

    payload = {
        'id': product.id,
        'title': product.title or product.item or '',
        'sku': getattr(product, 'sku', '') or '',
        'tag': product.tag or '',
        'item': product.item or '',
        'slug': getattr(product, 'slug', '') or '',
        'metal_type': getattr(product, 'metal_type', 'gold'),
        'purity': product.purity or (components_data[0]['purity'] if components_data else '18K'),
        'gross_weight': _to_float(product.gross_weight),
        'weight': _to_float(product.weight),
        'quantity': product.quantity or 1,
        'availability_status': getattr(product, 'availability_status', 'in_stock') or ('in_stock' if (getattr(product, 'availability_in_stock', 1) or 0) > 0 else 'out_of_stock'),
        'availability_in_stock': getattr(product, 'availability_in_stock', 1) or 0,
        'addon_price': _to_float(getattr(product, 'addon_price', 0)),
        'short_description': getattr(product, 'short_description', '') or '',
        'description': getattr(product, 'description', '') or '',
        'category': category_data,
        'collections': collections_data,
        'brands': brands_data,
        'primary_image_url': primary_image,
        'images': full_images,
        'image_metadata': getattr(product, 'image_metadata', {}) or {},
        'image_status': getattr(product, 'image_status', 'not_taken') or 'not_taken',
        'certificate': getattr(product, 'certificate', '') or '',
        'size': getattr(product, 'size', '') or '',
        'height': _to_float(getattr(product, 'height', None)) if getattr(product, 'height', None) is not None else None,
        'width': _to_float(getattr(product, 'width', None)) if getattr(product, 'width', None) is not None else None,
        'thickness': _to_float(getattr(product, 'thickness', None)) if getattr(product, 'thickness', None) is not None else None,
        'components': components_data,
        'stones': all_stones_list,
        'diamonds': all_diamonds_list,
        'additional_info': product.additional_info if isinstance(getattr(product, 'additional_info', None), list) else [],
        'is_active': bool(product.is_active),
        'is_live': False,
        'is_on_website': True,
        'pushed_at': getattr(product, 'updated_at', None).isoformat() if getattr(product, 'updated_at', None) else None,
    }

    # STRICT CHECK: Ensure vendor_code is completely removed
    if 'vendor_code' in payload:
        del payload['vendor_code']

    return payload


def push_products_to_website(products_or_ids, request=None, update_db=True, external_push=True):
    """
    Main function to push one or multiple products to the website.
    Accepts:
      - Single Product instance, product ID, or product dict
      - List / QuerySet of Product instances, product IDs, or product dicts (Bulk mode)

    Formats all product data including category, components, stones, images,
    while explicitly excluding vendor_code.
    Updates `is_on_website=True` in the database, and dispatches to the website API if configured.
    """
    from .utils import increment_product_cache_version

    is_bulk = isinstance(products_or_ids, (list, tuple, set)) or hasattr(products_or_ids, 'all')
    
    # Normalize input into a list
    if is_bulk:
        raw_items = list(products_or_ids)
    else:
        raw_items = [products_or_ids] if products_or_ids is not None else []

    if not raw_items:
        return {
            'success': False,
            'error': 'No products provided to push to website',
            'count': 0,
            'data': [] if is_bulk else None,
        }

    # Fetch models if IDs are passed
    resolved_products = []
    ids_to_fetch = []

    for item in raw_items:
        if isinstance(item, (int, str)) and str(item).isdigit():
            ids_to_fetch.append(int(item))
        elif isinstance(item, (Product, DiamondProduct)):
            resolved_products.append(item)
        elif isinstance(item, dict) and 'id' in item and str(item['id']).isdigit():
            ids_to_fetch.append(int(item['id']))

    if ids_to_fetch:
        fetched_reg = list(
            Product.objects.filter(id__in=ids_to_fetch).prefetch_related(
                'category', 'collections', 'brands', 'components', 'components__stones'
            )
        )
        resolved_products.extend(fetched_reg)
        fetched_ids = {p.id for p in fetched_reg}
        rem_ids = [i for i in ids_to_fetch if i not in fetched_ids]
        if rem_ids:
            fetched_dia = list(
                DiamondProduct.objects.filter(id__in=rem_ids).prefetch_related(
                    'collections', 'components', 'components__stones', 'components__diamonds', 'stones', 'diamonds'
                )
            )
            resolved_products.extend(fetched_dia)

    if not resolved_products:
        return {
            'success': False,
            'error': 'Could not resolve any valid product instances to push to website',
            'count': 0,
            'data': [] if is_bulk else None,
        }

    prod_ids = [p.id for p in resolved_products]

    # Format website payloads (excluding vendor_code)
    formatted_payloads = []
    for prod in resolved_products:
        try:
            _sync_local_media_files(prod)
            formatted = format_product_for_website(prod, request=request)
            formatted_payloads.append(formatted)
        except Exception as e:
            logger.error(f"Error formatting product #{getattr(prod, 'id', 'unknown')} for website: {e}")

    if not formatted_payloads:
        return {
            'success': False,
            'error': 'Failed to format product details for website synchronization.',
            'count': 0,
            'data': [] if is_bulk else None,
        }

    # External website push dispatch if API URL is configured
    external_sync_status = 'ready'
    external_error = None
    overall_success = True
    website_api_url = getattr(settings, 'WEBSITE_API_URL', None) or getattr(settings, 'BULLIONKART_WEBSITE_API_URL', None)

    if external_push and website_api_url:
        try:
            import requests

            target_url = str(website_api_url).strip()
            # Windows socket fix: 0.0.0.0 is used for listening servers, connecting to it gives [WinError 10049]
            if '0.0.0.0' in target_url:
                target_url = target_url.replace('0.0.0.0', '127.0.0.1')

            # Normalize if base URL was passed (e.g., https://backend.szaveri.com/api/ or https://backend.szaveri.com/)
            if not target_url.endswith('/sync-from-stock/') and not target_url.endswith('/sync-from-stock'):
                clean_base = target_url.rstrip('/')
                if clean_base.endswith('/api'):
                    clean_base = clean_base[:-4]
                target_url = clean_base + '/api/products/sync-from-stock/'

            headers = {
                'Content-Type': 'application/json',
                'User-Agent': 'BullionkartStockModule/1.0',
            }

            sync_body = {
                'action': 'bulk_push' if is_bulk else 'push_product',
                'count': len(formatted_payloads),
                'products': formatted_payloads,
            }

            # Candidate URLs to try: primary URL and LAN IP / localhost alternates
            candidate_urls = [target_url]
            if '127.0.0.1' in target_url:
                candidate_urls.append(target_url.replace('127.0.0.1', '192.168.1.2'))
            elif '192.168.1.2' in target_url:
                candidate_urls.append(target_url.replace('192.168.1.2', '127.0.0.1'))

            resp = None
            last_conn_err = None
            for candidate in candidate_urls:
                try:
                    resp = requests.post(candidate, json=sync_body, headers=headers, timeout=6)
                    if resp is not None:
                        break
                except Exception as ex:
                    last_conn_err = ex
                    continue

            if resp is None:
                raise last_conn_err or Exception("All candidate website URLs unreachable")

            sync_message = None
            if resp.status_code in (200, 201):
                resp_json = resp.json()
                if resp_json.get('success', True):
                    external_sync_status = 'dispatched_successfully'
                    sync_message = resp_json.get('message') or (resp_json.get('data', {}).get('message') if isinstance(resp_json.get('data'), dict) else None)
                else:
                    external_sync_status = 'dispatch_failed'
                    external_error = resp_json.get('error') or resp_json.get('message') or 'Website API rejected the sync payload.'
                    overall_success = False
            else:
                external_sync_status = 'dispatch_failed'
                overall_success = False
                try:
                    err_json = resp.json()
                    external_error = err_json.get('error') or err_json.get('message') or resp.text[:200]
                except Exception:
                    external_error = f"Website API responded with HTTP {resp.status_code}: {resp.text[:200]}"
                logger.warning(external_error)
        except Exception as ex:
            external_sync_status = 'dispatch_error'
            overall_success = False
            external_error = f"Cannot connect to Website server: {str(ex)}"
            logger.warning(f"Failed to post products to external website API: {ex}")

    # Update is_on_website in DB only if overall push succeeded
    if overall_success and update_db and prod_ids:
        reg_ids = [p.id for p in resolved_products if isinstance(p, Product)]
        dia_ids = [p.id for p in resolved_products if isinstance(p, DiamondProduct)]
        if reg_ids:
            Product.objects.filter(id__in=reg_ids).update(is_on_website=True)
        if dia_ids:
            DiamondProduct.objects.filter(id__in=dia_ids).update(is_on_website=True)
        for p in resolved_products:
            p.is_on_website = True
        increment_product_cache_version()

    result_data = formatted_payloads if is_bulk else (formatted_payloads[0] if formatted_payloads else None)
    
    final_msg = sync_message if (overall_success and sync_message) else (f"Successfully pushed {len(formatted_payloads)} product(s) to website." if overall_success else f"Failed to push to website: {external_error}")

    return {
        'success': overall_success,
        'count': len(formatted_payloads) if overall_success else 0,
        'product_ids': prod_ids,
        'is_bulk': is_bulk,
        'external_status': external_sync_status,
        'external_error': external_error,
        'error': external_error if not overall_success else None,
        'data': result_data,
        'message': final_msg,
    }


def remove_products_from_website(products_or_ids, request=None, update_db=True, external_remove=True):
    """
    Unpublishes/removes products from the customer website & mobile app.
    Sends removal webhook to the website backend and updates local `is_on_website=False`.
    """
    from .utils import increment_product_cache_version
    import requests

    is_bulk = isinstance(products_or_ids, (list, tuple, set)) or hasattr(products_or_ids, 'all')
    if is_bulk:
        raw_items = list(products_or_ids)
    else:
        raw_items = [products_or_ids] if products_or_ids is not None else []

    if not raw_items:
        return {'success': False, 'error': 'No products provided for website removal.'}

    resolved_products = []
    prod_ids = []
    tags = []
    skus = []

    for item in raw_items:
        if isinstance(item, (int, str)) and str(item).isdigit():
            p = Product.objects.filter(id=int(item)).first()
            if not p:
                p = DiamondProduct.objects.filter(id=int(item)).first()
            if p:
                resolved_products.append(p)
                prod_ids.append(p.id)
                if p.tag:
                    tags.append(p.tag)
                if getattr(p, 'sku', None):
                    skus.append(p.sku)
        elif isinstance(item, (Product, DiamondProduct)):
            resolved_products.append(item)
            prod_ids.append(item.id)
            if item.tag:
                tags.append(item.tag)
            if getattr(item, 'sku', None):
                skus.append(item.sku)

    external_sync_status = 'pending'
    external_error = None
    overall_success = True
    sync_message = None

    target_url = getattr(settings, 'WEBSITE_API_URL', 'https://backend.szaveri.com/api/products/sync-from-stock/')
    if '0.0.0.0' in target_url:
        target_url = target_url.replace('0.0.0.0', '127.0.0.1')
    if not target_url.endswith('/sync-from-stock/') and not target_url.endswith('/sync-from-stock'):
        clean_base = target_url.rstrip('/')
        if clean_base.endswith('/api'):
            clean_base = clean_base[:-4]
        target_url = clean_base + '/api/products/sync-from-stock/'

    if external_remove and (tags or skus or prod_ids):
        remove_payload = {
            'action': 'remove',
            'tags': tags,
            'skus': skus,
            'product_ids': prod_ids,
        }

        urls_to_try = [target_url]
        if '127.0.0.1' in target_url:
            urls_to_try.append(target_url.replace('127.0.0.1', '192.168.1.2'))
        elif '192.168.1.2' in target_url:
            urls_to_try.append(target_url.replace('192.168.1.2', '127.0.0.1'))

        resp = None
        last_conn_err = None
        for candidate_url in urls_to_try:
            try:
                resp = requests.post(candidate_url, json=remove_payload, headers={'Content-Type': 'application/json'}, timeout=6)
                if resp.status_code in (200, 201):
                    break
            except Exception as ex:
                last_conn_err = ex
                continue

        try:
            if resp is not None and resp.status_code in (200, 201):
                resp_json = resp.json()
                external_sync_status = 'dispatched_successfully'
                sync_message = resp_json.get('message') or (resp_json.get('data', {}).get('message') if isinstance(resp_json.get('data'), dict) else None) or 'Product(s) removed from website successfully.'
            elif resp is not None:
                external_sync_status = 'dispatch_failed'
                external_error = f"Website responded with HTTP {resp.status_code}"
                overall_success = False
            else:
                external_sync_status = 'dispatch_error'
                external_error = f"Cannot reach website server: {last_conn_err}"
                overall_success = False
        except Exception as ex:
            external_sync_status = 'dispatch_error'
            external_error = str(ex)
            overall_success = False

    # Update local DB is_on_website = False
    if update_db and prod_ids:
        reg_ids = [p.id for p in resolved_products if isinstance(p, Product)]
        dia_ids = [p.id for p in resolved_products if isinstance(p, DiamondProduct)]
        if reg_ids:
            Product.objects.filter(id__in=reg_ids).update(is_on_website=False)
        if dia_ids:
            DiamondProduct.objects.filter(id__in=dia_ids).update(is_on_website=False)
        for p in resolved_products:
            p.is_on_website = False
        increment_product_cache_version()

    return {
        'success': overall_success,
        'count': len(prod_ids),
        'product_ids': prod_ids,
        'is_bulk': is_bulk,
        'external_status': external_sync_status,
        'external_error': external_error,
        'is_on_website': False,
        'message': sync_message or f"{len(prod_ids)} product(s) removed from website.",
    }


def verify_products_existence_on_website(products_or_ids, request=None, update_db=True):
    """
    Queries the website API to verify if products (by Tag and SKU) currently exist.
    If a product was deleted on the website, automatically updates local `is_on_website = False`.
    If it exists on the website, ensures local `is_on_website = True`.
    """
    import requests
    from .utils import increment_product_cache_version

    is_bulk = isinstance(products_or_ids, (list, tuple, set)) or hasattr(products_or_ids, 'all')
    raw_items = list(products_or_ids) if is_bulk else ([products_or_ids] if products_or_ids is not None else [])

    if not raw_items:
        return {'success': False, 'error': 'No products provided'}

    resolved_products = []
    ids_to_fetch = []
    for item in raw_items:
        if isinstance(item, (int, str)) and str(item).isdigit():
            ids_to_fetch.append(int(item))
        elif isinstance(item, (Product, DiamondProduct)):
            resolved_products.append(item)
        elif isinstance(item, dict) and 'id' in item and str(item['id']).isdigit():
            ids_to_fetch.append(int(item['id']))

    if ids_to_fetch:
        fetched_p = list(Product.objects.filter(id__in=ids_to_fetch))
        resolved_products.extend(fetched_p)
        got_ids = {p.id for p in fetched_p}
        rem = [i for i in ids_to_fetch if i not in got_ids]
        if rem:
            resolved_products.extend(list(DiamondProduct.objects.filter(id__in=rem)))

    tags = [p.tag for p in resolved_products if p.tag]
    skus = [getattr(p, 'sku', '') for p in resolved_products if getattr(p, 'sku', None)]

    if not tags and not skus:
        return {'success': True, 'verified_count': 0, 'status_map': {}}

    website_api_url = getattr(settings, 'WEBSITE_API_URL', None) or getattr(settings, 'BULLIONKART_WEBSITE_API_URL', None) or "http://127.0.0.1:8001/api/products/sync-from-stock/"
    clean_base = str(website_api_url).strip()
    if clean_base.endswith('/sync-from-stock/') or clean_base.endswith('/sync-from-stock'):
        clean_base = clean_base.rsplit('/sync-from-stock', 1)[0]
    elif clean_base.endswith('/api'):
        clean_base = clean_base
    else:
        clean_base = clean_base.rstrip('/')

    target_url = clean_base + ('/verify-existence/' if clean_base.endswith('/products') else '/products/verify-existence/')

    candidate_urls = [target_url]
    if 'backend.szaveri.com' in target_url:
        candidate_urls.append('http://127.0.0.1:8001/api/products/verify-existence/')
    elif '127.0.0.1' in target_url:
        candidate_urls.append(target_url.replace('127.0.0.1', '192.168.1.2'))
        candidate_urls.append('https://backend.szaveri.com/api/products/verify-existence/')

    resp = None
    headers = {'Content-Type': 'application/json', 'User-Agent': 'BullionkartStockModule/1.0'}
    for cand in candidate_urls:
        try:
            resp = requests.post(cand, json={'tags': tags, 'skus': skus}, headers=headers, timeout=4)
            if resp is not None and resp.status_code == 200:
                break
        except Exception:
            continue

    if resp is None or resp.status_code != 200:
        return {
            'success': False,
            'error': 'Website server is unreachable',
            'server_unreachable': True
        }

    data = resp.json()
    status_map = data.get('status_map', {})

    if update_db:
        changed_ids = []
        for p in resolved_products:
            exists_on_web = False
            if p.tag and p.tag in status_map:
                exists_on_web = bool(status_map[p.tag])
            elif p.sku and p.sku in status_map:
                exists_on_web = bool(status_map[p.sku])
            
            if p.is_on_website != exists_on_web:
                p.is_on_website = exists_on_web
                p.save(update_fields=['is_on_website'])
                changed_ids.append(p.id)

        if changed_ids:
            increment_product_cache_version()

    return {
        'success': True,
        'status_map': status_map,
        'existing_tags': data.get('existing_tags', []),
        'missing_tags': data.get('missing_tags', []),
        'verified_count': len(resolved_products)
    }

