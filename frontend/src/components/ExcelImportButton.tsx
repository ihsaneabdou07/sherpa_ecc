import { useRef, useState } from "react";

interface ExcelImportButtonProps {
  onImported?: () => void | Promise<void>;
  defaultSection?: string;
  apiBaseUrl?: string;
}

export function ExcelImportButton({
  onImported,
  defaultSection = "custom_tables",
  apiBaseUrl,
}: ExcelImportButtonProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<"merge" | "replace_section" | "append">("merge");
  const [keyColumn, setKeyColumn] = useState<string>("id");
  const [uploading, setUploading] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const resolvedApiBase =
    apiBaseUrl ??
    (import.meta.env?.VITE_API_URL as string | undefined) ??
    "http://localhost:8000";

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setFeedback(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("target_section", defaultSection);
      formData.append("mode", mode);
      formData.append("key_column", keyColumn);

      const base = resolvedApiBase.replace(/\/+$/, "");
      const res = await fetch(`${base}/data/import-excel`, {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Échec de l'importation Excel");
      }

      setFeedback({
        type: "ok",
        msg: `Importé (${data.imported_rows} lignes · onglets : ${data.sheets.join(", ")})`,
      });

      await onImported?.();
    } catch (err) {
      setFeedback({
        type: "err",
        msg: err instanceof Error ? err.message : "Erreur lors de l'import",
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <select
        value={mode}
        onChange={(e) => setMode(e.target.value as "merge" | "replace_section" | "append")}
        style={{
          fontSize: 11.5,
          padding: "5px 8px",
          borderRadius: 8,
          border: "1px solid #cbd5e1",
          background: "#ffffff",
          color: "#0f172a",
        }}
        title="Mode d'intégration des données"
      >
        <option value="merge">Fusionner (par clé)</option>
        <option value="append">Ajouter à la suite</option>
        <option value="replace_section">Remplacer l'onglet</option>
      </select>

      {mode === "merge" && (
        <input
          type="text"
          value={keyColumn}
          onChange={(e) => setKeyColumn(e.target.value)}
          placeholder="Clé (ex: id)"
          style={{
            width: 78,
            fontSize: 11.5,
            padding: "5px 8px",
            borderRadius: 8,
            border: "1px solid #cbd5e1",
            background: "#ffffff",
          }}
          title="Nom de colonne servant de clé de fusion"
        />
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls"
        onChange={handleFileChange}
        style={{ display: "none" }}
      />

      <button
        type="button"
        disabled={uploading}
        onClick={() => fileInputRef.current?.click()}
        style={{
          fontSize: 12,
          fontWeight: 700,
          padding: "6px 12px",
          borderRadius: 9,
          border: "1px solid #0284c7",
          background: uploading ? "#e0f2fe" : "#f0f9ff",
          color: "#0369a1",
          cursor: uploading ? "wait" : "pointer",
        }}
      >
        {uploading ? "⏳ Import..." : "📥 Importer Excel (.xlsx)"}
      </button>

      {feedback && (
        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            padding: "3px 8px",
            borderRadius: 999,
            background: feedback.type === "ok" ? "#dcfce7" : "#fee2e2",
            color: feedback.type === "ok" ? "#166534" : "#991b1b",
          }}
        >
          {feedback.msg}
        </span>
      )}
    </div>
  );
}