from functools import lru_cache
import json
from pathlib import Path
from typing import Any, Dict, List

from app.data_loader import (
    get_master_db,
    get_pvgis_site_metrics,
    get_sector_benchmarks,
    get_wind_gwa_summary,
)
from .batteries import compute_storage_and_ev_metrics
from .hydrogen import compute_hydrogen_metrics
from .nexus import compute_grid_backup_share, compute_water_carbon_metrics

DEFAULTS_PATH = Path(__file__).resolve().parent.parent / "data" / "morocco_defaults.json"
NOMINAL_GRID_EF_KG_PER_KWH = 0.05


@lru_cache(maxsize=1)
def load_defaults() -> Dict[str, Any]:
    with open(DEFAULTS_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def _clamp(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, value))


def _resolve_sherpa_resource_context(input_data: Dict[str, Any]) -> Dict[str, Any]:
    region = str(input_data.get("region", "Dakhla-Oued Eddahab") or "")
    city = str(input_data.get("city", "") or "")
    query_loc = f"{city} {region}".strip()

    pvgis = get_pvgis_site_metrics(query_loc)
    wind_gwa = get_wind_gwa_summary(region)
    benchmarks = get_sector_benchmarks()

    pvgis_flh = (
        float(pvgis["solar_flh_hours"])
        if pvgis
        and int(pvgis.get("hours_analyzed", 0) or 0) >= 8760
        and isinstance(pvgis.get("solar_flh_hours"), (int, float))
        and float(pvgis["solar_flh_hours"]) > 0
        else None
    )

    return {
        "has_master_db": bool(benchmarks.get("has_master_db")),
        "pvgis_site": pvgis.get("site") if pvgis else None,
        "pvgis_flh_hours": pvgis_flh,
        "pvgis_ghi_kwh_m2_yr": pvgis.get("ghi_kwh_m2_yr") if pvgis else None,
        "wind_gwa_available": bool(wind_gwa),
        "exchange_rate_mad_per_eur": float(benchmarks.get("exchange_rate_mad_per_eur", 10.80)),
        "wacc_default": float(benchmarks.get("wacc_default", 0.08)),
    }


def run_scenario_simulation(input_data: Dict[str, Any]) -> Dict[str, Any]:
    defaults = load_defaults()
    sherpa_ctx = _resolve_sherpa_resource_context(input_data)

    sim_input = dict(input_data)
    if sherpa_ctx["pvgis_flh_hours"] is not None and not sim_input.get("custom_flh_override"):
        base_flh = float(
            sim_input.get("flh_res_hours")
            or defaults.get("green_hydrogen", {}).get("flh_res_hours", 2400.0)
        )
        sim_input["flh_res_hours"] = int(
            round(0.5 * base_flh + 0.5 * sherpa_ctx["pvgis_flh_hours"])
        )

    carbon_price_eur_per_t = max(0.0, float(sim_input.get("carbon_price_eur_per_tonne", 0.0) or 0.0))
    water_cost_eur_per_m3 = max(0.0, float(sim_input.get("water_cost_eur_per_m3", 1.5) or 0.0))
    grid_ef_kg_per_kwh = max(
        0.0,
        float(
            sim_input.get("grid_emission_factor_kg_co2_per_kwh", NOMINAL_GRID_EF_KG_PER_KWH)
            or 0.0
        ),
    )
    desal_share = _clamp(float(sim_input.get("desalination_share", 0.70)), 0.0, 1.0)
    ev_share = _clamp(float(sim_input.get("ev_smart_charging_share", 0.40)), 0.0, 1.0)
    ely_res_ratio = _clamp(float(sim_input.get("ely_res_ratio", 0.75)), 0.0, 1.0)
    grid_backup_share = compute_grid_backup_share(sim_input)

    h2_metrics = compute_hydrogen_metrics(sim_input, defaults)
    bat_metrics = compute_storage_and_ev_metrics(sim_input, defaults)
    nexus_metrics = compute_water_carbon_metrics(sim_input, h2_metrics, defaults)

    lcoh_with_water = float(h2_metrics.get("lcoh_eur_per_kg", 0.0))
    water_m3_per_kg = float(nexus_metrics.get("water_m3_per_kg_h2", h2_metrics.get("water_m3_per_kg_h2", 0.01)))
    water_cost_per_kg_h2 = float(
        h2_metrics.get("lcoh_water_eur_per_kg", water_m3_per_kg * water_cost_eur_per_m3)
    )
    base_lcoh_no_water = max(0.0, lcoh_with_water - water_cost_per_kg_h2)

    adjusted_co2 = round(float(nexus_metrics.get("h2_carbon_intensity_kg_co2e_per_kg", 0.0)), 3)
    flh_h2_hours = float(h2_metrics.get("flh_h2_hours", 0.0))
    flexibility_index = float(bat_metrics.get("system_flexibility_index", 0.0))
    water_carbon_footprint = float(
        nexus_metrics.get("water_carbon_footprint_res_kg_co2e_per_m3", 0.0)
    )

    carbon_cost_per_kg_h2 = (adjusted_co2 / 1000.0) * carbon_price_eur_per_t
    effective_lcoh = round(lcoh_with_water + carbon_cost_per_kg_h2, 3)

    h2_metrics_updated = {
        **h2_metrics,
        "lcoh_base_eur_per_kg": round(base_lcoh_no_water, 3),
        "water_cost_eur_per_kg_h2": round(water_cost_per_kg_h2, 3),
        "carbon_cost_eur_per_kg_h2": round(carbon_cost_per_kg_h2, 3),
        "lcoh_eur_per_kg": effective_lcoh,
    }
    nexus_metrics_updated = {
        **nexus_metrics,
        "h2_carbon_intensity_kg_co2e_per_kg": adjusted_co2,
        "grid_backup_share": round(grid_backup_share, 3),
        "water_cost_eur_per_m3": round(water_cost_eur_per_m3, 2),
        "carbon_price_eur_per_tonne": round(carbon_price_eur_per_t, 2),
        "grid_emission_factor_kg_co2_per_kwh": round(grid_ef_kg_per_kwh, 3),
    }

    metrics = {**h2_metrics_updated, **bat_metrics, **nexus_metrics_updated}

    tech_score = round(
        _clamp((flh_h2_hours / 6500.0) * 50.0 + flexibility_index * 0.5),
        1,
    )
    econ_score = round(
        _clamp(100.0 - (effective_lcoh - 1.5) * 18.0),
        1,
    )
    env_score = round(
        _clamp(100.0 - adjusted_co2 * 22.0),
        1,
    )
    sovereignty_score = round(
        _clamp(
            45.0
            + desal_share * 20.0
            + ev_share * 25.0
            - max(0.0, (carbon_price_eur_per_t - 50.0) * 0.05)
            - grid_backup_share * 25.0
        ),
        1,
    )

    tradeoffs: List[Dict[str, str]] = [
        {
            "axis": "Économique vs Utilisation Électrolyseur",
            "status": "favorable" if effective_lcoh < 3.2 else "attention",
            "summary": (
                f"Avec un Ely-RES-Ratio de {ely_res_ratio:.2f}, le LCOH effectif atteint "
                f"{effective_lcoh:.2f} €/kg (dont {carbon_cost_per_kg_h2:.2f} €/kg carbone et "
                f"{water_cost_per_kg_h2:.2f} €/kg eau) pour {flh_h2_hours:.0f} h de fonctionnement."
            ),
        },
        {
            "axis": "Nexus Eau–Carbone",
            "status": (
                "favorable"
                if water_carbon_footprint < 0.15 and adjusted_co2 < 1.5
                else "attention"
            ),
            "summary": (
                f"La part de dessalement ({int(desal_share * 100)} %, eau à {water_cost_eur_per_m3:.2f} €/m³) "
                f"et un facteur d'émission de {grid_ef_kg_per_kwh:.2f} kg CO2/kWh conduisent à "
                f"{adjusted_co2:.2f} kg CO2e/kg H2."
            ),
        },
    ]

    h2_defaults = defaults.get("green_hydrogen", {})
    master_db = get_master_db()
    assumptions_used = {
        "region": sim_input.get("region", "Dakhla-Oued Eddahab"),
        "city": sim_input.get("city", "Dakhla"),
        "target_product": sim_input.get("target_product", "e-Methanol"),
        "annual_production_tonnes": sim_input.get("annual_production_tonnes", 100000),
        "local_lcoe_eur_per_kwh": sim_input.get("local_lcoe_eur_per_kwh")
        or h2_defaults.get("local_lcoe_eur_per_kwh"),
        "flh_res_hours": sim_input.get("flh_res_hours")
        or h2_defaults.get("flh_res_hours"),
        "ely_res_ratio": ely_res_ratio,
        "storage_duration_hours": sim_input.get("storage_duration_hours", 4.0),
        "ev_smart_charging_share": ev_share,
        "water_efficiency_factor": sim_input.get("water_efficiency_factor", 1.0),
        "desalination_share": desal_share,
        "season": sim_input.get("season", "annual"),
        "carbon_price_eur_per_tonne": carbon_price_eur_per_t,
        "water_cost_eur_per_m3": water_cost_eur_per_m3,
        "grid_emission_factor_kg_co2_per_kwh": grid_ef_kg_per_kwh,
        "sherpa_db_loaded": bool(master_db),
        "pvgis_site": sherpa_ctx["pvgis_site"],
        "wind_gwa_available": sherpa_ctx["wind_gwa_available"],
        "exchange_rate_mad_per_eur": sherpa_ctx["exchange_rate_mad_per_eur"],
        "wacc_default": sherpa_ctx["wacc_default"],
    }

    return {
        "scenario_name": sim_input.get("scenario_name", "Scénario Maroc Base"),
        "metrics": metrics,
        "decision_axes": {
            "technique": tech_score,
            "economique": econ_score,
            "environnemental": env_score,
            "souverainete_resilience": sovereignty_score,
        },
        "tradeoffs": tradeoffs,
        "assumptions_used": assumptions_used,
    }