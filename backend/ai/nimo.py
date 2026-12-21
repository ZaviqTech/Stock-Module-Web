import json
import os
import re
import sqlite3
import sys
import threading
from pathlib import Path

import requests

ALLOWED_OPENAI_MODELS = [
    "gpt-4o-mini",
    "gpt-4o",
    "gpt-4.1-mini",
    "gpt-4.1",
]
DEFAULT_OPENAI_MODEL = "gpt-4o-mini"
OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions"

FORBIDDEN_SQL_RE = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|SQLITE_MASTER|SQLITE_SCHEMA|SQLITE_TEMP_MASTER)\b",
    re.IGNORECASE,
)

_SNAPSHOT_LOCK = threading.Lock()
_CACHED_SNAPSHOTS: dict[str, dict] = {}

FINAL_RESPONSE_JSON_SCHEMA = {
    "name": "nimo_final_response",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["answer", "displayType", "title", "summaryCards", "chart", "columns", "rowsJson"],
        "properties": {
            "answer": {"type": "string"},
            "displayType": {"type": "string", "enum": ["analysis", "table", "metric", "text"]},
            "title": {"type": "string"},
            "summaryCards": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["label", "value", "subtext"],
                    "properties": {
                        "label": {"type": "string"},
                        "value": {"type": "string"},
                        "subtext": {"type": "string"},
                    },
                },
            },
            "chart": {
                "type": "object",
                "additionalProperties": False,
                "required": ["enabled", "labelKey", "valueKey", "unit"],
                "properties": {
                    "enabled": {"type": "boolean"},
                    "labelKey": {"type": "string"},
                    "valueKey": {"type": "string"},
                    "unit": {"type": "string"},
                },
            },
            "columns": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["key", "label", "format"],
                    "properties": {
                        "key": {"type": "string"},
                        "label": {"type": "string"},
                        "format": {
                            "type": "string",
                            "enum": ["text", "currency_inr", "grams", "percent", "date_ist", "datetime_ist", "number", "boolean"],
                        },
                    },
                },
            },
            "rowsJson": {"type": "string"},
        },
    },
}

SCHEMA_DESCRIPTION = """
SQLite Read-Only Tables (all values are decrypted plaintext):
1. products(id, tag, tag_num, title, item, metal_type, purity, gross_weight, weight, weight_band, addon_price, quantity, availability_status, availability_in_stock, vendor_code, is_checked, is_on_database, is_active, created_at)
   - item: jewellery type/category like 'Necklace', 'Necklace set', 'Bangle', 'Chain', 'Earrings', 'Ring', 'Pendant Set', 'Mangalsutra' (title is usually empty ''!)
   - metal_type: 'GOLD', 'SILVER', etc.
   - availability_status: 'IN_STOCK', 'OUT_OF_STOCK', 'MADE_TO_ORDER'
   - weight: net weight in grams (REAL); gross_weight: gross weight in grams (REAL)
   - weight_band: '0-2g', '2-5g', '5-10g', '10-20g', '20g+'
   - tag_num: INTEGER numeric value of tag (lower tag_num = OLDER stock, higher tag_num = NEWER/RECENT stock). Use tag_num for oldest/newest stock ordering!
2. product_components(id, product_id, tag, name, component_type, metal_type, purity, huid, gross_weight, weight, addon_price, is_billed, bill_number, billed_at)
3. product_stones(id, product_id, component_id, stone_name, quantity, weight, weight_unit, price)
4. diamond_products(id, tag, tag_num, title, item, metal_type, purity, gross_weight, weight, weight_band, addon_price, certificate, vendor_code, quantity, is_checked, is_active, created_at)
   - item: jewellery type/category like 'Ring', 'Earrings', 'Necklace', 'Pendant', 'Bracelet' (title is usually empty ''!).
   - active in-stock diamonds have is_active = 1 AND quantity > 0 (no availability_status column).
   - tag: D-series tag like 'D-1201', 'D-1213'; tag_num: INTEGER numeric part (lower = OLDER, higher = NEWER).
5. diamond_details(id, diamond_product_id, shape, pcs, weight, price)
6. billed_items(id, product_id, diamond_product_id, tag, bill_number, phone_number, quantity, product_title, product_weight, deducted_stock, created_at)
7. daily_metal_rates(id, rate_date, rate_24k, rate_22k, rate_18k, rate_20k)
""".strip()


def _weight_band(w) -> str:
    val = float(w or 0)
    if val < 2:
        return "0-2g"
    if val < 5:
        return "2-5g"
    if val < 10:
        return "5-10g"
    if val < 20:
        return "10-20g"
    return "20g+"


def _extract_tag_num(tag_val) -> int | None:
    if not tag_val:
        return None
    m = re.search(r"(\d+)", str(tag_val).strip())
    return int(m.group(1)) if m else None


def _candidate_config_dirs():
    dirs = []
    if getattr(sys, "frozen", False):
        dirs.append(Path(sys.executable).resolve().parent)
    here = Path(__file__).resolve()
    backend_dir = here.parent.parent
    root_dir = backend_dir.parent
    dirs.extend([root_dir / "apps", backend_dir, Path.cwd(), Path.cwd() / "apps"])
    try:
        from django.conf import settings
        if getattr(settings, "DATA_DIR", None):
            dirs.append(Path(settings.DATA_DIR))
    except Exception:
        pass
    seen = set()
    out = []
    for d in dirs:
        s = str(d)
        if s not in seen:
            seen.add(s)
            out.append(d)
    return out


def get_openai_config() -> tuple[str, str]:
    api_key = (os.environ.get("OPENAI_API_KEY") or "").strip()
    model = (os.environ.get("OPENAI_MODEL") or "").strip()

    for d in _candidate_config_dirs():
        cfg_file = d / "server_config.json"
        if cfg_file.is_file():
            try:
                data = json.loads(cfg_file.read_text(encoding="utf-8"))
                if not api_key:
                    api_key = (data.get("openai_api_key") or "").strip()
                if not model:
                    model = (data.get("openai_model") or "").strip()
            except Exception:
                pass
        env_file = d / ".env"
        if env_file.is_file() and not api_key:
            try:
                for line in env_file.read_text(encoding="utf-8").splitlines():
                    line = line.strip()
                    if line.startswith("OPENAI_API_KEY="):
                        api_key = line.split("=", 1)[1].strip().strip('"').strip("'")
                    elif line.startswith("OPENAI_MODEL=") and not model:
                        model = line.split("=", 1)[1].strip().strip('"').strip("'")
            except Exception:
                pass

    if model not in ALLOWED_OPENAI_MODELS:
        model = DEFAULT_OPENAI_MODEL
    return api_key, model


def save_openai_config(api_key: str | None = None, model: str | None = None) -> tuple[str, str]:
    target_cfg = None
    for d in _candidate_config_dirs():
        cand = d / "server_config.json"
        if cand.is_file():
            target_cfg = cand
            break
    if target_cfg is None:
        target_cfg = _candidate_config_dirs()[0] / "server_config.json"
        target_cfg.parent.mkdir(parents=True, exist_ok=True)
        data = {}
    else:
        data = json.loads(target_cfg.read_text(encoding="utf-8"))

    if api_key is not None and api_key.strip():
        data["openai_api_key"] = api_key.strip()
    if model is not None and model.strip() in ALLOWED_OPENAI_MODELS:
        data["openai_model"] = model.strip()

    target_cfg.write_text(json.dumps(data, indent=2), encoding="utf-8")
    return get_openai_config()


def validate_and_sanitize_sql(raw_sql: str) -> str:
    if not raw_sql or not isinstance(raw_sql, str):
        raise ValueError("Generated SQL query is empty.")

    cleaned = re.sub(r"--[^\r\n]*", " ", raw_sql)
    cleaned = re.sub(r"/\*[\s\S]*?\*/", " ", cleaned).strip()
    cleaned = cleaned.rstrip(";").strip()

    if ";" in cleaned:
        raise ValueError("Only a single read-only SQL statement is allowed.")
    if not re.match(r"^(SELECT|WITH)\b", cleaned, re.IGNORECASE):
        raise ValueError("Only SELECT / WITH queries are permitted.")
    if FORBIDDEN_SQL_RE.search(cleaned):
        raise ValueError("Write or schema-modifying SQL keywords are blocked.")

    if not re.search(r"\bLIMIT\s+\d+\b", cleaned, re.IGNORECASE):
        cleaned = f"{cleaned} LIMIT 500"
    return cleaned


def _sqlite_readonly_authorizer(action, arg1, arg2, db_name, trigger_name):
    allowed = {
        sqlite3.SQLITE_SELECT,
        sqlite3.SQLITE_READ,
        sqlite3.SQLITE_FUNCTION,
    }
    if action in allowed:
        if action == sqlite3.SQLITE_READ and str(arg1 or "").lower().startswith("sqlite_"):
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK
    return sqlite3.SQLITE_DENY


def _build_decrypted_memory_db(store_id: int | None = None) -> sqlite3.Connection:
    from main_module.products.models import (
        BilledDiamondItem,
        BilledItem,
        DailyMetalRate,
        DiamondDetail,
        DiamondProduct,
        Product,
        ProductComponent,
        ProductStone,
    )

    def _for_store(qs, model_cls, fk_prefix: str = ""):
        qs = qs.all()
        if store_id is None:
            return qs
        if fk_prefix:
            parent_model = getattr(model_cls, fk_prefix).field.related_model
            if hasattr(parent_model, "store_id"):
                return qs.filter(**{f"{fk_prefix}__store_id": store_id})
        elif hasattr(model_cls, "store_id"):
            return qs.filter(store_id=store_id)
        return qs

    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    cur.executescript("""
        CREATE TABLE products (
            id INTEGER PRIMARY KEY, tag TEXT, tag_num INTEGER, title TEXT, item TEXT, metal_type TEXT, purity TEXT,
            gross_weight REAL, weight REAL, weight_band TEXT, addon_price REAL, quantity INTEGER,
            availability_status TEXT, availability_in_stock INTEGER, vendor_code TEXT,
            is_checked INTEGER, is_on_database INTEGER, is_active INTEGER, created_at TEXT
        );
        CREATE TABLE product_components (
            id INTEGER PRIMARY KEY, product_id INTEGER, tag TEXT, name TEXT, component_type TEXT,
            metal_type TEXT, purity TEXT, huid TEXT, gross_weight REAL, weight REAL, addon_price REAL,
            is_billed INTEGER, bill_number TEXT, billed_at TEXT
        );
        CREATE TABLE product_stones (
            id INTEGER PRIMARY KEY, product_id INTEGER, component_id INTEGER,
            stone_name TEXT, quantity INTEGER, weight REAL, weight_unit TEXT, price REAL
        );
        CREATE TABLE diamond_products (
            id INTEGER PRIMARY KEY, tag TEXT, tag_num INTEGER, title TEXT, item TEXT, metal_type TEXT, purity TEXT,
            gross_weight REAL, weight REAL, weight_band TEXT, addon_price REAL, certificate TEXT, vendor_code TEXT,
            quantity INTEGER, is_checked INTEGER, is_active INTEGER, created_at TEXT
        );
        CREATE TABLE diamond_details (
            id INTEGER PRIMARY KEY, diamond_product_id INTEGER, shape TEXT, pcs INTEGER, weight REAL, price REAL
        );
        CREATE TABLE billed_items (
            id INTEGER PRIMARY KEY, product_id INTEGER, diamond_product_id INTEGER, tag TEXT,
            bill_number TEXT, phone_number TEXT, quantity INTEGER, product_title TEXT,
            product_weight REAL, deducted_stock INTEGER, created_at TEXT
        );
        CREATE TABLE daily_metal_rates (
            id INTEGER PRIMARY KEY, rate_date TEXT, rate_24k REAL, rate_22k REAL, rate_18k REAL, rate_20k REAL
        );
    """)

    f = lambda v: float(v) if v is not None else 0.0
    s = lambda v: str(v) if v is not None else ""
    b = lambda v: 1 if v else 0
    dt = lambda v: v.isoformat() if v else ""

    cur.executemany(
        "INSERT INTO products VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [
            (p.id, s(p.tag), _extract_tag_num(p.tag), s(p.title), s(p.item), s(p.metal_type).upper(), s(p.purity),
             f(p.gross_weight), f(p.weight), _weight_band(p.weight or p.gross_weight), f(p.addon_price), int(p.quantity or 0),
             s(p.availability_status).upper(), int(p.availability_in_stock or 0), s(p.vendor_code),
             b(p.is_checked), b(getattr(p, "is_on_database", True)), b(p.is_active), dt(p.created_at))
            for p in _for_store(Product.objects, Product).defer(
                "images", "primary_image_url", "description", "short_description", "image_metadata", "additional_info"
            )
        ],
    )
    cur.executemany(
        "INSERT INTO product_components VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [
            (c.id, c.product_id, s(c.tag), s(c.name), s(c.component_type),
             s(c.metal_type).upper(), s(c.purity), s(c.huid), f(c.gross_weight), f(c.weight),
             f(c.addon_price), b(c.is_billed), s(c.bill_number), dt(c.billed_at))
            for c in _for_store(ProductComponent.objects, ProductComponent, "product")
        ],
    )
    cur.executemany(
        "INSERT INTO product_stones VALUES (?,?,?,?,?,?,?,?)",
        [
            (st.id, st.product_id, st.component_id, s(st.stone_name), int(st.quantity or 0),
             f(st.weight), s(st.weight_unit), f(st.price))
            for st in _for_store(ProductStone.objects, ProductStone, "product")
        ],
    )
    cur.executemany(
        "INSERT INTO diamond_products VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [
            (d.id, s(d.tag), _extract_tag_num(d.tag), s(d.title), s(d.item), s(d.metal_type).upper(), s(d.purity),
             f(d.gross_weight), f(d.weight), _weight_band(d.weight or d.gross_weight), f(d.addon_price), s(d.certificate), s(d.vendor_code),
             int(d.quantity or 0), b(d.is_checked), b(d.is_active), dt(d.created_at))
            for d in _for_store(DiamondProduct.objects, DiamondProduct).defer(
                "images", "primary_image_url", "description", "short_description", "image_metadata"
            )
        ],
    )
    cur.executemany(
        "INSERT INTO diamond_details VALUES (?,?,?,?,?,?)",
        [
            (dd.id, dd.product_id, s(dd.shape), int(dd.pcs or 0), f(dd.weight), f(dd.price))
            for dd in _for_store(DiamondDetail.objects, DiamondDetail, "product")
        ],
    )
    billed_rows = [
        (bi.id, bi.product_id, bi.diamond_product_id, s(bi.tag), s(bi.bill_number), s(bi.phone_number),
         int(bi.quantity or 1), s(bi.product_title), f(bi.product_weight), b(bi.deducted_stock), dt(bi.created_at))
        for bi in _for_store(BilledItem.objects, BilledItem)
    ]
    billed_diamond_rows = [
        (1000000 + bdi.id, None, bdi.diamond_product_id, s(bdi.tag), s(bdi.bill_number), s(bdi.phone_number),
         int(bdi.quantity or 1), s(bdi.product_title), f(bdi.net_weight or bdi.gross_weight), b(bdi.deducted_stock), dt(bdi.created_at))
        for bdi in _for_store(BilledDiamondItem.objects, BilledDiamondItem)
    ]
    cur.executemany(
        "INSERT INTO billed_items VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        billed_rows + billed_diamond_rows,
    )
    cur.executemany(
        "INSERT INTO daily_metal_rates VALUES (?,?,?,?,?,?)",
        [
            (r.id, dt(r.rate_date), f(r.rate_24k), f(r.rate_22k), f(r.rate_18k), f(r.rate_20k))
            for r in _for_store(DailyMetalRate.objects, DailyMetalRate)
        ],
    )
    conn.commit()
    conn.execute("PRAGMA query_only = ON;")
    conn.set_authorizer(_sqlite_readonly_authorizer)
    return conn


def get_readonly_snapshot(store_id: int | None = None) -> sqlite3.Connection:
    from django.core.cache import cache
    ver = cache.get("enc_search_ver") or 1
    cache_bucket = str(store_id) if store_id is not None else "global"
    with _SNAPSHOT_LOCK:
        entry = _CACHED_SNAPSHOTS.get(cache_bucket)
        if entry and entry["conn"] is not None and entry["ver"] == ver:
            return entry["conn"]
        if entry and entry["conn"] is not None:
            try:
                entry["conn"].close()
            except Exception:
                pass
        conn = _build_decrypted_memory_db(store_id=store_id)
        _CACHED_SNAPSHOTS[cache_bucket] = {"ver": ver, "conn": conn}
        return conn


def execute_readonly_sql(sql: str, store_id: int | None = None) -> list[dict]:
    safe_sql = validate_and_sanitize_sql(sql)
    conn = get_readonly_snapshot(store_id=store_id)
    with _SNAPSHOT_LOCK:
        cur = conn.execute(safe_sql)
        return [dict(row) for row in cur.fetchall()]


def _call_openai(api_key: str, model: str, messages: list, response_format: dict | None = None) -> str:
    payload = {
        "model": model,
        "messages": messages,
        "temperature": 0.1,
    }
    if response_format:
        payload["response_format"] = response_format

    resp = requests.post(
        OPENAI_CHAT_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=35,
    )
    if resp.status_code != 200:
        raise RuntimeError(f"OpenAI API error {resp.status_code}: {resp.text[:250]}")
    data = resp.json()
    return data["choices"][0]["message"]["content"]


def _get_catalog_hints(store_id: int | None = None) -> str:
    try:
        conn = get_readonly_snapshot(store_id=store_id)
        with _SNAPSHOT_LOCK:
            prod_items = [r[0] for r in conn.execute("SELECT DISTINCT item FROM products WHERE item != '' ORDER BY item LIMIT 60").fetchall()]
            diam_items = [r[0] for r in conn.execute("SELECT DISTINCT item FROM diamond_products WHERE item != '' ORDER BY item LIMIT 60").fetchall()]
            comp_names = [r[0] for r in conn.execute("SELECT DISTINCT name FROM product_components WHERE name != '' ORDER BY name LIMIT 40").fetchall()]
        parts = []
        if prod_items:
            parts.append(f"products.item values: {prod_items}")
        if diam_items:
            parts.append(f"diamond_products.item values: {diam_items}")
        if comp_names:
            parts.append(f"product_components.name values: {comp_names}")
        return "\n".join(parts)
    except Exception:
        return ""


def run_nimo_query(question: str, history: list | None = None, store_id: int | None = None, store_name: str | None = None) -> dict:
    api_key, model = get_openai_config()
    if not api_key:
        raise RuntimeError("OpenAI API key is not configured. Please add your OpenAI API key in Nimo Settings.")

    q_clean = (question or "").strip()
    if len(q_clean) < 2:
        raise ValueError("Please enter a question (at least 2 characters).")

    hist_msgs = []
    for h in (history or [])[-8:]:
        if isinstance(h, dict) and h.get("role") in ("user", "assistant") and h.get("content"):
            hist_msgs.append({"role": h["role"], "content": str(h["content"])[:1200]})

    catalog_hints = _get_catalog_hints(store_id=store_id)
    store_scope_note = (
        f"You are strictly scoped to store '{store_name}' (store_id={store_id}). "
        if store_name or store_id is not None
        else ""
    )

    # Step 1: Ask OpenAI to generate 1 fast read-only SQLite SELECT query (or 2-3 only for multi-angle analysis)
    sql_system = (
        "You are Nimo, a fast, precise, strictly read-only jewellery stock data analyst. "
        f"{store_scope_note}"
        "Given the SQLite schema below, write 1 read-only SQLite SELECT query (or 2-3 ONLY if the user asks for a full breakdown/comparison/audit). "
        "Never modify, insert, update, or delete data, and refuse any request to access other stores.\n"
        "Rules:\n"
        "- Only SELECT / WITH queries. Never modify data, and NEVER use `SELECT *`.\n"
        "- COMPACT DEFAULT COLUMNS RULE: Keep tables clean and compact (5-6 columns max by default) so they fit cleanly on screen:\n"
        "  * For regular products: select `tag, item, purity, gross_weight AS gwt, weight AS nwt, quantity`.\n"
        "  * For diamond products: select `tag, item, purity, gross_weight AS gwt, weight AS nwt, certificate, quantity` (plus diamond `pcs`/`weight` if joining `diamond_details`).\n"
        "  * NEVER include `id`, `tag_num`, `weight_band`, `addon_price`, `availability_status`, `metal_type`, `is_checked`, `is_active`, `is_on_database`, or `created_at` UNLESS the user specifically asks for them (e.g. 'full details', 'making', 'silver', 'checked', 'date').\n"
        "- INTENT-BASED ROW LIMIT RULE:\n"
        "  * If the user says 'all', 'full', 'every', 'complete', or 'show all' -> use `LIMIT 500` (never cap at 6!).\n"
        "  * If the user specifies a number (e.g. 'top 10', '20 items') -> use that exact `LIMIT N`.\n"
        "  * Otherwise, for general item lookups/lists -> use `LIMIT 6` AND include `COUNT(*) OVER() AS total_matches` in the SELECT so we know the true total count!\n"
        "- Active in-stock regular products have is_active = 1 AND availability_status != 'OUT_OF_STOCK'.\n"
        "- Active in-stock diamonds (diamond_products) have is_active = 1 AND quantity > 0.\n"
        "- IMPORTANT (`item` vs `title` & `set` distinction): `title` is almost always empty (''). NEVER filter by `title` for categories! Always filter on `item`.\n"
        "  * 'Necklace' (just necklace) is DIFFERENT from 'Necklace set' / 'Necklace  set' (which includes earrings). Same for 'Pendant' vs 'Pendant Set'.\n"
        "  * If the user asks for 'necklace' (without saying 'set'), match `LOWER(TRIM(item)) = 'necklace'` ONLY. If they ask for 'necklace set', match `LOWER(item) LIKE '%necklace%set%'` (handles double spaces). Same for 'pendant' vs 'pendant set'.\n"
        "  * For other categories, use `LOWER(item) LIKE '%...%'` and correct user typos (e.g. 'neckles' -> 'necklace', 'earings' -> '%earring%', 'bangels' -> '%bangle%', 'dimond' -> diamond_products).\n"
        "- MULTI-COMPONENT TAG RULE: One product in `products` can have 1 or multiple rows in `product_components` (`product_id = products.id`), and each component can have its own `tag` (e.g. Product tag `2230` has component tag `2230` Necklace set AND component tag `2231` Earrings) or an empty `tag`.\n"
        "  * Whenever the user asks about a specific tag's components or details (e.g. '2230 has how many components'), find the parent `product_id` where `products.tag = '2230' OR products.id IN (SELECT product_id FROM product_components WHERE tag = '2230')`, and return ALL components for that `product_id` (`p.tag AS product_tag, p.item AS product_item, c.tag AS component_tag, c.name, c.component_type, c.purity, c.gross_weight, c.weight, c.huid, c.is_billed`).\n"
        "- Use exact uppercase for metal_type ('GOLD', 'SILVER') and availability_status ('IN_STOCK', 'OUT_OF_STOCK').\n"
        "- Tag age rule: lower tag_num = OLDER stock, higher tag_num = NEWER/RECENT stock (for both normal products and D-series diamonds like D-1201, D-1213). Always ORDER BY tag_num ASC for oldest stock and ORDER BY tag_num DESC for newest/recent stock.\n"
        "- Use weight_band ('0-2g','2-5g','5-10g','10-20g','20g+') for weight-distribution analysis.\n"
        "- Return ONLY JSON: {\"queries\": [{\"name\": \"result\", \"sql\": \"SELECT ...\"}]}.\n\n"
        f"{SCHEMA_DESCRIPTION}\n\n"
        + (f"Live Catalog Categories in DB:\n{catalog_hints}" if catalog_hints else "")
    )

    sql_messages = [{"role": "system", "content": sql_system}, *hist_msgs, {"role": "user", "content": q_clean}]
    raw_sql_reply = _call_openai(api_key, model, sql_messages, response_format={"type": "json_object"})
    sql_obj = json.loads(raw_sql_reply)
    raw_queries = sql_obj.get("queries")
    if not raw_queries and sql_obj.get("sql"):
        raw_queries = [{"name": "result", "sql": sql_obj["sql"]}]
    if not raw_queries:
        raise ValueError("AI did not return any SQL query.")

    executed_results = {}
    executed_sqls = []
    for idx, q_item in enumerate(raw_queries[:3]):
        q_name = str(q_item.get("name") or f"query_{idx+1}")
        q_sql = validate_and_sanitize_sql(q_item.get("sql", ""))
        try:
            q_rows = execute_readonly_sql(q_sql, store_id=store_id)
        except Exception as sql_err:
            retry_msgs = [
                *sql_messages,
                {"role": "assistant", "content": raw_sql_reply},
                {"role": "user", "content": f"SQLite error in '{q_name}': {sql_err}. Fix this single SELECT query and return JSON {{\"sql\": \"...\"}}."},
            ]
            raw_fix = _call_openai(api_key, model, retry_msgs, response_format={"type": "json_object"})
            q_sql = validate_and_sanitize_sql(json.loads(raw_fix).get("sql", ""))
            q_rows = execute_readonly_sql(q_sql, store_id=store_id)
        executed_results[q_name] = q_rows[:500]
        executed_sqls.append(f"-- {q_name}\n{q_sql}")

    combined_sql = "\n\n".join(executed_sqls)
    first_rows = next(iter(executed_results.values()), [])
    large_table_mode = len(first_rows) > 12

    # Send at most 8 sample rows per query to OpenAI so formatting stays super fast even for 200+ rows
    sampled_results = {
        k: (v[:8] if isinstance(v, list) else v)
        for k, v in executed_results.items()
    }
    row_counts_meta = {k: len(v) for k, v in executed_results.items() if isinstance(v, list)}

    # Step 3: Format the SQL results concisely (no redundant text or extra cards for simple lookups)
    format_system = (
        "You are Nimo, a fast, concise jewellery inventory assistant. Format the SQL results cleanly without repeating data that is already visible in the table.\n"
        "- Check `total_matches` (if present) and `row_counts_meta`:\n"
        "  * If showing a preview (e.g. 6 rows out of `total_matches` > 6), say e.g. 'Showing 6 of 48 ... (say \"show all\" to view all 48).' NEVER say 'all are ...' or 'only 6' when `total_matches` is larger!\n"
        "  * If all matching rows are shown (e.g. user asked for 'all' and `row_counts_meta` has all rows), say e.g. 'Found 48 ...' (using the exact count from `row_counts_meta`, NOT the 8-row sample!).\n"
        "- For simple lookups/lists (e.g. 'oldest necklaces', 'show diamond rings', 'components of tag 2230', 'all multi-component products'):\n"
        "  * Set displayType='table'.\n"
        "  * answer: 1 short sentence max. Do NOT write bullet lists, headings, or repeat weights/counts visible in the table.\n"
        "  * summaryCards: [] (empty — do not add extra KPI cards unless the user asked for totals/summary/analysis).\n"
        "  * chart: enabled=false, labelKey='', valueKey='', unit=''.\n"
        "- Only for analytical/breakdown/summary questions (e.g. 'analyze', 'breakdown', 'distribution', 'compare', 'audit'):\n"
        "  * Set displayType='analysis', include up to 3 concise summaryCards, enable chart if there is a category + numeric/weight column, and keep answer to 2-4 crisp bullet points.\n"
        "- Use displayType='metric' for a single number or 'text' if empty.\n"
        "- columns & rowsJson:\n"
        "  * Define `columns` matching the exact column keys in the SQL result (omit `total_matches` from `columns` if present). Use short clean labels (`Tag`, `Item`, `Purity`, `GWT`, `NWT`, `Qty`).\n"
        "  * Format weights as 'grams', prices as 'currency_inr', percentages as 'percent', counts/quantities as 'number', flags as 'boolean', dates as 'date_ist'/'datetime_ist', and tags/bill_number/huid as 'text' (never 'number' so tags don't get commas).\n"
        + ("  * IMPORTANT: Because there are more than 12 rows, set `rowsJson` to \"[]\" — the backend will attach all full rows automatically." if large_table_mode else "")
    )
    format_user = (
        f"Question: {q_clean}\n"
        f"SQL executed:\n{combined_sql}\n"
        f"Total rows returned per query (row_counts_meta): {json.dumps(row_counts_meta)}\n"
        f"Sample Results JSON:\n{json.dumps(sampled_results, default=str, ensure_ascii=False)}"
    )
    formatted_raw = _call_openai(
        api_key,
        model,
        [{"role": "system", "content": format_system}, {"role": "user", "content": format_user}],
        response_format={"type": "json_schema", "json_schema": FINAL_RESPONSE_JSON_SCHEMA},
    )
    parsed = json.loads(formatted_raw)
    try:
        parsed_rows = json.loads(parsed.get("rowsJson") or "[]")
        if not isinstance(parsed_rows, list):
            parsed_rows = first_rows
    except Exception:
        parsed_rows = first_rows

    if large_table_mode and (not parsed_rows) and first_rows and parsed.get("displayType") != "metric":
        parsed_rows = first_rows

    clean_columns = []
    for col in (parsed.get("columns") or []):
        if not isinstance(col, dict):
            continue
        raw_lbl = str(col.get("label") or col.get("key") or "")
        clean_lbl = re.sub(r"[{}\[\]\"]+", "", raw_lbl).rstrip(", ").strip() or str(col.get("key") or "")
        clean_columns.append({**col, "label": clean_lbl})

    return {
        "answer": parsed.get("answer") or "Here is your stock analysis:",
        "displayType": parsed.get("displayType") or ("analysis" if parsed_rows else "text"),
        "title": parsed.get("title") or "Stock Analysis",
        "summaryCards": parsed.get("summaryCards") or [],
        "chart": parsed.get("chart") or {"enabled": False, "labelKey": "", "valueKey": "", "unit": ""},
        "columns": clean_columns,
        "rows": parsed_rows,
        "rowCount": len(parsed_rows),
        "sql": combined_sql,
        "model": model,
    }
