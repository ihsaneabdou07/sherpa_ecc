import { useMemo, useState } from "react";
import type { Lang } from "../i18n/translations";

export type FlowTargetProduct =
  | "Green hydrogen"
  | "e-Methanol"
  | "e-DME"
  | "e-Kerosene"
  | "e-Diesel"
  | "e-Gasoline"
  | "e-Ammonia"
  | "e-Methane";

export interface EcosystemFlows {
  target_product: FlowTargetProduct;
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

export interface ArchitectureAssumptions {
  region?: string;
  city?: string | null;
  flh_res_hours?: number;
  local_lcoe_eur_per_kwh?: number;
  [key: string]: unknown;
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
  trl?: string;
  design_params?: DesignParams;
  assumptions?: ArchitectureAssumptions;
  flows?: EcosystemFlows;
}

interface EcosystemFlowDiagramProps {
  architectures: ArchitectureItem[];
  selectedArchId?: string | null;
  onSelectArch?: (id: string) => void;
  lang?: Lang;
}

type NodeId =
  | "sun_wind"
  | "grid"
  | "res_gen"
  | "battery"
  | "seawater"
  | "desal"
  | "air"
  | "dac"
  | "electrolyzer"
  | "hydrogen"
  | "liquefaction"
  | "efuel_synth"
  | "h2_storage"
  | "efuel_storage"
  | "consumer_h2"
  | "consumer_efuel";

type LayerFilter = "all" | "electricity" | "water_co2" | "vectors";
type NodeDetailTab = "overview" | "engineering" | "notes";

interface NodeSpec {
  id: NodeId;
  x: number;
  y: number;
  w: number;
  h: number;
  rx?: number;
  fill: string;
  stroke: string;
  textColor: string;
  layer: LayerFilter;
  title: string;
  subtitle?: string;
  metric: string;
  sourceTag: string;
  active: boolean;
  description: string;
  engineeringDetail: string;
  notesDetail: string;
  keyFigures: { label: string; value: string }[];
  connectedEdges: string[];
}

interface EdgeSpec {
  id: string;
  d: string;
  stroke: string;
  width: number;
  dashed?: boolean;
  active: boolean;
  layer: LayerFilter;
  label?: string;
  labelX?: number;
  labelY?: number;
  labelW?: number;
  from: NodeId;
  to: NodeId;
}

function fmtNum(val: number, decimals = 1): string {
  return val.toLocaleString("fr-FR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

function scaleWidth(value: number, reference: number, minW = 1.8, maxW = 5.5): number {
  if (!Number.isFinite(value) || value <= 0) return minW;
  const ratio = Math.min(1.6, Math.max(0.2, value / Math.max(1, reference)));
  return Number((minW + (maxW - minW) * (ratio / 1.6)).toFixed(2));
}

function resolveSolarShare(arch: ArchitectureItem | null): number {
  const locText = `${arch?.assumptions?.region ?? ""} ${arch?.assumptions?.city ?? ""}`.toLowerCase();
  if (
    locText.includes("dakhla") ||
    locText.includes("laayoune") ||
    locText.includes("laâyoune") ||
    locText.includes("tanger") ||
    locText.includes("essaouira") ||
    locText.includes("safi")
  ) {
    return 0.45;
  }
  if (
    locText.includes("ouarzazate") ||
    locText.includes("marrakech") ||
    locText.includes("draa") ||
    locText.includes("drâa")
  ) {
    return 0.72;
  }
  return 0.55;
}

export function EcosystemFlowDiagram({
  architectures,
  selectedArchId,
  onSelectArch,
  lang = "fr",
}: EcosystemFlowDiagramProps) {
  const [hoveredArchId, setHoveredArchId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<NodeId>("electrolyzer");
  const [hoveredNodeId, setHoveredNodeId] = useState<NodeId | null>(null);
  const [layerFilter, setLayerFilter] = useState<LayerFilter>("all");
  const [animateFlows, setAnimateFlows] = useState<boolean>(true);
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [detailTab, setDetailTab] = useState<NodeDetailTab>("overview");

  const activeArch = useMemo(() => {
    if (!architectures || architectures.length === 0) return null;
    return (
      architectures.find((a) => a.id === hoveredArchId) ??
      architectures.find((a) => a.id === selectedArchId) ??
      architectures[0]
    );
  }, [architectures, hoveredArchId, selectedArchId]);

  const f = activeArch?.flows;
  const isEf = Boolean(f?.is_efuel_pathway);
  const elyMw = activeArch?.design_params?.electrolyzer_capacity_mw;
  const resMw = activeArch?.design_params?.res_capacity_mw;
  const storageH = activeArch?.design_params?.storage_duration_hours;
  const desalPct = activeArch?.design_params?.desalination_share_pct;
  const flhHours = activeArch?.assumptions?.flh_res_hours;
  const lcoeVal = activeArch?.assumptions?.local_lcoe_eur_per_kwh;

  const isEn = lang === "en";

  const solarShare = useMemo(() => resolveSolarShare(activeArch), [activeArch]);
  const windShare = 1 - solarShare;

  const pvMw = resMw != null ? Math.round(resMw * solarShare) : null;
  const windMw = resMw != null && pvMw != null ? Math.max(0, Math.round(resMw) - pvMw) : null;

  const pvGwh = f ? Number((f.res_electricity_gwh_per_yr * solarShare).toFixed(1)) : null;
  const windGwh =
    f && pvGwh != null ? Number(Math.max(0, f.res_electricity_gwh_per_yr - pvGwh).toFixed(1)) : null;

  const nodes: NodeSpec[] = useMemo(() => {
    if (!f) return [];
    const totalGridAndAux = f.grid_electricity_gwh_per_yr + f.auxiliary_electricity_gwh_per_yr;

    return [
      {
        id: "sun_wind",
        x: 20,
        y: 152,
        w: 150,
        h: 62,
        rx: 10,
        fill: "#fef9c3",
        stroke: "#ca8a04",
        textColor: "#713f12",
        layer: "electricity",
        title: isEn ? "Sun & Wind" : "Soleil et vent",
        subtitle:
          pvMw != null && windMw != null
            ? `PV ${fmtNum(pvMw, 0)} MW · ${isEn ? "Wind" : "Éol."} ${fmtNum(windMw, 0)} MW`
            : isEn
              ? "Primary resource"
              : "Ressource primaire",
        metric: resMw != null ? `${fmtNum(resMw, 0)} MW total` : "EnR",
        sourceTag: "PVGIS 2005–2023 · Global Wind Atlas",
        active: true,
        description:
          pvMw != null && windMw != null
            ? isEn
              ? `Hybrid resource split: ~${Math.round(solarShare * 100)}% solar PV (${fmtNum(pvMw, 0)} MW) and ~${Math.round(windShare * 100)}% wind (${fmtNum(windMw, 0)} MW).`
              : `Répartition hybride estimée : ~${Math.round(solarShare * 100)} % solaire PV (${fmtNum(pvMw, 0)} MW) et ~${Math.round(windShare * 100)} % éolien (${fmtNum(windMw, 0)} MW).`
            : isEn
              ? "Local solar PV and wind potential feeding intermittent renewable power into the Power-to-X hub."
              : "Gisement solaire photovoltaïque et éolien local alimentant le pôle Power-to-X en électricité décarbonée.",
        engineeringDetail: isEn
          ? "Combining solar PV (daytime peak) and wind (evening/coastal persistence) increases equivalent full-load hours (FLH) and reduces curtailment before electrolysis."
          : "L'hybridation solaire PV (production diurne) et éolien (complément nocturne ou côtier) améliore les heures équivalentes à pleine charge (FLH) et limite l'écrêtage EnR.",
        notesDetail: isEn
          ? "PV/wind split is calibrated to regional coastal wind vs. inland solar profiles and full-load hours."
          : "La part PV / éolien est estimée selon le profil local (côtier venteux vs intérieur solaire) et le gisement FLH du site.",
        keyFigures: [
          { label: isEn ? "Solar PV" : "Solaire PV", value: pvMw != null ? `${fmtNum(pvMw, 0)} MW` : "—" },
          { label: isEn ? "Wind" : "Éolien", value: windMw != null ? `${fmtNum(windMw, 0)} MW` : "—" },
          { label: "FLH", value: flhHours != null ? `${fmtNum(Number(flhHours), 0)} h` : "—" },
        ],
        connectedEdges: ["e_sun_res"],
      },
      {
        id: "grid",
        x: 205,
        y: 66,
        w: 135,
        h: 58,
        rx: 10,
        fill: "#f59e0b",
        stroke: "#b45309",
        textColor: "#ffffff",
        layer: "electricity",
        title: isEn ? "Grid (constant)" : "Réseau (Grid) constante",
        subtitle: isEn ? "Baseload & aux." : "Appoint & auxiliaires",
        metric: `${fmtNum(totalGridAndAux, 1)} GWh/an`,
        sourceTag: "LCOH Maroc · Base rassemblée",
        active: true,
        description: isEn
          ? `Constant grid supply balancing electrolysis (${fmtNum(f.grid_electricity_gwh_per_yr, 1)} GWh/yr) and auxiliary units (${fmtNum(f.auxiliary_electricity_gwh_per_yr, 1)} GWh/yr).`
          : `Alimentation réseau constante assurant le complément d'électrolyse (${fmtNum(f.grid_electricity_gwh_per_yr, 1)} GWh/an) et les auxiliaires (${fmtNum(f.auxiliary_electricity_gwh_per_yr, 1)} GWh/an).`,
        engineeringDetail: isEn
          ? "Maintains stable operating load on the electrolyzer and powers compression, desalination, cooling, and synthesis auxiliaries when renewable output dips."
          : "Garantit un régime de fonctionnement plus régulier de l'électrolyseur et alimente les équipements auxiliaires (compression, dessalement, synthèse) quand l'EnR varie.",
        notesDetail: isEn
          ? "Higher grid share increases operational stability but directly impacts carbon intensity and electricity cost if grid emission factors are non-zero."
          : "Un appoint réseau plus élevé améliore la disponibilité du procédé mais influence le bilan CO₂ et le coût d'électricité selon le facteur d'émission.",
        keyFigures: [
          { label: isEn ? "Grid to Ely." : "Réseau → Électr.", value: `${fmtNum(f.grid_electricity_gwh_per_yr, 1)} GWh/an` },
          { label: isEn ? "Auxiliaries" : "Auxiliaires", value: `${fmtNum(f.auxiliary_electricity_gwh_per_yr, 1)} GWh/an` },
          { label: "Total", value: `${fmtNum(totalGridAndAux, 1)} GWh/an` },
        ],
        connectedEdges: ["e_grid_ely", "e_grid_aux_liq", "e_grid_aux_efuel"],
      },
      {
        id: "res_gen",
        x: 205,
        y: 152,
        w: 145,
        h: 64,
        rx: 10,
        fill: "#eab308",
        stroke: "#a16207",
        textColor: "#ffffff",
        layer: "electricity",
        title: isEn ? "Solar & Wind (intermittent)" : "Photovoltaïque & éolien",
        subtitle:
          pvGwh != null && windGwh != null
            ? `PV ${fmtNum(pvGwh, 1)} · ${isEn ? "Wind" : "Éol."} ${fmtNum(windGwh, 1)} GWh`
            : resMw != null
              ? `${fmtNum(resMw, 0)} MW installed`
              : isEn
                ? "Intermittent"
                : "Intermittente",
        metric: `${fmtNum(f.res_electricity_gwh_per_yr, 1)} GWh/an`,
        sourceTag: "PVGIS 2005–2023 · Global Wind Atlas",
        active: true,
        description:
          pvGwh != null && windGwh != null
            ? isEn
              ? `Direct renewable generation delivering ${fmtNum(f.res_electricity_gwh_per_yr, 1)} GWh/yr (PV ~${fmtNum(pvGwh, 1)} GWh/yr, Wind ~${fmtNum(windGwh, 1)} GWh/yr).`
              : `Production renouvelable directe délivrant ${fmtNum(f.res_electricity_gwh_per_yr, 1)} GWh/an (PV ~${fmtNum(pvGwh, 1)} GWh/an, Éolien ~${fmtNum(windGwh, 1)} GWh/an).`
            : isEn
              ? `Direct renewable generation delivering ${fmtNum(f.res_electricity_gwh_per_yr, 1)} GWh/yr toward stationary storage and electrolysis.`
              : `Production renouvelable directe délivrant ${fmtNum(f.res_electricity_gwh_per_yr, 1)} GWh/an vers la batterie stationnaire et l'électrolyseur.`,
        engineeringDetail: isEn
          ? "Splits renewable energy between direct electrolyzer feed and short-term battery buffering to absorb intra-day fluctuations."
          : "Répartit l'énergie renouvelable entre l'alimentation directe de l'électrolyseur et le stockage tampon pour lisser les variations journalières.",
        notesDetail: lcoeVal != null
          ? isEn
            ? `Reference local LCOE used in simulation: ${fmtNum(Number(lcoeVal), 3)} €/kWh.`
            : `LCOE local de référence retenu dans la simulation : ${fmtNum(Number(lcoeVal), 3)} €/kWh.`
          : isEn
            ? "Depends on site resource quality and electrolyzer-to-RES sizing ratio."
            : "Dépend du gisement local et du ratio de dimensionnement électrolyseur / EnR.",
        keyFigures: [
          { label: isEn ? "Total EnR" : "Total EnR", value: `${fmtNum(f.res_electricity_gwh_per_yr, 1)} GWh/an` },
          { label: "PV", value: pvGwh != null ? `~${fmtNum(pvGwh, 1)} GWh/an` : "—" },
          { label: isEn ? "Wind" : "Éolien", value: windGwh != null ? `~${fmtNum(windGwh, 1)} GWh/an` : "—" },
        ],
        connectedEdges: ["e_sun_res", "e_res_bat", "e_res_ely"],
      },
      {
        id: "battery",
        x: 390,
        y: 140,
        w: 140,
        h: 64,
        rx: 10,
        fill: "#facc15",
        stroke: "#a16207",
        textColor: "#422006",
        layer: "electricity",
        title: isEn ? "Stationary Battery" : "Batterie stationnaire",
        subtitle: "Li-ion · sodium-ion",
        metric: `${fmtNum(f.battery_storage_mwh, 1)} MWh${storageH ? ` (${storageH}h)` : ""}`,
        sourceTag: "BDD_Stockage_v3",
        active: true,
        description: isEn
          ? `Stationary buffer (${fmtNum(f.battery_storage_mwh, 1)} MWh) smoothing renewable intermittency to raise electrolyzer full-load hours.`
          : `Stockage tampon (${fmtNum(f.battery_storage_mwh, 1)} MWh) lissant l'intermittence solaire/éolienne pour stabiliser le facteur de charge de l'électrolyseur.`,
        engineeringDetail: isEn
          ? "Acts as a fast electrical buffer over short durations (typically 2–6 h) to avoid frequent cold starts or deep partial-load operation of the electrolyzer."
          : "Joue un rôle de tampon électrique court terme (typiquement 2 à 6 h) afin d'éviter les variations trop brusques ou les arrêts fréquents de l'électrolyseur.",
        notesDetail: isEn
          ? "Sized from electrolyzer capacity, storage duration, and relative site intermittency; round-trip losses apply in real operation."
          : "Dimensionnée selon la puissance d'électrolyse, l'autonomie horaire et l'intermittence relative du site (hors pertes de cycle détaillées).",
        keyFigures: [
          { label: isEn ? "Capacity" : "Capacité", value: `${fmtNum(f.battery_storage_mwh, 1)} MWh` },
          { label: isEn ? "Duration" : "Autonomie", value: storageH != null ? `${storageH} h` : "—" },
          { label: isEn ? "Chemistry" : "Technologie", value: "Li-ion / Na-ion" },
        ],
        connectedEdges: ["e_res_bat", "e_bat_ely"],
      },
      {
        id: "seawater",
        x: 20,
        y: 262,
        w: 120,
        h: 54,
        rx: 10,
        fill: "#fef9c3",
        stroke: "#ca8a04",
        textColor: "#713f12",
        layer: "water_co2",
        title: isEn ? "Seawater" : "Eau de mer",
        subtitle: isEn ? "Coastal intake" : "Prélèvement côtier",
        metric: desalPct != null ? `${desalPct}% dessal.` : "H₂O",
        sourceTag: "BDD_Dessalement_v6",
        active: true,
        description: isEn
          ? "Coastal seawater intake supplying reverse osmosis or thermal desalination units."
          : "Prélèvement d'eau de mer alimentant l'unité de dessalement (osmose inverse ou thermique).",
        engineeringDetail: isEn
          ? "Provides raw saline water along coastal hubs so hydrogen production does not compete directly with scarce inland freshwater resources."
          : "Fournit l'eau brute sur les sites côtiers afin de ne pas accentuer la pression sur les ressources en eau douce continentales.",
        notesDetail: isEn
          ? "Desalination share varies by coastal/regional profile and reduces freshwater stress at the cost of extra electrical energy."
          : "La part de dessalement varie selon le profil du site et implique une consommation électrique supplémentaire liée au traitement de l'eau.",
        keyFigures: [
          { label: isEn ? "Desal. share" : "Part dessal.", value: desalPct != null ? `${desalPct} %` : "—" },
          { label: isEn ? "Water demand" : "Besoin eau", value: `${fmtNum(f.desalinated_water_m3_per_yr, 0)} m³/an` },
        ],
        connectedEdges: ["e_sea_desal"],
      },
      {
        id: "desal",
        x: 185,
        y: 258,
        w: 145,
        h: 62,
        rx: 10,
        fill: "#bae6fd",
        stroke: "#0284c7",
        textColor: "#0c4a6e",
        layer: "water_co2",
        title: isEn ? "Desalination" : "Dessalement",
        subtitle: isEn ? "Reverse osmosis · thermal" : "Osmose inverse · thermique",
        metric: `${fmtNum(f.desalinated_water_m3_per_yr, 0)} m³/an`,
        sourceTag: "BDD_Dessalement_v6",
        active: true,
        description: isEn
          ? `Produces ${fmtNum(f.desalinated_water_m3_per_yr, 0)} m³/yr of demineralized water required for green hydrogen electrolysis.`
          : `Produit ${fmtNum(f.desalinated_water_m3_per_yr, 0)} m³/an d'eau déminéralisée ultra-pure pour l'électrolyse.`,
        engineeringDetail: isEn
          ? "Stoichiometrically, splitting water requires ~9 kg H₂O per kg H₂, plus polishing/demineralization and reject/efficiency margins."
          : "La réaction d'électrolyse requiert environ 9 kg d'eau par kg de H₂ produit, auxquels s'ajoutent le traitement de déminéralisation et les marges de procédé.",
        notesDetail: isEn
          ? "Brine discharge management and intake intake-screen design are essential constraints in coastal Power-to-X projects."
          : "Le rejet de saumure et l'intégration côtière constituent des contraintes environnementales clés à analyser en phase projet.",
        keyFigures: [
          { label: isEn ? "Desal. water" : "Eau dessalée", value: `${fmtNum(f.desalinated_water_m3_per_yr, 0)} m³/an` },
          { label: isEn ? "H₂ produced" : "H₂ produit", value: `${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/an` },
        ],
        connectedEdges: ["e_sea_desal", "e_desal_ely"],
      },
      {
        id: "air",
        x: 20,
        y: 368,
        w: 120,
        h: 54,
        rx: 10,
        fill: "#fef9c3",
        stroke: "#ca8a04",
        textColor: "#713f12",
        layer: "water_co2",
        title: isEn ? "Air / Flue gas" : "Air / Source CO₂",
        subtitle: isEn ? "Carbon feedstock" : "Source carbone",
        metric: "CO₂",
        sourceTag: "SHERPA_Data_efuels_v2",
        active: isEf,
        description: isEn
          ? "Ambient air (DAC) or concentrated industrial point source providing biogenic/captured carbon."
          : "Air ambiant (DAC) ou source industrielle concentrée fournissant le carbone nécessaire aux e-fuels.",
        engineeringDetail: isEn
          ? "Supplies CO₂ molecules that combine with green H₂ in catalytic synthesis to form carbon-based e-fuels (e-methanol, e-kerosene, e-DME, e-methane)."
          : "Fournit le carbone (CO₂) combiné à l'hydrogène vert lors de la synthèse catalytique pour produire des e-fuels carbonés (e-méthanol, e-kérosène, e-DME, e-méthane).",
        notesDetail: isEn
          ? "Only active for carbon-bearing e-fuels; not used for pure green hydrogen or e-ammonia."
          : "Uniquement sollicité pour les filières e-fuels carbonés ; inactif pour l'hydrogène vert seul ou l'e-ammoniac.",
        keyFigures: [
          { label: isEn ? "Pathway" : "Filière", value: isEf ? f.target_product : "Green H₂" },
          { label: "CO₂", value: isEf ? `${fmtNum(f.captured_co2_tonnes_per_yr, 0)} t/an` : isEn ? "Unused" : "Non requis" },
        ],
        connectedEdges: ["e_air_dac"],
      },
      {
        id: "dac",
        x: 295,
        y: 364,
        w: 165,
        h: 62,
        rx: 10,
        fill: "#bae6fd",
        stroke: "#0284c7",
        textColor: "#0c4a6e",
        layer: "water_co2",
        title: isEn ? "CO2 Capture" : "Capture du CO₂",
        subtitle: isEn ? "Air or concentrated source" : "Air ou source concentrée",
        metric: isEf ? `${fmtNum(f.captured_co2_tonnes_per_yr, 0)} t CO₂/an` : isEn ? "Inactive (H2)" : "Inactif (H₂)",
        sourceTag: "SHERPA_Data_efuels_v2",
        active: isEf,
        description: isEn
          ? `Captures ${fmtNum(f.captured_co2_tonnes_per_yr, 0)} t CO₂/yr sent to the catalytic e-fuel synthesis reactor.`
          : isEn
            ? "Not required when the target product is pure green hydrogen."
            : "Non sollicité lorsque le produit cible est l'hydrogène vert pur.",
        engineeringDetail: isEn
          ? "Concentrates and purifies CO₂ before compression and catalytic hydrogenation with green H₂."
          : "Capte, purifie et comprime le CO₂ avant son envoi vers l'unité de synthèse catalytique avec l'hydrogène vert.",
        notesDetail: isEn
          ? "Direct Air Capture (DAC) is flexible in location but more energy-intensive than concentrated point sources."
          : "La capture directe dans l'air (DAC) offre une grande liberté d'implantation mais demande davantage d'énergie qu'une source concentrée.",
        keyFigures: [
          { label: isEn ? "Captured CO₂" : "CO₂ capté", value: isEf ? `${fmtNum(f.captured_co2_tonnes_per_yr, 0)} t/an` : "0 t/an" },
          { label: isEn ? "Target output" : "Produit cible", value: `${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/an` },
        ],
        connectedEdges: ["e_air_dac", "e_dac_efuel"],
      },
      {
        id: "electrolyzer",
        x: 575,
        y: 140,
        w: 145,
        h: 66,
        rx: 10,
        fill: "#bae6fd",
        stroke: "#0369a1",
        textColor: "#0c4a6e",
        layer: "vectors",
        title: isEn ? "Electrolyzer" : "Électrolyseur",
        subtitle: "Alcalin · PEM · SOEC",
        metric: elyMw != null ? `${fmtNum(elyMw, 1)} MW` : `${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t H₂/an`,
        sourceTag: "LCOH Maroc · Base rassemblée",
        active: true,
        description: isEn
          ? `Splits purified water using renewable & grid electricity to generate ${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/yr of green H2.`
          : `Convertit l'électricité décarbonée et l'eau pure en ${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/an d'hydrogène vert.`,
        engineeringDetail: isEn
          ? "Alkaline suits large steady blocks well, PEM offers faster dynamic ramp-up, and SOEC operates at high temperature with higher electrical efficiency."
          : "L'électrolyse alcaline convient bien aux grandes capacités stables, le PEM offre une bonne dynamique de charge, et le SOEC vise un haut rendement thermique/électrique.",
        notesDetail: isEn
          ? "Specific energy consumption (~50–55 kWh/kg H₂ depending on technology and load) drives both electricity demand and LCOH."
          : "La consommation spécifique (~50 à 55 kWh/kg H₂ selon la technologie et la charge) conditionne directement le besoin électrique et le LCOH.",
        keyFigures: [
          { label: isEn ? "Capacity" : "Puissance", value: elyMw != null ? `${fmtNum(elyMw, 1)} MW` : "—" },
          { label: isEn ? "H₂ output" : "Prod. H₂", value: `${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/an` },
          { label: isEn ? "Water feed" : "Eau dessalée", value: `${fmtNum(f.desalinated_water_m3_per_yr, 0)} m³/an` },
        ],
        connectedEdges: ["e_grid_ely", "e_res_ely", "e_bat_ely", "e_desal_ely", "e_ely_h2"],
      },
      {
        id: "hydrogen",
        x: 750,
        y: 144,
        w: 125,
        h: 58,
        rx: 10,
        fill: "#86efac",
        stroke: "#15803d",
        textColor: "#14532d",
        layer: "vectors",
        title: isEn ? "Hydrogen (H2)" : "Hydrogène (H₂)",
        subtitle: isEn ? "Central vector" : "Vecteur central",
        metric: `${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/an`,
        sourceTag: "LCOH Maroc",
        active: true,
        description: isEn
          ? `Intermediate green hydrogen vector (${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/yr) routed either to liquefaction or e-fuel synthesis.`
          : `Vecteur énergétique central (${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/an) orienté vers la liquéfaction H₂ ou la synthèse d'e-fuels.`,
        engineeringDetail: isEn
          ? "Acts as the pivot molecule of the ecosystem: either conditioned/liquefied for direct H₂ supply or reacted with CO₂ / N₂ to synthesize e-fuels."
          : "Constitue le pivot du système : soit purifié et liquéfié pour une livraison H₂, soit combiné avec du CO₂ (ou de l'azote) pour synthétiser des e-fuels.",
        notesDetail: isEn
          ? "Because H₂ has low volumetric energy density at ambient conditions, downstream conversion or compression/liquefaction strongly shapes logistics."
          : "La faible densité énergétique volumétrique de l'hydrogène à pression ambiante rend le stockage et la conversion aval déterminants.",
        keyFigures: [
          { label: isEn ? "Produced H₂" : "H₂ produit", value: `${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/an` },
          { label: isEn ? "Downstream" : "Orientation", value: isEf ? (isEn ? "e-Fuel synthesis" : "Synthèse e-fuels") : (isEn ? "Liquefaction" : "Liquéfaction") },
        ],
        connectedEdges: ["e_ely_h2", "e_h2_liq", "e_h2_efuel"],
      },
      {
        id: "liquefaction",
        x: 910,
        y: 72,
        w: 145,
        h: 60,
        rx: 10,
        fill: "#fb923c",
        stroke: "#c2410c",
        textColor: "#ffffff",
        layer: "vectors",
        title: isEn ? "H2 Liquefaction" : "Liquéfaction H₂",
        subtitle: isEn ? "Cryogenic (-253 °C)" : "Cryogénie (-253 °C)",
        metric: !isEf ? `${fmtNum(f.liquefied_h2_tonnes_per_yr, 0)} t/an` : isEn ? "Standby" : "En veille",
        sourceTag: "BDD_Stockage_v3 · LCOH Maroc",
        active: !isEf,
        description: !isEf
          ? `Liquefies ${fmtNum(f.liquefied_h2_tonnes_per_yr, 0)} t/yr of green H2 for high-density export and maritime/industrial transport.`
          : isEn
            ? "Bypassed in e-fuel pathways where gaseous H2 directly feeds catalytic synthesis."
            : "Contourné dans les filières e-fuels où l'hydrogène gazeux alimente directement le réacteur de synthèse.",
        engineeringDetail: !isEf
          ? "Cools hydrogen down to around −253 °C to increase volumetric density for transport and storage."
          : "Inactif ici : l'hydrogène gazeux est envoyé directement vers l'unité de synthèse d'e-fuels.",
        notesDetail: isEn
          ? "Cryogenic liquefaction requires substantial auxiliary electricity and thermal insulation to minimize boil-off losses."
          : "La liquéfaction cryogénique mobilise une part significative d'électricité auxiliaire et exige une isolation thermique poussée (gestion du boil-off).",
        keyFigures: [
          { label: isEn ? "Liquefied H₂" : "H₂ liquéfié", value: !isEf ? `${fmtNum(f.liquefied_h2_tonnes_per_yr, 0)} t/an` : "0 t/an" },
          { label: isEn ? "Status" : "État", value: !isEf ? (isEn ? "Active" : "Actif") : (isEn ? "Standby" : "En veille") },
        ],
        connectedEdges: ["e_h2_liq", "e_grid_aux_liq", "e_liq_storage"],
      },
      {
        id: "efuel_synth",
        x: 905,
        y: 256,
        w: 160,
        h: 66,
        rx: 10,
        fill: "#fb923c",
        stroke: "#c2410c",
        textColor: "#ffffff",
        layer: "vectors",
        title: isEn ? "e-Fuels Synthesis" : "Synthèse e-fuels",
        subtitle: "e-MeOH · e-DME · e-Kérosène · e-NH₃",
        metric: isEf ? `${fmtNum(f.efuel_produced_tonnes_per_yr, 0)} t/an` : isEn ? "Standby" : "En veille",
        sourceTag: "SHERPA_Data_efuels_v2",
        active: isEf,
        description: isEf
          ? `Synthesizes ${fmtNum(f.efuel_produced_tonnes_per_yr, 0)} t/yr of ${f.target_product} from ${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/yr H2 and ${fmtNum(f.captured_co2_tonnes_per_yr, 0)} t/yr CO2.`
          : isEn
            ? "Bypassed when producing pure liquid green hydrogen."
            : "Contourné lorsque la filière sélectionnée est l'hydrogène vert pur.",
        engineeringDetail: isEf
          ? `Catalytic conversion unit producing ${f.target_product} (${fmtNum(f.efuel_produced_tonnes_per_yr, 0)} t/yr) with auxiliary power (${fmtNum(f.auxiliary_electricity_gwh_per_yr, 1)} GWh/yr).`
          : "Inactif ici : la simulation porte sur la filière hydrogène vert pur.",
        notesDetail: isEf
          ? "Liquid/gaseous e-fuels are easier to store and transport than pure H₂, but add conversion losses and capital/operating costs."
          : "La synthèse d'e-fuels facilite la logistique et l'intégration sectorielle, mais ajoute une étape de conversion avec rendement et coûts associés.",
        keyFigures: [
          { label: isEn ? "e-Fuel output" : "Prod. e-fuel", value: isEf ? `${fmtNum(f.efuel_produced_tonnes_per_yr, 0)} t/an` : "0 t/an" },
          { label: "H₂", value: `${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/an` },
          { label: "CO₂", value: `${fmtNum(f.captured_co2_tonnes_per_yr, 0)} t/an` },
        ],
        connectedEdges: ["e_h2_efuel", "e_dac_efuel", "e_grid_aux_efuel", "e_efuel_storage"],
      },
      {
        id: "h2_storage",
        x: 1095,
        y: 72,
        w: 145,
        h: 60,
        rx: 10,
        fill: "#60a5fa",
        stroke: "#1d4ed8",
        textColor: "#ffffff",
        layer: "vectors",
        title: isEn ? "Liquid H2 Storage" : "Stockage, distribution",
        subtitle: isEn ? "Cryo tanks & terminal" : "H₂ liquide",
        metric: !isEf ? `${fmtNum(f.liquefied_h2_tonnes_per_yr, 0)} t/an` : "—",
        sourceTag: "BDD_Stockage_v3",
        active: !isEf,
        description: isEn
          ? "Cryogenic storage tanks and port distribution terminal for liquid green hydrogen."
          : "Réservoirs cryogéniques et terminal portuaire de distribution d'hydrogène liquide.",
        engineeringDetail: isEn
          ? "Buffers seasonal or shipping dispatch schedules before loading or industrial delivery."
          : "Assure l'interface de stockage tampon et d'expédition/distribution vers les utilisateurs finaux.",
        notesDetail: isEn
          ? "Active only on the Green hydrogen pathway."
          : "Actif uniquement lorsque le produit cible est l'hydrogène vert.",
        keyFigures: [
          { label: isEn ? "Throughput" : "Débit annuel", value: !isEf ? `${fmtNum(f.liquefied_h2_tonnes_per_yr, 0)} t/an` : "—" },
        ],
        connectedEdges: ["e_liq_storage", "e_storage_cons_h2"],
      },
      {
        id: "efuel_storage",
        x: 1095,
        y: 256,
        w: 155,
        h: 66,
        rx: 10,
        fill: "#60a5fa",
        stroke: "#1d4ed8",
        textColor: "#ffffff",
        layer: "vectors",
        title: isEn ? "e-Fuel Distribution" : "Stockage, distribution",
        subtitle: f.target_product,
        metric: isEf ? `${fmtNum(f.efuel_produced_tonnes_per_yr, 0)} t/an` : "—",
        sourceTag: "SHERPA_Data_efuels_v2",
        active: isEf,
        description: isEn
          ? `Storage and export/distribution logistics for ${f.target_product}.`
          : `Stockage et logistique d'exportation ou de distribution locale pour ${f.target_product}.`,
        engineeringDetail: isEn
          ? `Handles tank storage, loading, and dispatch of ${f.target_product} (${fmtNum(f.efuel_produced_tonnes_per_yr, 0)} t/yr).`
          : `Gère le stockage en cuves et la distribution/exportation de ${f.target_product} (${fmtNum(f.efuel_produced_tonnes_per_yr, 0)} t/an).`,
        notesDetail: isEn
          ? "Active only when an e-fuel pathway is selected."
          : "Actif uniquement lorsqu'une filière e-fuel est sélectionnée.",
        keyFigures: [
          { label: isEn ? "Throughput" : "Débit annuel", value: isEf ? `${fmtNum(f.efuel_produced_tonnes_per_yr, 0)} t/an` : "—" },
        ],
        connectedEdges: ["e_efuel_storage", "e_storage_cons_efuel"],
      },
      {
        id: "consumer_h2",
        x: 1278,
        y: 76,
        w: 108,
        h: 52,
        rx: 26,
        fill: "#e2e8f0",
        stroke: "#475569",
        textColor: "#0f172a",
        layer: "vectors",
        title: isEn ? "Consumer" : "Consommateur",
        subtitle: "H₂",
        metric: !isEf ? `${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/an` : "—",
        sourceTag: "LCOH Maroc",
        active: !isEf,
        description: isEn
          ? `End-use industrial and mobility demand (${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/yr).`
          : `Demande finale industrielle, portuaire ou export (${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/an).`,
        engineeringDetail: isEn
          ? "Represents the annual target delivery of green hydrogen to end-users or export terminals."
          : "Représente la livraison annuelle cible d'hydrogène vert vers l'industrie, la mobilité lourde ou l'export.",
        notesDetail: isEn
          ? "Target annual demand drives upstream sizing of electrolysis, water, and power."
          : "La demande annuelle cible pilote le dimensionnement en amont (électrolyse, eau, électricité).",
        keyFigures: [
          { label: isEn ? "Annual target" : "Cible annuelle", value: !isEf ? `${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/an` : "—" },
        ],
        connectedEdges: ["e_storage_cons_h2"],
      },
      {
        id: "consumer_efuel",
        x: 1278,
        y: 263,
        w: 108,
        h: 52,
        rx: 26,
        fill: "#e2e8f0",
        stroke: "#475569",
        textColor: "#0f172a",
        layer: "vectors",
        title: isEn ? "Consumer" : "Consommateur",
        subtitle: f.target_product,
        metric: isEf ? `${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/an` : "—",
        sourceTag: "SHERPA_Data_efuels_v2",
        active: isEf,
        description: isEn
          ? `End-use demand for ${f.target_product} (${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/yr).`
          : `Demande finale en ${f.target_product} (${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/an).`,
        engineeringDetail: isEn
          ? `Final delivery of ${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/yr of ${f.target_product} (marine, aviation, industry, or export).`
          : `Livraison finale de ${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/an de ${f.target_product} (maritime, aviation, industrie ou export).`,
        notesDetail: isEn
          ? `Unit cost in scenario: ${fmtNum(activeArch.cost, 2)} ${activeArch.unit}.`
          : `Coût unitaire dans le scénario : ${fmtNum(activeArch.cost, 2)} ${activeArch.unit}.`,
        keyFigures: [
          { label: isEn ? "Annual target" : "Cible annuelle", value: isEf ? `${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/an` : "—" },
          { label: isEn ? "Unit cost" : "Coût unitaire", value: `${fmtNum(activeArch.cost, 2)} ${activeArch.unit}` },
        ],
        connectedEdges: ["e_storage_cons_efuel"],
      },
    ];
  }, [f, isEf, elyMw, resMw, pvMw, windMw, pvGwh, windGwh, solarShare, windShare, storageH, desalPct, flhHours, lcoeVal, activeArch, isEn]);

  const edges: EdgeSpec[] = useMemo(() => {
    if (!f) return [];
    const wRes = scaleWidth(f.res_electricity_gwh_per_yr, 600);
    const wGrid = scaleWidth(f.grid_electricity_gwh_per_yr, 250);
    const wWater = scaleWidth(f.desalinated_water_m3_per_yr, 800000);
    const wCo2 = scaleWidth(f.captured_co2_tonnes_per_yr, 140000);
    const wH2 = scaleWidth(f.h2_produced_tonnes_per_yr, 30000);
    const wOut = scaleWidth(f.consumer_demand_tonnes_per_yr, 100000);

    return [
      {
        id: "e_sun_res",
        d: "M 170 184 L 205 184",
        stroke: "#eab308",
        width: wRes,
        active: true,
        layer: "electricity",
        from: "sun_wind",
        to: "res_gen",
      },
      {
        id: "e_res_bat",
        d: "M 350 172 L 390 172",
        stroke: "#eab308",
        width: wRes,
        active: true,
        layer: "electricity",
        label: isEn ? "electricity" : "électricité",
        labelX: 370,
        labelY: 161,
        labelW: 66,
        from: "res_gen",
        to: "battery",
      },
      {
        id: "e_res_ely",
        d: "M 350 194 L 370 194 L 370 220 L 555 220 L 555 186 L 575 186",
        stroke: "#ca8a04",
        width: Math.max(2, wRes * 0.8),
        active: true,
        layer: "electricity",
        from: "res_gen",
        to: "electrolyzer",
      },
      {
        id: "e_bat_ely",
        d: "M 530 172 L 575 172",
        stroke: "#d97706",
        width: wRes,
        active: true,
        layer: "electricity",
        label: `${fmtNum(f.res_electricity_gwh_per_yr, 0)} GWh`,
        labelX: 553,
        labelY: 158,
        labelW: 64,
        from: "battery",
        to: "electrolyzer",
      },
      {
        id: "e_grid_ely",
        d: "M 340 102 L 605 102 L 605 140",
        stroke: "#f59e0b",
        width: wGrid,
        active: true,
        layer: "electricity",
        label: `${fmtNum(f.grid_electricity_gwh_per_yr, 1)} GWh/an`,
        labelX: 472,
        labelY: 94,
        labelW: 86,
        from: "grid",
        to: "electrolyzer",
      },
      {
        id: "e_grid_aux_liq",
        d: "M 340 84 L 910 84",
        stroke: "#64748b",
        width: 1.8,
        dashed: true,
        active: !isEf,
        layer: "electricity",
        label: isEn ? "auxiliary electricity" : "électricité auxiliaire",
        labelX: 630,
        labelY: 76,
        labelW: 106,
        from: "grid",
        to: "liquefaction",
      },
      {
        id: "e_grid_aux_efuel",
        d: "M 275 124 L 275 239 L 940 239 L 940 256",
        stroke: "#64748b",
        width: 1.8,
        dashed: true,
        active: isEf,
        layer: "electricity",
        label: `${fmtNum(f.auxiliary_electricity_gwh_per_yr, 1)} GWh aux.`,
        labelX: 660,
        labelY: 232,
        labelW: 92,
        from: "grid",
        to: "efuel_synth",
      },
      {
        id: "e_sea_desal",
        d: "M 140 289 L 185 289",
        stroke: "#0284c7",
        width: wWater,
        active: true,
        layer: "water_co2",
        from: "seawater",
        to: "desal",
      },
      {
        id: "e_desal_ely",
        d: "M 330 289 L 645 289 L 645 206",
        stroke: "#0284c7",
        width: wWater,
        active: true,
        layer: "water_co2",
        label: `${fmtNum(f.desalinated_water_m3_per_yr, 0)} m³/an`,
        labelX: 490,
        labelY: 281,
        labelW: 86,
        from: "desal",
        to: "electrolyzer",
      },
      {
        id: "e_air_dac",
        d: "M 140 395 L 295 395",
        stroke: "#0284c7",
        width: wCo2,
        active: isEf,
        layer: "water_co2",
        label: "CO₂",
        labelX: 218,
        labelY: 387,
        labelW: 48,
        from: "air",
        to: "dac",
      },
      {
        id: "e_dac_efuel",
        d: "M 460 395 L 980 395 L 980 322",
        stroke: "#0284c7",
        width: wCo2,
        active: isEf,
        layer: "water_co2",
        label: isEf ? `${fmtNum(f.captured_co2_tonnes_per_yr, 0)} t CO₂/an` : "CO₂",
        labelX: 725,
        labelY: 386,
        labelW: 92,
        from: "dac",
        to: "efuel_synth",
      },
      {
        id: "e_ely_h2",
        d: "M 720 173 L 750 173",
        stroke: "#16a34a",
        width: wH2,
        active: true,
        layer: "vectors",
        from: "electrolyzer",
        to: "hydrogen",
      },
      {
        id: "e_h2_liq",
        d: "M 875 162 L 892 162 L 892 112 L 910 112",
        stroke: "#16a34a",
        width: wH2,
        active: !isEf,
        layer: "vectors",
        label: !isEf ? `${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t H₂` : undefined,
        labelX: 862,
        labelY: 102,
        labelW: 72,
        from: "hydrogen",
        to: "liquefaction",
      },
      {
        id: "e_h2_efuel",
        d: "M 875 184 L 890 184 L 890 286 L 905 286",
        stroke: "#16a34a",
        width: wH2,
        active: isEf,
        layer: "vectors",
        label: isEf ? `${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t H₂` : undefined,
        labelX: 858,
        labelY: 312,
        labelW: 72,
        from: "hydrogen",
        to: "efuel_synth",
      },
      {
        id: "e_liq_storage",
        d: "M 1055 102 L 1095 102",
        stroke: "#ea580c",
        width: wOut,
        active: !isEf,
        layer: "vectors",
        label: isEn ? "liquid H₂" : "H₂ liquide",
        labelX: 1075,
        labelY: 92,
        labelW: 64,
        from: "liquefaction",
        to: "h2_storage",
      },
      {
        id: "e_storage_cons_h2",
        d: "M 1240 102 L 1278 102",
        stroke: "#2563eb",
        width: wOut,
        active: !isEf,
        layer: "vectors",
        from: "h2_storage",
        to: "consumer_h2",
      },
      {
        id: "e_efuel_storage",
        d: "M 1065 289 L 1095 289",
        stroke: "#ea580c",
        width: wOut,
        active: isEf,
        layer: "vectors",
        from: "efuel_synth",
        to: "efuel_storage",
      },
      {
        id: "e_storage_cons_efuel",
        d: "M 1250 289 L 1278 289",
        stroke: "#2563eb",
        width: wOut,
        active: isEf,
        layer: "vectors",
        from: "efuel_storage",
        to: "consumer_efuel",
      },
    ];
  }, [f, isEf, isEn]);

  if (!activeArch || !f) {
    return null;
  }

  const focusedNodeId = hoveredNodeId ?? selectedNodeId;
  const focusedNode = nodes.find((n) => n.id === focusedNodeId) ?? nodes[0];
  const highlightedEdges = new Set(focusedNode?.connectedEdges ?? []);

  const layerButtons: { id: LayerFilter; label: string }[] = [
    { id: "all", label: isEn ? "All layers" : "Tous les flux" },
    { id: "electricity", label: isEn ? "⚡ Electricity" : "⚡ Électricité" },
    { id: "water_co2", label: isEn ? "💧 Water & CO₂" : "💧 Eau & CO₂" },
    { id: "vectors", label: isEn ? "🧪 H₂ & e-Fuels" : "🧪 Vecteurs H₂ / e-Fuels" },
  ];

  const detailTabs: { id: NodeDetailTab; label: string }[] = [
    { id: "overview", label: isEn ? "Overview" : "Aperçu" },
    { id: "engineering", label: isEn ? "Role & balances" : "Rôle & bilans" },
    { id: "notes", label: isEn ? "Assumptions & notes" : "Hypothèses & limites" },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <style>{`
        @keyframes sherpaFlowDash {
          to {
            stroke-dashoffset: -28;
          }
        }
        .sherpa-flow-animated {
          stroke-dasharray: 7 7;
          animation: sherpaFlowDash 1.15s linear infinite;
        }
      `}</style>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
          padding: "10px 12px",
          background: "#f8fafc",
          borderRadius: 12,
          border: "1px solid #e2e8f0",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: "#475569", marginRight: 2 }}>
            {isEn ? "Architecture:" : "Architecture :"}
          </span>
          {architectures.map((arch) => {
            const isSel = arch.id === activeArch.id;
            return (
              <button
                key={arch.id}
                type="button"
                onMouseEnter={() => setHoveredArchId(arch.id)}
                onMouseLeave={() => setHoveredArchId(null)}
                onClick={() => onSelectArch?.(arch.id)}
                style={{
                  fontSize: 11.5,
                  fontWeight: isSel ? 700 : 500,
                  padding: "5px 11px",
                  borderRadius: 999,
                  cursor: "pointer",
                  background: isSel ? arch.color : "#ffffff",
                  border: `1.5px solid ${arch.color}`,
                  color: isSel ? "#ffffff" : "#0f172a",
                  transition: "all 0.15s ease",
                }}
              >
                #{arch.rank} {arch.badge}
              </button>
            );
          })}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {layerButtons.map((btn) => {
            const active = layerFilter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setLayerFilter(btn.id)}
                style={{
                  fontSize: 11,
                  fontWeight: active ? 700 : 500,
                  padding: "4px 9px",
                  borderRadius: 8,
                  cursor: "pointer",
                  background: active ? "#0f172a" : "#ffffff",
                  color: active ? "#ffffff" : "#334155",
                  border: "1px solid #cbd5e1",
                }}
              >
                {btn.label}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setAnimateFlows((v) => !v)}
            style={{
              fontSize: 11,
              fontWeight: 600,
              padding: "4px 9px",
              borderRadius: 8,
              cursor: "pointer",
              background: animateFlows ? "#ecfdf5" : "#ffffff",
              color: animateFlows ? "#047857" : "#475569",
              border: `1px solid ${animateFlows ? "#a7f3d0" : "#cbd5e1"}`,
            }}
          >
            {animateFlows ? (isEn ? "▶ Flow on" : "▶ Flux animés") : isEn ? "⏸ Paused" : "⏸ Pause"}
          </button>

          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              background: "#ffffff",
              border: "1px solid #cbd5e1",
              borderRadius: 8,
              overflow: "hidden",
            }}
          >
            <button
              type="button"
              onClick={() => setZoomPct((z) => Math.max(85, z - 10))}
              style={{ border: "none", background: "transparent", padding: "3px 7px", cursor: "pointer", fontWeight: 700 }}
              title="Zoom -"
            >
              −
            </button>
            <span style={{ fontSize: 11, fontWeight: 600, padding: "0 5px", color: "#334155" }}>{zoomPct}%</span>
            <button
              type="button"
              onClick={() => setZoomPct((z) => Math.min(130, z + 10))}
              style={{ border: "none", background: "transparent", padding: "3px 7px", cursor: "pointer", fontWeight: 700 }}
              title="Zoom +"
            >
              +
            </button>
          </div>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(165px, 1fr))",
          gap: 10,
        }}
      >
        {[
          {
            icon: "⚡",
            label: isEn ? "Renewable Power" : "Électricité EnR",
            val: `${fmtNum(f.res_electricity_gwh_per_yr, 1)} GWh/an`,
            sub:
              pvGwh != null && windGwh != null
                ? `PV ~${fmtNum(pvGwh, 1)} · ${isEn ? "Wind" : "Éol."} ~${fmtNum(windGwh, 1)} GWh/an`
                : `${isEn ? "Grid + aux." : "Réseau + aux."}: ${fmtNum(f.grid_electricity_gwh_per_yr + f.auxiliary_electricity_gwh_per_yr, 1)} GWh/an`,
          },
          {
            icon: "🔋",
            label: isEn ? "Stationary Battery" : "Batterie stationnaire",
            val: `${fmtNum(f.battery_storage_mwh, 1)} MWh`,
            sub: storageH ? `${storageH} h ${isEn ? "buffer" : "autonomie"}` : "Li-ion · Na-ion",
          },
          {
            icon: "💧",
            label: isEn ? "Desalinated Water" : "Eau dessalée",
            val: `${fmtNum(f.desalinated_water_m3_per_yr, 0)} m³/an`,
            sub: desalPct != null ? `${desalPct}% ${isEn ? "desalinated" : "dessalement"}` : "RO · thermique",
          },
          {
            icon: "🟢",
            label: isEn ? "Green H2 Produced" : "Hydrogène (H₂) produit",
            val: `${fmtNum(f.h2_produced_tonnes_per_yr, 0)} t/an`,
            sub: elyMw != null ? `${fmtNum(elyMw, 1)} MW ${isEn ? "electrolyzer" : "électrolyseur"}` : "Alcalin · PEM · SOEC",
          },
          {
            icon: isEf ? "🌫️" : "❄️",
            label: isEf ? (isEn ? "CO2 Captured" : "CO₂ capté") : isEn ? "Liquefied H2" : "H₂ liquéfié",
            val: isEf
              ? `${fmtNum(f.captured_co2_tonnes_per_yr, 0)} t/an`
              : `${fmtNum(f.liquefied_h2_tonnes_per_yr, 0)} t/an`,
            sub: `${isEn ? "Output" : "Livraison"}: ${fmtNum(f.consumer_demand_tonnes_per_yr, 0)} t/an`,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            style={{
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              padding: "9px 12px",
            }}
          >
            <div style={{ fontSize: 11, color: "#64748b", fontWeight: 600 }}>
              {kpi.icon} {kpi.label}
            </div>
            <div style={{ fontSize: 14.5, fontWeight: 800, color: "#0f172a", marginTop: 2 }}>{kpi.val}</div>
            <div style={{ fontSize: 10.5, color: "#64748b", marginTop: 1 }}>{kpi.sub}</div>
          </div>
        ))}
      </div>

      <div
        style={{
          background: "#ffffff",
          border: "1px solid #cbd5e1",
          borderRadius: 12,
          padding: 10,
          overflowX: "auto",
        }}
      >
        <div style={{ width: `${zoomPct}%`, minWidth: 940, transition: "width 0.15s ease" }}>
          <svg viewBox="0 0 1400 445" style={{ width: "100%", height: "auto", display: "block" }}>
            <defs>
              <pattern id="sherpa-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#f1f5f9" strokeWidth="1" />
              </pattern>
              <marker
                id="arrow-active"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#334155" />
              </marker>
              <filter id="node-shadow" x="-10%" y="-10%" width="120%" height="125%">
                <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#0f172a" floodOpacity="0.12" />
              </filter>
            </defs>

            <rect x="0" y="0" width="1400" height="445" rx="10" fill="url(#sherpa-grid)" />
            <rect x="20" y="12" width="1360" height="34" rx="8" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1" />
            <text x="700" y="34" textAnchor="middle" fontSize="13.5" fontWeight="700" fill="#1e293b">
              {isEn
                ? `Decarbonized Energy Ecosystem Flow Map — ${f.target_product} (#${activeArch.rank} ${activeArch.badge})`
                : `Cartographie des flux de l'écosystème énergétique décarboné — ${f.target_product} (#${activeArch.rank} ${activeArch.badge})`}
            </text>

            <g fill="none">
              {edges.map((edge) => {
                const layerMatch = layerFilter === "all" || edge.layer === layerFilter;
                const isConnected = highlightedEdges.has(edge.id);
                const baseOpacity = !edge.active ? 0.16 : !layerMatch ? 0.2 : isConnected ? 1 : 0.78;

                return (
                  <g key={edge.id} style={{ opacity: baseOpacity, transition: "opacity 0.2s ease" }}>
                    {isConnected && edge.active && (
                      <path
                        d={edge.d}
                        stroke={activeArch.color}
                        strokeWidth={edge.width + 4}
                        strokeOpacity={0.25}
                        strokeLinecap="round"
                      />
                    )}

                    <path
                      d={edge.d}
                      stroke={edge.stroke}
                      strokeWidth={edge.width}
                      strokeDasharray={edge.dashed ? "6 4" : undefined}
                      markerEnd="url(#arrow-active)"
                    />

                    {animateFlows && edge.active && layerMatch && !edge.dashed && (
                      <path
                        d={edge.d}
                        stroke="#ffffff"
                        strokeWidth={Math.max(1.2, edge.width * 0.42)}
                        strokeOpacity={0.85}
                        className="sherpa-flow-animated"
                      />
                    )}

                    {edge.label && edge.labelX != null && edge.labelY != null && (() => {
                      const lw = edge.labelW ?? 88;
                      return (
                        <g>
                          <rect
                            x={edge.labelX - lw / 2}
                            y={edge.labelY - 10}
                            width={lw}
                            height={15}
                            rx="4"
                            fill="#ffffff"
                            fillOpacity="0.95"
                            stroke="#cbd5e1"
                            strokeWidth="0.7"
                          />
                          <text
                            x={edge.labelX}
                            y={edge.labelY + 1}
                            textAnchor="middle"
                            fontSize="9.2"
                            fontWeight="700"
                            fill="#1e293b"
                          >
                            {edge.label}
                          </text>
                        </g>
                      );
                    })()}
                  </g>
                );
              })}
            </g>

            {nodes.map((node) => {
              const isSelected = node.id === selectedNodeId;
              const isHovered = node.id === hoveredNodeId;
              const layerMatch = layerFilter === "all" || node.layer === layerFilter;
              const nodeOpacity = !node.active ? 0.34 : !layerMatch ? 0.35 : 1;

              return (
                <g
                  key={node.id}
                  onClick={() => {
                    setSelectedNodeId(node.id);
                    setDetailTab("engineering");
                  }}
                  onMouseEnter={() => setHoveredNodeId(node.id)}
                  onMouseLeave={() => setHoveredNodeId(null)}
                  style={{
                    cursor: "pointer",
                    opacity: nodeOpacity,
                    transition: "opacity 0.2s ease",
                  }}
                >
                  {(isSelected || isHovered) && (
                    <rect
                      x={node.x - 4}
                      y={node.y - 4}
                      width={node.w + 8}
                      height={node.h + 8}
                      rx={(node.rx ?? 10) + 3}
                      fill="none"
                      stroke={activeArch.color}
                      strokeWidth={isSelected ? 2.6 : 1.8}
                    />
                  )}

                  <rect
                    x={node.x}
                    y={node.y}
                    width={node.w}
                    height={node.h}
                    rx={node.rx ?? 10}
                    fill={node.fill}
                    stroke={node.stroke}
                    strokeWidth={isSelected ? 2.2 : 1.4}
                    filter="url(#node-shadow)"
                  />

                  <text
                    x={node.x + node.w / 2}
                    y={node.y + (node.subtitle ? 18 : 24)}
                    textAnchor="middle"
                    fontSize="10.2"
                    fontWeight="700"
                    fill={node.textColor}
                  >
                    {node.title}
                  </text>

                  {node.subtitle && (
                    <text
                      x={node.x + node.w / 2}
                      y={node.y + 31}
                      textAnchor="middle"
                      fontSize="7.5"
                      fill={node.textColor}
                      opacity={0.94}
                    >
                      {node.subtitle}
                    </text>
                  )}

                  <text
                    x={node.x + node.w / 2}
                    y={node.y + node.h - 9}
                    textAnchor="middle"
                    fontSize="9.4"
                    fontWeight="800"
                    fill={node.textColor}
                  >
                    {node.metric}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {focusedNode && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 12,
            padding: "14px 16px",
            borderRadius: 12,
            background: "#f8fafc",
            border: `1.5px solid ${activeArch.color}`,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span
                style={{
                  display: "inline-block",
                  width: 11,
                  height: 11,
                  borderRadius: "50%",
                  background: focusedNode.stroke,
                }}
              />
              <strong style={{ fontSize: 14, color: "#0f172a" }}>{focusedNode.title}</strong>
              {focusedNode.subtitle && (
                <span style={{ fontSize: 11.5, color: "#64748b" }}>({focusedNode.subtitle})</span>
              )}
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: "2px 8px",
                  borderRadius: 999,
                  background: focusedNode.active ? "#dcfce7" : "#e2e8f0",
                  color: focusedNode.active ? "#166534" : "#475569",
                }}
              >
                {focusedNode.active
                  ? isEn
                    ? "Active in scenario"
                    : "Actif dans le scénario"
                  : isEn
                    ? "Inactive branch"
                    : "Branche inactive"}
              </span>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: "2px 8px",
                  borderRadius: 999,
                  background: "#e0f2fe",
                  color: "#0369a1",
                }}
              >
                {isEn ? "Source:" : "Source :"} {focusedNode.sourceTag}
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              {detailTabs.map((tab) => {
                const isActiveTab = detailTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDetailTab(tab.id)}
                    style={{
                      fontSize: 11,
                      fontWeight: isActiveTab ? 700 : 500,
                      padding: "4px 10px",
                      borderRadius: 8,
                      cursor: "pointer",
                      background: isActiveTab ? activeArch.color : "#ffffff",
                      color: isActiveTab ? "#ffffff" : "#334155",
                      border: `1px solid ${isActiveTab ? activeArch.color : "#cbd5e1"}`,
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}

              <div
                style={{
                  background: "#ffffff",
                  border: "1px solid #cbd5e1",
                  borderRadius: 10,
                  padding: "5px 12px",
                  textAlign: "right",
                  marginLeft: 4,
                }}
              >
                <div style={{ fontSize: 10, color: "#64748b", fontWeight: 600 }}>
                  {isEn ? "Sizing / flow" : "Dimensionnement / flux"}
                </div>
                <div style={{ fontSize: 14, fontWeight: 800, color: activeArch.color }}>{focusedNode.metric}</div>
              </div>
            </div>
          </div>

          {detailTab === "overview" && (
            <p style={{ margin: 0, fontSize: 12.5, color: "#334155", lineHeight: 1.5 }}>
              {focusedNode.description}
            </p>
          )}

          {detailTab === "engineering" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <p style={{ margin: 0, fontSize: 12.5, color: "#334155", lineHeight: 1.5 }}>
                {focusedNode.engineeringDetail}
              </p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                  gap: 8,
                }}
              >
                {focusedNode.keyFigures.map((fig) => (
                  <div
                    key={fig.label}
                    style={{
                      background: "#ffffff",
                      border: "1px solid #e2e8f0",
                      borderRadius: 8,
                      padding: "7px 10px",
                    }}
                  >
                    <div style={{ fontSize: 10.5, color: "#64748b", fontWeight: 600 }}>{fig.label}</div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a", marginTop: 1 }}>{fig.value}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {detailTab === "notes" && (
            <p style={{ margin: 0, fontSize: 12.5, color: "#334155", lineHeight: 1.5 }}>
              {focusedNode.notesDetail}
            </p>
          )}
        </div>
      )}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          padding: "8px 12px",
          borderRadius: 10,
          background: "#f1f5f9",
          border: "1px solid #e2e8f0",
          fontSize: 11,
          color: "#334155",
        }}
      >
        <div>
          <strong>
            {isEn ? "Data sources (sherpa_master_db.json):" : "Sources mobilisées (sherpa_master_db.json) :"}
          </strong>{" "}
          PVGIS (2005–2023) · Global Wind Atlas · LCOH Maroc · BDD_Stockage_v3 · BDD_Dessalement_v6 · SHERPA_Data_efuels_v2
        </div>
        {focusedNode && (
          <span
            style={{
              background: "#ffffff",
              border: "1px solid #cbd5e1",
              borderRadius: 999,
              padding: "2px 9px",
              fontWeight: 700,
              color: "#047857",
            }}
          >
            {isEn ? "Node source:" : "Source bloc :"} {focusedNode.sourceTag}
          </span>
        )}
      </div>
    </div>
  );
}