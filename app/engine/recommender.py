from typing import List, Optional

from app.data_loader import (
    get_desalination_sec_kwh_m3,
    get_efuels_product_data,
    get_sector_benchmarks,
)
from ..catalog import PRODUCT_FACTORS, resolve_location
from ..schemas import StudioInputsOverride
from .simulator import run_scenario_simulation

ARCHITECTURE_CONFIGS = (
    ("arch-1", 1, "Best overall", "#10b981", 0.75, 4.0, 0.45, 1.15, 1.00, 1.00),
    ("arch-2", 2, "Lowest cost", "#2563eb", 0.90, 2.0, 0.30, 0.90, 0.86, 1.25),
    ("arch-3", 3, "Lowest CO2", "#7c3aed", 0.65, 6.0, 0.70, 1.25, 1.16, 1.45),
)


def _evaluate_constraints(
    cost: float,
    co2: float,
    water: float,
    overrides: Optional[StudioInputsOverride],
) -> dict:
    if overrides is None:
        return {"within_limits": True, "violations": []}

    violations: List[str] = []
    if overrides.target_cost_per_unit is not None and cost > overrides.target_cost_per_unit:
        violations.append(f"cost ({cost:.2f} > {overrides.target_cost_per_unit:.2f})")
    if overrides.max_co2_kg_per_unit is not None and co2 > overrides.max_co2_kg_per_unit:
        violations.append(f"co2 ({co2:.2f} > {overrides.max_co2_kg_per_unit:.2f})")
    if overrides.max_water_l_per_unit is not None and water > overrides.max_water_l_per_unit:
        violations.append(f"water ({water:.1f} > {overrides.max_water_l_per_unit:.1f})")

    return {
        "within_limits": len(violations) == 0,
        "violations": violations,
    }


def _build_sim_payload(
    scenario_name: str,
    region: str,
    city: Optional[str],
    ratio: float,
    cap_mw: float,
    lcoe: float,
    flh: float,
    storage_h: float,
    ev_share: float,
    water_eff: float,
    desal_share: float,
    overrides: Optional[StudioInputsOverride],
) -> dict:
    return {
        "scenario_name": scenario_name,
        "region": region,
        "city": city,
        "ely_res_ratio": ratio,
        "electrolyzer_capacity_mw": cap_mw,
        "local_lcoe_eur_per_kwh": lcoe,
        "flh_res_hours": int(round(flh)),
        "storage_duration_hours": storage_h,
        "ev_smart_charging_share": ev_share,
        "water_efficiency_factor": water_eff,
        "desalination_share": desal_share,
        "season": "annual",
        "carbon_price_eur_per_tonne": (
            overrides.carbon_price_eur_per_tonne
            if overrides and overrides.carbon_price_eur_per_tonne is not None
            else 0.0
        ),
        "water_cost_eur_per_m3": (
            overrides.water_cost_eur_per_m3
            if overrides and overrides.water_cost_eur_per_m3 is not None
            else 1.5
        ),
        "grid_emission_factor_kg_co2_per_kwh": (
            overrides.grid_emission_factor_kg_co2_per_kwh
            if overrides and overrides.grid_emission_factor_kg_co2_per_kwh is not None
            else 0.05
        ),
    }


def compute_recommendations(
    region: str,
    city: Optional[str],
    target_product: str,
    annual_production_tonnes: float,
    overrides: Optional[StudioInputsOverride] = None,
) -> dict:
    query_loc = city if city else region
    loc = resolve_location(query_loc)
    if loc is None:
        raise ValueError(f"Localisation inconnue : '{query_loc}'")

    if target_product not in PRODUCT_FACTORS:
        raise ValueError(f"Produit cible non supporté : '{target_product}'")

    prod = PRODUCT_FACTORS[target_product]
    efuel_db_row = get_efuels_product_data(target_product)
    benchmarks = get_sector_benchmarks()

    cap_mw = max(20.0, min(1500.0, annual_production_tonnes / 1000.0))

    effective_lcoe = (
        overrides.custom_lcoe_eur_per_kwh
        if overrides and overrides.custom_lcoe_eur_per_kwh is not None
        else loc["lcoe"]
    )
    effective_flh = (
        overrides.custom_flh_hours
        if overrides and overrides.custom_flh_hours is not None
        else loc["flh_res"]
    )
    effective_desal = (
        overrides.desalination_share
        if overrides and overrides.desalination_share is not None
        else loc["desal_share"]
    )

    architectures: List[dict] = []
    for (
        arch_id,
        rank,
        label,
        color,
        ratio,
        default_storage,
        ev_share,
        default_water_eff,
        cost_factor,
        water_factor,
    ) in ARCHITECTURE_CONFIGS:
        storage_h = (
            overrides.storage_duration_hours
            if overrides and overrides.storage_duration_hours is not None
            else default_storage
        )
        water_eff = (
            overrides.water_efficiency_factor
            if overrides and overrides.water_efficiency_factor is not None
            else default_water_eff
        )

        sim = run_scenario_simulation(
            _build_sim_payload(
                scenario_name=label,
                region=loc["region"],
                city=loc["city"],
                ratio=ratio,
                cap_mw=cap_mw,
                lcoe=effective_lcoe,
                flh=effective_flh,
                storage_h=storage_h,
                ev_share=ev_share,
                water_eff=water_eff,
                desal_share=effective_desal,
                overrides=overrides,
            )
        )
        m = sim["metrics"]
        lcoh_val = float(m.get("lcoh_eur_per_kg", 0.0))
        co2_intensity = float(m.get("h2_carbon_intensity_kg_co2e_per_kg", 0.0))
        eff_ely = float(m.get("effective_electrolyzer_efficiency", 0.65))

        cost_val = round(lcoh_val * prod["cost_mult"] * cost_factor, 2)
        co2_mult_arch = 1.12 if rank == 2 else (0.78 if rank == 3 else 1.0)
        co2_val = round(co2_intensity * prod["co2_mult"] * co2_mult_arch, 2)
        water_val = round(prod["water_mult"] * water_factor / max(0.5, water_eff), 1)

        fixed_share = float(m.get("lcoh_fixed_share_pct", 35.0)) / 100.0
        capex_part = round(cost_val * fixed_share, 3)
        water_part = round(
            float(m.get("water_cost_eur_per_kg_h2", 0.0)) * prod["cost_mult"] * cost_factor,
            3,
        )
        carbon_part = round(
            float(m.get("carbon_cost_eur_per_kg_h2", 0.0)) * prod["cost_mult"] * cost_factor,
            3,
        )
        elec_part = round(max(0.0, cost_val - capex_part - water_part - carbon_part), 3)

        architectures.append(
            {
                "id": arch_id,
                "rank": rank,
                "badge": label,
                "color": color,
                "cost": cost_val,
                "unit": prod["unit"],
                "co2": co2_val,
                "water": water_val,
                "trl": prod["trl"],
                "constraints_status": _evaluate_constraints(cost_val, co2_val, water_val, overrides),
                "radar": {
                    "cost_score": sim["decision_axes"]["economique"],
                    "co2_score": sim["decision_axes"]["environnemental"],
                    "water_score": round(min(100.0, water_eff * 72), 1),
                    "trl_score": 82 if rank == 1 else (86 if rank == 2 else 74),
                    "efficiency_score": round(eff_ely * 115, 1),
                },
                "breakdown": {
                    "capex_cost": capex_part,
                    "electricity_cost": elec_part,
                    "water_cost": water_part,
                    "carbon_cost": carbon_part,
                    "flh_h2_hours": m.get("flh_h2_hours", 0),
                    "electrolyzer_efficiency_pct": round(eff_ely * 100, 1),
                    "specific_energy_kwh_per_kg": m.get("specific_energy_kwh_per_kg", 52.0),
                    "capex_eur_per_kw": m.get("capex_eur_per_kw", 0),
                    "flexibility_index": m.get("system_flexibility_index", 0),
                    "water_energy_intensity_kwh_m3": m.get("water_energy_intensity_kwh_per_m3", 0),
                },
                "design_params": {
                    "ely_res_ratio": ratio,
                    "electrolyzer_capacity_mw": round(cap_mw, 1),
                    "res_capacity_mw": round(cap_mw / ratio, 1),
                    "storage_duration_hours": storage_h,
                    "ev_smart_charging_share_pct": round(ev_share * 100),
                    "desalination_share_pct": round(effective_desal * 100),
                },
                "assumptions": sim["assumptions_used"],
                "flows": _compute_ecosystem_flows(
                    target_product=target_product,
                    annual_production_tonnes=annual_production_tonnes,
                    cap_mw=cap_mw,
                    ratio=ratio,
                    storage_h=storage_h,
                    effective_flh=effective_flh,
                    effective_desal=effective_desal,
                    water_val=water_val,
                    co2_val=co2_val,
                    eff_ely=eff_ely,
                    efuel_db_row=efuel_db_row,
                ),
            }
        )

    pareto_others = [
        {
            "cost": round(architectures[1]["cost"] * (0.98 + i * 0.045), 2),
            "co2": round(max(0.12, 0.92 - i * 0.052), 2),
        }
        for i in range(16)
    ]

    sensitivity_curve = []
    for mult in (0.80, 0.90, 1.00, 1.10, 1.20):
        flh_test = round(effective_flh * mult)
        point = {"flh": flh_test, "label": f"{int((mult - 1) * 100):+d}%"}
        for (
            arch_id,
            _,
            label,
            _,
            ratio,
            default_storage,
            ev_share,
            default_water_eff,
            cost_factor,
            _,
        ) in ARCHITECTURE_CONFIGS:
            storage_h = (
                overrides.storage_duration_hours
                if overrides and overrides.storage_duration_hours is not None
                else default_storage
            )
            water_eff = (
                overrides.water_efficiency_factor
                if overrides and overrides.water_efficiency_factor is not None
                else default_water_eff
            )
            sim_s = run_scenario_simulation(
                _build_sim_payload(
                    scenario_name=label,
                    region=loc["region"],
                    city=loc["city"],
                    ratio=ratio,
                    cap_mw=cap_mw,
                    lcoe=effective_lcoe,
                    flh=flh_test,
                    storage_h=storage_h,
                    ev_share=ev_share,
                    water_eff=water_eff,
                    desal_share=effective_desal,
                    overrides=overrides,
                )
            )
            point[arch_id] = round(
                float(sim_s["metrics"].get("lcoh_eur_per_kg", 0.0))
                * prod["cost_mult"]
                * cost_factor,
                2,
            )
        sensitivity_curve.append(point)

    return {
        "region": loc["region"],
        "city": loc["city"],
        "display_location": loc["display_name"],
        "target_product": target_product,
        "annual_production_tonnes": annual_production_tonnes,
        "applied_overrides": overrides.model_dump(exclude_none=True) if overrides else {},
        "architectures": architectures,
        "pareto_others": pareto_others,
        "sensitivity_curve": sensitivity_curve,
        "data_benchmarks": benchmarks,
    }


def build_fallback_resultats(architectures: List[dict], annual_tonnes: float) -> dict:
    cap_kw = round(max(20000.0, min(1500000.0, annual_tonnes)), 1)
    ratios = [75, 90, 65]
    entries = []
    for idx, arch in enumerate(architectures[:3]):
        entries.append(
            {
                "architecture": arch.get("badge", f"Architecture {idx + 1}"),
                "lcoh_eur_kg": float(arch.get("cost", 0.0)),
                "co2_kg_par_kg": float(arch.get("co2", 0.0)),
                "ratio_pct": ratios[idx] if idx < len(ratios) else 75,
                "puissance_kw": cap_kw,
            }
        )
    while len(entries) < 3:
        entries.append(
            entries[-1]
            if entries
            else {
                "architecture": "Best overall",
                "lcoh_eur_kg": 0.0,
                "co2_kg_par_kg": 0.0,
                "ratio_pct": 75,
                "puissance_kw": cap_kw,
            }
        )
    return {
        "best_overall": entries[0],
        "lowest_cost": entries[1],
        "lowest_co2": entries[2],
        "toutes_architectures": entries,
    }


def _compute_ecosystem_flows(
    target_product: str,
    annual_production_tonnes: float,
    cap_mw: float,
    ratio: float,
    storage_h: float,
    effective_flh: float,
    effective_desal: float,
    water_val: float,
    co2_val: float,
    eff_ely: float,
    efuel_db_row: Optional[dict] = None,
) -> dict:
    is_efuel = target_product != "Green hydrogen"

    default_h2_ratio = {
        "Green hydrogen": 1.0,
        "e-Methanol": 0.19,
        "e-Methane": 0.50,
        "e-Diesel": 0.14,
    }.get(target_product, 0.20)

    h2_per_product_t = default_h2_ratio
    if efuel_db_row and isinstance(efuel_db_row, dict):
        for k, v in efuel_db_row.items():
            if ("h2" in str(k).lower() or "hydrogène" in str(k).lower()) and isinstance(v, (int, float)):
                if 0.05 <= float(v) <= 1.2:
                    h2_per_product_t = float(v)
                    break

    h2_tonnes = (
        annual_production_tonnes
        if target_product == "Green hydrogen"
        else annual_production_tonnes * h2_per_product_t
    )
    liquefied_h2_tonnes = round(h2_tonnes, 1) if target_product == "Green hydrogen" else 0.0
    efuel_tonnes = round(annual_production_tonnes, 1) if is_efuel else 0.0

    specific_kwh_per_kg = 52.0 / max(0.35, eff_ely)
    total_ely_gwh = (h2_tonnes * 1000.0 * specific_kwh_per_kg) / 1_000_000.0
    res_share = min(1.0, max(0.2, ratio))
    res_gwh = round(total_ely_gwh * res_share, 2)
    grid_gwh = round(max(0.0, total_ely_gwh - res_gwh), 2)

    battery_mwh = round(min(cap_mw, cap_mw / max(0.2, ratio)) * 0.25 * storage_h, 1)

    total_water_m3 = (annual_production_tonnes * 1000.0 * water_val) / 1000.0
    desal_water_m3 = round(total_water_m3 * effective_desal, 1)

    desal_sec = get_desalination_sec_kwh_m3()
    desal_elec_gwh = (desal_water_m3 * desal_sec) / 1_000_000.0
    base_aux_gwh = (
        (h2_tonnes * 8.0 / 1_000.0) if not is_efuel else (efuel_tonnes * 1.4 / 1_000.0)
    )
    aux_gwh = round(base_aux_gwh + desal_elec_gwh, 2)

    captured_co2_t = (
        round(efuel_tonnes * max(1.0, co2_val if co2_val > 0 else 1.4), 1)
        if is_efuel
        else 0.0
    )

    return {
        "target_product": target_product,
        "is_efuel_pathway": is_efuel,
        "consumer_demand_tonnes_per_yr": round(annual_production_tonnes, 1),
        "h2_produced_tonnes_per_yr": round(h2_tonnes, 1),
        "liquefied_h2_tonnes_per_yr": liquefied_h2_tonnes,
        "efuel_produced_tonnes_per_yr": efuel_tonnes,
        "res_electricity_gwh_per_yr": res_gwh,
        "grid_electricity_gwh_per_yr": grid_gwh,
        "auxiliary_electricity_gwh_per_yr": aux_gwh,
        "battery_storage_mwh": battery_mwh,
        "desalinated_water_m3_per_yr": desal_water_m3,
        "captured_co2_tonnes_per_yr": captured_co2_t,
    }