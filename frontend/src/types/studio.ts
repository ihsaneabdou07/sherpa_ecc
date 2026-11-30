export type AllowedProduct =
  | "Green hydrogen"
  | "e-Methanol"
  | "e-DME"
  | "e-Kerosene"
  | "e-Diesel"
  | "e-Gasoline"
  | "e-Ammonia"
  | "e-Methane";

export interface RadarScores {
  cost_score: number;
  co2_score: number;
  water_score: number;
  trl_score: number;
  efficiency_score: number;
}

export interface ConstraintsStatus {
  within_limits: boolean;
  violations: string[];
}

export interface EcosystemFlows {
  target_product: AllowedProduct;
  is_efuel_pathway: boolean;
  consumer_demand_tonnes_per_yr: number;
  h2_produced_tonnes_per_yr: number;
  liquefied_h2_tonnes_per_yr: number;
  efuel_produced_tonnes_per_yr: number;
  res_electricity_gwh_per_yr: number;
  grid_electricity_gwh_per_yr: number;
  auxiliary_electricity_gwh_per_yr: number;
  battery_storage_mwh: number;
  desalinated_water_m3_per_yr: number;
  captured_co2_tonnes_per_yr: number;
}

export interface DesignParams {
  ely_res_ratio?: number;
  electrolyzer_capacity_mw?: number;
  res_capacity_mw?: number;
  storage_duration_hours?: number;
  ev_smart_charging_share_pct?: number;
  desalination_share_pct?: number;
}

export interface ArchitectureItem {
  id: string;
  rank: number;
  badge: string;
  color: string;
  cost: number;
  unit: string;
  co2: number;
  water: number;
  trl: string;
  radar: RadarScores;
  constraints_status?: ConstraintsStatus;
  flows?: EcosystemFlows;
  design_params?: DesignParams;
}

export interface StudioResponse {
  region: string;
  target_product: string;
  annual_production_tonnes: number;
  architectures: ArchitectureItem[];
  pareto_others: { cost: number; co2: number }[];
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  sources?: string[];
}