#!/usr/bin/env python3
"""Generate deterministic, valid documents for content-inspection benchmarks."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from docx import Document
from openpyxl import Workbook
from pptx import Presentation
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas


def build_docx(root: Path) -> dict[str, object]:
    target = root / "semantic-report.docx"
    document = Document()
    document.add_heading("Quarterly Lighthouse", level=1)
    document.add_paragraph("Semantic-first inspection avoids full-page screenshots.")
    table = document.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "Metric"
    table.cell(0, 1).text = "Value"
    table.cell(1, 0).text = "Token reduction"
    table.cell(1, 1).text = "92 percent"
    document.add_heading("Verification", level=2)
    document.add_paragraph("Use targeted visual checks only when layout evidence is required.")
    document.save(target)
    return {"file": target.name, "required": ["Quarterly Lighthouse", "Token reduction", "92 percent", "Verification"]}


def build_pptx(root: Path) -> dict[str, object]:
    target = root / "semantic-deck.pptx"
    presentation = Presentation()
    first = presentation.slides.add_slide(presentation.slide_layouts[1])
    first.shapes.title.text = "Semantic Reading"
    first.placeholders[1].text = "Outline first\nRead selected slides"
    first.notes_slide.notes_text_frame.text = "Presenter note: screenshots are an escalation path."
    second = presentation.slides.add_slide(presentation.slide_layouts[5])
    second.shapes.title.text = "Quality Gate"
    table = second.shapes.add_table(2, 2, 914400, 1828800, 5486400, 1371600).table
    table.cell(0, 0).text = "Check"
    table.cell(0, 1).text = "Status"
    table.cell(1, 0).text = "Reading order"
    table.cell(1, 1).text = "Pass"
    presentation.save(target)
    return {"file": target.name, "required": ["Semantic Reading", "Outline first", "Quality Gate", "Reading order"], "bonus": ["Presenter note"]}


def build_xlsx(root: Path) -> dict[str, object]:
    target = root / "semantic-workbook.xlsx"
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Efficiency"
    sheet.append(["Method", "Payload units"])
    sheet.append(["Screenshots", 12000])
    sheet.append(["Semantic text", 900])
    sheet["B4"] = "=B2-B3"
    sheet.merge_cells("A5:B5")
    sheet["A5"] = "Selective reading wins"
    workbook.save(target)
    return {"file": target.name, "required": ["Efficiency", "Screenshots", "Semantic text", "Selective reading wins"], "bonus": ["B2-B3"]}


def build_pdf(root: Path) -> dict[str, object]:
    target = root / "semantic-paper.pdf"
    pdf = canvas.Canvas(str(target), pagesize=letter, invariant=True)
    pdf.setTitle("Semantic Paper")
    pdf.drawString(72, 720, "Digital PDF page one: searchable semantic text.")
    pdf.showPage()
    pdf.drawString(72, 720, "Digital PDF page two: targeted verification only.")
    pdf.save()
    return {"file": target.name, "required": ["Digital PDF page one", "Digital PDF page two"]}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    fixtures = [build_docx(args.output), build_pptx(args.output), build_xlsx(args.output), build_pdf(args.output)]
    manifest = {"schemaVersion": 1, "fixtures": fixtures}
    (args.output / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(args.output / "manifest.json")


if __name__ == "__main__":
    main()
