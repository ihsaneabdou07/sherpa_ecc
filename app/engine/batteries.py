from typing import Any, Dict


def _crf(wacc: float, years: int) -> float:
    if wacc <= 0:
        return 1.0 / max(years, 1)
    factor = (1.0 + wacc) ** years
    denom = factor - 1.0
    if abs(denom) < 1e-12:
        return 1.0 / max(years, 1)
    return (wacc * factor) / denom


def compute_storage_and_ev_metrics(params: Dict[str, Any], defaults: Dict[str, Any]) -> Dict[str, float]:
    bat_def = defaults["batteries_and_ev"]
    h2_def = defaults["green_hydrogen"]

    raw_lcoe = params.get("local_lcoe_eur_per_kwh")
    lcoe = float(raw_lcoe if raw_lcoe is not None else h2_def["local_lcoe_eur_per_kwh"])
    duration_h = max(0.0, float(params.get("storage_duration_hours", 4.0)))
    ev_smart = max(0.0, min(1.0, float(params.get("ev_smart_charging_share", 0.40))))

    capex_kwh = float(bat_def["capex_eur_per_kwh"])
    wacc = float(bat_def["wacc"])
    lifetime_years = max(1, int(bat_def["lifetime_years"]))
    cycles_per_year = max(1.0, float(bat_def["cycles_per_year"]))
    rte = max(0.1, min(0.99, float(bat_def["round_trip_efficiency"])))
    valcoe_bonus_mwh = float(bat_def["pv_storage_valcoe_bonus_eur_per_mwh"])

    annualized_capex_per_kwh = capex_kwh * _crf(wacc, lifetime_years)
    annual_throughput_kwh = cycles_per_year * rte
    lcos_eur_per_kwh = annualized_capex_per_kwh / max(annual_throughput_kwh, 1.0)

    stored_share = min(0.85, (duration_h / 8.0) * 0.45)
    pv_plus_storage_lcoe = (1.0 - stored_share) * lcoe + stored_share * (lcoe / rte + lcos_eur_per_kwh)
    valcoe_eur_per_mwh = (pv_plus_storage_lcoe * 1000.0) - (
        valcoe_bonus_mwh * (duration_h / 4.0)
    )

    battery_flex_score = min(100.0, (duration_h / 8.0) * 65.0)
    ev_flex_score = ev_smart * 35.0
    total_flexibility_index = round(min(100.0, battery_flex_score + ev_flex_score), 1)

    return {
        "lcos_eur_per_kwh": round(lcos_eur_per_kwh, 4),
        "pv_storage_lcoe_eur_per_kwh": round(pv_plus_storage_lcoe, 4),
        "valcoe_eur_per_mwh": round(max(0.0, valcoe_eur_per_mwh), 2),
        "system_flexibility_index": total_flexibility_index,
    }