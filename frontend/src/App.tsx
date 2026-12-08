import { useEffect, useState } from "react";
import type { FeatureCollection, Geometry } from "geojson";
import moroccoGeoJson from "./data/morocco-12-regions.geo.json";
import { MoroccoMap, type RegionProperties } from "./components/MoroccoMap";
import { ChartsPanel, type SensitivityPoint } from "./components/ChartsPanel";
import { translations, type Lang } from "./i18n/translations";
import {
  ArchitectureDetailModal,
  type DetailedArchitecture,
} from "./components/ArchitectureDetailModal";
import { LoginPage, type AuthSession, type WorkProfile } from "./components/LoginPage";
import { WorkspaceHubModal } from "./components/WorkspaceHubModal";
import {
  EcosystemFlowDiagram,
  type ArchitectureItem as DiagramArchitectureItem,
  type FlowTargetProduct,
} from "./components/EcosystemFlowDiagram";
import { ExcelImportButton } from "./components/ExcelImportButton";
import { DemoGuideModal, type DemoStepPreset } from "./components/DemoGuideModal";

const API_BASE =
  (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/+$/, "") ||
  "http://127.0.0.1:8000";

const typedGeoJson = moroccoGeoJson as FeatureCollection<Geometry, RegionProperties>;

const FALLBACK_CITIES_BY_REGION: Record<string, string[]> = {
  "Dakhla-Oued Eddahab": ["Dakhla"],
  "Laâyoune-Sakia El Hamra": ["Laâyoune", "Boujdour"],
  "Guelmim-Oued Noun": ["Tan-Tan", "Guelmim"],
  "Souss-Massa": ["Agadir"],
  "Marrakech-Safi": ["Safi", "Essaouira", "Marrakech"],
  "Drâa-Tafilalet": ["Ouarzazate"],
  "Casablanca-Settat": ["Jorf Lasfar", "Casablanca", "Mohammedia"],
  "Rabat-Salé-Kénitra": ["Kénitra", "Rabat"],
  "Tanger-Tétouan-Al Hoceïma": ["Tanger"],
  "Oriental": ["Nador", "Oujda"],
  "Fès-Meknès": ["Fès"],
  "Béni Mellal-Khénifra": ["Béni Mellal"],
};

const ALLOWED_PRODUCTS: readonly FlowTargetProduct[] = [
  "Green hydrogen",
  "e-Methanol",
  "e-DME",
  "e-Kerosene",
  "e-Diesel",
  "e-Gasoline",
  "e-Ammonia",
  "e-Methane",
];

interface LocationsApiResponse {
  regions?: string[];
  cities_by_region?: Record<string, string[]>;
  products?: string[];
}

type StudioTab = "architectures" | "cartography" | "comparator";

interface RadarScores {
  cost_score: number;
  co2_score: number;
  water_score: number;
  trl_score: number;
  efficiency_score: number;
  reliability_score?: number;
}

interface ConstraintsStatus {
  within_limits: boolean;
  violations: string[];
}

interface ArchitectureItem extends DiagramArchitectureItem {
  trl: string;
  radar: RadarScores;
  breakdown?: Record<string, unknown>;
  reliability_pct?: number;
  robustness_score?: number;
  constraints_status?: ConstraintsStatus;
  assumptions?: DetailedArchitecture["assumptions"];
}

interface ParetoPoint {
  cost: number;
  co2: number;
}

interface StudioRecommendResponse {
  architectures: ArchitectureItem[];
  pareto_others?: ParetoPoint[];
  sensitivity_curve?: SensitivityPoint[];
  applied_overrides?: Record<string, number>;
}

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

interface StudioOverridesPayload {
  carbon_price_eur_per_tonne?: number;
  water_cost_eur_per_m3?: number;
  grid_emission_factor_kg_co2_per_kwh?: number;
  target_cost_per_unit?: number;
  max_co2_kg_per_unit?: number;
  max_water_l_per_unit?: number;
}

interface ScenarioConfig {
  id: string;
  name: string;
  contextTag: "Maroc" | "International";
  region: string;
  city: string;
  targetProduct: string;
  annualProductionTonnes: number;
  carbonPriceEurPerTonne: number;
  gridEmissionFactor: number;
}

interface EvaluatedScenarioResult {
  scenarioId: string;
  archName: string;
  archColor: string;
  cost: number;
  unit: string;
  co2: number;
  water: number;
  availabilityPct: number;
  robustnessScore: number;
  productionTonnes: number;
}

interface ReliabilityContext {
  gridEmissionFactor?: number;
  annualProductionTonnes?: number;
  desalShare?: number;
}

const DEFAULT_SCENARIOS: ScenarioConfig[] = [
  {
    id: "sc-1",
    name: "Dakhla — e-Méthanol",
    contextTag: "Maroc",
    region: "Dakhla-Oued Eddahab",
    city: "Dakhla",
    targetProduct: "e-Methanol",
    annualProductionTonnes: 100000,
    carbonPriceEurPerTonne: 25,
    gridEmissionFactor: 0.04,
  },
  {
    id: "sc-2",
    name: "Jorf Lasfar — e-Ammoniac",
    contextTag: "Maroc",
    region: "Casablanca-Settat",
    city: "Jorf Lasfar",
    targetProduct: "e-Ammonia",
    annualProductionTonnes: 150000,
    carbonPriceEurPerTonne: 45,
    gridEmissionFactor: 0.09,
  },
  {
    id: "sc-3",
    name: "Hub International — e-Kérosène",
    contextTag: "International",
    region: "Oriental",
    city: "Nador",
    targetProduct: "e-Kerosene",
    annualProductionTonnes: 120000,
    carbonPriceEurPerTonne: 85,
    gridEmissionFactor: 0.22,
  },
];

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function getReliabilityMetrics(
  arch: ArchitectureItem,
  context?: ReliabilityContext
): {
  availabilityPct: number;
  robustnessScore: number;
} {
  const eff = arch.radar?.efficiency_score ?? 75;
  const trlScore = arch.radar?.trl_score ?? 75;
  const rawFlh =
    arch.breakdown?.flh_h2_hours ?? arch.assumptions?.flh_res_hours ?? 3200;
  const flhH2 = Number(rawFlh) || 3200;
  const hasStorage = (arch.flows?.battery_storage_mwh ?? 0) > 0 ? 3.5 : 0;
  const hasGridBackup = (arch.flows?.grid_electricity_gwh_per_yr ?? 0) > 0 ? 2.5 : 0;
  const violationPenalty =
    arch.constraints_status && !arch.constraints_status.within_limits
      ? Math.min(12, arch.constraints_status.violations.length * 4)
      : 0;

  const flhBonus = clamp(((flhH2 - 3000) / 3000) * 8, -6, 8);
  const gridPenalty =
    context?.gridEmissionFactor != null ? clamp(context.gridEmissionFactor * 32, 0, 9) : 0;
  const scaleBonus =
    context?.annualProductionTonnes != null
      ? clamp((context.annualProductionTonnes - 50000) / 75000, -3, 4.5)
      : 0;
  const desalBonus = context?.desalShare != null ? context.desalShare * 2.5 : 0;

  const robustnessScore = Math.round(
    clamp(
      arch.robustness_score ??
        arch.radar?.reliability_score ??
        eff * 0.35 +
          trlScore * 0.25 +
          hasStorage +
          hasGridBackup +
          flhBonus +
          scaleBonus +
          desalBonus -
          gridPenalty -
          violationPenalty +
          18,
      45,
      99
    )
  );

  const availabilityPct = Number(
    clamp(
      arch.reliability_pct ?? 78 + (robustnessScore - 60) * 0.45,
      65,
      99.2
    ).toFixed(1)
  );

  return { availabilityPct, robustnessScore };
}

function buildFallbackScenarioEvaluation(sc: ScenarioConfig): EvaluatedScenarioResult {
  const productMetrics: Record<
    string,
    { cost: number; co2: number; water: number; unit: string; relOffset: number }
  > = {
    "Green hydrogen": { cost: 3.4, co2: 0.9, water: 12.5, unit: "€/kg", relOffset: 1.4 },
    "e-Methanol": { cost: 1.18, co2: 0.42, water: 8.2, unit: "€/kg", relOffset: 0.7 },
    "e-DME": { cost: 1.32, co2: 0.46, water: 8.6, unit: "€/kg", relOffset: 0.3 },
    "e-Kerosene": { cost: 2.15, co2: 0.55, water: 11.0, unit: "€/kg", relOffset: -1.6 },
    "e-Diesel": { cost: 1.78, co2: 0.51, water: 9.8, unit: "€/kg", relOffset: -0.8 },
    "e-Gasoline": { cost: 1.65, co2: 0.49, water: 9.4, unit: "€/kg", relOffset: -0.4 },
    "e-Ammonia": { cost: 0.92, co2: 0.31, water: 7.4, unit: "€/kg", relOffset: 2.0 },
    "e-Methane": { cost: 1.24, co2: 0.44, water: 8.0, unit: "€/kg", relOffset: 0.1 },
  };

  const base = productMetrics[sc.targetProduct] ?? {
    cost: 1.5,
    co2: 0.5,
    water: 9.0,
    unit: "€/kg",
    relOffset: 0,
  };

  const isMorocco = sc.contextTag === "Maroc";
  const scaleFactor = clamp(1 - (sc.annualProductionTonnes - 100000) / 1500000, 0.9, 1.05);
  const cost = Number(
    (
      base.cost * (isMorocco ? 0.91 : 1.05) * scaleFactor +
      sc.carbonPriceEurPerTonne * 0.0022
    ).toFixed(2)
  );
  const co2 = Number((base.co2 + sc.gridEmissionFactor * 2.4).toFixed(2));
  const water = Number((base.water * (isMorocco ? 1.05 : 0.96)).toFixed(1));

  const rawAvailability =
    90.2 - sc.gridEmissionFactor * 24 + (isMorocco ? 2.4 : -1.8) + base.relOffset;
  const availabilityPct = Number(clamp(rawAvailability, 72.0, 98.5).toFixed(1));
  const robustnessScore = Math.round(clamp((availabilityPct - 65) * 2.75, 45, 98));

  return {
    scenarioId: sc.id,
    archName: isMorocco ? "Hybride EnR + Stockage" : "Réseau Bas-Carbone + DAC",
    archColor: isMorocco ? "#059669" : "#2563eb",
    cost,
    unit: base.unit,
    co2,
    water,
    availabilityPct,
    robustnessScore,
    productionTonnes: sc.annualProductionTonnes,
  };
}

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim().replace(",", ".");
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function loadSavedSession(): AuthSession | null {
  try {
    const raw =
      localStorage.getItem("sherpa_h2_session") ?? sessionStorage.getItem("sherpa_h2_session");
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}

export function App() {
  const [lang, setLang] = useState<Lang>("fr");
  const t = translations[lang];

  const [session, setSession] = useState<AuthSession | null>(() => loadSavedSession());
  const [workspaceModalTab, setWorkspaceModalTab] = useState<"team" | "profile" | null>(null);
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioTab>("architectures");

  const [citiesByRegion, setCitiesByRegion] = useState<Record<string, string[]>>(
    FALLBACK_CITIES_BY_REGION
  );
  const [availableProducts, setAvailableProducts] = useState<FlowTargetProduct[]>([
    ...ALLOWED_PRODUCTS,
  ]);

  const [regionName, setRegionName] = useState("Dakhla-Oued Eddahab");
  const [apiRegion, setApiRegion] = useState("Dakhla-Oued Eddahab");
  const [selectedCity, setSelectedCity] = useState<string>("");
  const [targetProduct, setTargetProduct] = useState<string>("e-Methanol");
  const [production, setProduction] = useState(100000);

  const [showAdvanced, setShowAdvanced] = useState(true);
  const [carbonPrice, setCarbonPrice] = useState<string>("");
  const [waterCost, setWaterCost] = useState<string>("");
  const [gridEmissionFactor, setGridEmissionFactor] = useState<string>("");
  const [maxCost, setMaxCost] = useState<string>("");
  const [maxCo2, setMaxCo2] = useState<string>("");
  const [maxWater, setMaxWater] = useState<string>("");

  const [studioData, setStudioData] = useState<StudioRecommendResponse | null>(null);
  const [selectedArchId, setSelectedArchId] = useState<string | null>(null);
  const [detailArchId, setDetailArchId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [scenarios, setScenarios] = useState<ScenarioConfig[]>(DEFAULT_SCENARIOS);
  const [includeThirdScenario, setIncludeThirdScenario] = useState<boolean>(true);
  const [
    evaluatedScenarios,
    setEvaluatedScenarios,
  ] = useState<Record<string, EvaluatedScenarioResult>>({});
  const [comparingLoading, setComparingLoading] = useState<boolean>(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

  const currentDisplayLocation = selectedCity ? `${selectedCity} (${regionName})` : regionName;
  const activeScenarios = includeThirdScenario ? scenarios.slice(0, 3) : scenarios.slice(0, 2);

  function formatProductLabel(prod: string): string {
    const dict = t.products as Record<string, string> | undefined;
    return dict?.[prod] ?? prod;
  }

  function buildOverridesPayload(
    overridesState = {
      carbonPrice,
      waterCost,
      gridEmissionFactor,
      maxCost,
      maxCo2,
      maxWater,
    }
  ): StudioOverridesPayload | undefined {
    const payload: StudioOverridesPayload = {};
    const cPrice = parseOptionalNumber(overridesState.carbonPrice);
    const wCost = parseOptionalNumber(overridesState.waterCost);
    const gEf = parseOptionalNumber(overridesState.gridEmissionFactor);
    const tCost = parseOptionalNumber(overridesState.maxCost);
    const mCo2 = parseOptionalNumber(overridesState.maxCo2);
    const mWater = parseOptionalNumber(overridesState.maxWater);

    if (cPrice !== undefined && cPrice >= 0) payload.carbon_price_eur_per_tonne = cPrice;
    if (wCost !== undefined && wCost >= 0) payload.water_cost_eur_per_m3 = wCost;
    if (gEf !== undefined && gEf >= 0) payload.grid_emission_factor_kg_co2_per_kwh = gEf;
    if (tCost !== undefined && tCost > 0) payload.target_cost_per_unit = tCost;
    if (mCo2 !== undefined && mCo2 >= 0) payload.max_co2_kg_per_unit = mCo2;
    if (mWater !== undefined && mWater >= 0) payload.max_water_l_per_unit = mWater;

    return Object.keys(payload).length > 0 ? payload : undefined;
  }

  function resetAdvancedInputs() {
    setCarbonPrice("");
    setWaterCost("");
    setGridEmissionFactor("");
    setMaxCost("");
    setMaxCo2("");
    setMaxWater("");
    fetchRecommendations(
      currentDisplayLocation,
      apiRegion,
      targetProduct,
      production,
      lang,
      selectedCity,
      undefined
    );
  }

  async function evaluateSingleScenario(sc: ScenarioConfig): Promise<EvaluatedScenarioResult> {
    try {
      const res = await fetch(`${API_BASE}/studio/recommend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region: sc.region,
          city: sc.city || undefined,
          target_product: sc.targetProduct,
          annual_production_tonnes: sc.annualProductionTonnes,
          overrides: {
            carbon_price_eur_per_tonne: sc.carbonPriceEurPerTonne,
            grid_emission_factor_kg_co2_per_kwh: sc.gridEmissionFactor,
          },
        }),
      });
      if (!res.ok) {
        return buildFallbackScenarioEvaluation(sc);
      }
      const data: StudioRecommendResponse = await res.json();
      const topArch = data.architectures?.[0];
      if (!topArch) {
        return buildFallbackScenarioEvaluation(sc);
      }
      const rel = getReliabilityMetrics(topArch, {
        gridEmissionFactor: sc.gridEmissionFactor,
        annualProductionTonnes: sc.annualProductionTonnes,
        desalShare: sc.contextTag === "Maroc" ? 0.8 : 0.5,
      });
      return {
        scenarioId: sc.id,
        archName: topArch.badge,
        archColor: topArch.color,
        cost: topArch.cost,
        unit: topArch.unit,
        co2: topArch.co2,
        water: topArch.water,
        availabilityPct: rel.availabilityPct,
        robustnessScore: rel.robustnessScore,
        productionTonnes: sc.annualProductionTonnes,
      };
    } catch {
      return buildFallbackScenarioEvaluation(sc);
    }
  }

  async function runScenariosComparison(listToEvaluate: ScenarioConfig[] = activeScenarios) {
    setComparingLoading(true);
    const results = await Promise.all(listToEvaluate.map((sc) => evaluateSingleScenario(sc)));
    setEvaluatedScenarios((prev) => {
      const next = { ...prev };
      for (const r of results) {
        next[r.scenarioId] = r;
      }
      return next;
    });
    setComparingLoading(false);
  }

  function updateScenarioField<K extends keyof ScenarioConfig>(
    id: string,
    field: K,
    value: ScenarioConfig[K]
  ) {
    setScenarios((prev) => prev.map((sc) => (sc.id === id ? { ...sc, [field]: value } : sc)));
  }

  function captureCurrentIntoScenario(targetId: string) {
    const cPrice = parseOptionalNumber(carbonPrice) ?? 30;
    const gEf = parseOptionalNumber(gridEmissionFactor) ?? 0.06;
    const cityLabel = selectedCity || regionName;
    setScenarios((prev) =>
      prev.map((sc) =>
        sc.id === targetId
          ? {
              ...sc,
              name: `${cityLabel} — ${targetProduct}`,
              contextTag: "Maroc",
              region: regionName,
              city: selectedCity,
              targetProduct,
              annualProductionTonnes: production,
              carbonPriceEurPerTonne: cPrice,
              gridEmissionFactor: gEf,
            }
          : sc
      )
    );
  }

  function handleApplyDemoStep(preset: DemoStepPreset["apply"]) {
    if (!preset) return;

    const nextRegion = preset.region ?? regionName;
    const nextCity = preset.city !== undefined ? preset.city : selectedCity;
    const nextProd = preset.targetProduct ?? targetProduct;
    const nextProdQty = preset.production ?? production;
    const nextCarbonPrice = preset.carbonPrice !== undefined ? preset.carbonPrice : carbonPrice;
    const nextMaxCost = preset.maxCost !== undefined ? preset.maxCost : maxCost;

    if (preset.region) {
      setRegionName(preset.region);
      setApiRegion(preset.region);
    }
    if (preset.city !== undefined) setSelectedCity(preset.city);
    if (preset.targetProduct) setTargetProduct(preset.targetProduct);
    if (preset.production !== undefined) setProduction(preset.production);
    if (preset.carbonPrice !== undefined) setCarbonPrice(preset.carbonPrice);
    if (preset.maxCost !== undefined) setMaxCost(preset.maxCost);

    if (preset.tab) {
      setActiveTab(preset.tab);
    }

    if (preset.openComparator) {
      setActiveTab("comparator");
      runScenariosComparison(activeScenarios);
      return;
    }

    if (preset.runSimulation) {
      const label = nextCity ? `${nextCity} (${nextRegion})` : nextRegion;
      const overridesPayload = buildOverridesPayload({
        carbonPrice: nextCarbonPrice,
        waterCost,
        gridEmissionFactor,
        maxCost: nextMaxCost,
        maxCo2,
        maxWater,
      });
      fetchRecommendations(
        label,
        nextRegion,
        nextProd,
        nextProdQty,
        lang,
        nextCity,
        overridesPayload
      );
    }
  }

  async function loadLocationsCatalog() {
    try {
      const res = await fetch(`${API_BASE}/locations`);
      if (!res.ok) return;
      const data: LocationsApiResponse = await res.json();

      const mergedCities: Record<string, string[]> = { ...FALLBACK_CITIES_BY_REGION };
      if (data.cities_by_region && typeof data.cities_by_region === "object") {
        for (const [reg, list] of Object.entries(data.cities_by_region)) {
          const prev = mergedCities[reg] ?? [];
          const next = Array.isArray(list) ? list : [];
          mergedCities[reg] = Array.from(new Set([...prev, ...next]));
        }
      }
      if (Array.isArray(data.regions)) {
        for (const reg of data.regions) {
          if (!mergedCities[reg]) mergedCities[reg] = [];
        }
      }
      setCitiesByRegion(mergedCities);

      if (Array.isArray(data.products) && data.products.length > 0) {
        const validProds = data.products.filter((p): p is FlowTargetProduct =>
          (ALLOWED_PRODUCTS as readonly string[]).includes(p)
        );
        const finalProds: FlowTargetProduct[] =
          validProds.length > 0 ? validProds : [...ALLOWED_PRODUCTS];
        setAvailableProducts(finalProds);
        setTargetProduct((prevProd) =>
          finalProds.includes(prevProd as FlowTargetProduct) ? prevProd : finalProds[0]
        );
      }
    } catch (err) {
      console.warn("Catalogue /locations indisponible, repli local utilisé:", err);
    }
  }

  async function askAssistant(
    question: string,
    architectures: ArchitectureItem[],
    pole = apiRegion,
    prod = targetProduct,
    resetHistory = false,
    currentLang = lang,
    qty = production,
    city = selectedCity,
    overrides = buildOverridesPayload()
  ) {
    const activeT = translations[currentLang];
    setChatLoading(true);
    const historyPayload = resetHistory
      ? []
      : messages.map((m) => ({ role: m.role, content: m.text }));

    if (resetHistory) {
      setMessages([{ role: "user", text: question }]);
    } else {
      setMessages((prev) => [...prev, { role: "user", text: question }]);
    }

    try {
      const chatRes = await fetch(`${API_BASE}/studio/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          region: pole,
          city: city || undefined,
          target_product: prod,
          architectures,
          annual_production_tonnes: qty,
          overrides,
          lang: currentLang,
          history: historyPayload,
        }),
      });
      if (!chatRes.ok) {
        throw new Error(`HTTP ${chatRes.status}`);
      }
      const chatJson = await chatRes.json();
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: chatJson.reply },
      ]);
    } catch (err) {
      console.error("Erreur Chat:", err);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: activeT.chatError,
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  }

  async function fetchRecommendations(
    displayLocation = regionName,
    pole = apiRegion,
    prod = targetProduct,
    qty = production,
    currentLang = lang,
    city = selectedCity,
    overrides = buildOverridesPayload()
  ) {
    const activeT = translations[currentLang];
    setLoading(true);
    setApiError(null);
    try {
      const res = await fetch(`${API_BASE}/studio/recommend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region: pole,
          city: city || undefined,
          target_product: prod,
          annual_production_tonnes: qty,
          overrides,
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data: StudioRecommendResponse = await res.json();
      setStudioData(data);

      const firstArch = data.architectures?.[0] ?? null;
      setSelectedArchId(firstArch ? firstArch.id : null);

      const defaultQ = activeT.defaultQuestion(displayLocation);
      await askAssistant(
        defaultQ,
        data.architectures ?? [],
        pole,
        prod,
        true,
        currentLang,
        qty,
        city,
        overrides
      );
    } catch (err) {
      console.error("Erreur API:", err);
      setApiError(activeT.apiRecommendError);
    } finally {
      setLoading(false);
    }
  }

  async function handleAfterExcelImport() {
    await loadLocationsCatalog();
    await fetchRecommendations(
      currentDisplayLocation,
      apiRegion,
      targetProduct,
      production,
      lang,
      selectedCity
    );
    await runScenariosComparison(activeScenarios);
  }

  useEffect(() => {
    if (session) {
      loadLocationsCatalog();
      fetchRecommendations();
      runScenariosComparison(DEFAULT_SCENARIOS);
    }
  }, [session]);

  async function handleSendChat(customQuestion?: string) {
    const q = (customQuestion ?? chatInput).trim();
    if (!q || !studioData || chatLoading) return;
    if (!customQuestion) {
      setChatInput("");
    }
    await askAssistant(
      q,
      studioData.architectures,
      apiRegion,
      targetProduct,
      false,
      lang,
      production,
      selectedCity
    );
  }

  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function getExportSlug() {
    const raw = selectedCity ? `${selectedCity}_${regionName}` : regionName;
    return raw
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .toLowerCase();
  }

  function handleExportJson() {
    if (!studioData) return;
    const overrides = buildOverridesPayload();
    const payload = {
      exported_at: new Date().toISOString(),
      project: {
        region: regionName,
        city: selectedCity || null,
        target_product: targetProduct,
        annual_production_tonnes: production,
        overrides: overrides ?? null,
      },
      architectures: studioData.architectures,
      sensitivity_curve: studioData.sensitivity_curve ?? [],
      pareto_others: studioData.pareto_others ?? [],
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    triggerDownload(blob, `sherpa_h2_${getExportSlug()}_${targetProduct.toLowerCase()}.json`);
  }

  async function handleExportExcel() {
    if (!studioData) return;
    try {
      const overrides = buildOverridesPayload();
      const res = await fetch(`${API_BASE}/studio/export-excel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region: apiRegion,
          city: selectedCity || undefined,
          target_product: targetProduct,
          annual_production_tonnes: production,
          overrides,
          lang,
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      triggerDownload(blob, `sherpa_h2_${getExportSlug()}_${targetProduct.toLowerCase()}.xlsx`);
    } catch (err) {
      console.error("Erreur Export Excel:", err);
      setApiError(t.apiRecommendError);
    }
  }

  function handleLogout() {
    localStorage.removeItem("sherpa_h2_session");
    sessionStorage.removeItem("sherpa_h2_session");
    setWorkspaceModalTab(null);
    setSession(null);
  }

  if (!session) {
    return (
      <LoginPage
        apiBase={API_BASE}
        lang={lang}
        onToggleLang={setLang}
        onLoginSuccess={(nextSession) => setSession(nextSession)}
      />
    );
  }

  const currentReliabilityContext: ReliabilityContext = {
    gridEmissionFactor: parseOptionalNumber(gridEmissionFactor),
    annualProductionTonnes: production,
    desalShare: 0.8,
  };

  const selectedArch =
    studioData?.architectures.find((a) => a.id === selectedArchId) ??
    studioData?.architectures[0] ??
    null;

  const selectedReliability = selectedArch
    ? getReliabilityMetrics(selectedArch, currentReliabilityContext)
    : null;
  const selectedTotalEnergyGwh = selectedArch?.flows
    ? Number(
        (
          selectedArch.flows.res_electricity_gwh_per_yr +
          selectedArch.flows.grid_electricity_gwh_per_yr +
          selectedArch.flows.auxiliary_electricity_gwh_per_yr
        ).toFixed(1)
      )
    : null;
  const selectedEffectiveProductionTonnes = selectedArch?.flows
    ? selectedArch.flows.is_efuel_pathway
      ? selectedArch.flows.efuel_produced_tonnes_per_yr
      : selectedArch.flows.h2_produced_tonnes_per_yr
    : production;

  const activeOverridesCount = Object.keys(buildOverridesPayload() ?? {}).length;
  const isFullWidthMain = activeTab === "cartography" || activeTab === "comparator";

  const fieldLabelStyle = {
    fontSize: 11,
    fontWeight: 600,
    color: "#475569",
    marginBottom: 4,
    display: "block",
  } as const;

  const compactInputStyle = {
    width: "100%",
    boxSizing: "border-box" as const,
    padding: "6px 8px",
    borderRadius: 7,
    border: "1px solid #cbd5e1",
    fontSize: 12,
    color: "#0f172a",
    background: "#fff",
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        width: "100%",
        boxSizing: "border-box",
        background: "#f1f5f9",
        fontFamily: "Inter, system-ui, sans-serif",
        color: "#0f172a",
      }}
    >
      <style>{`
        .studio-grid {
          display: grid;
          grid-template-columns: 280px minmax(0, 1.5fr) 360px;
          gap: 28px;
          width: 100%;
          max-width: 1800px;
          margin: 0 auto;
          box-sizing: border-box;
          padding: 24px 28px;
          align-items: start;
        }
        .studio-grid.studio-grid--full {
          grid-template-columns: minmax(0, 1fr);
        }
        .studio-col {
          min-width: 0;
          width: 100%;
          box-sizing: border-box;
          background: #ffffff;
          border: 1px solid #cbd5e1;
          border-radius: 16px;
          box-shadow: 0 6px 18px rgba(15, 23, 42, 0.08);
          overflow: hidden;
        }

        .studio-grid:not(.studio-grid--full) > .studio-col:first-child,
        .studio-grid:not(.studio-grid--full) > .studio-assistant {
          position: sticky;
          top: 16px;
          max-height: calc(100vh - 32px);
          overflow-y: auto;
        }

        .arch-cards-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
          gap: 12px;
        }
        .four-axes-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
          margin-bottom: 14px;
        }
        .scenarios-cards-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
          gap: 12px;
          margin-bottom: 16px;
        }
        .adv-two-col {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }

        @media (max-width: 1180px) {
          .studio-grid:not(.studio-grid--full) {
            grid-template-columns: 275px minmax(0, 1fr);
            gap: 20px;
          }
          .studio-grid:not(.studio-grid--full) > .studio-assistant {
            grid-column: 1 / -1;
            position: static;
            max-height: none;
            overflow-y: visible;
          }
        }

        @media (max-width: 760px) {
          .studio-grid,
          .studio-grid.studio-grid--full {
            grid-template-columns: minmax(0, 1fr);
            padding: 12px;
            gap: 16px;
          }
          .studio-grid:not(.studio-grid--full) > .studio-col:first-child,
          .studio-grid:not(.studio-grid--full) > .studio-assistant {
            position: static;
            max-height: none;
            overflow-y: visible;
          }
          .four-axes-grid {
            grid-template-columns: minmax(0, 1fr);
          }
          .studio-assistant {
            grid-column: auto;
          }
        }
      `}</style>

      {/* Barre supérieure */}
      <header
        style={{
          background: "#fff",
          borderBottom: "1px solid #e2e8f0",
          padding: "10px 22px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              background: "#059669",
              color: "#fff",
              padding: "4px 8px",
              borderRadius: 8,
              fontSize: 16,
            }}
          >
            🌱
          </div>
          <strong style={{ fontSize: 16 }}>
            <span style={{ color: "#047857" }}>H2-Maroc</span> Decision Studio
          </strong>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, flexWrap: "wrap" }}>
          <div
            role="group"
            aria-label="Language switcher"
            style={{
              display: "inline-flex",
              alignItems: "center",
              background: "#f1f5f9",
              padding: 3,
              borderRadius: 999,
              border: "1px solid #e2e8f0",
            }}
          >
            <button
              type="button"
              onClick={() => setLang("fr")}
              aria-pressed={lang === "fr"}
              style={{
                border: "none",
                borderRadius: 999,
                padding: "3px 9px",
                fontSize: 11.5,
                fontWeight: lang === "fr" ? 700 : 500,
                background: lang === "fr" ? "#ffffff" : "transparent",
                color: lang === "fr" ? "#047857" : "#64748b",
                boxShadow: lang === "fr" ? "0 1px 2px rgba(15,23,42,0.08)" : "none",
                cursor: "pointer",
              }}
            >
              FR
            </button>
            <button
              type="button"
              onClick={() => setLang("en")}
              aria-pressed={lang === "en"}
              style={{
                border: "none",
                borderRadius: 999,
                padding: "3px 9px",
                fontSize: 11.5,
                fontWeight: lang === "en" ? 700 : 500,
                background: lang === "en" ? "#ffffff" : "transparent",
                color: lang === "en" ? "#047857" : "#64748b",
                boxShadow: lang === "en" ? "0 1px 2px rgba(15,23,42,0.08)" : "none",
                cursor: "pointer",
              }}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowDemoModal(true)}
            style={{
              background: "#f8fafc",
              color: "#0f172a",
              border: "1px solid #cbd5e1",
              padding: "4px 10px",
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            🎬 {lang === "en" ? "Demo Guide" : "Démo guidée"}
          </button>

          <button
            type="button"
            onClick={() => setWorkspaceModalTab("team")}
            style={{
              background: "#ecfdf5",
              color: "#047857",
              border: "1px solid #a7f3d0",
              padding: "4px 10px",
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            💬 {lang === "en" ? "Team Space" : "Espace Équipe"}
          </button>

          <button
            type="button"
            onClick={() => setWorkspaceModalTab("profile")}
            title={session.profile.email}
            style={{
              background: "#0f172a",
              color: "#fff",
              border: "none",
              padding: "5px 11px",
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            👤 {session.profile.full_name}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            title={session.profile.email}
            style={{
              background: "#f8fafc",
              color: "#334155",
              border: "1px solid #cbd5e1",
              padding: "4px 10px",
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {lang === "en" ? "Sign out" : "Déconnexion"}
          </button>
        </div>
      </header>

      {/* Grille responsive à 3 colonnes séparées */}
      <div className={`studio-grid ${isFullWidthMain ? "studio-grid--full" : ""}`}>
        {/* Colonne 1 : Projet & Paramètres */}
        {!isFullWidthMain && (
          <aside className="studio-col" style={{ padding: 16 }}>
            <h3 style={{ margin: "0 0 14px", fontSize: 15 }}>🎯 {t.yourProject}</h3>

            <div style={{ fontSize: 12, fontWeight: 600, color: "#475569", marginBottom: 8 }}>
              🗺️ {t.targetRegion}
            </div>
            <MoroccoMap
              selectedRegion={regionName}
              geoJsonData={typedGeoJson}
              lang={lang}
              onSelectRegion={(name, pole) => {
                setRegionName(name);
                setApiRegion(pole);
                setSelectedCity("");
                fetchRecommendations(name, pole, targetProduct, production, lang, "");
              }}
            />

            <div style={{ fontSize: 12, fontWeight: 600, color: "#475569", margin: "12px 0 6px" }}>
              🏙️{" "}
              {lang === "en"
                ? "City / Industrial hub (optional)"
                : "Ville / Pôle industriel (optionnel)"}
            </div>
            <select
              value={selectedCity}
              onChange={(e) => {
                const nextCity = e.target.value;
                setSelectedCity(nextCity);
                const foundRegion =
                  Object.entries(citiesByRegion).find(([, cities]) =>
                    cities.includes(nextCity)
                  )?.[0] ?? regionName;
                setRegionName(foundRegion);
                setApiRegion(foundRegion);
                const label = nextCity ? `${nextCity} (${foundRegion})` : foundRegion;
                fetchRecommendations(label, foundRegion, targetProduct, production, lang, nextCity);
              }}
              style={{
                width: "100%",
                padding: "8px 10px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                fontSize: 13,
              }}
            >
              <option value="">
                {lang === "en" ? `All region (${regionName})` : `Toute la région (${regionName})`}
              </option>
              {Object.entries(citiesByRegion).map(([reg, cities]) => (
                <optgroup key={reg} label={reg}>
                  {cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            <div style={{ fontSize: 12, fontWeight: 600, color: "#475569", margin: "14px 0 6px" }}>
              🧪 {t.targetProduct}
            </div>
            <select
              value={targetProduct}
              onChange={(e) => {
                const nextProd = e.target.value;
                setTargetProduct(nextProd);
                fetchRecommendations(
                  currentDisplayLocation,
                  apiRegion,
                  nextProd,
                  production,
                  lang,
                  selectedCity
                );
              }}
              style={{
                width: "100%",
                padding: "8px 10px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                fontSize: 13,
              }}
            >
              {availableProducts.map((prod) => (
                <option key={prod} value={prod}>
                  {formatProductLabel(prod)}
                </option>
              ))}
            </select>

            <div style={{ fontSize: 12, fontWeight: 600, color: "#475569", margin: "14px 0 6px" }}>
              📊 {t.annualProduction}
            </div>
            <div
              style={{
                display: "flex",
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                overflow: "hidden",
              }}
            >
              <input
                type="number"
                min={1}
                value={production}
                onChange={(e) => setProduction(Math.max(1, Number(e.target.value)))}
                style={{
                  width: "100%",
                  minWidth: 0,
                  border: "none",
                  padding: "8px 10px",
                  fontSize: 13,
                  color: "#0f172a",
                }}
              />
              <span
                style={{
                  background: "#f8fafc",
                  padding: "8px 10px",
                  fontSize: 11,
                  color: "#64748b",
                  whiteSpace: "nowrap",
                }}
              >
                {t.tonnesPerYear}
              </span>
            </div>

            {/* Paramètres : Coût, CO2, Eau & Seuils */}
            <div
              style={{
                marginTop: 14,
                padding: 10,
                borderRadius: 10,
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: showAdvanced ? 10 : 0,
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    fontSize: 12,
                    fontWeight: 700,
                    color: "#0f172a",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 5,
                  }}
                >
                  <span>{showAdvanced ? "▾" : "▸"}</span>
                  <span>
                    {lang === "en" ? "Cost, CO2 & Water inputs" : "Paramètres Coût, CO2 & Eau"}
                  </span>
                  {activeOverridesCount > 0 && (
                    <span
                      style={{
                        background: "#059669",
                        color: "#fff",
                        fontSize: 10,
                        borderRadius: 999,
                        padding: "1px 6px",
                      }}
                    >
                      {activeOverridesCount}
                    </span>
                  )}
                </button>

                {activeOverridesCount > 0 && (
                  <button
                    type="button"
                    onClick={resetAdvancedInputs}
                    style={{
                      background: "none",
                      border: "none",
                      fontSize: 10.5,
                      color: "#047857",
                      fontWeight: 600,
                      cursor: "pointer",
                      textDecoration: "underline",
                    }}
                  >
                    {lang === "en" ? "Reset" : "Réinitialiser"}
                  </button>
                )}
              </div>

              {showAdvanced && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div className="adv-two-col">
                    <div>
                      <label style={fieldLabelStyle}>
                        {lang === "en" ? "CO2 price (€/t)" : "Prix CO2 (€/t)"}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="0"
                        value={carbonPrice}
                        onChange={(e) => setCarbonPrice(e.target.value)}
                        style={compactInputStyle}
                      />
                    </div>
                    <div>
                      <label style={fieldLabelStyle}>
                        {lang === "en" ? "Water (€/m³)" : "Eau (€/m³)"}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="1.5"
                        value={waterCost}
                        onChange={(e) => setWaterCost(e.target.value)}
                        style={compactInputStyle}
                      />
                    </div>
                  </div>

                  <div>
                    <label style={fieldLabelStyle}>
                      {lang === "en" ? "Grid factor (kg CO2/kWh)" : "Facteur mix (kg CO2/kWh)"}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0.05"
                      value={gridEmissionFactor}
                      onChange={(e) => setGridEmissionFactor(e.target.value)}
                      style={compactInputStyle}
                    />
                  </div>

                  <div
                    style={{
                      borderTop: "1px dashed #cbd5e1",
                      paddingTop: 8,
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#334155",
                    }}
                  >
                    {lang === "en" ? "Target thresholds (optional)" : "Seuils cibles (optionnel)"}
                  </div>

                  <div className="adv-two-col">
                    <div>
                      <label style={fieldLabelStyle}>
                        {lang === "en" ? "Max cost" : "Coût max"}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="—"
                        value={maxCost}
                        onChange={(e) => setMaxCost(e.target.value)}
                        style={compactInputStyle}
                      />
                    </div>
                    <div>
                      <label style={fieldLabelStyle}>
                        {lang === "en" ? "Max CO2 (kg/u)" : "CO2 max (kg/u)"}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="—"
                        value={maxCo2}
                        onChange={(e) => setMaxCo2(e.target.value)}
                        style={compactInputStyle}
                      />
                    </div>
                  </div>

                  <div>
                    <label style={fieldLabelStyle}>
                      {lang === "en" ? "Max water (L/unit)" : "Eau max (L/unité)"}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="—"
                      value={maxWater}
                      onChange={(e) => setMaxWater(e.target.value)}
                      style={compactInputStyle}
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                fetchRecommendations(
                  currentDisplayLocation,
                  apiRegion,
                  targetProduct,
                  production,
                  lang,
                  selectedCity
                )
              }
              disabled={loading}
              style={{
                marginTop: 16,
                width: "100%",
                background: loading ? "#6ee7b7" : "#059669",
                color: "#fff",
                border: "none",
                borderRadius: 10,
                padding: "10px 14px",
                fontWeight: 600,
                cursor: loading ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
            >
              <span>🔍</span>
              {loading ? t.calculating : t.findArchitectures}
            </button>
          </aside>
        )}

        {/* Colonne centrale */}
        <main className="studio-col">
          <div style={{ padding: isFullWidthMain ? 20 : 16 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 8,
                marginBottom: 12,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 15, lineHeight: 1.35 }}>
                {activeTab === "architectures"
                  ? "⚡"
                  : activeTab === "cartography"
                    ? "🗺️"
                    : "⚖️"}{" "}
                {activeTab === "architectures"
                  ? t.recommendedTitle
                  : activeTab === "cartography"
                    ? lang === "en"
                      ? "Ecosystem Flow Mapping (Full View)"
                      : "Cartographie des flux (Vue grand format)"
                    : lang === "en"
                      ? "Multi-Scenario Comparator (2–3 Scenarios)"
                      : "Comparateur multi-scénarios (2 à 3 scénarios)"}
                {" — "}
                <span style={{ color: "#047857" }}>{currentDisplayLocation}</span>
              </h3>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {selectedArch && activeTab !== "comparator" && (
                  <span
                    style={{
                      fontSize: 11.5,
                      color: "#334155",
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      padding: "3px 9px",
                      borderRadius: 999,
                    }}
                  >
                    {t.focusLabel} :{" "}
                    <strong style={{ color: selectedArch.color }}>
                      #{selectedArch.rank} {selectedArch.badge}
                    </strong>
                  </span>
                )}

                <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <ExcelImportButton
                    apiBaseUrl={API_BASE}
                    defaultSection="custom_tables"
                    onImported={handleAfterExcelImport}
                  />

                  {studioData && (
                    <>
                      <button
                        type="button"
                        onClick={handleExportExcel}
                        title={
                          lang === "en"
                            ? "Export detailed styled workbook (.xlsx)"
                            : "Exporter le classeur Excel détaillé (.xlsx)"
                        }
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: "#047857",
                          background: "#ecfdf5",
                          border: "1px solid #a7f3d0",
                          padding: "3px 9px",
                          borderRadius: 8,
                          cursor: "pointer",
                        }}
                      >
                        📊 {lang === "en" ? "Export Excel (.xlsx)" : "Exporter Excel (.xlsx)"}
                      </button>
                      <button
                        type="button"
                        onClick={handleExportJson}
                        title={
                          lang === "en"
                            ? "Export full analysis as JSON"
                            : "Exporter l'analyse complète en JSON"
                        }
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: "#334155",
                          background: "#f8fafc",
                          border: "1px solid #cbd5e1",
                          padding: "3px 9px",
                          borderRadius: 8,
                          cursor: "pointer",
                        }}
                      >
                        📥 JSON
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Barre d'onglets */}
            <div
              role="tablist"
              aria-label={lang === "en" ? "Studio views" : "Vues du studio"}
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 10,
                padding: 5,
                borderRadius: 10,
                background: "#f1f5f9",
                border: "1px solid #e2e8f0",
                marginBottom: 14,
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "architectures"}
                onClick={() => setActiveTab("architectures")}
                style={{
                  flex: "1 1 170px",
                  minWidth: 0,
                  border: "none",
                  borderRadius: 8,
                  padding: "7px 12px",
                  fontSize: 12.5,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  fontWeight: activeTab === "architectures" ? 700 : 500,
                  background: activeTab === "architectures" ? "#ffffff" : "transparent",
                  color: activeTab === "architectures" ? "#047857" : "#475569",
                  boxShadow:
                    activeTab === "architectures" ? "0 1px 3px rgba(15, 23, 42, 0.08)" : "none",
                  cursor: "pointer",
                }}
              >
                ⚡ {lang === "en" ? "Architectures & Charts" : "Architectures & Graphiques"}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "cartography"}
                onClick={() => setActiveTab("cartography")}
                style={{
                  flex: "1 1 140px",
                  minWidth: 0,
                  border: "none",
                  borderRadius: 8,
                  padding: "7px 12px",
                  fontSize: 12.5,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  fontWeight: activeTab === "cartography" ? 700 : 500,
                  background: activeTab === "cartography" ? "#ffffff" : "transparent",
                  color: activeTab === "cartography" ? "#047857" : "#475569",
                  boxShadow:
                    activeTab === "cartography" ? "0 1px 3px rgba(15, 23, 42, 0.08)" : "none",
                  cursor: "pointer",
                }}
              >
                🗺️ {lang === "en" ? "Cartography" : "Cartographie"}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "comparator"}
                onClick={() => {
                  setActiveTab("comparator");
                  runScenariosComparison(activeScenarios);
                }}
                style={{
                  flex: "1 1 140px",
                  minWidth: 0,
                  border: "none",
                  borderRadius: 8,
                  padding: "7px 12px",
                  fontSize: 12.5,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  fontWeight: activeTab === "comparator" ? 700 : 500,
                  background: activeTab === "comparator" ? "#ffffff" : "transparent",
                  color: activeTab === "comparator" ? "#047857" : "#475569",
                  boxShadow:
                    activeTab === "comparator" ? "0 1px 3px rgba(15, 23, 42, 0.08)" : "none",
                  cursor: "pointer",
                }}
              >
                ⚖️ {lang === "en" ? "Scenarios" : "Scénarios"}
              </button>
            </div>

            {apiError && (
              <div
                style={{
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#991b1b",
                  borderRadius: 10,
                  padding: "10px 12px",
                  fontSize: 12.5,
                  marginBottom: 12,
                }}
              >
                {apiError}
              </div>
            )}

            {!studioData && !apiError && (
              <p style={{ fontSize: 13, color: "#64748b" }}>{t.loadingArchitectures}</p>
            )}

            {studioData && activeTab === "architectures" && (
              <>
                {selectedArch && selectedReliability && (
                  <div
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      borderRadius: 12,
                      padding: 12,
                      marginBottom: 14,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 6,
                        marginBottom: 10,
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 700, color: "#0f172a" }}>
                        {lang === "en"
                          ? "4-Criteria Comparison for Selected Architecture:"
                          : "Comparaison sur les 4 critères pour l'architecture sélectionnée :"}
                      </span>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: selectedArch.color }}>
                        #{selectedArch.rank} {selectedArch.badge}
                      </span>
                    </div>

                    <div className="four-axes-grid" style={{ marginBottom: 0 }}>
                      <div
                        style={{
                          background: "#fff",
                          border: "1px solid #e2e8f0",
                          borderRadius: 10,
                          padding: "10px 12px",
                        }}
                      >
                        <div style={{ fontSize: 10.5, fontWeight: 700, color: "#64748b" }}>
                          💰 {lang === "en" ? "1. COST" : "1. COÛT"}
                        </div>
                        <div
                          style={{
                            fontSize: 14.5,
                            fontWeight: 800,
                            color: "#0f172a",
                            marginTop: 2,
                          }}
                        >
                          {selectedArch.cost} {selectedArch.unit}
                        </div>
                        <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                          {lang === "en" ? "Cost score" : "Score coût"} :{" "}
                          {selectedArch.radar.cost_score}/100
                        </div>
                      </div>

                      <div
                        style={{
                          background: "#fff",
                          border: "1px solid #e2e8f0",
                          borderRadius: 10,
                          padding: "10px 12px",
                        }}
                      >
                        <div style={{ fontSize: 10.5, fontWeight: 700, color: "#64748b" }}>
                          🌿 {lang === "en" ? "2. RESOURCES" : "2. RESSOURCES"}
                        </div>
                        <div
                          style={{
                            fontSize: 14,
                            fontWeight: 800,
                            color: "#0f172a",
                            marginTop: 2,
                          }}
                        >
                          {selectedArch.co2} kg CO₂ · {selectedArch.water} L
                        </div>
                        <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                          {selectedTotalEnergyGwh != null
                            ? `${lang === "en" ? "Energy" : "Énergie"} : ${selectedTotalEnergyGwh} GWh/an`
                            : `${lang === "en" ? "Efficiency" : "Efficacité"} : ${selectedArch.radar.efficiency_score}/100`}
                        </div>
                      </div>

                      <div
                        style={{
                          background: "#fff",
                          border: "1px solid #e2e8f0",
                          borderRadius: 10,
                          padding: "10px 12px",
                        }}
                      >
                        <div style={{ fontSize: 10.5, fontWeight: 700, color: "#64748b" }}>
                          🛡️{" "}
                          {lang === "en"
                            ? "3. RELIABILITY & AVAILABILITY"
                            : "3. FIABILITÉ & DISPONIBILITÉ"}
                        </div>
                        <div
                          style={{
                            fontSize: 14.5,
                            fontWeight: 800,
                            color: "#047857",
                            marginTop: 2,
                          }}
                        >
                          {selectedReliability.availabilityPct} %{" "}
                          {lang === "en" ? "avail." : "dispo."}
                        </div>
                        <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                          {lang === "en" ? "Robustness" : "Robustesse"} :{" "}
                          {selectedReliability.robustnessScore}/100 · {selectedArch.trl}
                        </div>
                      </div>

                      <div
                        style={{
                          background: "#fff",
                          border: "1px solid #e2e8f0",
                          borderRadius: 10,
                          padding: "10px 12px",
                        }}
                      >
                        <div style={{ fontSize: 10.5, fontWeight: 700, color: "#64748b" }}>
                          🏭 {lang === "en" ? "4. PRODUCTION" : "4. PRODUCTION"}
                        </div>
                        <div
                          style={{
                            fontSize: 14.5,
                            fontWeight: 800,
                            color: "#0f172a",
                            marginTop: 2,
                          }}
                        >
                          {(selectedEffectiveProductionTonnes ?? production).toLocaleString()} t/an
                        </div>
                        <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                          {lang === "en" ? "Target" : "Cible"} : {formatProductLabel(targetProduct)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="arch-cards-grid">
                  {studioData.architectures.map((arch) => {
                    const isSelected = selectedArch?.id === arch.id;
                    const outOfBounds =
                      arch.constraints_status && !arch.constraints_status.within_limits;
                    const { availabilityPct, robustnessScore } = getReliabilityMetrics(
                      arch,
                      currentReliabilityContext
                    );
                    return (
                      <div
                        key={arch.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedArchId(arch.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") setSelectedArchId(arch.id);
                        }}
                        style={{
                          minWidth: 0,
                          border: `${isSelected ? 2 : 1.5}px solid ${arch.color}`,
                          borderRadius: 12,
                          padding: 14,
                          background: isSelected ? "#f8fafc" : "#ffffff",
                          boxShadow: isSelected
                            ? "0 6px 16px rgba(15, 23, 42, 0.08)"
                            : "0 1px 2px rgba(15, 23, 42, 0.03)",
                          cursor: "pointer",
                          transition: "all 0.15s ease",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                        }}
                      >
                        <div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              marginBottom: 10,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                              <span
                                style={{
                                  background: arch.color,
                                  color: "#fff",
                                  width: 24,
                                  height: 24,
                                  borderRadius: "50%",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  fontSize: 12,
                                  fontWeight: 700,
                                  flexShrink: 0,
                                }}
                              >
                                {arch.rank}
                              </span>
                              <span
                                style={{
                                  fontWeight: 700,
                                  fontSize: 13.5,
                                  color: arch.color,
                                  lineHeight: 1.25,
                                }}
                              >
                                {arch.badge}
                              </span>
                            </div>
                            {isSelected && (
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 600,
                                  color: arch.color,
                                  background: "#fff",
                                  border: `1px solid ${arch.color}`,
                                  borderRadius: 999,
                                  padding: "1px 6px",
                                  flexShrink: 0,
                                }}
                              >
                                {t.activeBadge}
                              </span>
                            )}
                          </div>

                          {outOfBounds && (
                            <div
                              style={{
                                fontSize: 10.5,
                                color: "#9a3412",
                                background: "#fff7ed",
                                border: "1px solid #fed7aa",
                                borderRadius: 7,
                                padding: "4px 7px",
                                marginBottom: 10,
                              }}
                            >
                              ⚠️ {lang === "en" ? "Threshold exceeded" : "Seuil dépassé"} :{" "}
                              {arch.constraints_status?.violations.join(", ")}
                            </div>
                          )}

                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-around",
                              alignItems: "center",
                              background: "#f1f5f9",
                              padding: "7px 8px",
                              borderRadius: 8,
                              marginBottom: 12,
                              fontSize: 13,
                              color: "#475569",
                            }}
                          >
                            <span title={t.chainSolarWind}>☀️🌬️</span>
                            <span style={{ fontSize: 11, color: "#94a3b8" }}>→</span>
                            <span title={t.chainDesalination}>💧</span>
                            <span style={{ fontSize: 11, color: "#94a3b8" }}>→</span>
                            <span title={t.chainElectrolyzer}>🏭</span>
                          </div>

                          <div style={{ display: "flex", flexDirection: "column", gap: 9, fontSize: 13 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                              <span style={{ fontSize: 15 }}>💰</span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, color: "#0f172a" }}>
                                  {arch.cost}{" "}
                                  <span style={{ fontWeight: 600, fontSize: 12 }}>{arch.unit}</span>
                                </div>
                                <div style={{ fontSize: 11, color: "#64748b" }}>
                                  {t.productionCost}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                              <span style={{ fontSize: 15 }}>🌱</span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, color: "#0f172a" }}>
                                  {arch.co2} kg CO2/unit
                                </div>
                                <div style={{ fontSize: 11, color: "#64748b" }}>
                                  {t.co2Emissions}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                              <span style={{ fontSize: 15 }}>💧</span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, color: "#0f172a" }}>
                                  {arch.water} L/unit
                                </div>
                                <div style={{ fontSize: 11, color: "#64748b" }}>{t.waterUse}</div>
                              </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                              <span style={{ fontSize: 15 }}>🛡️</span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, color: "#047857" }}>
                                  {availabilityPct} %{" "}
                                  {lang === "en" ? "availability" : "disponibilité"}
                                </div>
                                <div style={{ fontSize: 11, color: "#64748b" }}>
                                  {lang === "en" ? "Robustness" : "Robustesse"} : {robustnessScore}
                                  /100
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div>
                          <div
                            style={{
                              marginTop: 12,
                              paddingTop: 8,
                              borderTop: "1px dashed #e2e8f0",
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              fontSize: 11.5,
                              color: "#334155",
                            }}
                          >
                            <span style={{ color: "#64748b" }}>⚙️ {t.maturity}</span>
                            <strong>{arch.trl}</strong>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedArchId(arch.id);
                              setDetailArchId(arch.id);
                            }}
                            style={{
                              marginTop: 10,
                              width: "100%",
                              background: "#f8fafc",
                              border: `1px solid ${arch.color}`,
                              color: arch.color,
                              borderRadius: 8,
                              padding: "6px 10px",
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            {lang === "en" ? "🔍 View details & charts" : "🔍 Détails & graphes"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <ChartsPanel
                  architectures={studioData.architectures}
                  paretoOthers={studioData.pareto_others}
                  sensitivityCurve={studioData.sensitivity_curve}
                  selectedArchId={selectedArch?.id ?? null}
                  onSelectArch={(id) => setSelectedArchId(id)}
                  lang={lang}
                />
              </>
            )}

            {studioData && activeTab === "cartography" && (
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 10,
                    marginBottom: 12,
                    padding: "8px 12px",
                    background: "#f8fafc",
                    borderRadius: 10,
                    border: "1px solid #e2e8f0",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "#334155" }}>
                      🧪 {t.targetProduct} :
                    </span>
                    {availableProducts.map((prod) => {
                      const isCurrent = targetProduct === prod;
                      return (
                        <button
                          key={prod}
                          type="button"
                          onClick={() => {
                            setTargetProduct(prod);
                            fetchRecommendations(
                              currentDisplayLocation,
                              apiRegion,
                              prod,
                              production,
                              lang,
                              selectedCity
                            );
                          }}
                          style={{
                            fontSize: 11.5,
                            fontWeight: isCurrent ? 700 : 500,
                            padding: "4px 10px",
                            borderRadius: 999,
                            cursor: "pointer",
                            background: isCurrent ? "#059669" : "#ffffff",
                            color: isCurrent ? "#ffffff" : "#334155",
                            border: isCurrent ? "1px solid #059669" : "1px solid #cbd5e1",
                          }}
                        >
                          {formatProductLabel(prod)}
                        </button>
                      );
                    })}
                  </div>

                  <span style={{ fontSize: 11.5, color: "#64748b" }}>
                    📊 {production.toLocaleString()} {t.tonnesPerYear}
                  </span>
                </div>

                <EcosystemFlowDiagram
                  architectures={studioData.architectures}
                  selectedArchId={selectedArchId}
                  onSelectArch={setSelectedArchId}
                  lang={lang}
                />
              </div>
            )}

            {activeTab === "comparator" && (
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 10,
                    padding: "10px 12px",
                    background: "#f8fafc",
                    borderRadius: 10,
                    border: "1px solid #e2e8f0",
                    marginBottom: 14,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => setIncludeThirdScenario((v) => !v)}
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        padding: "5px 10px",
                        borderRadius: 8,
                        border: "1px solid #cbd5e1",
                        background: "#fff",
                        color: "#0f172a",
                        cursor: "pointer",
                      }}
                    >
                      {includeThirdScenario
                        ? lang === "en"
                          ? "− 2 scenarios"
                          : "− Passer à 2 scénarios"
                        : lang === "en"
                          ? "+ 3rd scenario"
                          : "+ Ajouter un 3e scénario"}
                    </button>

                    <button
                      type="button"
                      onClick={() => captureCurrentIntoScenario(activeScenarios[0].id)}
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        padding: "5px 10px",
                        borderRadius: 8,
                        border: "1px solid #a7f3d0",
                        background: "#ecfdf5",
                        color: "#047857",
                        cursor: "pointer",
                      }}
                    >
                      📌 {lang === "en" ? "Load current into #1" : "Charger projet courant dans #1"}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => runScenariosComparison(activeScenarios)}
                    disabled={comparingLoading}
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      padding: "6px 12px",
                      borderRadius: 8,
                      border: "none",
                      background: comparingLoading ? "#6ee7b7" : "#059669",
                      color: "#fff",
                      cursor: comparingLoading ? "not-allowed" : "pointer",
                    }}
                  >
                    {comparingLoading
                      ? lang === "en"
                        ? "Evaluating..."
                        : "Évaluation..."
                      : lang === "en"
                        ? "⚖️ Compare scenarios"
                        : "⚖️ Comparer les scénarios"}
                  </button>
                </div>

                <div className="scenarios-cards-grid">
                  {activeScenarios.map((sc, idx) => (
                    <div
                      key={sc.id}
                      style={{
                        background: "#f8fafc",
                        border: "1px solid #cbd5e1",
                        borderRadius: 12,
                        padding: 12,
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <strong style={{ fontSize: 12.5, color: "#047857" }}>
                          {lang === "en" ? `Scenario #${idx + 1}` : `Scénario #${idx + 1}`}
                        </strong>
                        <select
                          aria-label={`Contexte scénario ${idx + 1}`}
                          value={sc.contextTag}
                          onChange={(e) =>
                            updateScenarioField(
                              sc.id,
                              "contextTag",
                              e.target.value as "Maroc" | "International"
                            )
                          }
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            padding: "3px 8px",
                            borderRadius: 6,
                            border: "1px solid #94a3b8",
                            background: "#ffffff",
                            color: "#0f172a",
                          }}
                        >
                          <option value="Maroc">🇲🇦 Maroc</option>
                          <option value="International">🌍 International</option>
                        </select>
                      </div>

                      <input
                        type="text"
                        value={sc.name}
                        onChange={(e) => updateScenarioField(sc.id, "name", e.target.value)}
                        style={compactInputStyle}
                      />

                      <div className="adv-two-col">
                        <div>
                          <label style={fieldLabelStyle}>{t.targetRegion}</label>
                          <select
                            value={sc.region}
                            onChange={(e) => {
                              const nextReg = e.target.value;
                              const firstCity = citiesByRegion[nextReg]?.[0] ?? "";
                              updateScenarioField(sc.id, "region", nextReg);
                              updateScenarioField(sc.id, "city", firstCity);
                            }}
                            style={compactInputStyle}
                          >
                            {Object.keys(citiesByRegion).map((reg) => (
                              <option key={reg} value={reg}>
                                {reg}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label style={fieldLabelStyle}>{t.targetProduct}</label>
                          <select
                            value={sc.targetProduct}
                            onChange={(e) =>
                              updateScenarioField(sc.id, "targetProduct", e.target.value)
                            }
                            style={compactInputStyle}
                          >
                            {availableProducts.map((p) => (
                              <option key={p} value={p}>
                                {formatProductLabel(p)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="adv-two-col">
                        <div>
                          <label style={fieldLabelStyle}>
                            {lang === "en" ? "Production (t/yr)" : "Production (t/an)"}
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={sc.annualProductionTonnes}
                            onChange={(e) =>
                              updateScenarioField(
                                sc.id,
                                "annualProductionTonnes",
                                Math.max(1, Number(e.target.value))
                              )
                            }
                            style={compactInputStyle}
                          />
                        </div>

                        <div>
                          <label style={fieldLabelStyle}>
                            {lang === "en" ? "CO2 price (€/t)" : "Prix CO2 (€/t)"}
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={sc.carbonPriceEurPerTonne}
                            onChange={(e) =>
                              updateScenarioField(
                                sc.id,
                                "carbonPriceEurPerTonne",
                                Math.max(0, Number(e.target.value))
                              )
                            }
                            style={compactInputStyle}
                          />
                        </div>
                      </div>

                      <div>
                        <label style={fieldLabelStyle}>
                          {lang === "en" ? "Grid factor (kg CO2/kWh)" : "Facteur mix (kg CO2/kWh)"}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={sc.gridEmissionFactor}
                          onChange={(e) =>
                            updateScenarioField(
                              sc.id,
                              "gridEmissionFactor",
                              Math.max(0, Number(e.target.value))
                            )
                          }
                          style={compactInputStyle}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div
                  style={{
                    overflowX: "auto",
                    border: "1px solid #e2e8f0",
                    borderRadius: 12,
                  }}
                >
                  <table
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      fontSize: 12.5,
                      background: "#fff",
                    }}
                  >
                    <thead>
                      <tr
                        style={{
                          background: "#f8fafc",
                          borderBottom: "1px solid #e2e8f0",
                          textAlign: "left",
                        }}
                      >
                        <th style={{ padding: "10px 12px", color: "#334155" }}>
                          {lang === "en" ? "Criterion" : "Critère"}
                        </th>
                        {activeScenarios.map((sc) => (
                          <th key={sc.id} style={{ padding: "10px 12px", color: "#0f172a" }}>
                            <div>{sc.name}</div>
                            <div style={{ fontSize: 10.5, fontWeight: 500, color: "#64748b" }}>
                              {sc.contextTag} · {sc.city || sc.region} ·{" "}
                              {formatProductLabel(sc.targetProduct)}
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: "9px 12px", fontWeight: 600 }}>
                          💰 {lang === "en" ? "Cost" : "Coût"}
                        </td>
                        {activeScenarios.map((sc) => {
                          const ev = evaluatedScenarios[sc.id];
                          return (
                            <td key={sc.id} style={{ padding: "9px 12px", fontWeight: 700 }}>
                              {ev ? `${ev.cost} ${ev.unit}` : "—"}
                            </td>
                          );
                        })}
                      </tr>
                      <tr style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: "9px 12px", fontWeight: 600 }}>🌱 CO₂</td>
                        {activeScenarios.map((sc) => {
                          const ev = evaluatedScenarios[sc.id];
                          return (
                            <td key={sc.id} style={{ padding: "9px 12px" }}>
                              {ev ? `${ev.co2} kg CO₂/u` : "—"}
                            </td>
                          );
                        })}
                      </tr>
                      <tr style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: "9px 12px", fontWeight: 600 }}>
                          💧 {lang === "en" ? "Water" : "Eau"}
                        </td>
                        {activeScenarios.map((sc) => {
                          const ev = evaluatedScenarios[sc.id];
                          return (
                            <td key={sc.id} style={{ padding: "9px 12px" }}>
                              {ev ? `${ev.water} L/u` : "—"}
                            </td>
                          );
                        })}
                      </tr>
                      <tr style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: "9px 12px", fontWeight: 600 }}>
                          🛡️ {lang === "en" ? "Reliability" : "Fiabilité"}
                        </td>
                        {activeScenarios.map((sc) => {
                          const ev = evaluatedScenarios[sc.id];
                          return (
                            <td
                              key={sc.id}
                              style={{ padding: "9px 12px", color: "#047857", fontWeight: 700 }}
                            >
                              {ev ? `${ev.availabilityPct} % (${ev.robustnessScore}/100)` : "—"}
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td style={{ padding: "9px 12px", fontWeight: 600 }}>
                          🏭 {lang === "en" ? "Production" : "Production"}
                        </td>
                        {activeScenarios.map((sc) => {
                          const ev = evaluatedScenarios[sc.id];
                          return (
                            <td key={sc.id} style={{ padding: "9px 12px" }}>
                              {ev
                                ? `${ev.productionTonnes.toLocaleString()} t/an`
                                : `${sc.annualProductionTonnes.toLocaleString()} t/an`}
                            </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Colonne 3 : Assistant IA */}
        {!isFullWidthMain && (
          <aside
            className="studio-col studio-assistant"
            style={{
              padding: 16,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <span>✨</span>
                <h3 style={{ margin: 0, fontSize: 15 }}>{t.aiAssistant}</h3>
              </div>

              {studioData && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                  {t.quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => handleSendChat(prompt)}
                      disabled={chatLoading}
                      style={{
                        fontSize: 10.5,
                        textAlign: "left",
                        background: "#f8fafc",
                        border: "1px solid #cbd5e1",
                        color: "#334155",
                        borderRadius: 8,
                        padding: "5px 8px",
                        cursor: "pointer",
                      }}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  maxHeight: 420,
                  overflowY: "auto",
                }}
              >
                {messages.map((m, idx) => (
                  <div
                    key={idx}
                    style={{
                      background: m.role === "user" ? "#f1f5f9" : "#eff6ff",
                      borderRadius: 10,
                      padding: 10,
                      fontSize: 12.5,
                      lineHeight: 1.45,
                      whiteSpace: "pre-line",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        marginBottom: 4,
                        fontWeight: 600,
                      }}
                    >
                      <span>{m.role === "assistant" ? "🤖" : "👤"}</span>
                      <span>{m.role === "user" ? t.you : t.assistantName}</span>
                    </div>
                    {m.text}
                  </div>
                ))}
                {chatLoading && (
                  <div style={{ fontSize: 12, color: "#64748b", fontStyle: "italic" }}>
                    {t.assistantAnalyzing}
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
              <input
                type="text"
                placeholder={
                  selectedArch
                    ? t.chatPlaceholderSelected(selectedArch.rank, selectedArch.badge)
                    : t.chatPlaceholderDefault
                }
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSendChat()}
                style={{
                  flex: 1,
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: 12.5,
                  color: "#0f172a",
                }}
              />
              <button
                type="button"
                onClick={() => handleSendChat()}
                disabled={chatLoading}
                style={{
                  background: "#059669",
                  color: "#fff",
                  border: "none",
                  borderRadius: 8,
                  padding: "0 12px",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                ➤
              </button>
            </div>
          </aside>
        )}
      </div>

      {showDemoModal && (
        <DemoGuideModal
          lang={lang}
          onClose={() => setShowDemoModal(false)}
          onApplyStep={handleApplyDemoStep}
        />
      )}

      {detailArchId && studioData && (
        <ArchitectureDetailModal
          architecture={
            (studioData.architectures.find((a) => a.id === detailArchId) ??
              studioData.architectures[0]) as DetailedArchitecture
          }
          allArchitectures={studioData.architectures as DetailedArchitecture[]}
          locationName={currentDisplayLocation}
          targetProduct={targetProduct}
          production={production}
          lang={lang}
          onClose={() => setDetailArchId(null)}
          onSelectOther={(id) => {
            setDetailArchId(id);
            setSelectedArchId(id);
          }}
        />
      )}

      {workspaceModalTab && (
        <WorkspaceHubModal
          apiBase={API_BASE}
          token={session.token}
          profile={session.profile}
          initialTab={workspaceModalTab}
          currentScenario={{
            region: regionName,
            city: selectedCity || undefined,
            target_product: targetProduct,
            annual_production_tonnes: production,
          }}
          lang={lang}
          onClose={() => setWorkspaceModalTab(null)}
          onProfileUpdated={(updatedProfile: WorkProfile) => {
            const nextSession = { ...session, profile: updatedProfile };
            setSession(nextSession);
            if (localStorage.getItem("sherpa_h2_session")) {
              localStorage.setItem("sherpa_h2_session", JSON.stringify(nextSession));
            } else {
              sessionStorage.setItem("sherpa_h2_session", JSON.stringify(nextSession));
            }
          }}
          onLoadScenario={(sc) => {
            setRegionName(sc.region);
            setApiRegion(sc.region);
            setSelectedCity(sc.city ?? "");
            setTargetProduct(sc.target_product);
            setProduction(sc.annual_production_tonnes);
            const label = sc.city ? `${sc.city} (${sc.region})` : sc.region;
            fetchRecommendations(
              label,
              sc.region,
              sc.target_product,
              sc.annual_production_tonnes,
              lang,
              sc.city ?? ""
            );
          }}
        />
      )}
    </div>
  );
}

export default App;