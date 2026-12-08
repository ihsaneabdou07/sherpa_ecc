import unicodedata
from typing import Dict, Optional
from app.data_loader import get_pvgis_site_metrics, get_wind_flh_bonus_hours

REGION_PROFILES: Dict[str, dict] = {
    "Tanger-Tétouan-Al Hoceïma": {"lcoe": 0.029, "flh_res": 3650, "desal_share": 0.70},
    "Oriental": {"lcoe": 0.030, "flh_res": 3550, "desal_share": 0.65},
    "Fès-Meknès": {"lcoe": 0.033, "flh_res": 3150, "desal_share": 0.25},
    "Rabat-Salé-Kénitra": {"lcoe": 0.034, "flh_res": 3050, "desal_share": 0.55},
    "Béni Mellal-Khénifra": {"lcoe": 0.032, "flh_res": 3250, "desal_share": 0.20},
    "Casablanca-Settat": {"lcoe": 0.035, "flh_res": 2950, "desal_share": 0.60},
    "Marrakech-Safi": {"lcoe": 0.030, "flh_res": 3500, "desal_share": 0.65},
    "Drâa-Tafilalet": {"lcoe": 0.027, "flh_res": 3850, "desal_share": 0.30},
    "Souss-Massa": {"lcoe": 0.031, "flh_res": 3400, "desal_share": 0.75},
    "Guelmim-Oued Noun": {"lcoe": 0.026, "flh_res": 3950, "desal_share": 0.85},
    "Laâyoune-Sakia El Hamra": {"lcoe": 0.025, "flh_res": 4100, "desal_share": 0.88},
    "Dakhla-Oued Eddahab": {"lcoe": 0.024, "flh_res": 4300, "desal_share": 0.90},
}

CITY_PROFILES: Dict[str, dict] = {
    "Dakhla": {"region": "Dakhla-Oued Eddahab", "lcoe": 0.024, "flh_res": 4300, "desal_share": 0.90, "engine_key": "Dakhla"},
    "Laâyoune": {"region": "Laâyoune-Sakia El Hamra", "lcoe": 0.025, "flh_res": 4100, "desal_share": 0.88, "engine_key": "Laayoune"},
    "Boujdour": {"region": "Laâyoune-Sakia El Hamra", "lcoe": 0.0245, "flh_res": 4180, "desal_share": 0.90},
    "Tan-Tan": {"region": "Guelmim-Oued Noun", "lcoe": 0.0255, "flh_res": 4000, "desal_share": 0.88},
    "Guelmim": {"region": "Guelmim-Oued Noun", "lcoe": 0.0265, "flh_res": 3900, "desal_share": 0.80},
    "Agadir": {"region": "Souss-Massa", "lcoe": 0.031, "flh_res": 3400, "desal_share": 0.80},
    "Safi": {"region": "Marrakech-Safi", "lcoe": 0.029, "flh_res": 3620, "desal_share": 0.85},
    "Essaouira": {"region": "Marrakech-Safi", "lcoe": 0.028, "flh_res": 3750, "desal_share": 0.85},
    "Marrakech": {"region": "Marrakech-Safi", "lcoe": 0.031, "flh_res": 3420, "desal_share": 0.35},
    "Ouarzazate": {"region": "Drâa-Tafilalet", "lcoe": 0.026, "flh_res": 3920, "desal_share": 0.25},
    "Jorf Lasfar": {"region": "Casablanca-Settat", "lcoe": 0.033, "flh_res": 3100, "desal_share": 0.85},
    "Casablanca": {"region": "Casablanca-Settat", "lcoe": 0.035, "flh_res": 2950, "desal_share": 0.65},
    "Mohammedia": {"region": "Casablanca-Settat", "lcoe": 0.0345, "flh_res": 2980, "desal_share": 0.75},
    "Kénitra": {"region": "Rabat-Salé-Kénitra", "lcoe": 0.0335, "flh_res": 3080, "desal_share": 0.65},
    "Rabat": {"region": "Rabat-Salé-Kénitra", "lcoe": 0.034, "flh_res": 3050, "desal_share": 0.65},
    "Tanger": {"region": "Tanger-Tétouan-Al Hoceïma", "lcoe": 0.0285, "flh_res": 3720, "desal_share": 0.80},
    "Nador": {"region": "Oriental", "lcoe": 0.0295, "flh_res": 3600, "desal_share": 0.80},
    "Oujda": {"region": "Oriental", "lcoe": 0.0305, "flh_res": 3500, "desal_share": 0.45},
    "Fès": {"region": "Fès-Meknès", "lcoe": 0.033, "flh_res": 3150, "desal_share": 0.25},
    "Béni Mellal": {"region": "Béni Mellal-Khénifra", "lcoe": 0.032, "flh_res": 3250, "desal_share": 0.20},
}

STUDIO_TO_ENGINE_REGION: Dict[str, str] = {
    "Dakhla-Oued Eddahab": "Dakhla",
    "Dakhla": "Dakhla",
    "Laâyoune": "Laayoune",
    "Laayoune": "Laayoune",
    "Laâyoune-Sakia El Hamra": "Laayoune",
}

PRODUCT_FACTORS: Dict[str, dict] = {
    "Green hydrogen": {"unit": "€/kg", "cost_mult": 1.0, "co2_mult": 1.0, "water_mult": 15.0, "trl": "TRL 8-9"},
    "e-Methanol": {"unit": "MAD/L", "cost_mult": 0.34, "co2_mult": 0.42, "water_mult": 1.8, "trl": "TRL 8"},
    "e-DME": {"unit": "MAD/L", "cost_mult": 0.36, "co2_mult": 0.45, "water_mult": 2.0, "trl": "TRL 6"},
    "e-Kerosene": {"unit": "MAD/L", "cost_mult": 0.41, "co2_mult": 0.49, "water_mult": 2.2, "trl": "TRL 8"},
    "e-Diesel": {"unit": "MAD/L", "cost_mult": 0.39, "co2_mult": 0.48, "water_mult": 2.1, "trl": "TRL 8"},
    "e-Gasoline": {"unit": "MAD/L", "cost_mult": 0.35, "co2_mult": 0.46, "water_mult": 2.0, "trl": "TRL 8"},
    "e-Ammonia": {"unit": "€/kg", "cost_mult": 0.28, "co2_mult": 0.05, "water_mult": 1.6, "trl": "TRL 8"},
    "e-Methane": {"unit": "MAD/L", "cost_mult": 0.31, "co2_mult": 0.45, "water_mult": 1.9, "trl": "TRL 7-8"},
}


def normalize_text(text: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", text.strip().lower())
        if unicodedata.category(c) != "Mn"
    )


def apply_pvgis_override(
    region: str, city: str | None, base_flh: float, base_lcoe: float
) -> tuple[float, float]:
    wind_bonus = get_wind_flh_bonus_hours(region)
    adjusted_flh = max(1800.0, float(base_flh) + wind_bonus)

    query = f"{city or ''} {region}".strip()
    metrics = get_pvgis_site_metrics(query)
    if not metrics or metrics.get("hours_analyzed", 0) < 8760:
        return round(adjusted_flh, 1), round(base_lcoe, 4)

    # PVGIS mesure uniquement le solaire pur (~1800-2100 h) ; on l'utilise comme facteur
    # d'ajustement relatif autour de 1900 h sans écraser la composante éolienne hybride.
    pvgis_flh = metrics.get("solar_flh_hours")
    if isinstance(pvgis_flh, (int, float)) and pvgis_flh > 0:
        solar_ratio = min(1.12, max(0.90, float(pvgis_flh) / 1900.0))
        blended_flh = round(adjusted_flh * solar_ratio, 1)
        scale = base_flh / blended_flh if blended_flh > 0 else 1.0
        return blended_flh, round(base_lcoe * scale, 4)

    return round(adjusted_flh, 1), round(base_lcoe, 4)


def resolve_location(location: str) -> Optional[dict]:
    """Résout une région ou une ville vers son profil énergétique complet."""
    target = normalize_text(location)
    for city_name, cfg in CITY_PROFILES.items():
        if normalize_text(city_name) == target:
            flh, lcoe = apply_pvgis_override(
                cfg["region"], city_name, float(cfg["flh_res"]), float(cfg["lcoe"])
            )
            return {
                "display_name": city_name,
                "region": cfg["region"],
                "city": city_name,
                "lcoe": lcoe,
                "flh_res": flh,
                "desal_share": cfg["desal_share"],
                "engine_key": cfg.get("engine_key"),
            }
    for reg_name, cfg in REGION_PROFILES.items():
        if normalize_text(reg_name) == target:
            flh, lcoe = apply_pvgis_override(
                reg_name, None, float(cfg["flh_res"]), float(cfg["lcoe"])
            )
            return {
                "display_name": reg_name,
                "region": reg_name,
                "city": None,
                "lcoe": lcoe,
                "flh_res": flh,
                "desal_share": cfg["desal_share"],
                "engine_key": STUDIO_TO_ENGINE_REGION.get(reg_name),
            }
    return None