from functools import lru_cache
import json
from pathlib import Path
from typing import Any, Dict, List

from .batteries import compute_storage_and_ev_metrics
from .hydrogen import compute_hydrogen_metrics
from .nexus import compute_water_carbon_metrics

DEFAULTS_PATH = Path(__file__).resolve().parent.parent / "data" / "morocco_defaults.json"


@lru_cache(maxsize=1)
def load_defaults() -> Dict[str, Any]:
    with open(DEFAULTS_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def run_scenario_simulation(input_data: Dict[str, Any]) -> Dict[str, Any]:
    defaults = load_defaults()

    carbon_price_eur_per_t = float(input_data.get("carbon_price_eur_per_tonne", 0.0) or 0.0)
    water_cost_eur_per_m3 = float(input_data.get("water_cost_eur_per_m3", 1.5) or 0.0)
    grid_ef_kg_per_kwh = float(input_data.get("grid_emission_factor_kg_co2_per_kwh", 0.05) or 0.0)
    desal_share = float(input_data.get("desalination_share", 0.70))
    ev_share = float(input_data.get("ev_smart_charging_share", 0.40))
    ely_res_ratio = float(input_data.get("ely_res_ratio", 0.75))

    h2_metrics = compute_hydrogen_metrics(input_data, defaults)
    bat_metrics = compute_storage_and_ev_metrics(input_data, defaults)
    nexus_metrics = compute_water_carbon_metrics(input_data, h2_metrics, defaults)

    base_lcoh = float(h2_metrics["lcoh_eur_per_kg"])
    base_co2 = float(nexus_metrics["h2_carbon_intensity_kg_co2e_per_kg"])
    water_m3_per_kg = float(nexus_metrics.get("water_m3_per_kg_h2", 0.02))

    # Ajustement carbone lié au facteur d'émission du mix/appoint (référence nominale 0.05 kg CO2/kWh)
    grid_delta_ef = max(0.0, grid_ef_kg_per_kwh - 0.05)
    spec_kwh_per_kg = float(h2_metrics.get("specific_energy_kwh_per_kg", 52.0))
    adjusted_co2 = round(base_co2 + grid_delta_ef * spec_kwh_per_kg * 0.15, 3)

    # Coûts additionnels liés à l'eau et au prix du carbone
    water_cost_per_kg_h2 = water_m3_per_kg * water_cost_eur_per_m3
    carbon_cost_per_kg_h2 = (adjusted_co2 / 1000.0) * carbon_price_eur_per_t
    effective_lcoh = round(base_lcoh + water_cost_per_kg_h2 + carbon_cost_per_kg_h2, 3)

    h2_metrics_updated = {
        **h2_metrics,
        "lcoh_base_eur_per_kg": round(base_lcoh, 3),
        "water_cost_eur_per_kg_h2": round(water_cost_per_kg_h2, 3),
        "carbon_cost_eur_per_kg_h2": round(carbon_cost_per_kg_h2, 3),
        "lcoh_eur_per_kg": effective_lcoh,
    }
    nexus_metrics_updated = {
        **nexus_metrics,
        "h2_carbon_intensity_kg_co2e_per_kg": adjusted_co2,
        "water_cost_eur_per_m3": round(water_cost_eur_per_m3, 2),
        "carbon_price_eur_per_tonne": round(carbon_price_eur_per_t, 2),
        "grid_emission_factor_kg_co2_per_kwh": round(grid_ef_kg_per_kwh, 3),
    }

    metrics = {**h2_metrics_updated, **bat_metrics, **nexus_metrics_updated}

    tech_score = round(
        min(
            100.0,
            (h2_metrics_updated["flh_h2_hours"] / 6500.0) * 50.0
            + bat_metrics["system_flexibility_index"] * 0.5,
        ),
        1,
    )
    econ_score = round(
        max(0.0, min(100.0, 100.0 - (effective_lcoh - 1.5) * 18.0)),
        1,
    )
    env_score = round(
        max(0.0, min(100.0, 100.0 - adjusted_co2 * 22.0)),
        1,
    )
    sovereignty_score = round(
        min(
            100.0,
            40.0
            + (1.0 - desal_share) * 25.0
            + ev_share * 35.0
            - max(0.0, (carbon_price_eur_per_t - 50.0) * 0.05),
        ),
        1,
    )

    tradeoffs: List[Dict[str, str]] = [
        {
            "axis": "Économique vs Utilisation Électrolyseur",
            "status": "favorable" if effective_lcoh < 3.2 else "attention",
            "summary": (
                f"Avec un Ely-RES-Ratio de {ely_res_ratio}, le LCOH effectif atteint "
                f"{effective_lcoh} €/kg (dont {carbon_cost_per_kg_h2:.2f} €/kg carbone et "
                f"{water_cost_per_kg_h2:.2f} €/kg eau) pour {h2_metrics_updated['flh_h2_hours']} h de fonctionnement."
            ),
        },
        {
            "axis": "Nexus Eau–Carbone",
            "status": (
                "favorable"
                if nexus_metrics_updated["water_carbon_footprint_res_kg_co2e_per_m3"] < 0.15
                and adjusted_co2 < 1.5
                else "attention"
            ),
            "summary": (
                f"La part de dessalement ({int(desal_share * 100)} %, eau à {water_cost_eur_per_m3:.2f} €/m³) "
                f"et un facteur d'émission de {grid_ef_kg_per_kwh:.2f} kg CO2/kWh conduisent à "
                f"{adjusted_co2:.2f} kg CO2e/kg H2."
            ),
        },
    ]

    assumptions_used = {
        "local_lcoe_eur_per_kwh": input_data.get("local_lcoe_eur_per_kwh")
        or defaults["green_hydrogen"]["local_lcoe_eur_per_kwh"],
        "flh_res_hours": input_data.get("flh_res_hours")
        or defaults["green_hydrogen"]["flh_res_hours"],
        "ely_res_ratio": ely_res_ratio,
        "storage_duration_hours": input_data.get("storage_duration_hours", 4.0),
        "ev_smart_charging_share": ev_share,
        "water_efficiency_factor": input_data.get("water_efficiency_factor", 1.0),
        "desalination_share": desal_share,
        "season": input_data.get("season", "annual"),
        "carbon_price_eur_per_tonne": carbon_price_eur_per_t,
        "water_cost_eur_per_m3": water_cost_eur_per_m3,
        "grid_emission_factor_kg_co2_per_kwh": grid_ef_kg_per_kwh,
    }

    return {
        "scenario_name": input_data.get("scenario_name", "Scénario Maroc Base"),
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