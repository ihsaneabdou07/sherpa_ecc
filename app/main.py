import logging
import os
import time
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")
from app.auth_workspace import router as workspace_router

from .catalog import CITY_PROFILES, PRODUCT_FACTORS, REGION_PROFILES, normalize_text, resolve_location
from .engine.excel_exporter import build_native_excel_report
from .engine.recommender import build_fallback_resultats, compute_recommendations
from .engine.simulator import load_defaults, run_scenario_simulation
from .schemas import (
    ChatRequest,
    ExportExcelRequest,
    ScenarioInput,
    ScenarioOutput,
    StudioRequest,
)
from src.ai_assistant import generer_explication
from src.comparaison import comparer_scenarios
from src.engine import optimiser_architecture


logging.basicConfig(
    level=getattr(logging, os.getenv("LOG_LEVEL", "INFO").upper(), logging.INFO),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("h2_maroc_api")

app = FastAPI(
    title="H2-Maroc Decision Studio API",
    version="2.0.0",
    description="API de simulation techno-économique et d'aide à la décision Power-to-X au Maroc (SHERPA ECC).",
)
app.include_router(workspace_router)

raw_origins = os.getenv("CORS_ORIGINS", "*")
cors_origins = ["*"] if raw_origins.strip() == "*" else [o.strip() for o in raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def log_requests_middleware(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    elapsed_ms = (time.perf_counter() - start) * 1000
    response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.2f}"
    logger.info("%s %s -> %s (%.2f ms)", request.method, request.url.path, response.status_code, elapsed_ms)
    return response


@app.exception_handler(ValueError)
async def value_error_handler(_: Request, exc: ValueError):
    return JSONResponse(status_code=422, content={"detail": str(exc)})


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Erreur interne sur %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "Erreur interne du moteur de simulation. Consultez les logs serveur."},
    )


@app.get("/", tags=["System"])
def root():
    return {"message": "H2-Maroc Decision Studio API is running", "version": "2.0.0", "docs": "/docs"}


@app.get("/health", tags=["System"])
def health_check():
    return {
        "status": "ok",
        "regions_loaded": len(REGION_PROFILES),
        "cities_loaded": len(CITY_PROFILES),
        "products_supported": list(PRODUCT_FACTORS.keys()),
    }


@app.get("/defaults", tags=["Reference"])
def get_defaults():
    return load_defaults()


@app.get("/locations", tags=["Reference"])
def get_locations():
    cities_by_region = {r: [] for r in REGION_PROFILES}
    for city, cfg in CITY_PROFILES.items():
        cities_by_region[cfg["region"]].append(city)
    return {"regions": list(REGION_PROFILES.keys()), "cities_by_region": cities_by_region}


@app.post("/scenarios/simulate", response_model=ScenarioOutput, tags=["Simulation"])
def simulate_scenario(payload: ScenarioInput):
    return run_scenario_simulation(payload.model_dump())


@app.post("/studio/recommend", tags=["Studio"])
def recommend_architectures(req: StudioRequest):
    return compute_recommendations(
        region=req.region,
        city=req.city,
        target_product=req.target_product,
        annual_production_tonnes=req.annual_production_tonnes,
        overrides=req.overrides,
    )


@app.post("/studio/export-excel", tags=["Studio"])
def studio_export_excel(req: ExportExcelRequest):
    sim_data = compute_recommendations(
        region=req.region,
        city=req.city,
        target_product=req.target_product,
        annual_production_tonnes=req.annual_production_tonnes,
        overrides=req.overrides,
    )
    excel_stream = build_native_excel_report(
        region=sim_data["region"],
        city=sim_data["city"],
        target_product=req.target_product,
        annual_production_tonnes=req.annual_production_tonnes,
        architectures=sim_data["architectures"],
        sensitivity_curve=sim_data["sensitivity_curve"],
        pareto_others=sim_data["pareto_others"],
        lang=req.lang,
        applied_overrides=sim_data.get("applied_overrides"),
    )
    loc_slug = normalize_text(req.city or req.region).replace(" ", "_")
    prod_slug = normalize_text(req.target_product).replace(" ", "_")
    filename = f"sherpa_h2_{loc_slug}_{prod_slug}.xlsx"
    return StreamingResponse(
        excel_stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/studio/chat", tags=["Assistant"])
def studio_chat(req: ChatRequest):
    query_loc = req.city if req.city else req.region
    loc = resolve_location(query_loc)
    if loc is None:
        raise HTTPException(status_code=422, detail=f"Localisation inconnue : '{query_loc}'")

    engine_region = loc["engine_key"]
    comparaison = None
    sources = [f"app/engine/recommender.py ({loc['display_name']})", "src/ai_assistant.py (SHERPA LLM)"]

    if engine_region:
        resultats = optimiser_architecture(engine_region, n_mc=0)
        sources.insert(0, "src/engine.py (Optimisation EnR-H2)")
        try:
            comp = comparer_scenarios(engine_region)
            if comp and "erreur" not in comp:
                comparaison = comp
                sources.append("src/comparaison.py (Analyse multicritère)")
        except Exception:
            logger.warning("Comparaison multicritère indisponible pour %s", engine_region)
    else:
        resultats = build_fallback_resultats(
            req.architectures,
            req.annual_production_tonnes or 100000.0,
        )

    # Synthèse fidèle des 3 cartes affichées à l'écran (avec produit cible & overrides actifs)
    arch_summaries: list[str] = []
    for arch in (req.architectures or [])[:3]:
        c_status = arch.get("constraints_status") or {}
        violations = c_status.get("violations") or []
        status_txt = (
            f"SEUIL DÉPASSÉ: {', '.join(violations)}"
            if violations
            else "conforme aux seuils"
        )
        arch_summaries.append(
            f"#{arch.get('rank')} {arch.get('badge')}: "
            f"{arch.get('cost')} {arch.get('unit')}, "
            f"{arch.get('co2')} kg CO2/u, "
            f"{arch.get('water')} L/u ({status_txt})"
        )

    q_norm = normalize_text(req.question)
    mentioned_city = next(
        (
            c
            for c in CITY_PROFILES
            if normalize_text(c) in q_norm
            and normalize_text(c) != normalize_text(loc["display_name"])
        ),
        None,
    )

    lang_directive = (
        "Answer in English (max 200 words), keeping decimal dots and referencing the active card metrics."
        if req.lang == "en"
        else "Réponds en français (max 200 mots) en t'appuyant sur les métriques exactes des cartes actives."
    )
    prod_info = f"Localisation active : {loc['display_name']} (Région {loc['region']}). Produit cible : {req.target_product}"
    if req.annual_production_tonnes:
        prod_info += f" ({int(req.annual_production_tonnes):,} t/an)"

    if arch_summaries:
        prod_info += f". Architectures affichées : {' | '.join(arch_summaries)}"

    if req.overrides:
        active_ov = req.overrides.model_dump(exclude_none=True)
        if active_ov:
            prod_info += f". Paramètres/seuils personnalisés : {active_ov}"

    extra_note = ""
    if mentioned_city:
        target_reg = CITY_PROFILES[mentioned_city]["region"]
        try:
            other_rec = compute_recommendations(
                region=target_reg,
                city=mentioned_city,
                target_product=req.target_product,
                annual_production_tonnes=req.annual_production_tonnes or 100000.0,
                overrides=req.overrides,
            )
            other_best = (other_rec.get("architectures") or [{}])[0]
            extra_note = (
                f" Comparaison demandée avec {mentioned_city} ({target_reg}) : "
                f"Best overall = {other_best.get('cost')} {other_best.get('unit')}, "
                f"{other_best.get('co2')} kg CO2/u, {other_best.get('water')} L/u. "
                f"Précise aussi qu'il peut basculer sur « {mentioned_city} » dans le panneau Projet à gauche."
            )
            sources.append(f"app/engine/recommender.py ({mentioned_city})")
        except Exception:
            extra_note = (
                f" Note : l'utilisateur mentionne {mentioned_city} (région {target_reg}). "
                f"Indique-lui qu'il peut sélectionner « {mentioned_city} » dans le panneau Projet à gauche."
            )

    enriched_question = f"{req.question}\n[{prod_info}.{extra_note} {lang_directive}]"
    historique = [m.model_dump() for m in req.history] if req.history else None

    try:
        reply = generer_explication(
            region=engine_region or loc["display_name"],
            resultats=resultats,
            question=enriched_question,
            historique=historique,
            comparaison=comparaison,
        )
    except Exception as exc:
        logger.exception("Erreur LLM dans studio_chat: %s", exc)
        best = (req.architectures or [{}])[0]
        reply = (
            f"Synthèse locale ({loc['display_name']} — {req.target_product}) : "
            f"l'architecture #{best.get('rank', 1)} ({best.get('badge', 'Best overall')}) "
            f"atteint {best.get('cost', 'N/A')} {best.get('unit', '')}, "
            f"{best.get('co2', 'N/A')} kg CO2/u et {best.get('water', 'N/A')} L/u."
            if req.lang != "en"
            else f"Local summary ({loc['display_name']} — {req.target_product}): "
            f"architecture #{best.get('rank', 1)} ({best.get('badge', 'Best overall')}) "
            f"achieves {best.get('cost', 'N/A')} {best.get('unit', '')}, "
            f"{best.get('co2', 'N/A')} kg CO2/u and {best.get('water', 'N/A')} L/u."
        )

    return {"reply": reply, "sources": []}