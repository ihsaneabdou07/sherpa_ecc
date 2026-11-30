import json
from pathlib import Path
import numpy as np
import pandas as pd

ROOT_DIR = Path(__file__).resolve().parent.parent
BASE_DATA_DIR = ROOT_DIR / "raw_data" / "Base de données"
OUT_PATH = ROOT_DIR / "data" / "sherpa_master_db.json"
OUT_PATH.parent.mkdir(parents=True, exist_ok=True)


def _clean_records(df: pd.DataFrame, max_rows: int | None = None) -> list[dict]:
    df = df.dropna(how="all").copy()
    if max_rows is not None:
        df = df.head(max_rows)
    records = []
    for _, row in df.iterrows():
        rec = {}
        for col, val in row.items():
            key = str(col).strip()
            if not key or key.lower().startswith("unnamed"):
                continue
            if pd.isna(val):
                rec[key] = None
            elif isinstance(val, (np.integer, np.floating)):
                rec[key] = round(float(val), 4)
            else:
                rec[key] = str(val).strip()
        if any(v is not None for v in rec.values()):
            records.append(rec)
    return records


def _find_pvgis_file(site_keywords: list[str]) -> Path | None:
    if not BASE_DATA_DIR.exists():
        return None
    for f in BASE_DATA_DIR.iterdir():
        if f.suffix.lower() != ".xlsx":
            continue
        low = f.name.lower()
        if "pvgis" in low and any(k.lower() in low for k in site_keywords):
            return f
    return None

def _load_pvgis_dataframe(path: Path) -> pd.DataFrame:
    xl = pd.ExcelFile(path)
    ordered_sheets = sorted(
        xl.sheet_names,
        key=lambda s: (
            0
            if any(tok in s.lower() for tok in ("horaire", "hourly"))
            else (2 if any(tok in s.lower() for tok in ("guide", "synthèse", "synthese")) else 1)
        ),
    )

    best_df = pd.DataFrame()
    for sheet in ordered_sheets:
        raw = pd.read_excel(path, sheet_name=sheet, header=None)
        if raw.empty:
            continue

        header_idx = 0
        for idx, row in raw.iterrows():
            row_str = " ".join(str(x) for x in row.values if pd.notna(x)).lower()
            if any(tok in row_str for tok in ("g(i)", "ghi", "t2m", "ws10m", "time", "date")):
                header_idx = int(idx)
                break

        df = pd.read_excel(path, sheet_name=sheet, skiprows=header_idx).dropna(how="all")

        if len(df) < 100:
            for idx, row in raw.iterrows():
                row_str = " ".join(str(x) for x in row.values if pd.notna(x)).lower()
                if any(yr in row_str for yr in ("2005", "2006", "2020", "2023")) and idx > 0:
                    df_alt = pd.read_excel(path, sheet_name=sheet, skiprows=int(idx) - 1).dropna(how="all")
                    if len(df_alt) > len(df):
                        df = df_alt
                    break

        if len(df) > len(best_df):
            best_df = df
        if len(best_df) >= 8760:
            break

    return best_df


def parse_pvgis_hourly(site_keywords: list[str], site_name: str, region: str) -> dict:
    path = _find_pvgis_file(site_keywords)
    if path is None or not path.exists():
        return {}
    df = _load_pvgis_dataframe(path)

    ghi_col = next(
        (c for c in df.columns if any(k in str(c).lower() for k in ("g(i)", "ghi", "irradiance"))),
        None,
    )
    temp_col = next(
        (c for c in df.columns if any(k in str(c).lower() for k in ("t2m", "temp"))),
        None,
    )
    wind_col = next(
        (c for c in df.columns if any(k in str(c).lower() for k in ("ws10m", "wind"))),
        None,
    )

    n_rows = int(len(df))
    n_years = max(1.0, n_rows / 8760.0) if n_rows >= 8760 else 1.0

    if ghi_col is not None:
        ghi_series = pd.to_numeric(df[ghi_col], errors="coerce").dropna()
        total_kwh_m2 = float(ghi_series.sum() / 1000.0)
        ghi_kwh_m2_yr = total_kwh_m2 / n_years if n_rows >= 8760 else total_kwh_m2
    else:
        ghi_kwh_m2_yr = 2100.0

    solar_flh = round(ghi_kwh_m2_yr * 0.82, 1)
    mean_temp = (
        round(float(pd.to_numeric(df[temp_col], errors="coerce").mean()), 2)
        if temp_col is not None and not pd.to_numeric(df[temp_col], errors="coerce").dropna().empty
        else 21.5
    )
    mean_wind_10m = (
        round(float(pd.to_numeric(df[wind_col], errors="coerce").mean()), 2)
        if wind_col is not None and not pd.to_numeric(df[wind_col], errors="coerce").dropna().empty
        else 6.5
    )

    return {
        "site": site_name,
        "region": region,
        "hours_analyzed": n_rows,
        "ghi_kwh_m2_yr": round(float(ghi_kwh_m2_yr), 1),
        "solar_flh_hours": solar_flh,
        "mean_temp_c": mean_temp,
        "mean_wind_10m_ms": mean_wind_10m,
        "source": path.name,
    }


def parse_wind_excel(filename: str, region: str) -> dict:
    path = BASE_DATA_DIR / filename
    if not path.exists():
        return {}
    xl = pd.ExcelFile(path)
    summary = {"region": region, "source": filename, "sheets": {}}
    for sheet in xl.sheet_names:
        df = pd.read_excel(path, sheet_name=sheet)
        summary["sheets"][sheet] = _clean_records(df, max_rows=80)
    return summary


def ingest_all() -> None:
    master: dict = {
        "metadata": {
            "project": "H2-Maroc Decision Studio (SHERPA x ECC)",
            "exchange_rate_mad_per_eur": 10.80,
            "wacc_default": 0.08,
        },
        "solar_pvgis": {},
        "wind_gwa": {},
        "lcoh_morocco": {},
        "storage_v3": {},
        "desalination_v6": {},
        "efuels_v2": {},
        "consolidated_db": {},
    }

    # 1. PVGIS 2005-2023 (Dakhla, Laâyoune, Safi)
    for keywords, site, reg in [
        (["dakhla"], "Dakhla", "Dakhla-Oued Eddahab"),
        (["laayoune", "laâyoune"], "Laâyoune", "Laâyoune-Sakia El Hamra"),
        (["safi"], "Safi", "Marrakech-Safi"),
    ]:
        parsed = parse_pvgis_hourly(keywords, site, reg)
        if parsed:
            master["solar_pvgis"][site] = parsed

    # 2. Global Wind Atlas
    for fname, reg in [
        ("Bases de données éoliennes Laâyoune-Sakia El Hamra.xlsx", "Laâyoune-Sakia El Hamra"),
        ("Bases de données éoliennes Tanger_Tetouan_Al_Hoceima.xlsx", "Tanger-Tétouan-Al Hoceïma"),
        ("SHERPA_GWA_Marrakech_Safi_Parametres_Unites.xlsx", "Marrakech-Safi"),
    ]:
        parsed_w = parse_wind_excel(fname, reg)
        if parsed_w:
            master["wind_gwa"][reg] = parsed_w

    # 3. LCOH Hydrogène Maroc
    lcoh_path = BASE_DATA_DIR / "collecte_donnees_LCOH_hydrogene_Maroc (1).xlsx"
    if lcoh_path.exists():
        xl = pd.ExcelFile(lcoh_path)
        for sheet in xl.sheet_names:
            master["lcoh_morocco"][sheet] = _clean_records(pd.read_excel(lcoh_path, sheet_name=sheet))

    # 4. BDD Stockage v3
    stock_path = BASE_DATA_DIR / "BDD_Stockage_v3 (1).xlsx"
    if stock_path.exists():
        xl = pd.ExcelFile(stock_path)
        for sheet in xl.sheet_names:
            master["storage_v3"][sheet] = _clean_records(pd.read_excel(stock_path, sheet_name=sheet))

    # 5. BDD Dessalement v6
    desal_path = BASE_DATA_DIR / "BDD_Dessalement_v6.xlsx"
    if desal_path.exists():
        xl = pd.ExcelFile(desal_path)
        for sheet in xl.sheet_names:
            master["desalination_v6"][sheet] = _clean_records(pd.read_excel(desal_path, sheet_name=sheet))

    # 6. e-Fuels v2 (JSON natif + onglets Excel)
    efuels_json_path = BASE_DATA_DIR / "SHERPA_Data_efuels_v2.json"
    if efuels_json_path.exists():
        master["efuels_v2"]["json_payload"] = json.loads(efuels_json_path.read_text(encoding="utf-8"))
    efuels_xlsx_path = BASE_DATA_DIR / "SHERPA_Data_efuels_v2.xlsx"
    if efuels_xlsx_path.exists():
        xl = pd.ExcelFile(efuels_xlsx_path)
        for sheet in xl.sheet_names:
            master["efuels_v2"][sheet] = _clean_records(pd.read_excel(efuels_xlsx_path, sheet_name=sheet))

    # 7. Base de données rassemblées
    cons_path = BASE_DATA_DIR / "Base de données rassemblées.xlsx"
    if cons_path.exists():
        xl = pd.ExcelFile(cons_path)
        for sheet in xl.sheet_names:
            master["consolidated_db"][sheet] = _clean_records(pd.read_excel(cons_path, sheet_name=sheet))

    OUT_PATH.write_text(json.dumps(master, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"OK -> {OUT_PATH} généré avec succès.")
    print("Sites PVGIS:", {k: v.get("hours_analyzed") for k, v in master["solar_pvgis"].items()})


if __name__ == "__main__":
    ingest_all()