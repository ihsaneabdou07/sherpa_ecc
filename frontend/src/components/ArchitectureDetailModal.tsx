import type { Lang } from "../i18n/translations";

export interface DetailedArchitecture {
  id: string;
  rank: number;
  badge: string;
  color: string;
  cost: number;
  unit: string;
  co2: number;
  water: number;
  trl: string;
  radar: {
    cost_score: number;
    co2_score: number;
    water_score: number;
    trl_score: number;
    efficiency_score: number;
  };
  breakdown?: {
    capex_cost: number;
    electricity_cost: number;
    water_cost: number;
    carbon_cost: number;
    flh_h2_hours: number;
    electrolyzer_efficiency_pct: number;
    specific_energy_kwh_per_kg: number;
    capex_eur_per_kw: number;
    flexibility_index: number;
    water_energy_intensity_kwh_m3: number;
  };
  design_params?: {
    ely_res_ratio: number;
    electrolyzer_capacity_mw: number;
    res_capacity_mw: number;
    storage_duration_hours: number;
    ev_smart_charging_share_pct: number;
    desalination_share_pct: number;
  };
  constraints_status?: {
    within_limits: boolean;
    violations: string[];
  };
}

interface Props {
  architecture: DetailedArchitecture;
  allArchitectures: DetailedArchitecture[];
  locationName: string;
  targetProduct: string;
  production: number;
  lang: Lang;
  onClose: () => void;
  onSelectOther: (id: string) => void;
}

const ARCH_EXPLANATIONS: Record<
  number,
  {
    fr: { title: string; rationale: string; strengths: string[]; tradeOffs: string[] };
    en: { title: string; rationale: string; strengths: string[]; tradeOffs: string[] };
  }
> = {
  1: {
    fr: {
      title: "Architecture Équilibrée (Compromis Techno-Économique & Environnemental)",
      rationale:
        "Cette configuration dimensionne l'électrolyseur à 75 % de la puissance crête renouvelable avec un stockage tampon intermédiaire (4 h) et un pilotage intelligent (45 %). Elle maximise le facteur de charge sans surinvestir dans des batteries de grande capacité.",
      strengths: [
        "Meilleur équilibre global entre coût de production, intensité carbone et consommation d'eau.",
        "Taux d'utilisation élevé de l'électrolyseur limitant l'amortissement CAPEX par unité produite.",
        "Bonne résilience face aux variations intermittentes du gisement solaire/éolien local.",
      ],
      tradeOffs: [
        "Nécessite un système de gestion énergétique (EMS) couplant électrolyseur, stockage et dessalement.",
        "Coût légèrement supérieur à l'option #2 en raison du stockage tampon.",
      ],
    },
    en: {
      title: "Balanced Architecture (Techno-Economic & Environmental Compromise)",
      rationale:
        "This setup sizes the electrolyzer at 75% of peak renewable capacity with intermediate buffer storage (4 h) and smart load shifting (45%). It maximizes full-load hours without over-investing in large battery banks.",
      strengths: [
        "Best overall balance across unit production cost, carbon intensity, and water efficiency.",
        "High electrolyzer utilization reduces CAPEX amortization per unit produced.",
        "Strong resilience against local solar/wind intermittency.",
      ],
      tradeOffs: [
        "Requires an Energy Management System (EMS) coordinating electrolyzer, storage, and desalination.",
        "Slightly higher unit cost than #2 due to buffer storage.",
      ],
    },
  },
  2: {
    fr: {
      title: "Architecture Optimisée Coût (CAPEX Léger & Ratio Électrolyseur Élevé)",
      rationale:
        "Conçue pour minimiser le coût unitaire de sortie : l'électrolyseur absorbe 90 % de la puissance EnR directe avec un stockage minimal (2 h). L'investissement initial en batteries est réduit au strict nécessaire.",
      strengths: [
        "Coût de production le plus compétitif du portefeuille pour l'exportation ou l'industrie.",
        "Maturité technologique élevée (TRL) et simplicité d'intégration électrique.",
        "Investissement initial (CAPEX stockage) fortement réduit.",
      ],
      tradeOffs: [
        "Sensibilité plus forte aux baisses d'ensoleillement ou de vent (FLH).",
        "Empreinte carbone et consommation d'eau légèrement plus élevées que les autres options.",
      ],
    },
    en: {
      title: "Cost-Optimized Architecture (Lean CAPEX & High Electrolyzer Ratio)",
      rationale:
        "Engineered to minimize unit production cost: the electrolyzer absorbs 90% of peak RES power with minimal storage (2 h), keeping battery CAPEX to a minimum.",
      strengths: [
        "Lowest unit production cost across all evaluated configurations.",
        "High technological readiness (TRL) and simpler electrical integration.",
        "Significantly lower upfront storage CAPEX.",
      ],
      tradeOffs: [
        "Higher sensitivity to drops in local solar/wind full-load hours (FLH).",
        "Slightly higher carbon and water intensity compared to #1 and #3.",
      ],
    },
  },
  3: {
    fr: {
      title: "Architecture Bas-Carbone (Décarbonation Maximale & Flexibilité Étendue)",
      rationale:
        "Priorise l'empreinte carbone minimale grâce à un surdimensionnement EnR (ratio 0,65), un stockage étendu (6 h) et une forte flexibilité (70 %), éliminant quasi totalement le recours à l'électricité réseau résiduelle.",
      strengths: [
        "Intensité carbone minimale, conforme aux critères stricts RFNBO / taxe carbone européenne (CBAM).",
        "Excellente stabilité de fonctionnement de la synthèse aval (e-Méthanol / e-Diesel).",
        "Indice de flexibilité système maximal.",
      ],
      tradeOffs: [
        "CAPEX global plus élevé dû au parc EnR élargi et au stockage de 6 heures.",
        "Coût unitaire supérieur exigeant une valorisation de la prime verte.",
      ],
    },
    en: {
      title: "Low-Carbon Architecture (Deep Decarbonization & Extended Flexibility)",
      rationale:
        "Prioritizes minimal carbon intensity through RES oversizing (0.65 ratio), extended storage (6 h), and high demand flexibility (70%), virtually eliminating residual grid power.",
      strengths: [
        "Lowest carbon footprint, compliant with strict RFNBO and EU CBAM standards.",
        "High operational stability for downstream synthesis (e-Methanol / e-Diesel).",
        "Highest system flexibility index.",
      ],
      tradeOffs: [
        "Higher total CAPEX driven by larger RES capacity and 6-hour storage.",
        "Higher unit cost requiring green premium monetization.",
      ],
    },
  },
};

export function ArchitectureDetailModal({
  architecture,
  allArchitectures,
  locationName,
  targetProduct,
  production,
  lang,
  onClose,
  onSelectOther,
}: Props) {
  const isEn = lang === "en";
  const info = (ARCH_EXPLANATIONS[architecture.rank] ?? ARCH_EXPLANATIONS[1])[lang];

  const bd = architecture.breakdown ?? {
    capex_cost: Number((architecture.cost * 0.42).toFixed(3)),
    electricity_cost: Number((architecture.cost * 0.53).toFixed(3)),
    water_cost: Number((architecture.cost * 0.05).toFixed(3)),
    carbon_cost: 0,
    flh_h2_hours: 4800,
    electrolyzer_efficiency_pct: 68.5,
    specific_energy_kwh_per_kg: 48.7,
    capex_eur_per_kw: 850,
    flexibility_index: 62.0,
    water_energy_intensity_kwh_m3: 3.9,
  };

  const dp = architecture.design_params ?? {
    ely_res_ratio: 0.75,
    electrolyzer_capacity_mw: Math.round(production / 1000),
    res_capacity_mw: Math.round(production / 750),
    storage_duration_hours: 4,
    ev_smart_charging_share_pct: 45,
    desalination_share_pct: 85,
  };

  const costParts = [
    {
      label: isEn ? "Electrolyzer CAPEX & OPEX" : "CAPEX & OPEX Électrolyseur",
      value: bd.capex_cost,
      color: "#0f172a",
    },
    {
      label: isEn ? "Renewable Electricity" : "Électricité Renouvelable",
      value: bd.electricity_cost,
      color: "#059669",
    },
    {
      label: isEn ? "Water & Desalination" : "Eau & Dessalement",
      value: bd.water_cost,
      color: "#0284c7",
    },
    {
      label: isEn ? "Carbon Cost" : "Coût Carbone",
      value: bd.carbon_cost,
      color: "#7c3aed",
    },
  ].filter((p) => p.value > 0 || p.color !== "#7c3aed");

  const totalCostSum = Math.max(
    costParts.reduce((acc, p) => acc + p.value, 0),
    0.001
  );

  // Coordonnées pour le graphique Radar comparatif (Architecture active vs Moyenne)
  const radarAxes = [
    { key: "cost_score" as const, label: isEn ? "Cost" : "Coût" },
    { key: "co2_score" as const, label: "CO2" },
    { key: "water_score" as const, label: isEn ? "Water" : "Eau" },
    { key: "trl_score" as const, label: "TRL" },
    { key: "efficiency_score" as const, label: isEn ? "Efficiency" : "Rendement" },
  ];

  const cx = 130;
  const cy = 120;
  const maxR = 82;

  function buildRadarPoints(scores: DetailedArchitecture["radar"]) {
    return radarAxes
      .map((axis, i) => {
        const angle = (Math.PI * 2 * i) / radarAxes.length - Math.PI / 2;
        const val = Math.max(0, Math.min(100, scores[axis.key])) / 100;
        const x = cx + Math.cos(angle) * maxR * val;
        const y = cy + Math.sin(angle) * maxR * val;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }

  const avgScores = {
    cost_score:
      allArchitectures.reduce((s, a) => s + a.radar.cost_score, 0) /
      Math.max(allArchitectures.length, 1),
    co2_score:
      allArchitectures.reduce((s, a) => s + a.radar.co2_score, 0) /
      Math.max(allArchitectures.length, 1),
    water_score:
      allArchitectures.reduce((s, a) => s + a.radar.water_score, 0) /
      Math.max(allArchitectures.length, 1),
    trl_score:
      allArchitectures.reduce((s, a) => s + a.radar.trl_score, 0) /
      Math.max(allArchitectures.length, 1),
    efficiency_score:
      allArchitectures.reduce((s, a) => s + a.radar.efficiency_score, 0) /
      Math.max(allArchitectures.length, 1),
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.55)",
        backdropFilter: "blur(3px)",
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#ffffff",
          borderRadius: 16,
          width: "100%",
          maxWidth: 960,
          maxHeight: "90vh",
          overflowY: "auto",
          boxShadow: "0 20px 50px rgba(15, 23, 42, 0.25)",
          border: `2px solid ${architecture.color}`,
        }}
      >
        {/* En-tête du profil */}
        <div
          style={{
            padding: "16px 20px",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            background: "#f8fafc",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span
              style={{
                background: architecture.color,
                color: "#fff",
                width: 34,
                height: 34,
                borderRadius: "50%",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 800,
                fontSize: 15,
              }}
            >
              #{architecture.rank}
            </span>
            <div>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#0f172a" }}>
                {architecture.badge} — <span style={{ color: architecture.color }}>{locationName}</span>
              </div>
              <div style={{ fontSize: 12, color: "#64748b" }}>
                {targetProduct} • {production.toLocaleString(isEn ? "en-US" : "fr-FR")} t/{isEn ? "yr" : "an"} • {architecture.trl}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {/* Sélecteur rapide entre les 3 architectures */}
            <div style={{ display: "inline-flex", gap: 4, background: "#e2e8f0", padding: 3, borderRadius: 999 }}>
              {allArchitectures.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onSelectOther(a.id)}
                  style={{
                    border: "none",
                    borderRadius: 999,
                    padding: "4px 10px",
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    background: a.id === architecture.id ? a.color : "transparent",
                    color: a.id === architecture.id ? "#fff" : "#334155",
                  }}
                >
                  #{a.rank} {a.badge}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              style={{
                background: "#fff",
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                padding: "5px 10px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
                color: "#334155",
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Corps détaillé */}
        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 18 }}>
          {/* Bandeau KPI & Dimensionnement */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: 10,
            }}
          >
            <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: 12 }}>
              <div style={{ fontSize: 11, color: "#64748b" }}>{isEn ? "Unit Cost" : "Coût unitaire"}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: architecture.color }}>
                {architecture.cost} {architecture.unit}
              </div>
              <div style={{ fontSize: 11, color: "#475569" }}>CAPEX: {bd.capex_eur_per_kw} €/kW</div>
            </div>

            <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: 12 }}>
              <div style={{ fontSize: 11, color: "#64748b" }}>{isEn ? "Carbon Intensity" : "Intensité Carbone"}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#0f172a" }}>{architecture.co2} kg CO2/u</div>
              <div style={{ fontSize: 11, color: "#475569" }}>
                {Math.round(architecture.co2 * production).toLocaleString()} t CO2/{isEn ? "yr" : "an"}
              </div>
            </div>

            <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: 12 }}>
              <div style={{ fontSize: 11, color: "#64748b" }}>{isEn ? "Sizing (Ely / RES)" : "Dimensionnement (Ély / EnR)"}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#0f172a" }}>
                {dp.electrolyzer_capacity_mw} / {dp.res_capacity_mw} MW
              </div>
              <div style={{ fontSize: 11, color: "#475569" }}>
                Ratio {dp.ely_res_ratio} • {bd.flh_h2_hours} h FLH
              </div>
            </div>

            <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: 12 }}>
              <div style={{ fontSize: 11, color: "#64748b" }}>{isEn ? "Storage & Efficiency" : "Stockage & Rendement"}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#0f172a" }}>
                {dp.storage_duration_hours} h • {bd.electrolyzer_efficiency_pct}%
              </div>
              <div style={{ fontSize: 11, color: "#475569" }}>
                {isEn ? "Flexibility" : "Flexibilité"}: {bd.flexibility_index}/100
              </div>
            </div>
          </div>

          {/* Section 1 : Deux graphes (Décomposition Coût + Radar Profil) */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              gap: 16,
            }}
          >
            {/* Graphe 1 : Décomposition du coût unitaire */}
            <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, background: "#ffffff" }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>
                📊 {isEn ? `Unit Cost Breakdown (${architecture.unit})` : `Décomposition du Coût Unitaire (${architecture.unit})`}
              </div>
              <div style={{ fontSize: 11.5, color: "#64748b", marginBottom: 12 }}>
                {isEn
                  ? "Contribution of CAPEX, renewable electricity, water and carbon"
                  : "Part respective du CAPEX, de l'électricité EnR, de l'eau et du carbone"}
              </div>

              {/* Barre empilée horizontale */}
              <div
                style={{
                  display: "flex",
                  height: 24,
                  borderRadius: 8,
                  overflow: "hidden",
                  marginBottom: 14,
                  background: "#f1f5f9",
                }}
              >
                {costParts.map((part) => {
                  const pct = (part.value / totalCostSum) * 100;
                  return (
                    <div
                      key={part.label}
                      title={`${part.label}: ${part.value.toFixed(3)} ${architecture.unit} (${pct.toFixed(1)}%)`}
                      style={{
                        width: `${pct}%`,
                        background: part.color,
                        transition: "width 0.25s ease",
                      }}
                    />
                  );
                })}
              </div>

              {/* Détail ligne par ligne */}
              <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                {costParts.map((part) => {
                  const pct = (part.value / totalCostSum) * 100;
                  return (
                    <div key={part.label}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3 }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                          <span
                            style={{
                              width: 10,
                              height: 10,
                              borderRadius: 3,
                              background: part.color,
                              display: "inline-block",
                            }}
                          />
                          {part.label}
                        </span>
                        <span>
                          <strong>{part.value.toFixed(3)}</strong> {architecture.unit}{" "}
                          <span style={{ color: "#64748b" }}>({pct.toFixed(1)}%)</span>
                        </span>
                      </div>
                      <div style={{ height: 6, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }}>
                        <div style={{ width: `${pct}%`, height: "100%", background: part.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Graphe 2 : Radar Multicritère vs Moyenne */}
            <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, background: "#ffffff" }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>
                🕸️ {isEn ? "Multicriteria Performance Profile (/100)" : "Profil Multicritère vs Moyenne (/100)"}
              </div>
              <div style={{ fontSize: 11.5, color: "#64748b", marginBottom: 6 }}>
                {isEn
                  ? "Comparison of selected architecture against portfolio average"
                  : "Comparaison de l'architecture choisie face à la moyenne des 3 options"}
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-around", flexWrap: "wrap" }}>
                <svg width={260} height={235} viewBox="0 0 260 235">
                  {[0.25, 0.5, 0.75, 1].map((lvl) => {
                    const pts = radarAxes
                      .map((_, i) => {
                        const angle = (Math.PI * 2 * i) / radarAxes.length - Math.PI / 2;
                        const x = cx + Math.cos(angle) * maxR * lvl;
                        const y = cy + Math.sin(angle) * maxR * lvl;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(" ");
                    return <polygon key={lvl} points={pts} fill="none" stroke="#e2e8f0" strokeWidth={1} />;
                  })}

                  {radarAxes.map((axis, i) => {
                    const angle = (Math.PI * 2 * i) / radarAxes.length - Math.PI / 2;
                    const x2 = cx + Math.cos(angle) * maxR;
                    const y2 = cy + Math.sin(angle) * maxR;
                    const lx = cx + Math.cos(angle) * (maxR + 18);
                    const ly = cy + Math.sin(angle) * (maxR + 18);
                    return (
                      <g key={axis.key}>
                        <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="#cbd5e1" strokeWidth={1} />
                        <text
                          x={lx}
                          y={ly}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize={10.5}
                          fontWeight={600}
                          fill="#334155"
                        >
                          {axis.label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Polygone moyenne */}
                  <polygon
                    points={buildRadarPoints(avgScores)}
                    fill="rgba(148, 163, 184, 0.20)"
                    stroke="#94a3b8"
                    strokeDasharray="4 3"
                    strokeWidth={1.5}
                  />

                  {/* Polygone architecture sélectionnée */}
                  <polygon
                    points={buildRadarPoints(architecture.radar)}
                    fill={`${architecture.color}33`}
                    stroke={architecture.color}
                    strokeWidth={2.5}
                  />
                </svg>

                <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 11.5 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, color: architecture.color }}>
                    <span style={{ width: 12, height: 4, background: architecture.color, display: "inline-block" }} />
                    #{architecture.rank} {architecture.badge}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#64748b" }}>
                    <span style={{ width: 12, height: 4, background: "#94a3b8", display: "inline-block" }} />
                    {isEn ? "Portfolio average" : "Moyenne des 3 options"}
                  </div>
                  <div style={{ marginTop: 6, borderTop: "1px solid #e2e8f0", paddingTop: 6, color: "#334155" }}>
                    <div>{isEn ? "Cost score" : "Score Coût"} : <strong>{architecture.radar.cost_score}</strong></div>
                    <div>{isEn ? "CO2 score" : "Score CO2"} : <strong>{architecture.radar.co2_score}</strong></div>
                    <div>{isEn ? "Water score" : "Score Eau"} : <strong>{architecture.radar.water_score}</strong></div>
                    <div>{isEn ? "Efficiency" : "Rendement"} : <strong>{architecture.radar.efficiency_score}</strong></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Section 2 : Explications détaillées du choix technique */}
          <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 16, background: "#f8fafc" }}>
            <h4 style={{ margin: "0 0 8px", fontSize: 14, color: "#0f172a" }}>🧠 {info.title}</h4>
            <p style={{ margin: "0 0 14px", fontSize: 13, lineHeight: 1.55, color: "#334155" }}>{info.rationale}</p>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14 }}>
              <div style={{ background: "#ffffff", border: "1px solid #d1fae5", borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: "#065f46", marginBottom: 6 }}>
                  ✅ {isEn ? "Key Strengths" : "Points forts du choix"}
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "#1e293b", lineHeight: 1.5 }}>
                  {info.strengths.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>

              <div style={{ background: "#ffffff", border: "1px solid #fde68a", borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: "#92400e", marginBottom: 6 }}>
                  ⚖️ {isEn ? "Engineering Trade-offs" : "Compromis & points de vigilance"}
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "#1e293b", lineHeight: 1.5 }}>
                  {info.tradeOffs.map((tr) => (
                    <li key={tr}>{tr}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}