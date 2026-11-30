from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field, model_validator

SupportedProduct = Literal[
    "Green hydrogen",
    "e-Methanol",
    "e-DME",
    "e-Kerosene",
    "e-Diesel",
    "e-Gasoline",
    "e-Ammonia",
    "e-Methane",
]

SupportedLang = Literal["fr", "en"]


class ScenarioInput(BaseModel):
    scenario_name: str = Field(default="Scénario Maroc Base", min_length=1, max_length=120)
    ely_res_ratio: float = Field(default=0.75, ge=0.1, le=1.5)
    electrolyzer_capacity_mw: float = Field(default=100.0, gt=0, le=2000)
    local_lcoe_eur_per_kwh: Optional[float] = Field(default=None, gt=0, le=0.5)
    flh_res_hours: Optional[int] = Field(default=None, ge=500, le=8760)
    storage_duration_hours: float = Field(default=4.0, ge=1.0, le=8.0)
    ev_smart_charging_share: float = Field(default=0.40, ge=0.0, le=1.0)
    water_efficiency_factor: float = Field(default=1.0, ge=0.5, le=1.5)
    desalination_share: float = Field(default=0.70, ge=0.0, le=1.0)
    season: Literal["annual", "winter", "summer"] = "annual"

    # Nouveaux paramètres économiques, carbone & eau
    carbon_price_eur_per_tonne: float = Field(
        default=0.0, ge=0.0, le=500.0, description="Prix du carbone (€/t CO2)"
    )
    water_cost_eur_per_m3: float = Field(
        default=1.5, ge=0.0, le=50.0, description="Coût unitaire de l'eau (€/m³)"
    )
    grid_emission_factor_kg_co2_per_kwh: float = Field(
        default=0.05, ge=0.0, le=1.5, description="Facteur d'émission électrique résiduel (kg CO2/kWh)"
    )


class TradeoffItem(BaseModel):
    axis: str
    status: str
    summary: str


class ScenarioOutput(BaseModel):
    scenario_name: str
    metrics: Dict[str, float]
    decision_axes: Dict[str, float]
    tradeoffs: List[TradeoffItem]
    assumptions_used: Dict[str, object]


class StudioInputsOverride(BaseModel):
    """Surcharges techniques/économiques et seuils de contrainte pour le Studio."""

    custom_lcoe_eur_per_kwh: Optional[float] = Field(default=None, gt=0.0, le=0.5)
    custom_flh_hours: Optional[int] = Field(default=None, ge=500, le=8760)
    storage_duration_hours: Optional[float] = Field(default=None, ge=1.0, le=8.0)
    water_efficiency_factor: Optional[float] = Field(default=None, ge=0.5, le=1.5)
    desalination_share: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    carbon_price_eur_per_tonne: Optional[float] = Field(default=None, ge=0.0, le=500.0)
    water_cost_eur_per_m3: Optional[float] = Field(default=None, ge=0.0, le=50.0)
    grid_emission_factor_kg_co2_per_kwh: Optional[float] = Field(default=None, ge=0.0, le=1.5)

    # Seuils / cibles utilisateur
    target_cost_per_unit: Optional[float] = Field(default=None, gt=0.0, le=500.0)
    max_co2_kg_per_unit: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    max_water_l_per_unit: Optional[float] = Field(default=None, ge=0.0, le=1000.0)

class EcosystemFlows(BaseModel):
    """Bilan des flux physiques de l'écosystème Power-to-X pour une architecture."""

    target_product: SupportedProduct
    is_efuel_pathway: bool
    consumer_demand_tonnes_per_yr: float
    h2_produced_tonnes_per_yr: float
    liquefied_h2_tonnes_per_yr: float
    efuel_produced_tonnes_per_yr: float
    res_electricity_gwh_per_yr: float
    grid_electricity_gwh_per_yr: float
    auxiliary_electricity_gwh_per_yr: float
    battery_storage_mwh: float
    desalinated_water_m3_per_yr: float
    captured_co2_tonnes_per_yr: float

class StudioRequest(BaseModel):
    region: str = Field(default="Dakhla-Oued Eddahab", min_length=2, max_length=80)
    city: Optional[str] = Field(default=None, max_length=80)
    target_product: SupportedProduct = "e-Methanol"
    annual_production_tonnes: float = Field(default=100000.0, gt=0, le=10_000_000)
    overrides: Optional[StudioInputsOverride] = None

    @model_validator(mode="after")
    def normalize_fields(self) -> "StudioRequest":
        self.region = self.region.strip()
        if self.city is not None:
            self.city = self.city.strip() or None
        return self


class ExportExcelRequest(StudioRequest):
    lang: SupportedLang = "fr"


class ChatHistoryItem(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    region: str = Field(min_length=2, max_length=80)
    city: Optional[str] = Field(default=None, max_length=80)
    target_product: SupportedProduct = "e-Methanol"
    architectures: List[dict] = Field(default_factory=list)
    annual_production_tonnes: Optional[float] = Field(default=None, gt=0, le=10_000_000)
    overrides: Optional[StudioInputsOverride] = None
    lang: SupportedLang = "fr"
    history: Optional[List[ChatHistoryItem]] = None