import { useState } from "react";
import type { ArchitectureItem } from "../types/studio";
import { translations, type Lang } from "../i18n/translations";

interface ParetoPoint {
  cost: number;
  co2: number;
}

export interface SensitivityPoint {
  flh: number;
  label: string;
  [archId: string]: number | string;
}

interface ChartsPanelProps {
  architectures: ArchitectureItem[];
  paretoOthers?: ParetoPoint[];
  sensitivityCurve?: SensitivityPoint[];
  selectedArchId?: string | null;
  onSelectArch?: (id: string) => void;
  lang?: Lang;
}

const AXES_KEYS = [
  "cost_score",
  "co2_score",
  "water_score",
  "reliability_score",
  "trl_score",
  "efficiency_score",
] as const;

type ExtendedAxisKey = (typeof AXES_KEYS)[number];

type ArchWithReliability = ArchitectureItem & {
  reliability_pct?: number;
  robustness_score?: number;
  radar: ArchitectureItem["radar"] & {
    reliability_score?: number;
  };
};

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function getReliabilityMetrics(rawArch: ArchitectureItem): {
  reliabilityScore: number;
  availabilityPct: number;
} {
  const arch = rawArch as ArchWithReliability;
  const eff = arch.radar?.efficiency_score ?? 75;
  const trlScore = arch.radar?.trl_score ?? 75;
  const hasStorage = (arch.flows?.battery_storage_mwh ?? 0) > 0 ? 3.5 : 0;
  const hasGridBackup = (arch.flows?.grid_electricity_gwh_per_yr ?? 0) > 0 ? 2.5 : 0;
  const violationPenalty =
    arch.constraints_status && !arch.constraints_status.within_limits
      ? Math.min(12, arch.constraints_status.violations.length * 4)
      : 0;

  const reliabilityScore = Math.round(
    clamp(
      arch.robustness_score ??
        arch.radar?.reliability_score ??
        eff * 0.45 + trlScore * 0.35 + hasStorage + hasGridBackup - violationPenalty + 12,
      45,
      99
    )
  );

  const availabilityPct = Number(
    clamp(
      arch.reliability_pct ?? 78 + (reliabilityScore - 60) * 0.45,
      65,
      99.2
    ).toFixed(1)
  );

  return { reliabilityScore, availabilityPct };
}

function getAxisValue(rawArch: ArchitectureItem, key: ExtendedAxisKey): number {
  const arch = rawArch as ArchWithReliability;
  if (key === "reliability_score") {
    return arch.radar?.reliability_score ?? getReliabilityMetrics(rawArch).reliabilityScore;
  }
  return arch.radar[key] ?? 0;
}

export function ChartsPanel({
  architectures,
  paretoOthers = [],
  sensitivityCurve = [],
  selectedArchId,
  onSelectArch,
  lang = "fr",
}: ChartsPanelProps) {
  const [hoveredArchId, setHoveredArchId] = useState<string | null>(null);
  const [hoveredPareto, setHoveredPareto] = useState<ParetoPoint | null>(null);
  const t = translations[lang];

  if (!architectures || architectures.length === 0) {
    return null;
  }

  const unit = architectures[0]?.unit ?? "€/kg";
  const axisLabels: Record<ExtendedAxisKey, string> = {
    cost_score: t.axes.cost_score,
    co2_score: t.axes.co2_score,
    water_score: t.axes.water_score,
    trl_score: t.axes.trl_score,
    efficiency_score: t.axes.efficiency_score,
    reliability_score: lang === "en" ? "Reliability" : "Fiabilité",
  };

  // --- 1. Configuration Pareto (SVG) ---
  const pWidth = 340;
  const pHeight = 200;
  const padLeft = 44;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 34;

  const allCosts = [
    ...architectures.map((a) => a.cost),
    ...paretoOthers.map((p) => p.cost),
  ];
  const allCo2 = [
    ...architectures.map((a) => a.co2),
    ...paretoOthers.map((p) => p.co2),
  ];

  const minCost = Math.max(0, Math.min(...allCosts) * 0.9);
  const maxCost = Math.max(...allCosts) * 1.08 || 1;
  const minCo2 = 0;
  const maxCo2 = Math.max(...allCo2) * 1.12 || 1;

  const toParetoX = (cost: number) =>
    padLeft + ((cost - minCost) / (maxCost - minCost || 1)) * (pWidth - padLeft - padRight);
  const toParetoY = (co2: number) =>
    pHeight - padBottom - ((co2 - minCo2) / (maxCo2 - minCo2 || 1)) * (pHeight - padTop - padBottom);

  const activeArch =
    architectures.find((a) => a.id === hoveredArchId) ??
    architectures.find((a) => a.id === selectedArchId) ??
    null;

  const activeReliability = activeArch ? getReliabilityMetrics(activeArch) : null;

  // --- 2. Configuration Radar (SVG) ---
  const rSize = 228;
  const cx = rSize / 2;
  const cy = rSize / 2 + 4;
  const maxRadius = 72;
  const numAxes = AXES_KEYS.length;

  const polarToCartesian = (angleIndex: number, valuePct: number) => {
    const clamped = Math.max(0, Math.min(100, valuePct));
    const r = (clamped / 100) * maxRadius;
    const angle = -Math.PI / 2 + (angleIndex * 2 * Math.PI) / numAxes;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };

  // --- 3. Configuration Sensibilité (SVG) ---
  const sWidth = 640;
  const sHeight = 175;
  const sPadL = 48;
  const sPadR = 24;
  const sPadT = 18;
  const sPadB = 34;

  const sensValues = sensitivityCurve.flatMap((pt) =>
    architectures.map((a) => Number(pt[a.id] ?? a.cost))
  );
  const sMinY = sensValues.length ? Math.max(0, Math.min(...sensValues) * 0.92) : 0;
  const sMaxY = sensValues.length ? Math.max(...sensValues) * 1.06 : 1;

  const toSensX = (idx: number) =>
    sensitivityCurve.length <= 1
      ? (sPadL + sWidth - sPadR) / 2
      : sPadL + (idx / (sensitivityCurve.length - 1)) * (sWidth - sPadL - sPadR);
  const toSensY = (val: number) =>
    sHeight - sPadB - ((val - sMinY) / (sMaxY - sMinY || 1)) * (sHeight - sPadT - sPadB);

  const yTicks = [0, 0.5, 1].map((ratio) => {
    const val = sMinY + ratio * (sMaxY - sMinY);
    return { val, y: toSensY(val) };
  });

  return (
    <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid #e2e8f0" }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          gap: 14,
          alignItems: "stretch",
        }}
      >
        {/* Graphique Pareto */}
        <div
          style={{
            minWidth: 0,
            background: "#f8fafc",
            borderRadius: 10,
            padding: 10,
            border: "1px solid #e2e8f0",
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, color: "#334155", marginBottom: 6 }}>
            📉 {t.paretoTitle}
          </div>

          <svg viewBox={`0 0 ${pWidth} ${pHeight}`} style={{ width: "100%", height: "auto", display: "block" }}>
            <line x1={padLeft} y1={padTop} x2={padLeft} y2={pHeight - padBottom} stroke="#cbd5e1" strokeWidth={1} />
            <line x1={padLeft} y1={pHeight - padBottom} x2={pWidth - padRight} y2={pHeight - padBottom} stroke="#cbd5e1" strokeWidth={1} />

            <text x={padLeft - 5} y={padTop + 4} textAnchor="end" fontSize="8.5" fill="#94a3b8">
              {maxCo2.toFixed(1)}
            </text>
            <text x={padLeft - 5} y={pHeight - padBottom} textAnchor="end" fontSize="8.5" fill="#94a3b8">
              {minCo2.toFixed(1)}
            </text>

            <text x={(padLeft + pWidth - padRight) / 2} y={pHeight - 6} textAnchor="middle" fontSize="10" fill="#64748b">
              {t.costAxis} ({unit})
            </text>
            <text
              x={11}
              y={(padTop + pHeight - padBottom) / 2}
              textAnchor="middle"
              fontSize="10"
              fill="#64748b"
              transform={`rotate(-90 11 ${(padTop + pHeight - padBottom) / 2})`}
            >
              {t.co2Axis}
            </text>

            {paretoOthers.map((pt, idx) => {
              const isHovered = hoveredPareto?.cost === pt.cost && hoveredPareto?.co2 === pt.co2;
              return (
                <circle
                  key={`other-${idx}`}
                  cx={toParetoX(pt.cost)}
                  cy={toParetoY(pt.co2)}
                  r={isHovered ? 4.5 : 3}
                  fill={isHovered ? "#475569" : "#94a3b8"}
                  opacity={0.65}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => {
                    setHoveredPareto(pt);
                    setHoveredArchId(null);
                  }}
                  onMouseLeave={() => setHoveredPareto(null)}
                />
              );
            })}

            {architectures.map((arch) => {
              const isHighlighted = hoveredArchId === arch.id || selectedArchId === arch.id;
              return (
                <g
                  key={arch.id}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => {
                    setHoveredArchId(arch.id);
                    setHoveredPareto(null);
                  }}
                  onMouseLeave={() => setHoveredArchId(null)}
                  onClick={() => onSelectArch?.(arch.id)}
                >
                  <circle
                    cx={toParetoX(arch.cost)}
                    cy={toParetoY(arch.co2)}
                    r={isHighlighted ? 8 : 6}
                    fill={arch.color}
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                  <text
                    x={toParetoX(arch.cost)}
                    y={toParetoY(arch.co2) - 10}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill={arch.color}
                  >
                    #{arch.rank}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Graphique Radar + Légende */}
        <div
          style={{
            minWidth: 0,
            background: "#f8fafc",
            borderRadius: 10,
            padding: 10,
            border: "1px solid #e2e8f0",
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, color: "#334155", marginBottom: 4 }}>
            🕸️ {t.radarTitle}
          </div>

          <svg viewBox={`0 0 ${rSize} ${rSize}`} style={{ width: "100%", height: "auto", display: "block" }}>
            {[25, 50, 75, 100].map((level) => (
              <circle key={level} cx={cx} cy={cy} r={(level / 100) * maxRadius} fill="none" stroke="#e2e8f0" strokeWidth={1} />
            ))}

            {AXES_KEYS.map((key, i) => {
              const tip = polarToCartesian(i, 100);
              const labelPos = polarToCartesian(i, 122);
              return (
                <g key={key}>
                  <line x1={cx} y1={cy} x2={tip.x} y2={tip.y} stroke="#cbd5e1" strokeWidth={1} />
                  <text x={labelPos.x} y={labelPos.y + 3} textAnchor="middle" fontSize="9" fill="#475569" fontWeight="600">
                    {axisLabels[key]}
                  </text>
                </g>
              );
            })}

            {architectures.map((arch) => {
              const isHighlighted = hoveredArchId === arch.id || selectedArchId === arch.id;
              const points = AXES_KEYS.map((key, i) => {
                const pt = polarToCartesian(i, getAxisValue(arch, key));
                return `${pt.x},${pt.y}`;
              }).join(" ");

              return (
                <polygon
                  key={arch.id}
                  points={points}
                  fill={arch.color}
                  fillOpacity={isHighlighted ? 0.28 : 0.12}
                  stroke={arch.color}
                  strokeWidth={isHighlighted ? 2.5 : 1.6}
                  style={{ cursor: "pointer", transition: "all 0.15s ease" }}
                  onMouseEnter={() => setHoveredArchId(arch.id)}
                  onMouseLeave={() => setHoveredArchId(null)}
                  onClick={() => onSelectArch?.(arch.id)}
                />
              );
            })}
          </svg>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6, justifyContent: "center" }}>
            {architectures.map((arch) => {
              const active = hoveredArchId === arch.id || selectedArchId === arch.id;
              return (
                <button
                  key={arch.id}
                  type="button"
                  onMouseEnter={() => setHoveredArchId(arch.id)}
                  onMouseLeave={() => setHoveredArchId(null)}
                  onClick={() => onSelectArch?.(arch.id)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    fontSize: 11,
                    fontWeight: active ? 700 : 500,
                    background: active ? "#ffffff" : "transparent",
                    border: active ? `1.5px solid ${arch.color}` : "1px solid #cbd5e1",
                    borderRadius: 999,
                    padding: "2px 8px",
                    cursor: "pointer",
                    color: "#0f172a",
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: arch.color, display: "inline-block" }} />
                  <span>
                    #{arch.rank} {arch.badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Graphique 3 : Sensibilité FLH */}
      {sensitivityCurve.length > 0 && (
        <div
          style={{
            marginTop: 12,
            background: "#f8fafc",
            borderRadius: 10,
            padding: 10,
            border: "1px solid #e2e8f0",
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, color: "#334155", marginBottom: 6 }}>
            📈 {t.sensitivityTitle}
          </div>

          <svg viewBox={`0 0 ${sWidth} ${sHeight}`} style={{ width: "100%", height: "auto", display: "block" }}>
            {yTicks.map((tick, i) => (
              <g key={`ytick-${i}`}>
                <line
                  x1={sPadL}
                  y1={tick.y}
                  x2={sWidth - sPadR}
                  y2={tick.y}
                  stroke="#e2e8f0"
                  strokeDasharray={i === 0 ? undefined : "2 3"}
                  strokeWidth={1}
                />
                <text x={sPadL - 6} y={tick.y + 3} textAnchor="end" fontSize="8.5" fill="#94a3b8">
                  {tick.val.toFixed(1)}
                </text>
              </g>
            ))}

            <line x1={sPadL} y1={sPadT} x2={sPadL} y2={sHeight - sPadB} stroke="#cbd5e1" strokeWidth={1} />
            <line x1={sPadL} y1={sHeight - sPadB} x2={sWidth - sPadR} y2={sHeight - sPadB} stroke="#cbd5e1" strokeWidth={1} />

            {sensitivityCurve.map((pt, idx) => {
              const x = toSensX(idx);
              const isBaseline = pt.label === "+0%";
              return (
                <g key={pt.flh}>
                  <line
                    x1={x}
                    y1={sPadT}
                    x2={x}
                    y2={sHeight - sPadB}
                    stroke={isBaseline ? "#94a3b8" : "#e2e8f0"}
                    strokeDasharray={isBaseline ? "3 3" : undefined}
                    strokeWidth={1}
                  />
                  <text x={x} y={sHeight - 16} textAnchor="middle" fontSize="10" fill="#475569" fontWeight={isBaseline ? "700" : "500"}>
                    {pt.flh}h ({pt.label})
                  </text>
                </g>
              );
            })}

            <text x={(sPadL + sWidth - sPadR) / 2} y={sHeight - 3} textAnchor="middle" fontSize="9.5" fill="#64748b">
              {t.flhAxis}
            </text>
            <text
              x={13}
              y={(sPadT + sHeight - sPadB) / 2}
              textAnchor="middle"
              fontSize="10"
              fill="#64748b"
              transform={`rotate(-90 13 ${(sPadT + sHeight - sPadB) / 2})`}
            >
              {t.costAxis} ({unit})
            </text>

            {architectures.map((arch) => {
              const isHighlighted = hoveredArchId === arch.id || selectedArchId === arch.id;
              const polyPoints = sensitivityCurve
                .map((pt, idx) => `${toSensX(idx)},${toSensY(Number(pt[arch.id] ?? arch.cost))}`)
                .join(" ");

              return (
                <g
                  key={`sens-${arch.id}`}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => setHoveredArchId(arch.id)}
                  onMouseLeave={() => setHoveredArchId(null)}
                  onClick={() => onSelectArch?.(arch.id)}
                >
                  <polyline
                    fill="none"
                    stroke={arch.color}
                    strokeWidth={isHighlighted ? 3 : 1.8}
                    opacity={isHighlighted ? 1 : 0.7}
                    points={polyPoints}
                  />
                  {sensitivityCurve.map((pt, idx) => {
                    const val = Number(pt[arch.id] ?? arch.cost);
                    return (
                      <circle
                        key={`${arch.id}-${pt.flh}`}
                        cx={toSensX(idx)}
                        cy={toSensY(val)}
                        r={isHighlighted ? 4.5 : 3}
                        fill={arch.color}
                        stroke="#fff"
                        strokeWidth={1.2}
                      />
                    );
                  })}
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* Barre d'inspection dynamique */}
      <div
        style={{
          marginTop: 10,
          padding: "8px 12px",
          borderRadius: 8,
          background: "#f1f5f9",
          border: activeArch ? `1px solid ${activeArch.color}` : "1px solid #e2e8f0",
          fontSize: 12,
          color: "#334155",
          minHeight: 34,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        {activeArch && activeReliability ? (
          <>
            <div>
              <strong style={{ color: activeArch.color }}>
                #{activeArch.rank} {activeArch.badge}
              </strong>{" "}
              — {t.inspectCost} : <strong>{activeArch.cost} {activeArch.unit}</strong> | CO2 :{" "}
              <strong>{activeArch.co2} kg CO2/u</strong> | {t.inspectWater} :{" "}
              <strong>{activeArch.water} L/u</strong> |{" "}
              {lang === "en" ? "Availability" : "Disponibilité"} :{" "}
              <strong style={{ color: "#047857" }}>{activeReliability.availabilityPct} %</strong>
            </div>
            <div style={{ fontSize: 11, color: "#64748b" }}>
              {t.inspectScores} : {axisLabels.cost_score} {activeArch.radar.cost_score} ·{" "}
              {axisLabels.co2_score} {activeArch.radar.co2_score} · {axisLabels.water_score}{" "}
              {activeArch.radar.water_score} · {axisLabels.reliability_score}{" "}
              {activeReliability.reliabilityScore} · {t.inspectEff} {activeArch.radar.efficiency_score}
            </div>
          </>
        ) : hoveredPareto ? (
          <div>
            {t.inspectAltPoint} — {t.inspectCost} : <strong>{hoveredPareto.cost} {unit}</strong> | CO2 :{" "}
            <strong>{hoveredPareto.co2} kg CO2/u</strong>
          </div>
        ) : (
          <span style={{ color: "#64748b" }}>{t.inspectHint}</span>
        )}
      </div>
    </div>
  );
}