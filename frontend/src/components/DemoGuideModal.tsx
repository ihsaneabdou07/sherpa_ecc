import { useState } from "react";
import type { Lang } from "../i18n/translations";

export interface DemoStepPreset {
  stepNumber: number;
  titleFr: string;
  titleEn: string;
  actionFr: string;
  actionEn: string;
  messageFr: string;
  messageEn: string;
  apply?: {
    region?: string;
    city?: string;
    targetProduct?: string;
    production?: number;
    carbonPrice?: string;
    maxCost?: string;
    tab?: "architectures" | "cartography" | "comparator";
    runSimulation?: boolean;
    openComparator?: boolean;
  };
}

const DEMO_STEPS: DemoStepPreset[] = [
  {
    stepNumber: 1,
    titleFr: "1. Projet & gisement local (Dakhla — e-Méthanol)",
    titleEn: "1. Project & local resource (Dakhla — e-Methanol)",
    actionFr:
      "Sélectionne Dakhla (Dakhla-Oued Eddahab), fixe le produit cible sur e-Méthanol et la production à 100 000 t/an, avec un prix CO₂ de 30 €/t et un seuil de coût max de 1,30.",
    actionEn:
      "Selects Dakhla (Dakhla-Oued Eddahab), sets target product to e-Methanol and annual output to 100,000 t/yr, with a €30/t CO₂ price and a 1.30 max cost cap.",
    messageFr:
      "Le moteur croise les potentiels solaires et éoliens locaux avec vos contraintes économiques et environnementales.",
    messageEn:
      "The engine combines local solar/wind resources with your economic and environmental constraints.",
    apply: {
      region: "Dakhla-Oued Eddahab",
      city: "Dakhla",
      targetProduct: "e-Methanol",
      production: 100000,
      carbonPrice: "30",
      maxCost: "1.30",
      tab: "architectures",
      runSimulation: true,
    },
  },
  {
    stepNumber: 2,
    titleFr: "2. Lecture des 4 critères & architectures recommandées",
    titleEn: "2. Reading the 4 criteria & recommended architectures",
    actionFr:
      "Observez le bandeau des 4 critères (Coût, Ressources, Fiabilité & Disponibilité, Production) puis comparez les cartes #1 Best overall, #2 Lowest cost et #3 Lowest CO2.",
    actionEn:
      "Review the 4-criteria summary banner (Cost, Resources, Reliability & Availability, Production) and compare #1 Best overall, #2 Lowest cost, and #3 Lowest CO2.",
    messageFr:
      "Cliquez sur « Détails & graphes » sur une carte pour inspecter la décomposition des coûts et le front de Pareto.",
    messageEn:
      "Click “View details & charts” on any card to inspect the cost breakdown and Pareto front.",
    apply: {
      tab: "architectures",
      runSimulation: false,
    },
  },
  {
    stepNumber: 3,
    titleFr: "3. Cartographie des flux physiques (vue grand format)",
    titleEn: "3. Ecosystem flow mapping (full view)",
    actionFr:
      "Bascule sur l'onglet Cartographie pour visualiser les flux d'électricité EnR/réseau, d'eau dessalée, d'électrolyse et de synthèse e-Fuel, et tester d'autres produits cibles.",
    actionEn:
      "Switches to the Cartography tab to inspect RES/grid power, desalination water, electrolysis, and e-Fuel synthesis flows, and test other target products.",
    messageFr:
      "Chaque bloc du schéma est interactif : cliquez dessus pour ouvrir l'inspecteur détaillé (Aperçu, Rôle & bilans, Hypothèses & limites).",
    messageEn:
      "Every diagram block is interactive: click it to open the detailed inspector (Overview, Role & balances, Assumptions & limits).",
    apply: {
      tab: "cartography",
      runSimulation: false,
    },
  },
  {
    stepNumber: 4,
    titleFr: "4. Import d'un fichier Excel (.xlsx) & mise à jour",
    titleEn: "4. Excel (.xlsx) import & live recalculation",
    actionFr:
      "Préparez un fichier .xlsx avec une colonne clé (ex. city = Dakhla) et des colonnes comme flh_res_hours ou lcoe, choisissez « Fusionner (par clé) », puis cliquez sur « Importer Excel (.xlsx) ».",
    actionEn:
      "Prepare an .xlsx file with a key column (e.g. city = Dakhla) and columns like flh_res_hours or lcoe, pick “Merge (by key)”, and click “Import Excel (.xlsx)”.",
    messageFr:
      "Les données importées mettent à jour la base, vident le cache et relancent automatiquement le calcul.",
    messageEn:
      "Imported data updates the database, clears the cache, and automatically recalculates results.",
    apply: {
      tab: "architectures",
      runSimulation: false,
    },
  },
  {
    stepNumber: 5,
    titleFr: "5. Comparateur multi-scénarios (Maroc vs International)",
    titleEn: "5. Multi-scenario comparator (Morocco vs International)",
    actionFr:
      "Ouvre l'onglet Scénarios et lance la comparaison entre plusieurs configurations (ex. Dakhla, Jorf Lasfar et un Hub International) sur 2 ou 3 scénarios.",
    actionEn:
      "Opens the Scenarios tab and runs a comparison across configurations (e.g. Dakhla, Jorf Lasfar, and an International Hub) with 2 or 3 scenarios.",
    messageFr:
      "Utilisez « Charger projet courant dans #1 » pour comparer votre configuration active avec d'autres contextes.",
    messageEn:
      "Use “Load current into #1” to benchmark your active project against alternative setups.",
    apply: {
      tab: "comparator",
      openComparator: true,
    },
  },
  {
    stepNumber: 6,
    titleFr: "6. Assistant IA & export du rapport (.xlsx / .json)",
    titleEn: "6. AI Assistant & report export (.xlsx / .json)",
    actionFr:
      "Revenez sur la vue principale pour interroger l'Assistant IA sur les arbitrages d'architectures, puis exportez vos résultats en Excel (.xlsx) ou JSON.",
    actionEn:
      "Return to the main view to ask the AI Assistant about architecture trade-offs, then export results to Excel (.xlsx) or JSON.",
    messageFr:
      "Les exports intègrent les paramètres actifs, les architectures évaluées et les courbes associées.",
    messageEn:
      "Exports include active parameters, evaluated architectures, and associated curves.",
    apply: {
      tab: "architectures",
      runSimulation: false,
    },
  },
];

interface DemoGuideModalProps {
  lang: Lang;
  onClose: () => void;
  onApplyStep: (preset: DemoStepPreset["apply"]) => void;
}

export function DemoGuideModal({ lang, onClose, onApplyStep }: DemoGuideModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const current = DEMO_STEPS[stepIndex];
  const isEn = lang === "en";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? "Interactive demo guide" : "Guide de démonstration"}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 1000,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 620,
          background: "#ffffff",
          borderRadius: 16,
          border: "1px solid #cbd5e1",
          boxShadow: "0 20px 45px rgba(15, 23, 42, 0.25)",
          overflow: "hidden",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: "14px 18px",
            background: "#f8fafc",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
          }}
        >
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#047857", textTransform: "uppercase" }}>
              {isEn ? "Guided Platform Demo" : "Démo guidée de la plateforme"} · {stepIndex + 1}/{DEMO_STEPS.length}
            </div>
            <h3 style={{ margin: "2px 0 0", fontSize: 15.5, color: "#0f172a" }}>
              {isEn ? current.titleEn : current.titleFr}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? "Close" : "Fermer"}
            style={{
              background: "#fff",
              border: "1px solid #cbd5e1",
              borderRadius: 8,
              width: 30,
              height: 30,
              cursor: "pointer",
              fontWeight: 700,
              color: "#334155",
            }}
          >
            ✕
          </button>
        </div>

        <div style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12, fontSize: 13 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {DEMO_STEPS.map((s, idx) => (
              <button
                key={s.stepNumber}
                type="button"
                onClick={() => setStepIndex(idx)}
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  border: idx === stepIndex ? "1px solid #059669" : "1px solid #cbd5e1",
                  background: idx === stepIndex ? "#ecfdf5" : "#f8fafc",
                  color: idx === stepIndex ? "#047857" : "#475569",
                  fontWeight: idx === stepIndex ? 700 : 500,
                  fontSize: 11.5,
                  cursor: "pointer",
                }}
              >
                {isEn ? `Step ${s.stepNumber}` : `Étape ${s.stepNumber}`}
              </button>
            ))}
          </div>

          <div
            style={{
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              padding: 12,
              lineHeight: 1.5,
            }}
          >
            <div style={{ fontWeight: 700, color: "#0f172a", marginBottom: 4 }}>
              {isEn ? "Action to perform:" : "Action à réaliser :"}
            </div>
            <div style={{ color: "#334155" }}>{isEn ? current.actionEn : current.actionFr}</div>
          </div>

          <div
            style={{
              background: "#eff6ff",
              border: "1px solid #bfdbfe",
              borderRadius: 10,
              padding: 12,
              lineHeight: 1.5,
              color: "#1e3a8a",
            }}
          >
            <strong>💡 {isEn ? "Key takeaway:" : "Point clé :"} </strong>
            {isEn ? current.messageEn : current.messageFr}
          </div>

          {current.apply && (
            <div>
              <button
                type="button"
                onClick={() => {
                  onApplyStep(current.apply);
                  onClose();
                }}
                style={{
                  width: "100%",
                  background: "#059669",
                  color: "#fff",
                  border: "none",
                  borderRadius: 10,
                  padding: "10px 14px",
                  fontWeight: 700,
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                ▶{" "}
                {isEn
                  ? "Apply this demo step to the studio"
                  : "Appliquer cette étape dans le studio"}
              </button>
            </div>
          )}
        </div>

        <div
          style={{
            padding: "12px 18px",
            background: "#f8fafc",
            borderTop: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            style={{
              padding: "7px 12px",
              borderRadius: 8,
              border: "1px solid #cbd5e1",
              background: stepIndex === 0 ? "#f1f5f9" : "#fff",
              color: stepIndex === 0 ? "#94a3b8" : "#0f172a",
              fontWeight: 600,
              fontSize: 12,
              cursor: stepIndex === 0 ? "not-allowed" : "pointer",
            }}
          >
            ← {isEn ? "Previous" : "Précédent"}
          </button>

          {stepIndex < DEMO_STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(DEMO_STEPS.length - 1, i + 1))}
              style={{
                padding: "7px 14px",
                borderRadius: 8,
                border: "none",
                background: "#0f172a",
                color: "#fff",
                fontWeight: 600,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              {isEn ? "Next" : "Suivant"} →
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: "7px 14px",
                borderRadius: 8,
                border: "none",
                background: "#047857",
                color: "#fff",
                fontWeight: 700,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              ✓ {isEn ? "Finish demo" : "Terminer la démo"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}