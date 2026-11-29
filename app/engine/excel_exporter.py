from io import BytesIO
from typing import Any, Dict, List, Optional
import openpyxl
from openpyxl.chart import BarChart, LineChart, Reference, ScatterChart, Series
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


def build_native_excel_report(
    region: str,
    city: Optional[str],
    target_product: str,
    annual_production_tonnes: float,
    architectures: List[dict],
    sensitivity_curve: List[dict],
    pareto_others: List[dict],
    lang: str = "fr",
    applied_overrides: Optional[Dict[str, Any]] = None,
) -> BytesIO:
    is_en = lang == "en"
    wb = openpyxl.Workbook()

    # Styles communs
    header_fill = PatternFill(start_color="065F46", end_color="065F46", fill_type="solid")
    sub_fill = PatternFill(start_color="ECFDF5", end_color="ECFDF5", fill_type="solid")
    zebra_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    warn_fill = PatternFill(start_color="FFF7ED", end_color="FFF7ED", fill_type="solid")

    title_font = Font(name="Calibri", size=14, bold=True, color="064E3B")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    bold_font = Font(name="Calibri", size=10.5, bold=True, color="0F172A")
    regular_font = Font(name="Calibri", size=10.5, color="1E293B")

    thin_border = Border(
        left=Side(style="thin", color="CBD5E1"),
        right=Side(style="thin", color="CBD5E1"),
        top=Side(style="thin", color="CBD5E1"),
        bottom=Side(style="thin", color="CBD5E1"),
    )

    # =========================================================================
    # ONGLET 1 : SYNTHÈSE & ARCHITECTURES DÉTAILLÉES
    # =========================================================================
    ws1 = wb.active
    ws1.title = "Architectures"

    loc_label = f"{city} ({region})" if city else region
    ws1["A1"] = (
        f"H2-Maroc Decision Studio — Technical & Economic Report ({loc_label})"
        if is_en
        else f"H2-Maroc Decision Studio — Rapport Techno-Économique ({loc_label})"
    )
    ws1["A1"].font = title_font

    # Bloc paramètres projet
    meta_rows = [
        ("Region / Région", region),
        ("City / Hub", city or ("All region" if is_en else "Toute la région")),
        ("Target Product / Produit", target_product),
        ("Annual Production (t/yr)", annual_production_tonnes),
    ]
    if applied_overrides:
        for k, v in applied_overrides.items():
            meta_rows.append((f"Override: {k}", v))

    row_idx = 3
    for label, val in meta_rows:
        ws1.cell(row=row_idx, column=1, value=label).font = bold_font
        ws1.cell(row=row_idx, column=1).fill = sub_fill
        ws1.cell(row=row_idx, column=1).border = thin_border

        c_val = ws1.cell(row=row_idx, column=2, value=val)
        c_val.font = regular_font
        c_val.border = thin_border
        row_idx += 1

    # Tableau comparatif complet des 3 architectures
    table_start = row_idx + 1
    headers = (
        [
            "Rank",
            "Architecture",
            "Unit Cost",
            "Unit",
            "CO2 (kg/u)",
            "Water (L/u)",
            "TRL",
            "Ely (MW)",
            "RES (MW)",
            "Ratio Ely/RES",
            "Storage (h)",
            "FLH H2 (h)",
            "Eff. (%)",
            "Flex (/100)",
            "Constraints",
        ]
        if is_en
        else [
            "Rang",
            "Architecture",
            "Coût unitaire",
            "Unité",
            "CO2 (kg/u)",
            "Eau (L/u)",
            "TRL",
            "Ély (MW)",
            "EnR (MW)",
            "Ratio Ély/EnR",
            "Stockage (h)",
            "FLH H2 (h)",
            "Rend. (%)",
            "Flex (/100)",
            "Conformité",
        ]
    )

    for col_idx, h in enumerate(headers, start=1):
        cell = ws1.cell(row=table_start, column=col_idx, value=h)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = thin_border

    for idx, arch in enumerate(architectures):
        r = table_start + 1 + idx
        bd = arch.get("breakdown") or {}
        dp = arch.get("design_params") or {}
        cs = arch.get("constraints_status") or {"within_limits": True, "violations": []}
        status_text = (
            "OK"
            if cs.get("within_limits", True)
            else (", ".join(cs.get("violations", [])) or ("Exceeded" if is_en else "Dépassement"))
        )

        values = [
            arch.get("rank", idx + 1),
            arch.get("badge", ""),
            arch.get("cost", 0.0),
            arch.get("unit", ""),
            arch.get("co2", 0.0),
            arch.get("water", 0.0),
            arch.get("trl", ""),
            dp.get("electrolyzer_capacity_mw", ""),
            dp.get("res_capacity_mw", ""),
            dp.get("ely_res_ratio", ""),
            dp.get("storage_duration_hours", ""),
            bd.get("flh_h2_hours", ""),
            bd.get("electrolyzer_efficiency_pct", ""),
            bd.get("flexibility_index", ""),
            status_text,
        ]

        for col_idx, val in enumerate(values, start=1):
            c = ws1.cell(row=r, column=col_idx, value=val)
            c.font = bold_font if col_idx in (2, 3) else regular_font
            c.border = thin_border
            if not cs.get("within_limits", True) and col_idx == len(values):
                c.fill = warn_fill
            elif idx % 2 == 1:
                c.fill = zebra_fill

    # =========================================================================
    # ONGLET 2 : DÉCOMPOSITION DU COÛT UNITAIRE
    # =========================================================================
    ws2 = wb.create_sheet(title="Cost Breakdown" if is_en else "Décomposition Coûts")
    ws2["A1"] = (
        "Unit Production Cost Breakdown by Component"
        if is_en
        else "Décomposition du Coût Unitaire par Poste"
    )
    ws2["A1"].font = title_font

    bd_headers = (
        ["Architecture", "CAPEX & OPEX", "Renewable Electricity", "Water & Desalination", "Carbon Cost", "Total"]
        if is_en
        else ["Architecture", "CAPEX & OPEX", "Électricité EnR", "Eau & Dessalement", "Coût Carbone", "Total"]
    )
    for col_idx, h in enumerate(bd_headers, start=1):
        c = ws2.cell(row=3, column=col_idx, value=h)
        c.font = header_font
        c.fill = header_fill
        c.border = thin_border

    for idx, arch in enumerate(architectures):
        r = 4 + idx
        bd = arch.get("breakdown") or {}
        total_c = float(arch.get("cost", 0.0))
        capex_c = float(bd.get("capex_cost", round(total_c * 0.42, 3)))
        elec_c = float(bd.get("electricity_cost", round(total_c * 0.53, 3)))
        water_c = float(bd.get("water_cost", round(total_c * 0.05, 3)))
        carbon_c = float(bd.get("carbon_cost", 0.0))

        row_vals = [arch.get("badge", ""), capex_c, elec_c, water_c, carbon_c, total_c]
        for col_idx, val in enumerate(row_vals, start=1):
            c = ws2.cell(row=r, column=col_idx, value=val)
            c.font = bold_font if col_idx in (1, 6) else regular_font
            c.border = thin_border

    if architectures:
        bar_chart = BarChart()
        bar_chart.type = "col"
        bar_chart.grouping = "stacked"
        bar_chart.overlap = 100
        bar_chart.title = "Cost Structure" if is_en else "Structure des coûts"
        bar_chart.y_axis.title = architectures[0].get("unit", "€/kg")
        data_ref = Reference(ws2, min_col=2, min_row=3, max_col=5, max_row=3 + len(architectures))
        cats_ref = Reference(ws2, min_col=1, min_row=4, max_row=3 + len(architectures))
        bar_chart.add_data(data_ref, titles_from_data=True)
        bar_chart.set_categories(cats_ref)
        bar_chart.width = 16
        bar_chart.height = 10
        ws2.add_chart(bar_chart, "A9")

    # =========================================================================
    # ONGLET 3 : SENSIBILITÉ FLH & PARETO
    # =========================================================================
    ws3 = wb.create_sheet(title="Sensitivity & Pareto" if is_en else "Sensibilité & Pareto")
    ws3["A1"] = "FLH Sensitivity Analysis" if is_en else "Analyse de Sensibilité (FLH)"
    ws3["A1"].font = title_font

    sens_headers = ["FLH (h)", "Variation", "#1 Best overall", "#2 Lowest cost", "#3 Lowest CO2"]
    for col_idx, h in enumerate(sens_headers, start=1):
        c = ws3.cell(row=3, column=col_idx, value=h)
        c.font = header_font
        c.fill = header_fill
        c.border = thin_border

    for idx, pt in enumerate(sensitivity_curve):
        r = 4 + idx
        vals = [
            pt.get("flh", 0),
            pt.get("label", ""),
            pt.get("arch-1", 0.0),
            pt.get("arch-2", 0.0),
            pt.get("arch-3", 0.0),
        ]
        for col_idx, val in enumerate(vals, start=1):
            c = ws3.cell(row=r, column=col_idx, value=val)
            c.font = regular_font
            c.border = thin_border

    if sensitivity_curve:
        line_chart = LineChart()
        line_chart.title = "Cost vs FLH" if is_en else "Sensibilité Coût / FLH"
        line_chart.y_axis.title = architectures[0].get("unit", "€/kg") if architectures else "Cost"
        line_chart.x_axis.title = "FLH (h)"
        data_ref = Reference(ws3, min_col=3, min_row=3, max_col=5, max_row=3 + len(sensitivity_curve))
        cats_ref = Reference(ws3, min_col=1, min_row=4, max_row=3 + len(sensitivity_curve))
        line_chart.add_data(data_ref, titles_from_data=True)
        line_chart.set_categories(cats_ref)
        line_chart.width = 16
        line_chart.height = 10
        ws3.add_chart(line_chart, "G3")

    # Tableau Pareto à droite / dessous
    pareto_start = 4 + len(sensitivity_curve) + 2
    ws3.cell(row=pareto_start, column=1, value="Pareto Frontier (Cost vs CO2)").font = bold_font
    ws3.cell(row=pareto_start + 1, column=1, value="Cost").font = header_font
    ws3.cell(row=pareto_start + 1, column=1).fill = header_fill
    ws3.cell(row=pareto_start + 1, column=2, value="CO2 (kg/u)").font = header_font
    ws3.cell(row=pareto_start + 1, column=2).fill = header_fill

    for idx, p in enumerate(pareto_others):
        r = pareto_start + 2 + idx
        ws3.cell(row=r, column=1, value=p.get("cost", 0.0)).border = thin_border
        ws3.cell(row=r, column=2, value=p.get("co2", 0.0)).border = thin_border

    if pareto_others:
        scatter = ScatterChart()
        scatter.title = "Pareto Trade-off" if is_en else "Frontière de Pareto"
        scatter.x_axis.title = "Cost"
        scatter.y_axis.title = "CO2 (kg/u)"
        xvalues = Reference(ws3, min_col=1, min_row=pareto_start + 2, max_row=pareto_start + 1 + len(pareto_others))
        yvalues = Reference(ws3, min_col=2, min_row=pareto_start + 2, max_row=pareto_start + 1 + len(pareto_others))
        series = Series(yvalues, xvalues, title="Alternatives")
        series.marker.symbol = "circle"
        scatter.series.append(series)
        scatter.width = 16
        scatter.height = 10
        ws3.add_chart(scatter, "G19")

    # Ajustement automatique des largeurs de colonnes sur les 3 onglets
    for sheet in (ws1, ws2, ws3):
        for col in sheet.columns:
            max_len = 0
            col_letter = get_column_letter(col[0].column)
            for cell in col:
                if cell.value is not None:
                    max_len = max(max_len, len(str(cell.value)))
            sheet.column_dimensions[col_letter].width = max(12, min(max_len + 4, 34))

    output = BytesIO()
    wb.save(output)
    output.seek(0)
    return output