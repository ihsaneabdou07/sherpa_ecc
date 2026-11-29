import { useEffect, useState, type FormEvent } from "react";
import type { Lang } from "../i18n/translations";
import type { WorkProfile } from "./LoginPage";

export interface SharedScenarioPayload {
  region: string;
  city?: string;
  target_product: string;
  annual_production_tonnes: number;
}

export interface TeamMessageItem {
  id: string;
  author_email: string;
  author_name: string;
  organization: string;
  project_tag: string;
  content: string;
  shared_scenario?: SharedScenarioPayload | null;
  created_at: string;
}

interface Props {
  apiBase: string;
  token: string;
  profile: WorkProfile;
  initialTab: "team" | "profile";
  currentScenario: SharedScenarioPayload;
  lang: Lang;
  onClose: () => void;
  onProfileUpdated: (updated: WorkProfile) => void;
  onLoadScenario: (scenario: SharedScenarioPayload) => void;
}

export function WorkspaceHubModal({
  apiBase,
  token,
  profile,
  initialTab,
  currentScenario,
  lang,
  onClose,
  onProfileUpdated,
  onLoadScenario,
}: Props) {
  const isEn = lang === "en";
  const [tab, setTab] = useState<"team" | "profile">(initialTab);

  // État Profil
  const [fullName, setFullName] = useState(profile.full_name);
  const [jobTitle, setJobTitle] = useState(profile.job_title);
  const [department, setDepartment] = useState(profile.department);
  const [focusRegion, setFocusRegion] = useState(profile.focus_region);
  const [bio, setBio] = useState(profile.bio || "");
  const [colleagues, setColleagues] = useState<WorkProfile[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSavedToast, setProfileSavedToast] = useState(false);

  // État Espace Commun
  const [messages, setMessages] = useState<TeamMessageItem[]>([]);
  const [projectTag, setProjectTag] = useState(
    `${currentScenario.city || currentScenario.region} — ${currentScenario.target_product}`
  );
  const [newMessage, setNewMessage] = useState("");
  const [attachScenario, setAttachScenario] = useState(true);
  const [posting, setPosting] = useState(false);

  async function fetchWorkspaceData() {
    try {
      const [profRes, msgRes] = await Promise.all([
        fetch(`${apiBase}/workspace/profile`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${apiBase}/workspace/messages`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      if (profRes.ok) {
        const pData = await profRes.json();
        setColleagues(pData.colleagues ?? []);
      }
      if (msgRes.ok) {
        const mData = await msgRes.json();
        setMessages(mData.messages ?? []);
      }
    } catch (err) {
      console.error("Workspace sync error:", err);
    }
  }

  useEffect(() => {
    fetchWorkspaceData();
    const timer = setInterval(fetchWorkspaceData, 8000);
    return () => clearInterval(timer);
  }, []);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSavedToast(false);
    try {
      const res = await fetch(`${apiBase}/workspace/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          full_name: fullName,
          job_title: jobTitle,
          department,
          focus_region: focusRegion,
          bio,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        onProfileUpdated(data.profile);
        setProfileSavedToast(true);
        fetchWorkspaceData();
      }
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePostMessage(e: FormEvent) {
    e.preventDefault();
    if (!newMessage.trim()) return;
    setPosting(true);
    try {
      const res = await fetch(`${apiBase}/workspace/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          project_tag: projectTag,
          content: newMessage,
          shared_scenario: attachScenario ? currentScenario : null,
        }),
      });
      if (res.ok) {
        setNewMessage("");
        await fetchWorkspaceData();
      }
    } finally {
      setPosting(false);
    }
  }

  const inputStyle = {
    width: "100%",
    boxSizing: "border-box" as const,
    padding: "8px 10px",
    borderRadius: 8,
    border: "1px solid #cbd5e1",
    fontSize: 13,
    background: "#fff",
    color: "#0f172a",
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
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 1000,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 860,
          maxHeight: "90vh",
          background: "#ffffff",
          borderRadius: 16,
          border: "1px solid #e2e8f0",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 24px 60px rgba(15, 23, 42, 0.22)",
        }}
      >
        {/* En-tête */}
        <div
          style={{
            padding: "14px 20px",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            background: "#f8fafc",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 20 }}>🏢</span>
            <div>
              <strong style={{ fontSize: 15, display: "block" }}>
                {isEn ? "SHERPA × ECC Collaborative Workspace" : "Espace Collaboratif SHERPA × ECC"}
              </strong>
              <span style={{ fontSize: 11.5, color: "#64748b" }}>
                {profile.full_name} • {profile.organization} ({profile.email})
              </span>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              onClick={() => setTab("team")}
              style={{
                padding: "6px 12px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                background: tab === "team" ? "#059669" : "#fff",
                color: tab === "team" ? "#fff" : "#334155",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              💬 {isEn ? "Team Project Channel" : "Espace Commun Projets"}
            </button>
            <button
              type="button"
              onClick={() => setTab("profile")}
              style={{
                padding: "6px 12px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                background: tab === "profile" ? "#059669" : "#fff",
                color: tab === "profile" ? "#fff" : "#334155",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              👤 {isEn ? "My Work Profile" : "Mon Profil de Travail"}
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: "#fff",
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                padding: "5px 10px",
                cursor: "pointer",
                fontWeight: 700,
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Corps */}
        <div style={{ padding: 20, overflowY: "auto", flex: 1 }}>
          {tab === "team" ? (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 240px", gap: 16 }}>
              {/* Fil de discussion projets */}
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ maxHeight: 340, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, paddingRight: 4 }}>
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        background: m.author_email === profile.email ? "#ecfdf5" : "#f8fafc",
                        border: "1px solid #e2e8f0",
                        borderRadius: 12,
                        padding: 12,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a" }}>
                          {m.author_name}{" "}
                          <span style={{ fontWeight: 500, color: "#64748b", fontSize: 11 }}>
                            ({m.organization})
                          </span>
                        </div>
                        <span
                          style={{
                            fontSize: 10.5,
                            background: "#0f172a",
                            color: "#fff",
                            padding: "2px 8px",
                            borderRadius: 999,
                          }}
                        >
                          📁 {m.project_tag}
                        </span>
                      </div>

                      <p style={{ margin: "4px 0 0", fontSize: 13, lineHeight: 1.45, whiteSpace: "pre-line" }}>
                        {m.content}
                      </p>

                      {m.shared_scenario && (
                        <div
                          style={{
                            marginTop: 8,
                            padding: "7px 10px",
                            background: "#ffffff",
                            border: "1px solid #a7f3d0",
                            borderRadius: 8,
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 8,
                            fontSize: 11.5,
                          }}
                        >
                          <span>
                            🧭 <strong>{m.shared_scenario.city || m.shared_scenario.region}</strong> •{" "}
                            {m.shared_scenario.target_product} ({m.shared_scenario.annual_production_tonnes.toLocaleString()} t/an)
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onLoadScenario(m.shared_scenario!);
                              onClose();
                            }}
                            style={{
                              background: "#059669",
                              color: "#fff",
                              border: "none",
                              borderRadius: 6,
                              padding: "4px 8px",
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {isEn ? "Load in Studio" : "Charger dans le Studio"}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Formulaire d'envoi */}
                <form
                  onSubmit={handlePostMessage}
                  style={{
                    borderTop: "1px solid #e2e8f0",
                    paddingTop: 12,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      type="text"
                      placeholder={isEn ? "Project tag (e.g. Dakhla — e-Methanol)" : "Étiquette projet (ex: Dakhla — e-Methanol)"}
                      value={projectTag}
                      onChange={(e) => setProjectTag(e.target.value)}
                      style={{ ...inputStyle, maxWidth: 250 }}
                    />
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#334155" }}>
                      <input
                        type="checkbox"
                        checked={attachScenario}
                        onChange={(e) => setAttachScenario(e.target.checked)}
                      />
                      {isEn ? "Attach current simulation parameters" : "Joindre ma simulation actuelle"}
                    </label>
                  </div>

                  <div style={{ display: "flex", gap: 8 }}>
                    <textarea
                      rows={2}
                      placeholder={
                        isEn
                          ? "Share an engineering note, assumption or question with colleagues..."
                          : "Partagez une note d'étude, une hypothèse ou un résultat avec vos collègues..."
                      }
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      style={{ ...inputStyle, resize: "vertical" }}
                    />
                    <button
                      type="submit"
                      disabled={posting}
                      style={{
                        background: "#059669",
                        color: "#fff",
                        border: "none",
                        borderRadius: 10,
                        padding: "0 16px",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      {isEn ? "Post" : "Publier"}
                    </button>
                  </div>
                </form>
              </div>

              {/* Colonne droite : Collègues connectés / membres */}
              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 10 }}>
                  👥 {isEn ? "Workspace Members" : "Collègues de l'espace"} ({colleagues.length})
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {colleagues.map((c) => (
                    <div
                      key={c.email}
                      style={{
                        background: "#fff",
                        border: "1px solid #e2e8f0",
                        borderRadius: 8,
                        padding: 8,
                        fontSize: 11.5,
                      }}
                    >
                      <div style={{ fontWeight: 700, color: "#0f172a" }}>{c.full_name}</div>
                      <div style={{ color: "#047857", fontSize: 10.5 }}>{c.job_title}</div>
                      <div style={{ color: "#64748b", fontSize: 10.5 }}>{c.organization}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveProfile} style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 540 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 4 }}>
                    {isEn ? "Full name" : "Nom complet"}
                  </label>
                  <input value={fullName} onChange={(e) => setFullName(e.target.value)} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 4 }}>
                    {isEn ? "Organization (verified)" : "Organisation (vérifiée)"}
                  </label>
                  <input value={profile.organization} disabled style={{ ...inputStyle, background: "#f1f5f9" }} />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 4 }}>
                    {isEn ? "Role / Position" : "Poste / Fonction"}
                  </label>
                  <input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 4 }}>
                    {isEn ? "Department / Lab" : "Département / Pôle"}
                  </label>
                  <input value={department} onChange={(e) => setDepartment(e.target.value)} style={inputStyle} />
                </div>
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 4 }}>
                  {isEn ? "Focus Region in Morocco" : "Région d'étude privilégiée"}
                </label>
                <input value={focusRegion} onChange={(e) => setFocusRegion(e.target.value)} style={inputStyle} />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 4 }}>
                  {isEn ? "Engineering notes / Current projects" : "Périmètre technique / Projets en cours"}
                </label>
                <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} style={inputStyle} />
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <button
                  type="submit"
                  disabled={savingProfile}
                  style={{
                    background: "#059669",
                    color: "#fff",
                    border: "none",
                    borderRadius: 9,
                    padding: "9px 16px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {savingProfile
                    ? isEn
                      ? "Saving..."
                      : "Enregistrement..."
                    : isEn
                    ? "Save Work Profile"
                    : "Enregistrer mon profil"}
                </button>
                {profileSavedToast && (
                  <span style={{ fontSize: 12, color: "#047857", fontWeight: 600 }}>
                    ✓ {isEn ? "Profile updated" : "Profil mis à jour"}
                  </span>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}