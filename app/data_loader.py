from functools import lru_cache
import json
from pathlib import Path
from typing import Any
import unicodedata

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "sherpa_master_db.json"

CANONICAL_PRODUCTS = [
    "Green hydrogen",
    "e-Methanol",
    "e-Diesel",
    "e-Methane",
]


def _norm_str(val: Any) -> str:
    text = str(val or "").strip().lower()
    return "".join(
        ch for ch in unicodedata.normalize("NFD", text) if unicodedata.category(ch) != "Mn"
    )


@lru_cache(maxsize=1)
def get_master_db() -> dict[str, Any]:
    if not DB_PATH.exists():
        return {}
    return json.loads(DB_PATH.read_text(encoding="utf-8"))


def reload_master_db() -> dict[str, Any]:
    """Vide le cache mémoire et recharge sherpa_master_db.json après un import."""
    get_master_db.cache_clear()
    return get_master_db()


def get_custom_site_overrides(
    region: str | None, city: str | None = None
) -> dict[str, Any]:
    """Retourne les valeurs importées dans custom_tables correspondant à la ville ou région."""
    db = get_master_db()
    custom_tables = db.get("custom_tables")
    if not isinstance(custom_tables, dict):
        return {}

    candidates = [c for c in (_norm_str(city), _norm_str(region)) if c]
    if not candidates:
        return {}

    for target in candidates:
        for rows in custom_tables.values():
            if not isinstance(rows, list):
                continue
            for row in rows:
                if not isinstance(row, dict):
                    continue
                loc_val = _norm_str(
                    row.get("city")
                    or row.get("ville")
                    or row.get("region")
                    or row.get("id")
                    or ""
                )
                if loc_val == target:
                    return row
    return {}


def get_pvgis_site_metrics(site_or_region: str) -> dict[str, Any] | None:
    db = get_master_db()
    solar = db.get("solar_pvgis", {})
    key_norm = _norm_str(site_or_region)
    for site, metrics in solar.items():
        if not isinstance(metrics, dict):
            continue
        site_norm = _norm_str(site)
        reg_norm = _norm_str(metrics.get("region", ""))
        if (site_norm and site_norm in key_norm) or (reg_norm and reg_norm in key_norm):
            return metrics
    return None


def get_wind_gwa_summary(region: str) -> dict[str, Any] | None:
    db = get_master_db()
    wind = db.get("wind_gwa", {})
    key_norm = _norm_str(region)
    for reg, data in wind.items():
        reg_norm = _norm_str(reg)
        if reg_norm and (reg_norm in key_norm or key_norm in reg_norm):
            return data
    return None


def get_wind_flh_bonus_hours(region: str) -> float:
    wind = get_wind_gwa_summary(region)
    if not isinstance(wind, dict):
        return 0.0
    for k, v in wind.items():
        kl = _norm_str(k)
        if any(w in kl for w in ("flh", "full_load", "capacity_factor", "cf")) and isinstance(
            v, (int, float)
        ):
            val = float(v)
            if 0.0 < val <= 1.0:
                return round(val * 8760.0 * 0.25, 1)
            if 100.0 <= val <= 6000.0:
                return round((val - 2500.0) * 0.15, 1)
    sheets = wind.get("sheets")
    if isinstance(sheets, dict) and sheets:
        return 120.0
    return 0.0


def _extract_numeric_mean(
    records: Any,
    keywords: tuple[str, ...],
    default: float,
    min_v: float,
    max_v: float,
) -> float:
    if not isinstance(records, list):
        return default
    vals: list[float] = []
    for row in records:
        if not isinstance(row, dict):
            continue
        for k, v in row.items():
            if v is None:
                continue
            kl = _norm_str(k)
            if any(w in kl for w in keywords):
                try:
                    raw_num = str(v).replace(",", ".").split()[0]
                    num = float(raw_num)
                    if min_v <= num <= max_v:
                        vals.append(num)
                except (ValueError, TypeError):
                    continue
    return round(sum(vals) / len(vals), 4) if vals else default


def get_desalination_sec_kwh_m3(default: float = 3.5) -> float:
    db = get_master_db()
    desal = db.get("desalination_v6", {})
    rows = (desal.get("Synthese_modele") or []) + (desal.get("Technologies") or [])
    return _extract_numeric_mean(
        rows,
        ("sec", "kwh/m3", "kwh_m3", "energie", "consommation"),
        default,
        1.0,
        25.0,
    )


def get_storage_cost_eur_kwh(default: float = 180.0) -> float:
    db = get_master_db()
    stock = db.get("storage_v3", {})
    rows = (stock.get("Couts_Maroc") or []) + (stock.get("Synthese_modele") or [])
    return _extract_numeric_mean(
        rows,
        ("capex", "cout", "eur/kwh", "€/kwh", "mad/kwh"),
        default,
        20.0,
        2500.0,
    )


def get_efuels_product_data(target_product: str) -> dict[str, Any] | None:
    db = get_master_db()
    efuels = db.get("efuels_v2", {})
    products = efuels.get("Produits_efuels", [])
    if isinstance(products, list):
        p_low = _norm_str(target_product)
        for row in products:
            if not isinstance(row, dict):
                continue
            prod_col = _norm_str(row.get("produit") or "")
            joined = _norm_str(" ".join(str(v) for v in row.values() if v is not None))
            if (
                p_low == prod_col
                or (p_low and p_low in joined)
                or ("methanol" in p_low and "methanol" in joined)
                or ("methane" in p_low and ("methane" in joined or "sng" in joined))
            ):
                return row
    payload = efuels.get("json_payload")
    if isinstance(payload, dict):
        for k, v in payload.items():
            if _norm_str(target_product) in _norm_str(k):
                return {"key": k, "data": v}
    return None


def get_sector_benchmarks() -> dict[str, Any]:
    db = get_master_db()
    desal = db.get("desalination_v6", {})
    stock = db.get("storage_v3", {})
    efuels = db.get("efuels_v2", {})
    lcoh = db.get("lcoh_morocco", {})

    desal_plants = desal.get("Usines", [])
    stock_installs = stock.get("Installations", [])
    efuels_projects = efuels.get("Projets_efuels", [])

    return {
        "has_master_db": bool(db),
        "solar_pvgis_sites": db.get("solar_pvgis", {}),
        "wind_gwa_regions": list(db.get("wind_gwa", {}).keys()),
        "lcoh_sheets_count": len(lcoh),
        "desalination_plants_count": len(desal_plants) if isinstance(desal_plants, list) else 0,
        "desal_sec_kwh_m3": get_desalination_sec_kwh_m3(),
        "storage_projects_count": len(stock_installs) if isinstance(stock_installs, list) else 0,
        "storage_cost_eur_kwh": get_storage_cost_eur_kwh(),
        "efuels_projects_count": len(efuels_projects) if isinstance(efuels_projects, list) else 0,
        "exchange_rate_mad_per_eur": db.get("metadata", {}).get("exchange_rate_mad_per_eur", 10.80),
        "wacc_default": db.get("metadata", {}).get("wacc_default", 0.08),
    }


def get_sherpa_ai_context() -> str:
    b = get_sector_benchmarks()
    if not b.get("has_master_db"):
        return "Base consolidée SHERPA non chargée."

    pvgis_lines = []
    for site, m in b.get("solar_pvgis_sites", {}).items():
        pvgis_lines.append(
            f"- {site} ({m.get('region')}): GHI={m.get('ghi_kwh_m2_yr')} kWh/m²/an, "
            f"FLH estimé={m.get('solar_flh_hours')} h/an, T° moy={m.get('mean_temp_c')} °C "
            f"[{m.get('hours_analyzed')} h analysées]"
        )

    return (
        "Données consolidées SHERPA x ECC :\n"
        f"- Taux de change référence : 1 EUR = {b['exchange_rate_mad_per_eur']} MAD | WACC : {b['wacc_default']*100:.1f}%\n"
        f"- Solaire PVGIS (2005-2023) :\n" + ("\n".join(pvgis_lines) if pvgis_lines else "- Aucun site") + "\n"
        f"- Éolien Global Wind Atlas : {', '.join(b['wind_gwa_regions']) or 'Aucun'}\n"
        f"- Dessalement (BDD_Dessalement_v6) : {b['desalination_plants_count']} usines/stations recensées, "
        f"SEC moyen = {b['desal_sec_kwh_m3']} kWh/m³\n"
        f"- Stockage (BDD_Stockage_v3) : {b['storage_projects_count']} installations recensées, "
        f"coût repère = {b['storage_cost_eur_kwh']} €/kWh\n"
        f"- e-Fuels & CO2 (SHERPA_Data_efuels_v2) : {b['efuels_projects_count']} projets recensés\n"
        f"- LCOH Hydrogène Maroc : {b['lcoh_sheets_count']} onglets techniques/économiques intégrés."
    )


def get_region_ai_context(
    region: str,
    city: str | None = None,
    target_product: str | None = None,
) -> str:
    lines: list[str] = [get_sherpa_ai_context()]

    query_loc = f"{city or ''} {region}".strip()
    pvgis = get_pvgis_site_metrics(query_loc)
    if pvgis:
        lines.append(
            f"Solaire PVGIS ciblé ({pvgis.get('site')}): GHI={pvgis.get('ghi_kwh_m2_yr')} kWh/m²/an, "
            f"FLH={pvgis.get('solar_flh_hours')} h/an, Temp moy={pvgis.get('mean_temp_c')} °C, "
            f"Vent 10m moy={pvgis.get('mean_wind_10m_ms')} m/s."
        )

    wind = get_wind_gwa_summary(region)
    if wind:
        sheet_names = list((wind.get("sheets") or {}).keys())
        lines.append(
            f"Éolien GWA ({wind.get('region')}): onglets disponibles = {', '.join(sheet_names[:6]) or 'n/a'}."
        )

    if target_product:
        prod_info = get_efuels_product_data(target_product)
        if isinstance(prod_info, dict):
            compact = {k: v for k, v in prod_info.items() if v is not None}
            if compact:
                lines.append(f"Référentiel produit ({target_product}): {compact}")

    return "\n".join(lines)


def get_available_regions_and_cities() -> tuple[list[str], dict[str, list[str]]]:
    db = get_master_db()
    cities_by_region: dict[str, list[str]] = {}

    wind_gwa = db.get("wind_gwa") or {}
    if isinstance(wind_gwa, dict):
        for reg_name in wind_gwa.keys():
            if reg_name:
                cities_by_region.setdefault(str(reg_name), [])

    solar_pvgis = db.get("solar_pvgis") or {}
    if isinstance(solar_pvgis, dict):
        for site_name, metrics in solar_pvgis.items():
            if not isinstance(metrics, dict):
                continue
            reg = metrics.get("region") or str(site_name)
            cities_by_region.setdefault(str(reg), [])
            display_site = str(metrics.get("site") or site_name)
            if display_site not in cities_by_region[str(reg)]:
                cities_by_region[str(reg)].append(display_site)

    return list(cities_by_region.keys()), cities_by_region


def get_available_products() -> list[str]:
    db = get_master_db()
    found: list[str] = ["Green hydrogen"]

    mapping = {
        "e-methanol": "e-Methanol",
        "e-dme": "e-DME",
        "e-kerosene": "e-Kerosene",
        "e-diesel": "e-Diesel",
        "e-gasoline": "e-Gasoline",
        "e-ammonia": "e-Ammonia",
        "e-methane": "e-Methane",
    }

    efuels = db.get("efuels_v2") or {}
    if isinstance(efuels, dict):
        rows = efuels.get("Produits_efuels") or []
        if isinstance(rows, list):
            for row in rows:
                if not isinstance(row, dict):
                    continue
                raw_name = _norm_str(row.get("produit") or "")
                canonical = mapping.get(raw_name)
                if canonical and canonical not in found:
                    found.append(canonical)

    return found