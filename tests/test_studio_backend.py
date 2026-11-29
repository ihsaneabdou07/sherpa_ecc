from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_and_locations():
    res_health = client.get("/health")
    assert res_health.status_code == 200
    assert res_health.json()["status"] == "ok"

    res_loc = client.get("/locations")
    assert res_loc.status_code == 200
    assert len(res_loc.json()["regions"]) == 12


def test_simulate_new_economic_carbon_water_inputs():
    res = client.post(
        "/scenarios/simulate",
        json={
            "scenario_name": "Test Studio Inputs",
            "ely_res_ratio": 0.8,
            "electrolyzer_capacity_mw": 120.0,
            "storage_duration_hours": 4.0,
            "ev_smart_charging_share": 0.5,
            "water_efficiency_factor": 1.1,
            "desalination_share": 0.85,
            "season": "annual",
            "carbon_price_eur_per_tonne": 80.0,
            "water_cost_eur_per_m3": 2.0,
            "grid_emission_factor_kg_co2_per_kwh": 0.10,
        },
    )
    assert res.status_code == 200
    metrics = res.json()["metrics"]
    assert metrics["lcoh_eur_per_kg"] > 0
    assert metrics["carbon_price_eur_per_tonne"] == 80.0
    assert metrics["water_cost_eur_per_m3"] == 2.0


def test_studio_recommend_with_overrides_and_validation():
    ok_res = client.post(
        "/studio/recommend",
        json={
            "region": "Dakhla-Oued Eddahab",
            "city": "Dakhla",
            "target_product": "e-Methanol",
            "annual_production_tonnes": 100000,
            "overrides": {
                "carbon_price_eur_per_tonne": 75.0,
                "water_cost_eur_per_m3": 1.8,
                "target_cost_per_unit": 2.0,
                "max_co2_kg_per_unit": 1.0,
            },
        },
    )
    assert ok_res.status_code == 200
    body = ok_res.json()
    assert len(body["architectures"]) == 3
    assert "constraints_status" in body["architectures"][0]

    bad_res = client.post(
        "/studio/recommend",
        json={
            "region": "Dakhla-Oued Eddahab",
            "target_product": "e-Methanol",
            "annual_production_tonnes": -100,
        },
    )
    assert bad_res.status_code == 422


def test_studio_export_excel():
    res = client.post(
        "/studio/export-excel",
        json={
            "region": "Casablanca-Settat",
            "city": "Jorf Lasfar",
            "target_product": "Green hydrogen",
            "annual_production_tonnes": 100000,
            "lang": "fr",
        },
    )
    assert res.status_code == 200
    assert res.headers["content-type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    assert res.content[:2] == b"PK"