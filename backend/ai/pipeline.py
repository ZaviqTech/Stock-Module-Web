import logging
import queue
import threading
import time

from django.utils import timezone

from .analyzer import (
    AnalysisError,
    NoApiKeyError,
    OfflineError,
    analyze_jewellery_image,
    get_gemini_api_key,
    load_and_compress_image,
)

logger = logging.getLogger(__name__)

_TASK_QUEUE: queue.Queue = queue.Queue()
_QUEUED_KEYS: set = set()
_LOCK = threading.Lock()
_WORKER_STARTED = False
_SCHEDULER_STARTED = False


def _build_context_and_image(billed_obj, is_diamond: bool):
    """Extracts image URL/path and minimal non-sensitive product specs for AI."""
    img_src = billed_obj.primary_image_url or ""
    item_name = billed_obj.product_title or ""
    metal_type = "gold"
    purity = ""
    weight_grams = float(getattr(billed_obj, "product_weight", None) or getattr(billed_obj, "net_weight", None) or 0)
    stones = []
    diamonds = []

    prod = getattr(billed_obj, "diamond_product", None) if is_diamond else (getattr(billed_obj, "product", None) or getattr(billed_obj, "diamond_product", None))
    if prod is not None:
        if not img_src:
            imgs = prod.images if isinstance(getattr(prod, "images", None), list) else []
            img_src = getattr(prod, "primary_image_url", None) or (imgs[0] if imgs else "")
        item_name = getattr(prod, "item", None) or getattr(prod, "title", None) or item_name
        metal_type = getattr(prod, "metal_type", None) or metal_type
        purity = getattr(prod, "purity", None) or ""
        if not weight_grams:
            weight_grams = float(getattr(prod, "weight", None) or getattr(prod, "gross_weight", None) or 0)
        try:
            stones = [
                {"name": s.stone_name, "weight": float(s.weight or 0)}
                for s in prod.stones.all()
                if s.stone_name
            ]
        except Exception:
            pass
        if hasattr(prod, "diamonds"):
            try:
                diamonds = [
                    {"shape": d.shape, "pcs": d.pcs, "weight_cts": float(d.weight or 0)}
                    for d in prod.diamonds.all()
                ]
            except Exception:
                pass

    ctx = {
        "item": item_name,
        "metal_type": metal_type,
        "purity": purity,
        "weight_grams": weight_grams,
        "stones": stones,
        "diamonds": diamonds,
    }
    return img_src, ctx


def process_single_billed_item(model_kind: str, pk: int) -> str:
    """
    Runs AI analysis once for a single BilledItem or BilledDiamondItem.
    Idempotent: skips immediately if already completed with ai_design_profile.
    """
    from main_module.products.models import BilledDiamondItem, BilledItem, ensure_ai_billed_columns

    ensure_ai_billed_columns()
    model_cls = BilledDiamondItem if model_kind == "diamond" else BilledItem
    obj = model_cls.objects.filter(pk=pk).first()
    if obj is None:
        return "missing"

    if (obj.ai_analysis_status or "").strip().lower() == "completed" and obj.ai_design_profile:
        return "already_completed"

    is_diamond = model_kind == "diamond" or getattr(obj, "diamond_product_id", None) is not None
    img_src, ctx = _build_context_and_image(obj, is_diamond=is_diamond)

    if not img_src:
        obj.ai_analysis_status = "no_image"
        obj.ai_analysis_error = ""
        obj.save(update_fields=["ai_analysis_status", "ai_analysis_error", "updated_at"])
        return "no_image"

    obj.ai_analysis_status = "processing"
    obj.ai_analysis_error = ""
    obj.save(update_fields=["ai_analysis_status", "ai_analysis_error", "updated_at"])

    try:
        img_bytes, mime_type = load_and_compress_image(img_src)
        profile = analyze_jewellery_image(img_bytes, mime_type, ctx)
        obj.ai_design_profile = profile
        obj.ai_analysis_status = "completed"
        obj.ai_analysis_error = ""
        obj.ai_analyzed_at = timezone.now()
        obj.save(update_fields=["ai_design_profile", "ai_analysis_status", "ai_analysis_error", "ai_analyzed_at", "updated_at"])
        return "completed"
    except NoApiKeyError as e:
        obj.ai_analysis_status = "pending"
        obj.ai_analysis_error = str(e)[:300]
        obj.save(update_fields=["ai_analysis_status", "ai_analysis_error", "updated_at"])
        return "no_api_key"
    except OfflineError as e:
        # Silent offline handling: keep as pending for automatic retry once online
        obj.ai_analysis_status = "pending"
        obj.ai_analysis_error = f"offline_pending: {str(e)[:240]}"
        obj.save(update_fields=["ai_analysis_status", "ai_analysis_error", "updated_at"])
        return "offline_pending"
    except FileNotFoundError as e:
        obj.ai_analysis_status = "no_image"
        obj.ai_analysis_error = str(e)[:300]
        obj.save(update_fields=["ai_analysis_status", "ai_analysis_error", "updated_at"])
        return "no_image"
    except (AnalysisError, Exception) as e:
        logger.warning("AI analysis failed for %s#%s: %s", model_kind, pk, e)
        obj.ai_analysis_status = "failed"
        obj.ai_analysis_error = str(e)[:300]
        obj.save(update_fields=["ai_analysis_status", "ai_analysis_error", "updated_at"])
        return "failed"


def _worker_loop():
    while True:
        key = _TASK_QUEUE.get()
        try:
            model_kind, pk = key
            process_single_billed_item(model_kind, pk)
        except Exception as e:
            logger.debug("AI pipeline worker error: %s", e)
        finally:
            with _LOCK:
                _QUEUED_KEYS.discard(key)
            _TASK_QUEUE.task_done()


def _ensure_worker_started():
    global _WORKER_STARTED
    with _LOCK:
        if not _WORKER_STARTED:
            t = threading.Thread(target=_worker_loop, name="ai-design-worker", daemon=True)
            t.start()
            _WORKER_STARTED = True


def enqueue_billed_analysis(pk: int, model_kind: str = "main") -> bool:
    """
    Silently queues a billed item for background AI dissection.
    Deduplicates by (model_kind, pk) so the same item is never processed repeatedly.
    """
    _ensure_worker_started()
    key = (model_kind, int(pk))
    with _LOCK:
        if key in _QUEUED_KEYS:
            return False
        _QUEUED_KEYS.add(key)
        _TASK_QUEUE.put(key)
    return True


def retry_pending_billed_analyses(limit: int = 25) -> int:
    """
    Finds pending billed items (e.g. saved while offline) and enqueues them once.
    Skips cleanly if no GEMINI_API_KEY is configured.
    """
    if not get_gemini_api_key():
        return 0

    from main_module.products.models import BilledDiamondItem, BilledItem, ensure_ai_billed_columns
    ensure_ai_billed_columns()

    queued = 0
    for kind, cls in (("main", BilledItem), ("diamond", BilledDiamondItem)):
        pending = cls.objects.filter(ai_analysis_status="pending")[:limit]
        for obj in pending:
            if obj.ai_design_profile:
                continue
            if enqueue_billed_analysis(obj.pk, model_kind=kind):
                queued += 1
    return queued


def start_background_retry_scheduler(interval_seconds: int = 600):
    """Starts a quiet daemon timer that retries offline-pending items periodically."""
    global _SCHEDULER_STARTED
    with _LOCK:
        if _SCHEDULER_STARTED:
            return
        _SCHEDULER_STARTED = True

    def _loop():
        time.sleep(20)
        while True:
            try:
                retry_pending_billed_analyses(limit=20)
            except Exception:
                pass
            time.sleep(interval_seconds)

    threading.Thread(target=_loop, name="ai-retry-scheduler", daemon=True).start()
