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

const API_BASE = "http://127.0.0.1:8000";

const typedGeoJson = moroccoGeoJson as FeatureCollection<Geometry, RegionProperties>;

const CITIES_BY_REGION: Record<string, string[]> = {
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

interface RadarScores {
  cost_score: number;
  co2_score: number;
  water_score: number;
  trl_score: number;
  efficiency_score: number;
}

interface ConstraintsStatus {
  within_limits: boolean;
  violations: string[];
}

interface ArchitectureItem {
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
  assumptions?: Record<string, string | number>;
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
  sources?: string[];
}

interface StudioOverridesPayload {
  carbon_price_eur_per_tonne?: number;
  water_cost_eur_per_m3?: number;
  grid_emission_factor_kg_co2_per_kwh?: number;
  target_cost_per_unit?: number;
  max_co2_kg_per_unit?: number;
  max_water_l_per_unit?: number;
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

  const [regionName, setRegionName] = useState("Dakhla-Oued Eddahab");
  const [apiRegion, setApiRegion] = useState("Dakhla-Oued Eddahab");
  const [selectedCity, setSelectedCity] = useState<string>("");
  const [targetProduct, setTargetProduct] = useState("e-Methanol");
  const [production, setProduction] = useState(100000);

  // Nouveaux paramètres économiques, carbone, eau & seuils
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

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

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
        { role: "assistant", text: chatJson.reply, sources: chatJson.sources },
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

  useEffect(() => {
    if (session) {
      fetchRecommendations();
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
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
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

  const selectedArch =
    studioData?.architectures.find((a) => a.id === selectedArchId) ??
    studioData?.architectures[0] ??
    null;

  const currentDisplayLocation = selectedCity ? `${selectedCity} (${regionName})` : regionName;
  const activeOverridesCount = Object.keys(buildOverridesPayload() ?? {}).length;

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
    background: "#fff",
  };

  return (
    <div style={{ minHeight: "100vh", background: "#f1f5f9", fontFamily: "Inter, system-ui, sans-serif", color: "#0f172a" }}>
      <style>{`
        .studio-grid {
          display: grid;
          grid-template-columns: 300px minmax(0, 1fr) 340px;
          gap: 16px;
          padding: 16px;
          align-items: start;
        }
        .studio-col {
          min-width: 0;
        }
        .arch-cards-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(215px, 1fr));
          gap: 12px;
        }
        .adv-two-col {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }
        @media (max-width: 1220px) {
          .studio-grid {
            grid-template-columns: 290px minmax(0, 1fr);
          }
          .studio-assistant {
            grid-column: 1 / -1;
          }
        }
        @media (max-width: 760px) {
          .studio-grid {
            grid-template-columns: minmax(0, 1fr);
            padding: 12px;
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
          padding: "10px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ background: "#059669", color: "#fff", padding: "4px 8px", borderRadius: 8, fontSize: 16 }}>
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

      {/* Grille responsive */}
      <div className="studio-grid">
        {/* Colonne 1 : Projet & Paramètres */}
        <aside className="studio-col" style={{ background: "#fff", borderRadius: 14, border: "1px solid #e2e8f0", padding: 16 }}>
          <h3 style={{ margin: "0 0 14px", fontSize: 15 }}>🎯 {t.yourProject}</h3>

          <div style={{ fontSize: 12, fontWeight: 600, color: "#475569", marginBottom: 8 }}>🗺️ {t.targetRegion}</div>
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
            🏙️ {lang === "en" ? "City / Industrial hub (optional)" : "Ville / Pôle industriel (optionnel)"}
          </div>
          <select
            value={selectedCity}
            onChange={(e) => {
              const nextCity = e.target.value;
              setSelectedCity(nextCity);
              const foundRegion =
                Object.entries(CITIES_BY_REGION).find(([, cities]) => cities.includes(nextCity))?.[0] ??
                regionName;
              setRegionName(foundRegion);
              setApiRegion(foundRegion);
              const label = nextCity ? `${nextCity} (${foundRegion})` : foundRegion;
              fetchRecommendations(label, foundRegion, targetProduct, production, lang, nextCity);
            }}
            style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
          >
            <option value="">
              {lang === "en" ? `All region (${regionName})` : `Toute la région (${regionName})`}
            </option>
            {Object.entries(CITIES_BY_REGION).map(([reg, cities]) => (
              <optgroup key={reg} label={reg}>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <div style={{ fontSize: 12, fontWeight: 600, color: "#475569", margin: "14px 0 6px" }}>🧪 {t.targetProduct}</div>
          <select
            value={targetProduct}
            onChange={(e) => {
              const nextProd = e.target.value;
              setTargetProduct(nextProd);
              fetchRecommendations(currentDisplayLocation, apiRegion, nextProd, production, lang, selectedCity);
            }}
            style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
          >
            <option value="e-Methanol">{t.products["e-Methanol"]}</option>
            <option value="Green hydrogen">{t.products["Green hydrogen"]}</option>
            <option value="e-Diesel">{t.products["e-Diesel"]}</option>
            <option value="e-Methane">{t.products["e-Methane"]}</option>
          </select>

          <div style={{ fontSize: 12, fontWeight: 600, color: "#475569", margin: "14px 0 6px" }}>📊 {t.annualProduction}</div>
          <div style={{ display: "flex", border: "1px solid #cbd5e1", borderRadius: 8, overflow: "hidden" }}>
            <input
              type="number"
              min={1}
              value={production}
              onChange={(e) => setProduction(Math.max(1, Number(e.target.value)))}
              style={{ width: "100%", minWidth: 0, border: "none", padding: "8px 10px", fontSize: 13 }}
            />
            <span style={{ background: "#f8fafc", padding: "8px 10px", fontSize: 11, color: "#64748b", whiteSpace: "nowrap" }}>
              {t.tonnesPerYear}
            </span>
          </div>

          {/* Nouveaux inputs : Coût, CO2, Eau & Seuils */}
          <div
            style={{
              marginTop: 14,
              padding: 10,
              borderRadius: 10,
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: showAdvanced ? 10 : 0 }}>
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
                      type="number"
                      step="1"
                      min="0"
                      max="500"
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
                      type="number"
                      step="0.1"
                      min="0"
                      max="50"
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
                    type="number"
                    step="0.01"
                    min="0"
                    max="1.5"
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
                      type="number"
                      step="0.1"
                      min="0.01"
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
                      type="number"
                      step="0.05"
                      min="0"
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
                    type="number"
                    step="0.5"
                    min="0"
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
            onClick={() => fetchRecommendations(currentDisplayLocation, apiRegion, targetProduct, production, lang, selectedCity)}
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

        {/* Colonne 2 : Architectures recommandées + Graphiques */}
        <main className="studio-col">
          <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #e2e8f0", padding: 16 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 8,
                marginBottom: 14,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 15, lineHeight: 1.35 }}>
                ⚡ {t.recommendedTitle} — <span style={{ color: "#047857" }}>{currentDisplayLocation}</span>
              </h3>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {selectedArch && (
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
                    {t.focusLabel} : <strong style={{ color: selectedArch.color }}>#{selectedArch.rank} {selectedArch.badge}</strong>
                  </span>
                )}

                {studioData && (
                  <div style={{ display: "inline-flex", gap: 6 }}>
                    <button
                      type="button"
                      onClick={handleExportExcel}
                      title={lang === "en" ? "Export detailed styled workbook (.xlsx)" : "Exporter le classeur Excel détaillé (.xlsx)"}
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
                      title={lang === "en" ? "Export full analysis as JSON" : "Exporter l'analyse complète en JSON"}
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
                  </div>
                )}
              </div>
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

            {studioData && (
              <>
                <div className="arch-cards-grid">
                  {studioData.architectures.map((arch) => {
                    const isSelected = selectedArch?.id === arch.id;
                    const outOfBounds = arch.constraints_status && !arch.constraints_status.within_limits;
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
                          boxShadow: isSelected ? "0 6px 16px rgba(15, 23, 42, 0.08)" : "0 1px 2px rgba(15, 23, 42, 0.03)",
                          cursor: "pointer",
                          transition: "all 0.15s ease",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                        }}
                      >
                        <div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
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
                              <span style={{ fontWeight: 700, fontSize: 13.5, color: arch.color, lineHeight: 1.25 }}>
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
                                  {arch.cost} <span style={{ fontWeight: 600, fontSize: 12 }}>{arch.unit}</span>
                                </div>
                                <div style={{ fontSize: 11, color: "#64748b" }}>{t.productionCost}</div>
                              </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                              <span style={{ fontSize: 15 }}>🌱</span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, color: "#0f172a" }}>{arch.co2} kg CO2/unit</div>
                                <div style={{ fontSize: 11, color: "#64748b" }}>{t.co2Emissions}</div>
                              </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                              <span style={{ fontSize: 15 }}>💧</span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, color: "#0f172a" }}>{arch.water} L/unit</div>
                                <div style={{ fontSize: 11, color: "#64748b" }}>{t.waterUse}</div>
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
          </div>
        </main>

        {/* Colonne 3 : Assistant IA */}
        <aside
          className="studio-col studio-assistant"
          style={{
            background: "#fff",
            borderRadius: 14,
            border: "1px solid #e2e8f0",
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

            <div style={{ display: "flex", flexDirection: "column", gap: 10, maxHeight: 420, overflowY: "auto" }}>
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
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4, fontWeight: 600 }}>
                    <span>{m.role === "assistant" ? "🤖" : "👤"}</span>
                    <span>{m.role === "user" ? t.you : t.assistantName}</span>
                  </div>
                  {m.text}
                  {m.sources && m.sources.length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                      {m.sources.map((s) => (
                        <span
                          key={s}
                          style={{
                            fontSize: 10.5,
                            background: "#fff",
                            border: "1px solid #cbd5e1",
                            padding: "2px 6px",
                            borderRadius: 6,
                          }}
                        >
                          📄 {s}
                        </span>
                      ))}
                    </div>
                  )}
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
              style={{ flex: 1, padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12.5 }}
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
      </div>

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
            fetchRecommendations(label, sc.region, sc.target_product, sc.annual_production_tonnes, lang, sc.city ?? "");
          }}
        />
      )}
    </div>
  );
}

export default App;