import { useEffect, useMemo, useState, type FormEvent } from "react";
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

const MOROCCO_REGIONS = [
  "Dakhla-Oued Eddahab",
  "Laâyoune-Sakia El Hamra",
  "Guelmim-Oued Noun",
  "Tanger-Tétouan-Al Hoceïma",
  "L'Oriental",
  "Casablanca-Settat",
  "Rabat-Salé-Kénitra",
  "Souss-Massa",
];

const LOCAL_MESSAGES_KEY = "sherpa_h2_workspace_messages_v1";
const LOCAL_COLLEAGUES_KEY = "sherpa_h2_workspace_colleagues_v1";

function loadLocalMessages(): TeamMessageItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_MESSAGES_KEY);
    return raw ? (JSON.parse(raw) as TeamMessageItem[]) : [];
  } catch {
    return [];
  }
}

function saveLocalMessages(items: TeamMessageItem[]): void {
  try {
    localStorage.setItem(LOCAL_MESSAGES_KEY, JSON.stringify(items));
  } catch {
    // Ignorer si le stockage est plein ou indisponible
  }
}

function loadLocalColleagues(): WorkProfile[] {
  try {
    const raw = localStorage.getItem(LOCAL_COLLEAGUES_KEY);
    return raw ? (JSON.parse(raw) as WorkProfile[]) : [];
  } catch {
    return [];
  }
}

function saveLocalColleagues(items: WorkProfile[]): void {
  try {
    localStorage.setItem(LOCAL_COLLEAGUES_KEY, JSON.stringify(items));
  } catch {
    // Ignorer si le stockage est plein ou indisponible
  }
}

function upsertColleague(list: WorkProfile[], member: WorkProfile): WorkProfile[] {
  const filtered = list.filter((c) => c.email.toLowerCase() !== member.email.toLowerCase());
  return [member, ...filtered];
}

function formatMessageTime(isoDate: string, isEn: boolean): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleString(isEn ? "en-GB" : "fr-MA", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getOrgBadgeStyle(org: string) {
  const isSherpa = org.toLowerCase().includes("sherpa");
  return isSherpa
    ? {
        label: "SHERPA",
        bg: "#dbeafe",
        color: "#1e40af",
        border: "#93c5fd",
      }
    : {
        label: "ECC",
        bg: "#dcfce7",
        color: "#166534",
        border: "#86efac",
      };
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
  const [colleagues, setColleagues] = useState<WorkProfile[]>(() =>
    upsertColleague(loadLocalColleagues(), profile)
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSavedToast, setProfileSavedToast] = useState(false);

  // État Espace Commun
  const [messages, setMessages] = useState<TeamMessageItem[]>(() => loadLocalMessages());
  const [projectTag, setProjectTag] = useState(
    `${currentScenario.city || currentScenario.region} — ${currentScenario.target_product}`
  );
  const [newMessage, setNewMessage] = useState("");
  const [attachScenario, setAttachScenario] = useState(true);
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  useEffect(() => {
    setFullName(profile.full_name);
    setJobTitle(profile.job_title);
    setDepartment(profile.department);
    setFocusRegion(profile.focus_region);
    setBio(profile.bio || "");
    setColleagues((prev) => {
      const next = upsertColleague(prev, profile);
      saveLocalColleagues(next);
      return next;
    });
  }, [profile]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function fetchWorkspaceData(showSpinner = false) {
    if (showSpinner) setRefreshing(true);
    let anyNetworkOk = false;
    try {
      const headers: Record<string, string> = token
        ? { Authorization: `Bearer ${token}` }
        : {};

      const [profRes, msgRes] = await Promise.all([
        fetch(`${apiBase}/workspace/profile`, { headers }),
        fetch(`${apiBase}/workspace/messages`, { headers }),
      ]);

      if (profRes.ok) {
        anyNetworkOk = true;
        const pData = await profRes.json();
        const serverColleagues: WorkProfile[] = Array.isArray(pData.colleagues)
          ? pData.colleagues
          : [];
        const merged = upsertColleague(
          serverColleagues.length > 0 ? serverColleagues : loadLocalColleagues(),
          profile
        );
        setColleagues(merged);
        saveLocalColleagues(merged);
      }

      if (msgRes.ok) {
        anyNetworkOk = true;
        const mData = await msgRes.json();
        const serverMsgs: TeamMessageItem[] = Array.isArray(mData.messages)
          ? mData.messages
          : [];
        const localMsgs = loadLocalMessages();
        const byId = new Map<string, TeamMessageItem>();
        for (const item of [...serverMsgs, ...localMsgs]) {
          byId.set(item.id, item);
        }
        const combined = Array.from(byId.values());
        setMessages(combined);
        saveLocalMessages(combined);
      }

      if (anyNetworkOk) {
        setErrorBanner(null);
      } else {
        setErrorBanner(
          isEn
            ? "Server sync unavailable: working with local browser storage."
            : "Synchronisation serveur indisponible : mode local actif dans le navigateur."
        );
      }
    } catch (err) {
      console.error("Workspace sync error:", err);
      setErrorBanner(
        isEn
          ? "Server unreachable: working with local browser storage."
          : "Serveur inaccessible : mode local actif dans le navigateur."
      );
    } finally {
      if (showSpinner) setRefreshing(false);
    }
  }

  useEffect(() => {
    fetchWorkspaceData(false);
    const timer = setInterval(() => fetchWorkspaceData(false), 8000);
    return () => clearInterval(timer);
  }, [apiBase, token]);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) =>
      [
        m.author_name,
        m.organization,
        m.project_tag,
        m.content,
        m.shared_scenario?.region,
        m.shared_scenario?.city,
        m.shared_scenario?.target_product,
      ]
        .filter(Boolean)
        .some((field) => field!.toLowerCase().includes(q))
    );
  }, [messages, searchQuery]);

  const suggestedTags = useMemo(() => {
    const currentTag = `${currentScenario.city || currentScenario.region} — ${currentScenario.target_product}`;
    return Array.from(
      new Set([
        currentTag,
        "Dakhla — e-Méthanol",
        "Laâyoune — e-Ammoniac",
        isEn ? "General" : "Général",
      ])
    );
  }, [currentScenario, isEn]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSavedToast(false);
    setErrorBanner(null);

    const payload = {
      full_name: fullName.trim() || profile.full_name,
      job_title: jobTitle.trim(),
      department: department.trim(),
      focus_region: focusRegion.trim(),
      bio: bio.trim(),
    };

    const localUpdated: WorkProfile = {
      ...profile,
      ...payload,
    };

    try {
      const res = await fetch(`${apiBase}/workspace/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = await res.json();
        const savedProfile: WorkProfile = data?.profile ?? localUpdated;
        onProfileUpdated(savedProfile);
        setColleagues((prev) => {
          const next = upsertColleague(prev, savedProfile);
          saveLocalColleagues(next);
          return next;
        });
        setProfileSavedToast(true);
        await fetchWorkspaceData(false);
      } else {
        onProfileUpdated(localUpdated);
        setColleagues((prev) => {
          const next = upsertColleague(prev, localUpdated);
          saveLocalColleagues(next);
          return next;
        });
        setProfileSavedToast(true);
        setErrorBanner(
          isEn
            ? `Profile saved locally (server returned HTTP ${res.status}).`
            : `Profil enregistré localement (le serveur a renvoyé HTTP ${res.status}).`
        );
      }
    } catch {
      onProfileUpdated(localUpdated);
      setColleagues((prev) => {
        const next = upsertColleague(prev, localUpdated);
        saveLocalColleagues(next);
        return next;
      });
      setProfileSavedToast(true);
      setErrorBanner(
        isEn
          ? "Profile saved locally (server unreachable)."
          : "Profil enregistré localement (serveur inaccessible)."
      );
    } finally {
      setSavingProfile(false);
    }
  }

  async function submitPost() {
    if (!newMessage.trim() || posting) return;
    setPosting(true);
    setErrorBanner(null);

    const trimmedContent = newMessage.trim();
    const cleanTag = projectTag.trim() || (isEn ? "General" : "Général");
    const scenarioToAttach = attachScenario ? currentScenario : null;

    const localMsg: TeamMessageItem = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      author_email: profile.email,
      author_name: fullName.trim() || profile.full_name,
      organization: profile.organization,
      project_tag: cleanTag,
      content: trimmedContent,
      shared_scenario: scenarioToAttach,
      created_at: new Date().toISOString(),
    };

    try {
      const res = await fetch(`${apiBase}/workspace/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          project_tag: cleanTag,
          content: trimmedContent,
          shared_scenario: scenarioToAttach,
        }),
      });

      setNewMessage("");

      if (res.ok) {
        await fetchWorkspaceData(false);
      } else {
        setMessages((prev) => {
          const next = [localMsg, ...prev];
          saveLocalMessages(next);
          return next;
        });
        setErrorBanner(
          isEn
            ? `Note posted locally (server returned HTTP ${res.status}).`
            : `Note publiée localement (le serveur a renvoyé HTTP ${res.status}).`
        );
      }
    } catch {
      setNewMessage("");
      setMessages((prev) => {
        const next = [localMsg, ...prev];
        saveLocalMessages(next);
        return next;
      });
      setErrorBanner(
        isEn
          ? "Note posted locally (server unreachable)."
          : "Note publiée localement (serveur inaccessible)."
      );
    } finally {
      setPosting(false);
    }
  }

  async function handlePostMessage(e: FormEvent) {
    e.preventDefault();
    await submitPost();
  }

  async function handleDeleteMessage(messageId: string) {
    if (deletingId) return;
    setDeletingId(messageId);
    setErrorBanner(null);
    try {
      const res = await fetch(`${apiBase}/workspace/messages/${encodeURIComponent(messageId)}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok && !messageId.startsWith("local-")) {
        throw new Error(`HTTP ${res.status}`);
      }
      setMessages((prev) => {
        const next = prev.filter((item) => item.id !== messageId);
        saveLocalMessages(next);
        return next;
      });
    } catch {
      setErrorBanner(
        isEn ? "Unable to delete this message." : "Impossible de supprimer ce message."
      );
    } finally {
      setDeletingId(null);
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
          maxWidth: 920,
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
            flexWrap: "wrap",
            gap: 10,
            background: "#f8fafc",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 20 }}>🏢</span>
            <div>
              <strong style={{ fontSize: 15, display: "block", color: "#0f172a" }}>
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
              onClick={() => fetchWorkspaceData(true)}
              title={isEn ? "Refresh now" : "Actualiser maintenant"}
              style={{
                background: "#fff",
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                padding: "6px 10px",
                cursor: "pointer",
                fontSize: 12,
                color: "#334155",
              }}
            >
              {refreshing ? "⏳" : "↻"}
            </button>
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
              aria-label={isEn ? "Close modal" : "Fermer"}
              style={{
                background: "#fff",
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                padding: "5px 10px",
                cursor: "pointer",
                fontWeight: 700,
                color: "#334155",
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {errorBanner && (
          <div
            style={{
              background: "#fffbeb",
              borderBottom: "1px solid #fde68a",
              color: "#92400e",
              padding: "8px 20px",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            ⚠️ {errorBanner}
          </div>
        )}

        {/* Corps */}
        <div style={{ padding: 20, overflowY: "auto", flex: 1 }}>
          {tab === "team" ? (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 265px", gap: 16 }}>
              {/* Fil de discussion projets */}
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isEn
                      ? "Filter messages by project tag, member, region or product..."
                      : "Filtrer par projet, collègue, région ou produit..."
                  }
                  style={{ ...inputStyle, padding: "7px 12px", fontSize: 12.5 }}
                />

                <div
                  style={{
                    maxHeight: 310,
                    overflowY: "auto",
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                    paddingRight: 4,
                  }}
                >
                  {filteredMessages.length === 0 ? (
                    <div
                      style={{
                        textAlign: "center",
                        padding: 24,
                        background: "#f8fafc",
                        border: "1px dashed #cbd5e1",
                        borderRadius: 12,
                        color: "#64748b",
                        fontSize: 12.5,
                      }}
                    >
                      {isEn
                        ? "No project notes match your filter yet."
                        : "Aucune note d'équipe ne correspond à ce filtre."}
                    </div>
                  ) : (
                    filteredMessages.map((m) => {
                      const isMine = m.author_email === profile.email;
                      return (
                        <div
                          key={m.id}
                          style={{
                            background: isMine ? "#ecfdf5" : "#f8fafc",
                            border: "1px solid #e2e8f0",
                            borderRadius: 12,
                            padding: 12,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 8,
                              marginBottom: 4,
                            }}
                          >
                            <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a" }}>
                              {m.author_name}{" "}
                              <span style={{ fontWeight: 500, color: "#64748b", fontSize: 11 }}>
                                ({m.organization}) • {formatMessageTime(m.created_at, isEn)}
                              </span>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <span
                                style={{
                                  fontSize: 10.5,
                                  background: "#0f172a",
                                  color: "#fff",
                                  padding: "2px 8px",
                                  borderRadius: 999,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                📁 {m.project_tag}
                              </span>
                              {isMine && (
                                <button
                                  type="button"
                                  disabled={deletingId === m.id}
                                  onClick={() => handleDeleteMessage(m.id)}
                                  title={isEn ? "Delete my note" : "Supprimer ma note"}
                                  style={{
                                    background: "#fff",
                                    border: "1px solid #fecaca",
                                    color: "#dc2626",
                                    borderRadius: 6,
                                    padding: "2px 6px",
                                    fontSize: 11,
                                    cursor: "pointer",
                                  }}
                                >
                                  {deletingId === m.id ? "…" : "🗑️"}
                                </button>
                              )}
                            </div>
                          </div>

                          <p
                            style={{
                              margin: "4px 0 0",
                              fontSize: 13,
                              lineHeight: 1.45,
                              color: "#1e293b",
                              whiteSpace: "pre-line",
                            }}
                          >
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
                                {m.shared_scenario.target_product} (
                                {m.shared_scenario.annual_production_tonnes.toLocaleString()} t/an)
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
                      );
                    })
                  )}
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
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    {suggestedTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setProjectTag(tag)}
                        style={{
                          fontSize: 11,
                          padding: "3px 8px",
                          borderRadius: 999,
                          border: "1px solid #cbd5e1",
                          background: projectTag === tag ? "#ecfdf5" : "#fff",
                          color: projectTag === tag ? "#047857" : "#475569",
                          fontWeight: projectTag === tag ? 700 : 500,
                          cursor: "pointer",
                        }}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <input
                      type="text"
                      placeholder={
                        isEn ? "Project tag (e.g. Dakhla — e-Methanol)" : "Étiquette projet (ex: Dakhla — e-Methanol)"
                      }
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
                      {isEn ? "Attach current simulation" : "Joindre la simulation active"}
                    </label>
                  </div>

                  {attachScenario && (
                    <div
                      style={{
                        fontSize: 11.5,
                        color: "#065f46",
                        background: "#f0fdf4",
                        border: "1px solid #bbf7d0",
                        borderRadius: 8,
                        padding: "5px 10px",
                      }}
                    >
                      📎{" "}
                      {isEn ? "Attached scenario:" : "Scénario qui sera joint :"}{" "}
                      <strong>{currentScenario.city || currentScenario.region}</strong> •{" "}
                      {currentScenario.target_product} (
                      {currentScenario.annual_production_tonnes.toLocaleString()} t/an)
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 8 }}>
                    <textarea
                      rows={2}
                      placeholder={
                        isEn
                          ? "Share an engineering note, assumption or question... (Ctrl+Enter to send)"
                          : "Partagez une note d'étude, une hypothèse ou un résultat... (Ctrl+Entrée pour envoyer)"
                      }
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                          e.preventDefault();
                          submitPost();
                        }
                      }}
                      style={{ ...inputStyle, resize: "vertical" }}
                    />
                    <button
                      type="submit"
                      disabled={posting || !newMessage.trim()}
                      style={{
                        background: posting || !newMessage.trim() ? "#94a3b8" : "#059669",
                        color: "#fff",
                        border: "none",
                        borderRadius: 10,
                        padding: "0 16px",
                        fontWeight: 700,
                        cursor: posting || !newMessage.trim() ? "not-allowed" : "pointer",
                      }}
                    >
                      {isEn ? "Post" : "Publier"}
                    </button>
                  </div>
                </form>
              </div>

              {/* Colonne droite : Collègues connectés / membres */}
              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 10, color: "#0f172a" }}>
                  👥 {isEn ? "Workspace Members" : "Collègues de l'espace"} ({colleagues.length})
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {colleagues.map((c) => {
                    const badge = getOrgBadgeStyle(c.organization);
                    return (
                      <div
                        key={c.email}
                        style={{
                          background: "#fff",
                          border: "1px solid #e2e8f0",
                          borderRadius: 9,
                          padding: 9,
                          fontSize: 11.5,
                          textAlign: "left",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                          <span style={{ fontWeight: 700, color: "#0f172a" }}>{c.full_name}</span>
                          <span
                            style={{
                              fontSize: 9.5,
                              fontWeight: 700,
                              padding: "1px 6px",
                              borderRadius: 999,
                              background: badge.bg,
                              color: badge.color,
                              border: `1px solid ${badge.border}`,
                            }}
                          >
                            {badge.label}
                          </span>
                        </div>
                        {c.job_title && (
                          <div style={{ color: "#047857", fontSize: 10.5, marginTop: 2 }}>{c.job_title}</div>
                        )}
                        {c.department && (
                          <div style={{ color: "#64748b", fontSize: 10.5 }}>{c.department}</div>
                        )}
                        {c.focus_region && (
                          <div style={{ color: "#334155", fontSize: 10.5, marginTop: 3 }}>📍 {c.focus_region}</div>
                        )}
                        {c.bio && (
                          <div
                            style={{
                              color: "#64748b",
                              fontSize: 10,
                              marginTop: 4,
                              paddingTop: 4,
                              borderTop: "1px dashed #e2e8f0",
                              lineHeight: 1.35,
                            }}
                          >
                            {c.bio}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveProfile} style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 580 }}>
              <div
                style={{
                  display: "flex",
                  gap: 12,
                  flexWrap: "wrap",
                  padding: "10px 12px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: 10,
                  fontSize: 12,
                  color: "#334155",
                }}
              >
                <span>
                  ✉️ <strong>{profile.email}</strong>
                </span>
                <span>•</span>
                <span>
                  📊 {isEn ? "Shared scenarios:" : "Simulations partagées :"}{" "}
                  <strong>{profile.simulations_count ?? 0}</strong>
                </span>
              </div>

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
                <input
                  list="morocco-focus-regions"
                  value={focusRegion}
                  onChange={(e) => setFocusRegion(e.target.value)}
                  style={inputStyle}
                />
                <datalist id="morocco-focus-regions">
                  {MOROCCO_REGIONS.map((reg) => (
                    <option key={reg} value={reg} />
                  ))}
                </datalist>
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