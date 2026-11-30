import hashlib
import json
import os
import secrets
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/workspace", tags=["Workspace & Auth"])

ALLOWED_DOMAINS = ("@sherpa-eng.com", "@centrale-casablanca.ma")
STORAGE_PATH = Path("data/workspace_store.json")

# Défis 2FA temporaires en mémoire : challenge_id -> {email, code, expires_at, password_hash}
PENDING_CHALLENGES: Dict[str, Dict[str, Any]] = {}


def _hash_password(password: str) -> str:
    salt = "sherpa_ecc_h2_studio_2026"
    return hashlib.sha256(f"{salt}:{password}".encode("utf-8")).hexdigest()


def _is_allowed_email(email: str) -> bool:
    clean = email.strip().lower()
    parts = clean.split("@")
    if len(parts) != 2 or not parts[0] or not parts[1]:
        return False
    return any(clean.endswith(d) for d in ALLOWED_DOMAINS)


def _infer_org_and_name(email: str) -> tuple[str, str]:
    clean = email.strip().lower()
    local, domain = clean.split("@", 1)
    display_name = " ".join(
        part.capitalize()
        for part in local.replace("-", ".").replace("_", ".").split(".")
        if part
    )
    org = (
        "SHERPA Engineering"
        if domain == "sherpa-eng.com"
        else "École Centrale Casablanca"
    )
    return display_name or "Ingénieur Power-to-X", org


def _send_otp_email(
    recipient_email: str, otp_code: str, expires_in_seconds: int = 300
) -> bool:
    brevo_api_key = os.getenv("BREVO_API_KEY", "").strip()
    sender_email = os.getenv("SMTP_FROM", "ihssaneabdou07@gmail.com").strip()
    sender_name = os.getenv("SMTP_FROM_NAME", "H2-Maroc Studio").strip()

    # Sécurité au cas où SMTP_FROM contiendrait encore "Nom <email>"
    if "<" in sender_email and ">" in sender_email:
        sender_email = sender_email.split("<", 1)[1].split(">", 1)[0].strip()

    if not brevo_api_key:
        raise HTTPException(
            status_code=503,
            detail="BREVO_API_KEY non configurée sur le serveur Render.",
        )

    minutes = max(1, expires_in_seconds // 60)
    payload = {
        "sender": {"name": sender_name, "email": sender_email},
        "to": [{"email": recipient_email}],
        "subject": "H2-Maroc Decision Studio — Code de vérification (2FA)",
        "textContent": (
            f"Bonjour,\n\n"
            f"Voici votre code de vérification à usage unique pour H2-Maroc Decision Studio :\n\n"
            f"    {otp_code}\n\n"
            f"Ce code expire dans {minutes} minutes. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n\n"
            f"— H2-Maroc Decision Studio (SHERPA × ECC)"
        ),
    }

    req = urllib.request.Request(
        "https://api.brevo.com/v3/smtp/email",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "accept": "application/json",
            "api-key": brevo_api_key,
            "content-type": "application/json",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            if 200 <= resp.status < 300:
                return True
            raise HTTPException(
                status_code=502,
                detail=f"Échec de l'envoi de l'e-mail (statut {resp.status}).",
            )
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise HTTPException(
            status_code=502,
            detail=f"Erreur Brevo : {body}",
        )
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Échec de l'envoi de l'e-mail de vérification : {exc}",
        )


def _default_store() -> Dict[str, Any]:
    return {
        "users": {},
        "active_tokens": {},
        "messages": [
            {
                "id": "msg-welcome-1",
                "author_email": "direction@sherpa-eng.com",
                "author_name": "Équipe SHERPA",
                "organization": "SHERPA Engineering",
                "project_tag": "Dakhla — e-Methanol",
                "content": "Bienvenue sur l'espace collaboratif H2-Maroc. Partagez ici vos scénarios régionaux et hypothèses LCOH/LCOM.",
                "shared_scenario": {
                    "region": "Dakhla-Oued Eddahab",
                    "city": "Dakhla",
                    "target_product": "e-Methanol",
                    "annual_production_tonnes": 100000,
                },
                "created_at": "2026-11-29T09:00:00Z",
            }
        ],
    }


def _load_store() -> Dict[str, Any]:
    if not STORAGE_PATH.exists():
        STORAGE_PATH.parent.mkdir(parents=True, exist_ok=True)
        initial = _default_store()
        STORAGE_PATH.write_text(
            json.dumps(initial, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        return initial

    data = json.loads(STORAGE_PATH.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        return _default_store()
    data.setdefault("users", {})
    data.setdefault("active_tokens", {})
    data.setdefault("messages", [])
    return data


def _save_store(store: Dict[str, Any]) -> None:
    STORAGE_PATH.parent.mkdir(parents=True, exist_ok=True)
    STORAGE_PATH.write_text(
        json.dumps(store, indent=2, ensure_ascii=False), encoding="utf-8"
    )


def _extract_bearer_token(authorization: Optional[str]) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Session non authentifiée.")
    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(status_code=401, detail="Jeton d'authentification manquant.")
    return token


def _require_user(authorization: Optional[str]) -> Dict[str, Any]:
    token = _extract_bearer_token(authorization)
    store = _load_store()
    email = store.get("active_tokens", {}).get(token)
    if not email:
        raise HTTPException(
            status_code=401,
            detail="Jeton expiré ou invalide. Veuillez vous reconnecter.",
        )
    user = store.get("users", {}).get(email)
    if not user:
        raise HTTPException(status_code=404, detail="Profil utilisateur introuvable.")
    return user


# --- Modèles Pydantic ---
class LoginStep1Request(BaseModel):
    email: str
    password: str = Field(min_length=6)


class LoginStep2Request(BaseModel):
    challenge_id: str
    otp_code: str = Field(min_length=6, max_length=6)


class ProfileUpdateRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    job_title: str = Field(min_length=2, max_length=80)
    department: str = Field(min_length=2, max_length=80)
    focus_region: str = Field(default="Dakhla-Oued Eddahab")
    bio: str = Field(default="", max_length=300)


class TeamMessageCreateRequest(BaseModel):
    project_tag: str = Field(default="Général", max_length=60)
    content: str = Field(min_length=1, max_length=1200)
    shared_scenario: Optional[Dict[str, Any]] = None


# --- Endpoints ---
@router.post("/auth/login-step1")
def auth_login_step1(req: LoginStep1Request):
    clean_email = req.email.strip().lower()
    if not _is_allowed_email(clean_email):
        raise HTTPException(
            status_code=403,
            detail="Accès refusé : seules les adresses @sherpa-eng.com et @centrale-casablanca.ma sont autorisées.",
        )

    store = _load_store()
    existing_user = store["users"].get(clean_email)
    pw_hash = _hash_password(req.password)

    # Si le compte existe déjà, vérifier le mot de passe
    if existing_user and existing_user.get("password_hash") != pw_hash:
        raise HTTPException(
            status_code=401, detail="Mot de passe incorrect pour ce profil professionnel."
        )

    # Générer le défi OTP 6 chiffres (valable 5 min) et l'envoyer par e-mail via Brevo
    challenge_id = secrets.token_urlsafe(24)
    otp_code = f"{secrets.randbelow(1000000):06d}"
    expires_in = 300

    _send_otp_email(clean_email, otp_code, expires_in_seconds=expires_in)

    PENDING_CHALLENGES[challenge_id] = {
        "email": clean_email,
        "password_hash": pw_hash,
        "code": otp_code,
        "expires_at": time.time() + expires_in,
    }

    return {
        "challenge_id": challenge_id,
        "email": clean_email,
        "expires_in_seconds": expires_in,
    }


@router.post("/auth/verify-otp")
def auth_verify_otp(req: LoginStep2Request):
    challenge = PENDING_CHALLENGES.get(req.challenge_id)
    if not challenge:
        raise HTTPException(
            status_code=400, detail="Session de vérification introuvable ou expirée."
        )
    if time.time() > challenge["expires_at"]:
        PENDING_CHALLENGES.pop(req.challenge_id, None)
        raise HTTPException(
            status_code=400, detail="Code de vérification expiré. Veuillez recommencer."
        )
    if req.otp_code.strip() != challenge["code"]:
        raise HTTPException(status_code=401, detail="Code de vérification invalide.")

    PENDING_CHALLENGES.pop(req.challenge_id, None)
    email = challenge["email"]
    store = _load_store()

    if email not in store["users"]:
        default_name, org = _infer_org_and_name(email)
        store["users"][email] = {
            "email": email,
            "password_hash": challenge["password_hash"],
            "full_name": default_name,
            "organization": org,
            "job_title": (
                "Ingénieur Études Power-to-X"
                if "sherpa" in email
                else "Élève-Ingénieur / Chercheur ECC"
            ),
            "department": "Énergie & Hydrogène Vert",
            "focus_region": "Dakhla-Oued Eddahab",
            "bio": "",
            "simulations_count": 0,
            "last_login": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
    else:
        store["users"][email]["last_login"] = time.strftime(
            "%Y-%m-%dT%H:%M:%SZ", time.gmtime()
        )

    token = secrets.token_urlsafe(32)
    store.setdefault("active_tokens", {})[token] = email
    _save_store(store)

    user_public = {
        k: v for k, v in store["users"][email].items() if k != "password_hash"
    }
    return {"token": token, "profile": user_public}


@router.post("/auth/logout")
def auth_logout(authorization: Optional[str] = Header(default=None)):
    token = _extract_bearer_token(authorization)
    store = _load_store()
    store.get("active_tokens", {}).pop(token, None)
    _save_store(store)
    return {"status": "logged_out"}


@router.get("/profile")
def get_profile(authorization: Optional[str] = Header(default=None)):
    user = _require_user(authorization)
    store = _load_store()
    colleagues = [
        {
            "email": u["email"],
            "full_name": u["full_name"],
            "organization": u["organization"],
            "job_title": u["job_title"],
            "department": u["department"],
            "focus_region": u["focus_region"],
            "bio": u.get("bio", ""),
            "last_login": u.get("last_login"),
        }
        for u in store["users"].values()
    ]
    return {
        "profile": {k: v for k, v in user.items() if k != "password_hash"},
        "colleagues": colleagues,
    }


@router.put("/profile")
def update_profile(
    req: ProfileUpdateRequest, authorization: Optional[str] = Header(default=None)
):
    user = _require_user(authorization)
    store = _load_store()
    u = store["users"][user["email"]]
    u["full_name"] = req.full_name.strip()
    u["job_title"] = req.job_title.strip()
    u["department"] = req.department.strip()
    u["focus_region"] = req.focus_region.strip()
    u["bio"] = req.bio.strip()
    _save_store(store)
    return {"profile": {k: v for k, v in u.items() if k != "password_hash"}}


@router.get("/messages")
def list_team_messages(authorization: Optional[str] = Header(default=None)):
    _require_user(authorization)
    store = _load_store()
    return {"messages": store.get("messages", [])[-60:]}


@router.post("/messages")
def post_team_message(
    req: TeamMessageCreateRequest, authorization: Optional[str] = Header(default=None)
):
    user = _require_user(authorization)
    store = _load_store()
    msg = {
        "id": f"msg-{secrets.token_hex(6)}",
        "author_email": user["email"],
        "author_name": user["full_name"],
        "organization": user["organization"],
        "project_tag": req.project_tag.strip() or "Général",
        "content": req.content.strip(),
        "shared_scenario": req.shared_scenario,
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    store.setdefault("messages", []).append(msg)
    store["users"][user["email"]]["simulations_count"] = (
        store["users"][user["email"]].get("simulations_count", 0) + 1
    )
    _save_store(store)
    return {"message": msg}


@router.delete("/messages/{message_id}")
def delete_workspace_message(
    message_id: str,
    authorization: Optional[str] = Header(default=None),
):
    user = _require_user(authorization)
    store = _load_store()
    messages: list[dict[str, Any]] = store.get("messages", [])
    target = next((m for m in messages if m.get("id") == message_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Message introuvable.")
    if target.get("author_email") != user["email"]:
        raise HTTPException(
            status_code=403,
            detail="Vous ne pouvez supprimer que vos propres messages.",
        )

    store["messages"] = [m for m in messages if m.get("id") != message_id]
    _save_store(store)
    return {"status": "deleted", "id": message_id}