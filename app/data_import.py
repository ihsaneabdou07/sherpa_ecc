from pathlib import Path
from typing import Literal
import json
import pandas as pd
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from app.data_loader import reload_master_db

router = APIRouter(prefix="/data", tags=["Data Import"])

PROJECT_ROOT = Path(__file__).resolve().parent.parent
BASE_DB_PATH = PROJECT_ROOT / "data" / "sherpa_master_db.json"
CUSTOM_IMPORTS_DIR = PROJECT_ROOT / "data" / "custom_imports"
CUSTOM_IMPORTS_DIR.mkdir(parents=True, exist_ok=True)


def _normalize_columns(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.columns = [
        str(c).strip().lower().replace(" ", "_").replace("é", "e").replace("è", "e")
        for c in df.columns
    ]
    return df.dropna(how="all")


@router.post("/import-excel")
async def import_excel_table(
    file: UploadFile = File(...),
    target_section: str = Form("custom_tables"),
    mode: Literal["merge", "replace_section", "append"] = Form("merge"),
    key_column: str = Form("id"),
):
    filename = file.filename or ""
    if not filename.lower().endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Format accepté : .xlsx ou .xls")

    saved_path = CUSTOM_IMPORTS_DIR / filename
    content = await file.read()
    saved_path.write_bytes(content)

    try:
        excel_file = pd.ExcelFile(saved_path)
        sheets_data: dict[str, list[dict]] = {}
        for sheet in excel_file.sheet_names:
            df = _normalize_columns(excel_file.parse(sheet))
            sheets_data[sheet] = df.where(pd.notna(df), None).to_dict(orient="records")
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Erreur de lecture Excel : {exc}") from exc

    db = json.loads(BASE_DB_PATH.read_text(encoding="utf-8")) if BASE_DB_PATH.exists() else {}
    if target_section not in db or not isinstance(db[target_section], dict):
        db[target_section] = {}

    imported_rows_count = 0
    for sheet_name, rows in sheets_data.items():
        imported_rows_count += len(rows)
        if mode == "replace_section" or sheet_name not in db[target_section]:
            db[target_section][sheet_name] = rows
            continue

        existing_rows = db[target_section][sheet_name]
        if not isinstance(existing_rows, list) or mode == "append":
            db[target_section][sheet_name] = (
                existing_rows + rows if isinstance(existing_rows, list) else rows
            )
            continue

        norm_key = key_column.strip().lower()
        indexed = {
            str(item[norm_key]): dict(item)
            for item in existing_rows
            if isinstance(item, dict) and item.get(norm_key) is not None
        }
        unkeyed = [
            item for item in existing_rows
            if not isinstance(item, dict) or item.get(norm_key) is None
        ]

        for row in rows:
            k_val = row.get(norm_key)
            if k_val is not None and str(k_val) in indexed:
                indexed[str(k_val)].update(row)
            elif k_val is not None:
                indexed[str(k_val)] = row
            else:
                unkeyed.append(row)

        db[target_section][sheet_name] = list(indexed.values()) + unkeyed

    BASE_DB_PATH.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")
    reload_master_db()

    return {
        "status": "ok",
        "file": filename,
        "sheets": list(sheets_data.keys()),
        "imported_rows": imported_rows_count,
        "target_section": target_section,
        "mode": mode,
    }