import pytest

from app.engine.recommender import compute_recommendations
from app.engine.simulator import run_scenario_simulation
from app.schemas import StudioInputsOverride


def test_simulator_increases_effective_lcoh_with_carbon_and_water_costs():
    base = run_scenario_simulation({"ely_res_ratio": 0.75})
    stressed = run_scenario_simulation(
        {
            "ely_res_ratio": 0.75,
            "carbon_price_eur_per_tonne": 120.0,
            "water_cost_eur_per_m3": 3.5,
            "grid_emission_factor_kg_co2_per_kwh": 0.35,
        }
    )

    assert stressed["metrics"]["lcoh_eur_per_kg"] > base["metrics"]["lcoh_eur_per_kg"]
    assert (
        stressed["metrics"]["h2_carbon_intensity_kg_co2e_per_kg"]
        >= base["metrics"]["h2_carbon_intensity_kg_co2e_per_kg"]
    )
    for score in stressed["decision_axes"].values():
        assert 0.0 <= score <= 100.0


def test_recommender_evaluates_target_thresholds_and_violations():
    overrides = StudioInputsOverride(
        target_cost_per_unit=0.5,  # seuil volontairement strict pour déclencher une violation
        max_co2_kg_per_unit=50.0,
        max_water_l_per_unit=500.0,
    )
    result = compute_recommendations(
        region="Dakhla-Oued Eddahab",
        city="Dakhla",
        target_product="e-Methanol",
        annual_production_tonnes=100000,
        overrides=overrides,
    )

    assert len(result["architectures"]) == 3
    assert len(result["sensitivity_curve"]) == 5
    first_arch = result["architectures"][0]
    assert "constraints_status" in first_arch
    assert first_arch["constraints_status"]["within_limits"] is False
    assert any("cost" in v for v in first_arch["constraints_status"]["violations"])


def test_recommender_rejects_unknown_product():
    with pytest.raises(ValueError):
        compute_recommendations(
            region="Dakhla-Oued Eddahab",
            city=None,
            target_product="ProduitInexistant",
            annual_production_tonnes=50000,
        )