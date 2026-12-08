from typing import Any, Dict


def compute_grid_backup_share(params: Dict[str, Any]) -> float:
    ely_res_ratio = max(0.25, min(1.0, float(params.get("ely_res_ratio", 0.75))))
    return max(0.0, min(0.35, (1.0 - ely_res_ratio) * 0.25))


def compute_water_carbon_metrics(
    params: Dict[str, Any], h2_metrics: Dict[str, float], defaults: Dict[str, Any]
) -> Dict[str, float]:
    nexus_def = defaults["water_energy_carbon_nexus"]
    water_def = nexus_def["water_supply"]

    season = params.get("season", "annual")
    seasonal_mult = float(nexus_def["seasonal_grid_variation_factor"].get(season, 1.0))

    raw_grid_ef = (
        params.get("grid_emission_factor_kg_co2_per_kwh")
        if params.get("grid_emission_factor_kg_co2_per_kwh") is not None
        else params.get("grid_emission_factor_kg_co2e_per_kwh")
    )
    base_grid_ef = max(
        0.0,
        float(raw_grid_ef)
        if raw_grid_ef is not None
        else float(nexus_def["grid_emission_factor_kg_co2e_per_kwh"]),
    )
    grid_ef = base_grid_ef * seasonal_mult
    res_ef = max(0.0, float(nexus_def["renewable_emission_factor_kg_co2e_per_kwh"]))

    desal_share = max(0.0, min(1.0, float(params.get("desalination_share", 0.70))))
    water_eff = max(0.1, float(params.get("water_efficiency_factor", 1.0)))

    base_water_energy = (
        desal_share * float(water_def["desalination_energy_kwh_per_m3"])
        + (1.0 - desal_share) * float(water_def["wastewater_treatment_energy_kwh_per_m3"])
        + float(water_def["pumping_energy_kwh_per_m3"])
    )
    specific_water_energy_kwh_m3 = base_water_energy / water_eff

    water_carbon_grid_kg_m3 = specific_water_energy_kwh_m3 * grid_ef
    water_carbon_res_kg_m3 = specific_water_energy_kwh_m3 * res_ef

    h2_water_m3 = max(0.0, float(h2_metrics["water_m3_per_kg_h2"]))
    eff_ely = max(float(h2_metrics["effective_electrolyzer_efficiency"]), 0.01)
    specific_ely_kwh_per_kg = 33.33 / eff_ely

    grid_backup_share = compute_grid_backup_share(params)
    effective_power_ef = (1.0 - grid_backup_share) * res_ef + grid_backup_share * grid_ef

    water_carbon_effective_kg_m3 = (
        desal_share * water_carbon_grid_kg_m3 + (1.0 - desal_share) * water_carbon_res_kg_m3
    )
    h2_carbon_intensity = (h2_water_m3 * water_carbon_effective_kg_m3) + (
        specific_ely_kwh_per_kg * effective_power_ef
    )

    return {
        "water_energy_intensity_kwh_per_m3": round(specific_water_energy_kwh_m3, 3),
        "water_carbon_footprint_grid_kg_co2e_per_m3": round(water_carbon_grid_kg_m3, 3),
        "water_carbon_footprint_res_kg_co2e_per_m3": round(water_carbon_res_kg_m3, 3),
        "h2_carbon_intensity_kg_co2e_per_kg": round(h2_carbon_intensity, 3),
    }