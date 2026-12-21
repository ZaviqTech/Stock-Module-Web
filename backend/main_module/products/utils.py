import json
import logging
import requests
from decimal import Decimal
from django.conf import settings
from django.db.models import F, Case, When, DecimalField, Value
from django.core.cache import cache
from .models import SystemSettings, PriceConfig

logger = logging.getLogger(__name__)

CACHE_KEY_LIVE_RATES = "live_metal_rates_cache"
CACHE_KEY_LAST_KNOWN = "last_known_metal_rates_cache"

METALS_REQUEST_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
}


def enrich_jewelry_rates_payload(data):
    """
    Takes the Jewelry Rates snapshot response and enriches it with 'rates' map.
    """
    if not isinstance(data, dict):
        return data

    gold_rates = data.get('gold_rates') or {}
    silver_rates = data.get('silver_rates') or {}
    bench = data.get('benchmark_summary') or {}

    g24 = gold_rates.get('24K') or {}
    g22 = gold_rates.get('22K') or {}
    g18 = gold_rates.get('18K') or {}
    s999 = silver_rates.get('999') or {}
    s925 = silver_rates.get('925') or {}

    g24_rate_per_gram = g24.get('rate_per_gram') or bench.get('gold_24k_per_gram')
    s999_rate_per_gram = s999.get('rate_per_gram') or bench.get('silver_999_per_gram')

    rates = data.get('rates') if isinstance(data.get('rates'), dict) else {}

    for obj in [g24, g22, g18, s999, s925]:
        if isinstance(obj, dict) and obj.get('rate_per_gram'):
            r_val = obj['rate_per_gram']
            obj.setdefault('final_inr_per_gram', r_val)
            obj.setdefault('inr_per_gram', r_val)
            obj.setdefault('base_inr_per_gram', r_val)
            obj.setdefault('price', r_val)

    if '24K' not in rates and g24:
        rates['24K'] = g24
    if '22K' not in rates and g22:
        rates['22K'] = g22
    if '18K' not in rates and g18:
        rates['18K'] = g18
    if '999' not in rates and s999:
        rates['999'] = s999
    if '925' not in rates and s925:
        rates['925'] = s925

    if 'XAU-ASK' not in rates and g24_rate_per_gram:
        rates['XAU-ASK'] = {
            'rate_per_gram': g24_rate_per_gram,
            'final_inr_per_gram': g24_rate_per_gram,
            'inr_per_gram': g24_rate_per_gram,
            'base_inr_per_gram': g24_rate_per_gram,
            'price': g24_rate_per_gram,
            'rate_per_10g': g24.get('rate_per_10g', round(float(g24_rate_per_gram) * 10.0, 2)),
        }
    if 'GOLD' not in rates and g24_rate_per_gram:
        rates['GOLD'] = rates.get('XAU-ASK')

    if 'XAG-ASK' not in rates and s999_rate_per_gram:
        rates['XAG-ASK'] = {
            'rate_per_gram': s999_rate_per_gram,
            'final_inr_per_gram': s999_rate_per_gram,
            'inr_per_gram': s999_rate_per_gram,
            'base_inr_per_gram': s999_rate_per_gram,
            'price': s999_rate_per_gram,
            'rate_per_10g': s999.get('rate_per_10g', round(float(s999_rate_per_gram) * 10.0, 2)),
        }
    if 'SILVER' not in rates and s999_rate_per_gram:
        rates['SILVER'] = rates.get('XAG-ASK')

    try:
        price_cfg = PriceConfig.get_config()
        p22 = float(price_cfg.gold_22k_pct)
        p18 = float(price_cfg.gold_18k_pct)
    except Exception:
        p22, p18 = 91.67, 75.00

    data['price_config'] = {
        'gold_22k_pct': p22,
        'gold_18k_pct': p18,
    }

    if g24_rate_per_gram:
        try:
            g24_val = float(g24_rate_per_gram)
            calc_22k = round(g24_val * (p22 / 100.0), 2)
            rates['22K'] = {
                'rate_per_gram': calc_22k,
                'final_inr_per_gram': calc_22k,
                'inr_per_gram': calc_22k,
                'base_inr_per_gram': calc_22k,
                'price': calc_22k,
                'rate_per_10g': round(calc_22k * 10.0, 2)
            }
            calc_18k = round(g24_val * (p18 / 100.0), 2)
            rates['18K'] = {
                'rate_per_gram': calc_18k,
                'final_inr_per_gram': calc_18k,
                'inr_per_gram': calc_18k,
                'base_inr_per_gram': calc_18k,
                'price': calc_18k,
                'rate_per_10g': round(calc_18k * 10.0, 2)
            }
        except Exception:
            pass

    data['rates'] = rates
    return data


def fetch_live_rates():
    cached_data = cache.get(CACHE_KEY_LIVE_RATES) or cache.get(CACHE_KEY_LAST_KNOWN)
    if cached_data:
        try:
            data = json.loads(cached_data) if isinstance(cached_data, (str, bytes)) else cached_data
            if data and isinstance(data, dict):
                if data.get('rates'):
                    return data['rates']
                enriched = enrich_jewelry_rates_payload(data)
                if enriched.get('rates'):
                    return enriched['rates']
        except Exception:
            pass

    metals_url = getattr(settings, 'METALS_API_URL', 'http://metals.bullionkart.com/jewelry_fetch_price')
    try:
        response = requests.get(metals_url, headers=METALS_REQUEST_HEADERS, timeout=15)
        response.raise_for_status()
        data = response.json()
        if data.get('success'):
            enriched = enrich_jewelry_rates_payload(data)
            cache.set(CACHE_KEY_LIVE_RATES, json.dumps(enriched), timeout=300)
            cache.set(CACHE_KEY_LAST_KNOWN, json.dumps(enriched), timeout=86400)
            return enriched.get('rates') or data.get('rates')
    except Exception as e:
        logger.error(f"Failed to fetch live rates from {metals_url}: {str(e)}")
    return None


def _resolve_rates(query_params):
    """Extracts gold, silver, and platinum rates from query_params with fallback to live rates cache."""
    gold_rate = query_params.get('gold_rate')
    silver_rate = query_params.get('silver_rate')
    platinum_rate = query_params.get('platinum_rate')

    if not gold_rate or not silver_rate or not platinum_rate:
        try:
            live = fetch_live_rates()
            if live:
                if not gold_rate:
                    g_obj = live.get('24K') or live.get('XAU-ASK') or live.get('GOLD')
                    if isinstance(g_obj, dict):
                        g_10g = g_obj.get('rate_per_10g') or (float(g_obj.get('rate_per_gram') or 0) * 10.0)
                    else:
                        g_10g = float(g_obj) * 10.0 if g_obj else None
                    if g_10g:
                        gold_rate = str(g_10g)
                if not silver_rate:
                    s_obj = live.get('999') or live.get('XAG-ASK') or live.get('SILVER')
                    if isinstance(s_obj, dict):
                        s_10g = s_obj.get('rate_per_10g') or (float(s_obj.get('rate_per_gram') or 0) * 10.0)
                    else:
                        s_10g = float(s_obj) * 10.0 if s_obj else None
                    if s_10g:
                        silver_rate = str(s_10g)
        except Exception:
            pass

    gold_rate = gold_rate or '0'
    silver_rate = silver_rate or '0'
    platinum_rate = platinum_rate or '35000'
    return gold_rate, silver_rate, platinum_rate


def annotate_product_prices(qs, query_params):
    """
    Annotates a Product queryset with real-time dynamic pricing.
    Includes base rates, making charges, GST, customs duty, and buffers.
    Also ensures N+1 optimization with select_related and prefetch_related.
    """
    qs = qs.select_related('category').prefetch_related('collections', 'brands', 'components', 'components__stones', 'stones')
    
    gold_rate, silver_rate, platinum_rate = _resolve_rates(query_params)

    try:
        g_rate = Decimal(gold_rate) / Decimal(10)
        s_rate = Decimal(silver_rate) / Decimal(10)
        p_rate = Decimal(platinum_rate) / Decimal(10)
    except (ValueError, TypeError, ArithmeticError):
        g_rate = s_rate = p_rate = Decimal('0')

    qs = qs.annotate(
        base_rate=Case(
            When(metal_type__iexact='silver', then=Value(s_rate)),
            When(category__name__iexact='silver', then=Value(s_rate)),
            When(metal_type__iexact='platinum', then=Value(p_rate)),
            When(category__name__iexact='platinum', then=Value(p_rate)),
            default=Value(g_rate),
            output_field=DecimalField()
        )
    )
    
    qs = qs.annotate(
        actual_addon_price=Case(
            When(addon_price__gt=0, then=F('addon_price')),
            default=Value(0),
            output_field=DecimalField()
        )
    )
    
    settings_obj = SystemSettings.get_settings()
    gst_pct = Decimal(str(settings_obj.gst_pct)) if settings_obj.gst_pct is not None else Decimal('3.0')
    gst_mult = Decimal('1.0') + gst_pct / Decimal('100.0')
    
    gold_duty = Decimal(str(settings_obj.gold_custom_duty_pct)) if settings_obj.gold_custom_duty_pct is not None else Decimal('0.0')
    gold_buf = Decimal(str(settings_obj.gold_buffer_pct)) if settings_obj.gold_buffer_pct is not None else Decimal('0.0')
    silver_duty = Decimal(str(settings_obj.silver_custom_duty_pct)) if settings_obj.silver_custom_duty_pct is not None else Decimal('0.0')
    silver_buf = Decimal(str(settings_obj.silver_buffer_pct)) if settings_obj.silver_buffer_pct is not None else Decimal('0.0')

    gold_combined_mult = Decimal('1.0') + (gold_duty / Decimal('100.0')) + (gold_buf / Decimal('100.0'))
    silver_combined_mult = Decimal('1.0') + (silver_duty / Decimal('100.0')) + (silver_buf / Decimal('100.0'))

    qs = qs.annotate(
        combined_mult=Case(
            When(metal_type__iexact='silver', then=Value(silver_combined_mult)),
            When(category__name__iexact='silver', then=Value(silver_combined_mult)),
            default=Value(gold_combined_mult),
            output_field=DecimalField()
        ),
        calculated_final_price=( F('base_rate') * F('weight') * F('combined_mult') * gst_mult ) + F('actual_addon_price')
    )
        
    return qs


def apply_live_prices(data_list, query_params):
    """
    Takes a list of serialized product dictionaries and injects 'calculated_final_price' in Python.
    """
    settings_obj = SystemSettings.get_settings()
    gst_pct = Decimal(str(settings_obj.gst_pct)) if settings_obj.gst_pct is not None else Decimal('3.0')
    gst_mult = Decimal('1.0') + gst_pct / Decimal('100.0')
    
    gold_duty = Decimal(str(settings_obj.gold_custom_duty_pct)) if settings_obj.gold_custom_duty_pct is not None else Decimal('0.0')
    gold_buf = Decimal(str(settings_obj.gold_buffer_pct)) if settings_obj.gold_buffer_pct is not None else Decimal('0.0')
    silver_duty = Decimal(str(settings_obj.silver_custom_duty_pct)) if settings_obj.silver_custom_duty_pct is not None else Decimal('0.0')
    silver_buf = Decimal(str(settings_obj.silver_buffer_pct)) if settings_obj.silver_buffer_pct is not None else Decimal('0.0')

    gold_combined_mult = Decimal('1.0') + (gold_duty / Decimal('100.0')) + (gold_buf / Decimal('100.0'))
    silver_combined_mult = Decimal('1.0') + (silver_duty / Decimal('100.0')) + (silver_buf / Decimal('100.0'))
    
    gold_rate, silver_rate, platinum_rate = _resolve_rates(query_params)

    try:
        price_cfg = PriceConfig.get_config()
        p_22k = Decimal(str(price_cfg.gold_22k_pct)) / Decimal('100.0')
        p_18k = Decimal(str(price_cfg.gold_18k_pct)) / Decimal('100.0')
    except Exception:
        p_22k = Decimal('0.9167')
        p_18k = Decimal('0.75')

    try:
        g_rate = Decimal(gold_rate) / Decimal(10)
        s_rate = Decimal(silver_rate) / Decimal(10)
        p_rate = Decimal(platinum_rate) / Decimal(10)
    except (ValueError, TypeError, ArithmeticError):
        g_rate = s_rate = p_rate = Decimal('0')

    for item in data_list:
        components = item.get('components', [])
        if components and isinstance(components, list):
            total_price = Decimal('0')
            for comp in components:
                c_metal = (comp.get('metal_type') or '').lower()
                c_purity = (comp.get('purity') or '').upper()
                c_weight = Decimal(str(comp.get('weight', '0') or '0'))
                c_addon = Decimal(str(comp.get('addon_price', '0') or '0'))
                
                if c_metal == 'silver':
                    c_base = s_rate
                    c_mult = silver_combined_mult
                    if '925' in c_purity:
                        purity_mult = Decimal('0.925')
                    else:
                        purity_mult = Decimal('1.0')
                elif c_metal == 'platinum':
                    c_base = p_rate
                    c_mult = gold_combined_mult
                    purity_mult = Decimal('1.0')
                else: # Gold
                    c_base = g_rate
                    c_mult = gold_combined_mult
                    if '24K' in c_purity or '999' in c_purity:
                        purity_mult = Decimal('1.0')
                    elif '18K' in c_purity or '750' in c_purity:
                        purity_mult = p_18k
                    elif '14K' in c_purity or '585' in c_purity:
                        purity_mult = Decimal('14') / Decimal('24')
                    else: # default 22k / 916
                        purity_mult = p_22k

                c_stones_total = Decimal('0')
                for st in comp.get('stones', []):
                    c_stones_total += Decimal(str(st.get('price', '0') or '0'))

                c_mkg_type = comp.get('making_charge_type') or 'flat'
                c_mkg_pct = Decimal(str(comp.get('making_charge_percent', '0') or '0'))

                comp_metal_price = c_base * purity_mult * c_weight * c_mult * gst_mult
                if c_mkg_type == 'percent' and c_mkg_pct > 0:
                    comp_making_charge = (c_base * purity_mult * c_weight * c_mult) * (c_mkg_pct / Decimal('100')) * gst_mult
                else:
                    comp_making_charge = c_addon

                comp_final = comp_metal_price + comp_making_charge + c_stones_total
                comp['calculated_price'] = round(comp_final, 2)
                total_price += comp_final
            item['calculated_final_price'] = round(total_price, 2)
        else:
            metal_type = (item.get('metal_type') or '').lower()
            title = (item.get('title') or '').lower()
            cat_name = (item.get('category_name') or '').lower()
            
            if metal_type == 'silver' or 'silver' in metal_type or 'silver' in title or 'silver' in cat_name:
                base_rate = s_rate
                combined_mult = silver_combined_mult
            elif metal_type == 'platinum' or 'platinum' in metal_type or 'platinum' in title or 'platinum' in cat_name:
                base_rate = p_rate
                combined_mult = gold_combined_mult
            else:
                base_rate = g_rate
                combined_mult = gold_combined_mult
                
            weight = Decimal(str(item.get('weight', '0') or '0'))
            addon = Decimal(str(item.get('addon_price', '0') or '0'))
            actual_addon = addon if addon > 0 else Decimal('0')
            
            final_price = (base_rate * weight * combined_mult * gst_mult) + actual_addon
            item['calculated_final_price'] = round(final_price, 2)
        
    return data_list


def delete_local_image_file(image_url):
    """
    Safely delete a local media image file from disk and default_storage.
    Checks all configured media roots and clean parent directories.
    """
    if not image_url or not isinstance(image_url, str):
        return
    import os
    import urllib.parse
    from django.conf import settings
    from django.core.files.storage import default_storage

    try:
        unquoted = urllib.parse.unquote(image_url.strip())
        if '/media/' in unquoted:
            rel = unquoted.split('/media/')[-1].lstrip('/')
        else:
            rel = unquoted.lstrip('/')

        if not rel:
            return

        # 1. Try deleting via default_storage
        try:
            if default_storage.exists(rel):
                default_storage.delete(rel)
        except Exception:
            pass

        # 2. Check all candidate media filesystem locations
        candidates = []
        if getattr(settings, 'MEDIA_ROOT', None):
            candidates.append(os.path.join(settings.MEDIA_ROOT, rel.replace('/', os.sep)))
        if getattr(settings, 'DATA_DIR', None):
            candidates.append(os.path.join(settings.DATA_DIR, 'media', rel.replace('/', os.sep)))
        env_dir = os.environ.get('STOCK_DATA_DIR')
        if env_dir:
            candidates.append(os.path.join(env_dir, 'media', rel.replace('/', os.sep)))
        candidates.append(os.path.join(r'C:\Users\INTEL\Desktop\Pratik\stock_Module\DATA\Data\media', rel.replace('/', os.sep)))
        candidates.append(os.path.join(r'C:\Users\INTEL\Desktop\Pratik\Jwellery Module\stock_Module\backend\media', rel.replace('/', os.sep)))

        for full_path in candidates:
            if os.path.exists(full_path) and os.path.isfile(full_path):
                try:
                    os.remove(full_path)
                except Exception:
                    pass
                parent_dir = os.path.dirname(full_path)
                if os.path.exists(parent_dir) and os.path.isdir(parent_dir):
                    try:
                        if not os.listdir(parent_dir):
                            os.rmdir(parent_dir)
                    except Exception:
                        pass
    except Exception as e:
        logger.warning(f"Failed to delete local image file {image_url}: {e}")


def upload_image_to_supabase_bucket(file_obj, user_or_store_id, tag_code='general'):
    """
    Uploads an uploaded Django file to Supabase Storage bucket under:
        {user_or_store_id}/{tag_code}/{unique_filename}
    Falls back to local default_storage if Supabase credentials are not configured.
    """
    import mimetypes
    import re
    import uuid as uuid_lib
    from django.conf import settings
    from django.core.files.storage import default_storage

    def _clean_part(val, fallback='general'):
        if not val:
            return fallback
        cleaned = re.sub(r'[\\/*?:"<>|]', '_', str(val).strip())
        cleaned = re.sub(r'\s+', '_', cleaned)
        return cleaned.strip('._') or fallback

    clean_owner = _clean_part(user_or_store_id, 'shared')
    clean_tag = _clean_part(tag_code, 'general')
    clean_name = f"{uuid_lib.uuid4().hex[:6]}_{_clean_part(getattr(file_obj, 'name', 'image.jpg'), 'image.jpg')}"
    storage_path = f"{clean_owner}/{clean_tag}/{clean_name}"

    sb_url = getattr(settings, 'SUPABASE_URL', '') or ''
    sb_key = getattr(settings, 'SUPABASE_SERVICE_ROLE_KEY', '') or ''
    bucket = getattr(settings, 'SUPABASE_STORAGE_BUCKET', 'products') or 'products'

    if sb_url and sb_key:
        from supabase import create_client
        sb = create_client(sb_url, sb_key)
        file_obj.seek(0)
        file_bytes = file_obj.read()
        content_type = getattr(file_obj, 'content_type', None) or mimetypes.guess_type(clean_name)[0] or 'image/jpeg'
        try:
            sb.storage.from_(bucket).upload(
                storage_path,
                file_bytes,
                {"content-type": content_type, "upsert": "true"},
            )
        except Exception as e:
            if 'not found' in str(e).lower() or 'bucket' in str(e).lower():
                sb.storage.create_bucket(bucket, options={"public": True})
                sb.storage.from_(bucket).upload(
                    storage_path,
                    file_bytes,
                    {"content-type": content_type, "upsert": "true"},
                )
            else:
                raise
        return sb.storage.from_(bucket).get_public_url(storage_path)

    raise RuntimeError("Supabase Storage is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing).")


def delete_image_from_supabase(image_url):
    """
    Safely deletes an image from Supabase Storage bucket.
    Accepts full Supabase URLs or relative media paths.
    """
    if not image_url or not isinstance(image_url, str):
        return
    import urllib.parse
    from django.conf import settings
    try:
        from supabase import create_client
        sb_url = getattr(settings, 'SUPABASE_URL', '') or ''
        sb_key = getattr(settings, 'SUPABASE_SERVICE_ROLE_KEY', '') or ''
        bucket = getattr(settings, 'SUPABASE_STORAGE_BUCKET', 'products') or 'products'
        if not sb_url or not sb_key:
            return
        sb = create_client(sb_url, sb_key)
        clean = urllib.parse.unquote(str(image_url).strip())
        path = None
        for b in [f'/{bucket}/', '/products/', '/products_image/']:
            if b in clean:
                path = clean.split(b)[-1].split('?')[0]
                break
        if not path and '/media/' in clean:
            path = clean.split('/media/')[-1].lstrip('/')
        if path:
            sb.storage.from_(bucket).remove([path])
    except Exception as e:
        logger.warning(f"Could not delete image from Supabase {image_url}: {e}")


def increment_product_cache_version():
    try:
        cache.incr('product_cache_version')
    except ValueError:
        cache.set('product_cache_version', 1, timeout=None)
