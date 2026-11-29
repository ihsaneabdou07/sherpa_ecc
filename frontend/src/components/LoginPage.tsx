import { useState, type FormEvent } from "react";
import type { Lang } from "../i18n/translations";

export interface WorkProfile {
  email: string;
  full_name: string;
  organization: string;
  job_title: string;
  department: string;
  focus_region: string;
  bio: string;
  simulations_count?: number;
  last_login?: string;
}

export interface AuthSession {
  token: string;
  profile: WorkProfile;
  loggedInAt: string;
}

interface Props {
  apiBase: string;
  lang: Lang;
  onToggleLang: (nextLang: Lang) => void;
  onLoginSuccess: (session: AuthSession) => void;
}

const ALLOWED_DOMAINS = ["@sherpa-eng.com", "@centrale-casablanca.ma"] as const;

function isAllowedEmail(rawEmail: string): boolean {
  const normalized = rawEmail.trim().toLowerCase();
  const parts = normalized.split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  return ALLOWED_DOMAINS.some((d) => normalized.endsWith(d));
}

export function LoginPage({ apiBase, lang, onToggleLang, onLoginSuccess }: Props) {
  const isEn = lang === "en";

  const [step, setStep] = useState<"credentials" | "authenticator">("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleStep1(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!isAllowedEmail(cleanEmail)) {
      setErrorMsg(
        isEn
          ? "Access restricted to @sherpa-eng.com and @centrale-casablanca.ma accounts."
          : "Accès restreint aux adresses @sherpa-eng.com et @centrale-casablanca.ma."
      );
      return;
    }
    if (password.length < 6) {
      setErrorMsg(
        isEn
          ? "Password must be at least 6 characters long."
          : "Le mot de passe doit contenir au moins 6 caractères."
      );
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/workspace/auth/login-step1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `HTTP ${res.status}`);
      }
      setChallengeId(data.challenge_id);
      setOtpCode("");
      setStep("authenticator");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erreur de connexion.");
    } finally {
      setLoading(false);
    }
  }

  async function handleStep2(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (otpCode.trim().length !== 6) {
      setErrorMsg(
        isEn
          ? "Please enter the 6-digit code sent to your email."
          : "Veuillez saisir le code à 6 chiffres envoyé par e-mail."
      );
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/workspace/auth/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challenge_id: challengeId, otp_code: otpCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `HTTP ${res.status}`);
      }
      const session: AuthSession = {
        token: data.token,
        profile: data.profile,
        loggedInAt: new Date().toISOString(),
      };
      if (rememberMe) {
        localStorage.setItem("sherpa_h2_session", JSON.stringify(session));
      } else {
        sessionStorage.setItem("sherpa_h2_session", JSON.stringify(session));
      }
      onLoginSuccess(session);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Code invalide.");
    } finally {
      setLoading(false);
    }
  }

  const inputStyle = {
    width: "100%",
    boxSizing: "border-box" as const,
    padding: "10px 12px",
    borderRadius: 9,
    border: "1px solid #cbd5e1",
    fontSize: 13.5,
    background: "#ffffff",
    color: "#0f172a",
    colorScheme: "light" as const,
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "linear-gradient(135deg, #ecfdf5 0%, #f1f5f9 55%, #e2e8f0 100%)",
        fontFamily: "Inter, system-ui, sans-serif",
        color: "#0f172a",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <header
        style={{
          padding: "14px 24px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ background: "#059669", color: "#fff", padding: "5px 9px", borderRadius: 8, fontSize: 16 }}>
            🌱
          </div>
          <strong style={{ fontSize: 16 }}>
            <span style={{ color: "#047857" }}>H2-Maroc</span> Decision Studio
          </strong>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12 }}>
          <div
            style={{
              display: "inline-flex",
              background: "#fff",
              padding: 3,
              borderRadius: 999,
              border: "1px solid #cbd5e1",
            }}
          >
            {(["fr", "en"] as Lang[]).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => onToggleLang(l)}
                style={{
                  border: "none",
                  borderRadius: 999,
                  padding: "3px 9px",
                  fontSize: 11.5,
                  fontWeight: lang === l ? 700 : 500,
                  background: lang === l ? "#ecfdf5" : "transparent",
                  color: lang === l ? "#047857" : "#64748b",
                  cursor: "pointer",
                }}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>

          <span style={{ background: "#0f172a", color: "#fff", padding: "5px 10px", borderRadius: 999, fontWeight: 600 }}>
            SHERPA × ECC
          </span>
        </div>
      </header>

      <main style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div
          style={{
            width: "100%",
            maxWidth: 440,
            background: "#ffffff",
            borderRadius: 16,
            border: "1px solid #e2e8f0",
            boxShadow: "0 18px 42px rgba(15, 23, 42, 0.08)",
            padding: 28,
            colorScheme: "light",
          }}
        >
          <div style={{ marginBottom: 18 }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                background: "#ecfdf5",
                color: "#047857",
                fontSize: 11.5,
                fontWeight: 700,
                padding: "4px 10px",
                borderRadius: 999,
                marginBottom: 10,
              }}
            >
              {step === "credentials"
                ? isEn
                  ? "🛡️ Step 1/2 — Corporate Identity"
                  : "🛡️ Étape 1/2 — Identité Professionnelle"
                : isEn
                ? "✉️ Step 2/2 — Email Verification"
                : "✉️ Étape 2/2 — Vérification par e-mail"}
            </div>

            <h1 style={{ margin: "0 0 6px", fontSize: 21, fontWeight: 800 }}>
              {step === "credentials"
                ? isEn
                  ? "Engineering Workspace Login"
                  : "Connexion Espace Ingénierie"
                : isEn
                ? "Check your inbox"
                : "Consultez votre boîte mail"}
            </h1>

            <p style={{ margin: 0, fontSize: 13, color: "#64748b", lineHeight: 1.45 }}>
              {step === "credentials"
                ? isEn
                  ? "Sign in with your @sherpa-eng.com or @centrale-casablanca.ma account."
                  : "Connectez-vous avec votre adresse @sherpa-eng.com ou @centrale-casablanca.ma."
                : isEn
                ? `A 6-digit verification code has been sent to ${email.trim().toLowerCase()}.`
                : `Un code de vérification à 6 chiffres a été envoyé à ${email.trim().toLowerCase()}.`}
            </p>
          </div>

          {errorMsg && (
            <div
              style={{
                background: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#991b1b",
                borderRadius: 10,
                padding: "9px 12px",
                fontSize: 12.5,
                marginBottom: 14,
              }}
            >
              {errorMsg}
            </div>
          )}

          {step === "credentials" ? (
            <form onSubmit={handleStep1} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#334155", marginBottom: 5 }}>
                  {isEn ? "Corporate / Academic Email" : "Adresse e-mail professionnelle"}
                </label>
                <input
                  type="email"
                  required
                  placeholder="prenom.nom@sherpa-eng.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#334155", marginBottom: 5 }}>
                  {isEn ? "Password (min. 6 chars)" : "Mot de passe (min. 6 caractères)"}
                </label>
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#475569", cursor: "pointer" }}>
                <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
                {isEn ? "Keep session active on this workstation" : "Maintenir la session sur ce poste"}
              </label>

              <button
                type="submit"
                disabled={loading}
                style={{
                  marginTop: 4,
                  width: "100%",
                  background: loading ? "#6ee7b7" : "#059669",
                  color: "#fff",
                  border: "none",
                  borderRadius: 10,
                  padding: "11px 14px",
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: loading ? "not-allowed" : "pointer",
                }}
              >
                {loading
                  ? isEn
                    ? "Sending verification code..."
                    : "Envoi du code par e-mail..."
                  : isEn
                  ? "Send Verification Code →"
                  : "Envoyer le code par e-mail →"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleStep2} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#334155", marginBottom: 5 }}>
                  {isEn ? "6-Digit Verification Code" : "Code de vérification à 6 chiffres"}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  style={{
                    ...inputStyle,
                    letterSpacing: "0.35em",
                    textAlign: "center",
                    fontSize: 18,
                    fontWeight: 700,
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  width: "100%",
                  background: loading ? "#6ee7b7" : "#059669",
                  color: "#fff",
                  border: "none",
                  borderRadius: 10,
                  padding: "11px 14px",
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: loading ? "not-allowed" : "pointer",
                }}
              >
                {loading
                  ? isEn
                    ? "Verifying..."
                    : "Vérification..."
                  : isEn
                  ? "Verify & Enter Workspace"
                  : "Valider et ouvrir mon espace"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep("credentials");
                  setErrorMsg(null);
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "#64748b",
                  fontSize: 12,
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
              >
                ← {isEn ? "Use another email address" : "Changer d'adresse e-mail"}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}