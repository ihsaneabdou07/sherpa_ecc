import re
from typing import Any, List, Optional

from app.data_loader import (
    get_custom_site_overrides,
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

NATIONAL_REF_FLH = 3300.0

# Facteurs stœchiométriques indicatifs de CO2 incorporé (t CO2 / t produit)
STOICHIOMETRIC_CO2_T_PER_T_PRODUCT: dict[str, float] = {
    "e-Methanol": 1.375,
    "e-DME": 1.913,
    "e-Kerosene": 3.150,
    "e-Diesel": 3.160,
    "e-Gasoline": 3.120,
    "e-Methane": 2.750,
    "e-Ammonia": 0.0,
}


def _to_float(val: Any) -> Optional[float]:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    cleaned = str(val).strip().replace(",", ".").replace(" ", "")
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def _extract_excel_overrides(region: str, city: Optional[str]) -> dict[str, Any]:
    raw_row = get_custom_site_overrides(region, city)
    if not raw_row:
        return {}

    column_aliases: dict[str, str] = {
        "custom_flh_hours": "custom_flh_hours",
        "flh_res_hours": "custom_flh_hours",
        "flh": "custom_flh_hours",
        "heures_equivalentes": "custom_flh_hours",
        "custom_lcoe_eur_per_kwh": "custom_lcoe_eur_per_kwh",
        "local_lcoe_eur_per_kwh": "custom_lcoe_eur_per_kwh",
        "lcoe": "custom_lcoe_eur_per_kwh",
        "lcoe_eur_kwh": "custom_lcoe_eur_per_kwh",
        "carbon_price_eur_per_tonne": "carbon_price_eur_per_tonne",
        "prix_co2": "carbon_price_eur_per_tonne",
        "water_cost_eur_per_m3": "water_cost_eur_per_m3",
        "cout_eau": "water_cost_eur_per_m3",
        "grid_emission_factor_kg_co2_per_kwh": "grid_emission_factor_kg_co2_per_kwh",
        "facteur_mix": "grid_emission_factor_kg_co2_per_kwh",
        "desalination_share": "desalination_share",
        "desalination_share_pct": "desalination_share",
        "part_dessalement": "desalination_share",
        "storage_duration_hours": "storage_duration_hours",
        "autonomie_stockage_h": "storage_duration_hours",
        "water_efficiency_factor": "water_efficiency_factor",
        "target_cost_per_unit": "target_cost_per_unit",
        "max_co2_kg_per_unit": "max_co2_kg_per_unit",
        "max_water_l_per_unit": "max_water_l_per_unit",
    }

    extracted: dict[str, Any] = {}
    for col_name, value in raw_row.items():
        norm_col = str(col_name).strip().lower()
        target_key = column_aliases.get(norm_col)
        if not target_key:
            continue
        num_val = _to_float(value)
        if num_val is not None:
            if target_key == "desalination_share" and num_val > 1.0:
                num_val = min(1.0, num_val / 100.0)
            extracted[target_key] = num_val

    return extracted


def _parse_trl_score(trl_str: str, rank: int) -> float:
    nums = [int(n) for n in re.findall(r"\d+", str(trl_str))]
    base_trl = (sum(nums) / len(nums)) if nums else 7.5
    arch_offset = 0.0 if rank == 1 else (0.4 if rank == 2 else -0.6)
    return round(min(98.0, max(45.0, (base_trl + arch_offset) * 10.0)), 1)


def _evaluate_constraints(
    cost: float,
    co2: float,
    water: float,
    effective_map: dict[str, Any],
) -> dict:
    violations: List[str] = []
    target_cost = effective_map.get("target_cost_per_unit")
    max_co2 = effective_map.get("max_co2_kg_per_unit")
    max_water = effective_map.get("max_water_l_per_unit")

    if target_cost is not None and cost > float(target_cost):
        violations.append(f"cost ({cost:.2f} > {float(target_cost):.2f})")
    if max_co2 is not None and co2 > float(max_co2):
        violations.append(f"co2 ({co2:.2f} > {float(max_co2):.2f})")
    if max_water is not None and water > float(max_water):
        violations.append(f"water ({water:.1f} > {float(max_water):.1f})")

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
    custom_flh_override: bool,
    storage_h: float,
    ev_share: float,
    water_eff: float,
    desal_share: float,
    effective_map: dict[str, Any],
) -> dict:
    return {
        "scenario_name": scenario_name,
        "region": region,
        "city": city,
        "ely_res_ratio": ratio,
        "electrolyzer_capacity_mw": cap_mw,
        "local_lcoe_eur_per_kwh": lcoe,
        "flh_res_hours": int(round(flh)),
        "custom_flh_override": custom_flh_override,
        "storage_duration_hours": storage_h,
        "ev_smart_charging_share": ev_share,
        "water_efficiency_factor": water_eff,
        "desalination_share": desal_share,
        "season": "annual",
        "carbon_price_eur_per_tonne": (
            float(effective_map["carbon_price_eur_per_tonne"])
            if effective_map.get("carbon_price_eur_per_tonne") is not None
            else 0.0
        ),
        "water_cost_eur_per_m3": (
            float(effective_map["water_cost_eur_per_m3"])
            if effective_map.get("water_cost_eur_per_m3") is not None
            else 1.5
        ),
        "grid_emission_factor_kg_co2_per_kwh": (
            float(effective_map["grid_emission_factor_kg_co2_per_kwh"])
            if effective_map.get("grid_emission_factor_kg_co2_per_kwh") is not None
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

    excel_overrides = _extract_excel_overrides(region=loc["region"], city=loc["city"])
    explicit_overrides = overrides.model_dump(exclude_none=True) if overrides else {}
    effective_map: dict[str, Any] = {**excel_overrides, **explicit_overrides}

    cap_mw = max(20.0, min(1500.0, annual_production_tonnes / 1000.0))

    has_custom_flh = effective_map.get("custom_flh_hours") is not None
    effective_lcoe = (
        float(effective_map["custom_lcoe_eur_per_kwh"])
        if effective_map.get("custom_lcoe_eur_per_kwh") is not None
        else loc["lcoe"]
    )
    effective_flh = (
        float(effective_map["custom_flh_hours"])
        if has_custom_flh
        else loc["flh_res"]
    )
    effective_desal = (
        float(effective_map["desalination_share"])
        if effective_map.get("desalination_share") is not None
        else loc["desal_share"]
    )

    architectures: List[dict] = []
    simulated_flh_used = effective_flh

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
            float(effective_map["storage_duration_hours"])
            if effective_map.get("storage_duration_hours") is not None
            else default_storage
        )
        water_eff = (
            float(effective_map["water_efficiency_factor"])
            if effective_map.get("water_efficiency_factor") is not None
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
                custom_flh_override=has_custom_flh,
                storage_h=storage_h,
                ev_share=ev_share,
                water_eff=water_eff,
                desal_share=effective_desal,
                effective_map=effective_map,
            )
        )
        m = sim["metrics"]
        simulated_flh_used = float(
            sim["assumptions_used"].get("flh_res_hours") or effective_flh
        )
        lcoh_val = float(m.get("lcoh_eur_per_kg", 0.0))
        co2_intensity = float(m.get("h2_carbon_intensity_kg_co2e_per_kg", 0.0))
        eff_ely = float(m.get("effective_electrolyzer_efficiency", 0.65))

        cost_val = round(lcoh_val * prod["cost_mult"] * cost_factor, 2)
        co2_mult_arch = 1.12 if rank == 2 else (0.78 if rank == 3 else 1.0)
        co2_val = round(co2_intensity * prod["co2_mult"] * co2_mult_arch, 2)

        sim_water_l_per_kg_h2 = float(m.get("water_m3_per_kg_h2", 0.01)) * 1000.0
        base_water_l = sim_water_l_per_kg_h2 * (prod["water_mult"] / 15.0)
        desal_overhead = 1.0 + 0.18 * effective_desal
        water_val = round(
            base_water_l * water_factor * desal_overhead / max(0.5, water_eff),
            1,
        )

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

        flows_dict = _compute_ecosystem_flows(
            target_product=target_product,
            annual_production_tonnes=annual_production_tonnes,
            cap_mw=cap_mw,
            ratio=ratio,
            storage_h=storage_h,
            effective_flh=simulated_flh_used,
            effective_lcoe=effective_lcoe,
            effective_desal=effective_desal,
            water_val=water_val,
            eff_ely=eff_ely,
            efuel_db_row=efuel_db_row,
        )

        real_res_mw = round(
            (flows_dict["res_electricity_gwh_per_yr"] * 1000.0)
            / max(1000.0, simulated_flh_used),
            1,
        )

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
                "constraints_status": _evaluate_constraints(cost_val, co2_val, water_val, effective_map),
                "radar": {
                    "cost_score": sim["decision_axes"]["economique"],
                    "co2_score": sim["decision_axes"]["environnemental"],
                    "water_score": round(min(100.0, water_eff * 72), 1),
                    "trl_score": _parse_trl_score(prod["trl"], rank),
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
                    "res_capacity_mw": real_res_mw,
                    "storage_duration_hours": storage_h,
                    "ev_smart_charging_share_pct": round(ev_share * 100),
                    "desalination_share_pct": round(effective_desal * 100),
                },
                "assumptions": sim["assumptions_used"],
                "flows": flows_dict,
            }
        )

    base_cost = architectures[1]["cost"]
    base_co2 = max(0.15, architectures[2]["co2"])
    pareto_others = [
        {
            "cost": round(base_cost * (0.98 + i * 0.045), 2),
            "co2": round(max(0.08, base_co2 * (1.45 - i * 0.06)), 2),
        }
        for i in range(16)
    ]

    sensitivity_curve = []
    for mult in (0.80, 0.90, 1.00, 1.10, 1.20):
        flh_test = round(simulated_flh_used * mult)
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
                float(effective_map["storage_duration_hours"])
                if effective_map.get("storage_duration_hours") is not None
                else default_storage
            )
            water_eff = (
                float(effective_map["water_efficiency_factor"])
                if effective_map.get("water_efficiency_factor") is not None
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
                    custom_flh_override=True,
                    storage_h=storage_h,
                    ev_share=ev_share,
                    water_eff=water_eff,
                    desal_share=effective_desal,
                    effective_map=effective_map,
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
        "applied_overrides": effective_map,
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
    effective_lcoe: float,
    effective_desal: float,
    water_val: float,
    eff_ely: float,
    efuel_db_row: Optional[dict] = None,
) -> dict:
    is_efuel = target_product != "Green hydrogen"

    default_h2_ratio = {
        "Green hydrogen": 1.0,
        "e-Methanol": 0.19,
        "e-DME": 0.26,
        "e-Kerosene": 0.34,
        "e-Diesel": 0.14,
        "e-Gasoline": 0.32,
        "e-Ammonia": 0.18,
        "e-Methane": 0.50,
    }.get(target_product, 0.20)

    h2_per_product_t = default_h2_ratio
    if efuel_db_row and isinstance(efuel_db_row, dict):
        for k, v in efuel_db_row.items():
            if ("h2" in str(k).lower() or "hydrogene" in str(k).lower()) and isinstance(
                v, (int, float)
            ):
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

    specific_kwh_per_kg = 33.33 / max(0.35, eff_ely)
    total_ely_gwh = (h2_tonnes * 1000.0 * specific_kwh_per_kg) / 1_000_000.0

    resource_factor = min(1.22, max(0.78, effective_flh / NATIONAL_REF_FLH))
    lcoe_factor = min(1.12, max(0.88, 0.030 / max(0.015, effective_lcoe)))

    res_share = min(0.95, max(0.45, ratio * resource_factor * lcoe_factor))
    res_gwh = round(total_ely_gwh * res_share, 2)
    grid_gwh = round(max(0.0, total_ely_gwh - res_gwh), 2)

    intermittency_factor = min(1.35, max(0.75, NATIONAL_REF_FLH / max(1800.0, effective_flh)))
    battery_mwh = round(
        min(cap_mw, cap_mw / max(0.25, ratio)) * 0.25 * storage_h * intermittency_factor,
        1,
    )

    total_water_m3 = (annual_production_tonnes * 1000.0 * water_val) / 1000.0
    desal_water_m3 = round(total_water_m3 * effective_desal, 1)

    desal_sec = get_desalination_sec_kwh_m3()
    desal_elec_gwh = (desal_water_m3 * desal_sec) / 1_000_000.0
    base_aux_gwh = (
        (h2_tonnes * 8.0 / 1_000.0) if not is_efuel else (efuel_tonnes * 1.4 / 1_000.0)
    )
    aux_gwh = round(base_aux_gwh + desal_elec_gwh, 2)

    co2_factor = STOICHIOMETRIC_CO2_T_PER_T_PRODUCT.get(target_product, 1.4 if is_efuel else 0.0)
    captured_co2_t = round(efuel_tonnes * co2_factor, 1) if is_efuel else 0.0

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