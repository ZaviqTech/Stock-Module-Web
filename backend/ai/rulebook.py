import json
from functools import lru_cache
from pathlib import Path

RULEBOOK_PATH = Path(__file__).resolve().parent / "rulebook.json"

CATEGORY_ALIASES = {
    "necklace": "Necklace",
    "necklace set": "Necklace",
    "choker": "Necklace",
    "haram": "Necklace",
    "haar": "Necklace",
    "rani haar": "Necklace",
    "mala": "Necklace",
    "hasli": "Necklace",
    "hansli": "Necklace",
    "tushi": "Necklace",
    "dokiya": "Necklace",
    "earring": "Earrings",
    "earrings": "Earrings",
    "jhumka": "Earrings",
    "jhumki": "Earrings",
    "tops": "Earrings",
    "stud": "Earrings",
    "studs": "Earrings",
    "chandbali": "Earrings",
    "sui dhaga": "Earrings",
    "sui-dhaga": "Earrings",
    "bali": "Earrings",
    "hoop": "Earrings",
    "bangle": "Bangle / Kada / Bracelet",
    "bangles": "Bangle / Kada / Bracelet",
    "kada": "Bangle / Kada / Bracelet",
    "kangan": "Bangle / Kada / Bracelet",
    "patla": "Bangle / Kada / Bracelet",
    "chudi": "Bangle / Kada / Bracelet",
    "bracelet": "Bangle / Kada / Bracelet",
    "bracelets": "Bangle / Kada / Bracelet",
    "ring": "Ring",
    "rings": "Ring",
    "ladies ring": "Ring",
    "gents ring": "Ring",
    "couple ring": "Ring",
    "mangalsutra": "Mangalsutra",
    "vati": "Mangalsutra",
    "chain": "Chain",
    "chains": "Chain",
    "pendant": "Pendant / Pendant Set",
    "pendant set": "Pendant / Pendant Set",
    "locket": "Pendant / Pendant Set",
    "nath": "Nath / Nosepin",
    "nosepin": "Nath / Nosepin",
    "nose pin": "Nath / Nosepin",
    "payal": "Payal / Anklet",
    "anklet": "Payal / Anklet",
    "tikka": "Maang Tikka",
    "maang tikka": "Maang Tikka",
    "bar": "Coin / Bar / Article",
    "coin": "Coin / Bar / Article",
    "article": "Coin / Bar / Article",
    "sheet art": "Coin / Bar / Article",
    "murti": "Coin / Bar / Article",
    "idol": "Coin / Bar / Article",
}


@lru_cache(maxsize=1)
def load_rulebook() -> dict:
    with open(RULEBOOK_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def resolve_category(item_name: str | None) -> str:
    """Maps a product's item/category string to a canonical rulebook category."""
    categories = load_rulebook()
    if not item_name:
        return "Other"

    low = str(item_name).strip().lower()

    for cat_name in categories:
        if cat_name.lower() == low:
            return cat_name

    if low in CATEGORY_ALIASES:
        return CATEGORY_ALIASES[low]

    for alias, target_cat in sorted(CATEGORY_ALIASES.items(), key=lambda kv: len(kv[0]), reverse=True):
        if alias in low:
            return target_cat

    return "Other"


def get_category_rules(item_or_category: str | None) -> tuple[str, dict]:
    """Returns (canonical_category, allowed_fields_dict) directly from rulebook.json."""
    rb = load_rulebook()
    cat = resolve_category(item_or_category)
    return cat, dict(rb.get(cat, {}))


def validate_ai_profile(item_or_category: str | None, raw_profile: dict) -> dict:
    """Validates & normalizes an AI-returned JSON object against the category's rulebook."""
    cat, rules = get_category_rules(item_or_category)
    out = {"category": cat}
    if not isinstance(raw_profile, dict):
        return out

    for field, allowed in rules.items():
        val = raw_profile.get(field)
        if field == "craft_work":
            if isinstance(val, list):
                valid_list = [x for x in val if x in allowed]
                out[field] = valid_list or (["Other"] if "Other" in allowed else [allowed[0]])
            elif val in allowed:
                out[field] = [val]
            else:
                out[field] = ["Other"] if "Other" in allowed else [allowed[0]]
        else:
            if val in allowed:
                out[field] = val
            else:
                matched = next((opt for opt in allowed if isinstance(val, str) and opt.lower() == val.strip().lower()), None)
                out[field] = matched or ("Other" if "Other" in allowed else allowed[0])
    return out
