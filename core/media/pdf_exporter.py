"""Zero-AI-call ReportLab PDF exporter supporting chapter/full lecture, standard/handwritten, and light/dark themes."""

from __future__ import annotations

import io
import re
from typing import Any, Dict, List, Optional
from xml.sax.saxutils import escape

from reportlab.graphics.shapes import Drawing, Line, Polygon, Rect, String
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    PageBreak,
    Paragraph,
    Preformatted,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from core.ai.note_schemas import FlowDiagram, LectureDocument, format_seconds


_ROLE_PDF_COLORS = {
    "client": ("#0C4A6E", "#38BDF8", "#E0F2FE", "#0284C7"),
    "mobile": ("#0C4A6E", "#38BDF8", "#E0F2FE", "#0284C7"),
    "user": ("#0C4A6E", "#38BDF8", "#E0F2FE", "#0284C7"),
    "browser": ("#0C4A6E", "#38BDF8", "#E0F2FE", "#0284C7"),
    "cdn": ("#134E4A", "#2DD4BF", "#CCFBF1", "#0D9488"),
    "gateway": ("#134E4A", "#2DD4BF", "#CCFBF1", "#0D9488"),
    "load_balancer": ("#134E4A", "#2DD4BF", "#CCFBF1", "#0D9488"),
    "server": ("#1E1B4B", "#818CF8", "#EEF2FF", "#4F46E5"),
    "worker": ("#1E1B4B", "#818CF8", "#EEF2FF", "#4F46E5"),
    "database": ("#064E3B", "#34D399", "#ECFDF5", "#059669"),
    "object_storage": ("#2E1065", "#A78BFA", "#F5F3FF", "#7C3AED"),
    "file": ("#2E1065", "#A78BFA", "#F5F3FF", "#7C3AED"),
    "cache": ("#451A03", "#FBBF24", "#FEF3C7", "#D97706"),
    "queue": ("#431407", "#FB923C", "#FFEDD5", "#EA580C"),
    "warning": ("#4C0519", "#FB7185", "#FFE4E6", "#E11D48"),
    "note": ("#422006", "#FDE047", "#FEF9C3", "#CA8A04"),
}


def _infer_pdf_role(label: str, explicit: Optional[str]) -> str:
    if explicit and explicit in _ROLE_PDF_COLORS:
        return explicit
    low = (label or "").lower()
    if any(k in low for k in ("db", "sql", "postgres", "mysql", "database", "table")):
        return "database"
    if any(k in low for k in ("s3", "bucket", "blob", "object", "storage", "disk")):
        return "object_storage"
    if any(k in low for k in ("cache", "redis", "memcache")):
        return "cache"
    if any(k in low for k in ("queue", "kafka", "sqs", "rabbit")):
        return "queue"
    if any(k in low for k in ("cdn", "gateway", "load balancer", "lb")):
        return "load_balancer"
    if any(k in low for k in ("phone", "client", "user", "browser", "riya")):
        return "client"
    return "server"


def _flow_drawing(flow: FlowDiagram, dark: bool) -> Drawing:
    layers = flow.layers()
    width, gap = 468, 25
    ink = colors.HexColor("#F4F4F5" if dark else "#18181B")
    line = colors.HexColor("#A1A1AA" if dark else "#71717A")
    boxes, top = {}, 0
    for i, layer in enumerate(layers):
        cell = width / len(layer)
        w = min(cell - 8, 242)
        for j, node in enumerate(layer):
            lines = []
            for text, font in [(node.label, "Helvetica-Bold"), (node.badge or node.detail, "Helvetica")]:
                for part in simpleSplit(text or "", font, 9, w - 12):
                    while len(part) > 1 and stringWidth(part, font, 9) > w - 12:
                        cut = max(1, int((w - 12) / 5.5))
                        lines.append((part[:cut], font))
                        part = part[cut:]
                    lines.append((part, font))
            role = _infer_pdf_role(node.label, node.role)
            boxes[node.id] = ((j + .5) * cell, top, w, lines, role)
        h = 14 + max(len(boxes[n.id][3]) for n in layer) * 11
        for node in layer:
            boxes[node.id] += (h,)
        top += h + gap
    height = max(1, top - gap + 4)
    scale = min(1, 570 / height)
    drawing = Drawing(width * scale, height * scale)
    drawing.scale(scale, scale)
    for node in flow.nodes:
        x, y, _, _, _, h = boxes[node.id]
        start = height - y - h - 2
        for target in node.targets:
            tx, ty = boxes[target][:2]
            end = height - ty - 2
            mid = start - gap / 2
            drawing.add(Line(x, start, x, mid, strokeColor=line))
            drawing.add(Line(x, mid, tx, mid, strokeColor=line))
            drawing.add(Line(tx, mid, tx, end, strokeColor=line))
            drawing.add(Polygon([tx, end, tx - 3, end + 5, tx + 3, end + 5], fillColor=line, strokeColor=None))
    for x, y, w, lines, role, h in boxes.values():
        base = height - y - h - 2
        df, ds, lf, ls = _ROLE_PDF_COLORS[role]
        drawing.add(Rect(x - w / 2, base, w, h, rx=6, ry=6,
                         fillColor=colors.HexColor(df if dark else lf),
                         strokeColor=colors.HexColor(ds if dark else ls), strokeWidth=1.2))
        for i, (label, font) in enumerate(lines):
            drawing.add(String(x, base + (h + len(lines) * 11) / 2 - 9 - 11 * i, label,
                               textAnchor="middle", fontName=font, fontSize=9, fillColor=ink))
    return drawing


def _theme_palette(theme: str, style_mode: str) -> Dict[str, Any]:
    is_dark = theme == "dark"
    is_hand = style_mode == "handwritten"
    return {
        "bg": colors.HexColor("#141414" if is_dark else ("#FAF6EB" if is_hand else "#F8F7F2")),
        "card_bg": colors.HexColor("#202020" if is_dark else "#FFFFFF"),
        "text": colors.HexColor("#F5F5F5" if is_dark else "#1B1B1B"),
        "muted": colors.HexColor("#A3A3A3" if is_dark else "#6B6860"),
        "accent": colors.HexColor("#E05A47" if is_dark else "#B73523"),
        "green": colors.HexColor("#5BA88F" if is_dark else "#447B68"),
        "amber": colors.HexColor("#F59E0B" if is_dark else "#92400E"),
        "blue": colors.HexColor("#60A5FA" if is_dark else "#1E40AF"),
        "border": colors.HexColor("#2F2F2F" if is_dark else "#E3DDD2"),
        "code_bg": colors.HexColor("#0D0D0D" if is_dark else "#1E1B18"),
        "heading_font": "Times-BoldItalic" if is_hand else "Times-Bold",
        "body_font": "Times-Italic" if is_hand else "Helvetica",
        "bold_font": "Times-BoldItalic" if is_hand else "Helvetica-Bold",
    }


from core.ai.quality import strip_list_prefix, tokenize_inline


def _render_pdf_tokens(tokens: list[tuple], *, dark: bool, in_highlight: bool = False) -> str:
    code_color = "#FDE68A" if (dark and in_highlight) else ("#451A03" if in_highlight else ("#A5B4FC" if dark else "#4338CA"))
    hl_bg = "#451A03" if dark else "#FEF08A"
    hl_fg = "#FDE68A" if dark else "#451A03"
    parts: list[str] = []
    for kind, val in tokens:
        if kind == "text":
            parts.append(escape(val))
        elif kind == "code":
            parts.append(f'<font name="Courier" color="{code_color}">{escape(val)}</font>')
        elif kind == "bold":
            parts.append(f"<b>{_render_pdf_tokens(val, dark=dark, in_highlight=in_highlight)}</b>")
        else:
            inner = _render_pdf_tokens(val, dark=dark, in_highlight=True)
            parts.append(f'<font backColor="{hl_bg}" color="{hl_fg}">{inner}</font>')
    return "".join(parts)


def _safe_para_text(text: str, dark: bool = False) -> str:
    clean = (text or "").replace("\r\n", "\n")
    clean = clean.encode("latin-1", "ignore").decode("latin-1")
    return _render_pdf_tokens(tokenize_inline(clean), dark=dark).replace("\n", "<br/>")


def _draw_page_chrome(canvas, doc, palette: Dict[str, Any], title: str):
    canvas.saveState()
    w, h = A4
    canvas.setFillColor(palette["bg"])
    canvas.rect(0, 0, w, h, fill=1, stroke=0)

    canvas.setStrokeColor(palette["border"])
    canvas.setLineWidth(0.5)
    canvas.line(18 * mm, 14 * mm, w - 18 * mm, 14 * mm)

    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(palette["muted"])
    safe_title = (title or "NotesGen AI")[:60].encode("latin-1", "ignore").decode("latin-1")
    canvas.drawString(18 * mm, 9 * mm, f"NotesGen AI · {safe_title}")
    canvas.drawRightString(w - 18 * mm, 9 * mm, f"Page {doc.page}")
    canvas.restoreState()


def generate_lecture_pdf_bytes(
    chat: Dict[str, Any],
    theme: str = "light",
    style_mode: str = "standard",
    export_mode: str = "detailed",
    chapter_id: Optional[str] = None,
) -> bytes:
    """Render saved lecture notes (v2 structured JSON or v1 Markdown) into a clean PDF."""
    palette = _theme_palette(theme=theme, style_mode=style_mode)
    buffer = io.BytesIO()
    title = chat.get("title") or "NotesGen Study Notes"

    pdf_doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=20 * mm,
        title=title,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "NGTitle",
        parent=styles["Title"],
        fontName=palette["heading_font"],
        fontSize=20,
        leading=25,
        textColor=palette["text"],
        spaceAfter=6,
    )
    meta_style = ParagraphStyle(
        "NGMeta",
        parent=styles["Normal"],
        fontName=palette["body_font"],
        fontSize=9.5,
        leading=13,
        textColor=palette["muted"],
        spaceAfter=12,
    )
    h1_style = ParagraphStyle(
        "NGH1",
        parent=styles["Heading1"],
        fontName=palette["heading_font"],
        fontSize=15,
        leading=20,
        textColor=palette["accent"],
        spaceBefore=10,
        spaceAfter=6,
        keepWithNext=True,
    )
    h2_style = ParagraphStyle(
        "NGH2",
        parent=styles["Heading2"],
        fontName=palette["bold_font"],
        fontSize=12.5,
        leading=17,
        textColor=palette["text"],
        spaceBefore=8,
        spaceAfter=4,
        keepWithNext=True,
    )
    body_style = ParagraphStyle(
        "NGBody",
        parent=styles["Normal"],
        fontName=palette["body_font"],
        fontSize=10,
        leading=14.5,
        textColor=palette["text"],
        spaceAfter=5,
    )
    callout_style = ParagraphStyle(
        "NGCallout",
        parent=styles["Normal"],
        fontName=palette["body_font"],
        fontSize=9.5,
        leading=14,
        textColor=palette["text"],
        leftIndent=8,
        rightIndent=8,
        spaceBefore=3,
        spaceAfter=5,
    )
    code_style = ParagraphStyle(
        "NGCode",
        parent=styles["Code"],
        fontName="Courier",
        fontSize=8.2,
        leading=11.5,
        textColor=colors.HexColor("#F5F5F4"),
        backColor=palette["code_bg"],
        leftIndent=6,
        rightIndent=6,
        spaceBefore=4,
        spaceAfter=6,
    )

    story: List[Any] = [
        Paragraph(_safe_para_text(title), title_style),
        Paragraph(
            _safe_para_text(
                f"Subject: {chat.get('subject') or 'General'}  |  "
                f"Language: {(chat.get('language') or 'english').title()}  |  "
                f"Mode: {export_mode.title()} ({style_mode.title()})"
            ),
            meta_style,
        ),
    ]

    structured = chat.get("structured_notes")
    if structured and isinstance(structured, dict) and structured.get("chapters"):
        doc_obj = LectureDocument.model_validate(structured)
        chapters = doc_obj.chapters
        if chapter_id:
            filtered = [c for c in chapters if c.id == chapter_id]
            if filtered:
                chapters = filtered

        if export_mode == "revision":
            story.append(Paragraph("Quick Revision Summary", h1_style))
            rev_items = doc_obj.revisionSummary
            if chapter_id:
                rev_items = [r for r in rev_items if r.chapterId == chapter_id]
            for item in rev_items:
                story.append(Paragraph(_safe_para_text(f"{item.title} ({item.type})"), h2_style))
                if item.front and item.back:
                    story.append(Paragraph(_safe_para_text(f"Q: {item.front}"), body_style))
                    story.append(Paragraph(_safe_para_text(f"A: {item.back}"), callout_style))
                else:
                    story.append(Paragraph(_safe_para_text(item.content), body_style))
            if not rev_items:
                for ch in chapters:
                    story.append(Paragraph(_safe_para_text(ch.title), h2_style))
                    for t in ch.takeaways:
                        story.append(Paragraph(_safe_para_text(f"• {t}"), body_style))
        else:
            for idx, ch in enumerate(chapters):
                if idx > 0:
                    story.append(PageBreak())
                span = f"[{format_seconds(ch.startTime)} - {format_seconds(ch.endTime)}]"
                story.append(Paragraph(_safe_para_text(f"{span} {ch.title}"), h1_style))

                if ch.objectives:
                    story.append(Paragraph("Learning Objectives", h2_style))
                    for obj in ch.objectives:
                        story.append(Paragraph(_safe_para_text(f"• {strip_list_prefix(obj)}", theme == "dark"), body_style))

                for concept in ch.concepts:
                    story.append(Paragraph(_safe_para_text(concept.title, theme == "dark"), h2_style))
                    if concept.summary:
                        story.append(Paragraph(_safe_para_text(concept.summary, theme == "dark"), body_style))

                    for blk in concept.blocks:
                        source_label = "Instructor" if blk.sourceType == "instructor" else "AI Note"
                        if blk.title:
                            story.append(Paragraph(_safe_para_text(f"{blk.title} [{source_label}]", theme == "dark"), body_style))

                        if blk.type == "code" and blk.content:
                            safe_code = blk.content.encode("latin-1", "ignore").decode("latin-1")
                            story.append(Preformatted(safe_code, code_style))
                        elif blk.type == "diagram" and blk.flow:
                            try:
                                story.append(_flow_drawing(blk.flow, theme == "dark"))
                            except ValueError:
                                pass  # Keep the text explanation for incomplete graphs.
                            for number, step in enumerate(blk.flow.steps, 1):
                                story.append(Paragraph(_safe_para_text(f"{number}. {strip_list_prefix(step)}", theme == "dark"), body_style))
                        elif blk.type == "diagram" and blk.content:
                            story.append(Paragraph("Diagram Specification (Mermaid):", body_style))
                            safe_diag = blk.content.encode("latin-1", "ignore").decode("latin-1")
                            story.append(Preformatted(safe_diag, code_style))
                        elif blk.type == "formula" and blk.content:
                            story.append(Paragraph(_safe_para_text(f"Formula: {blk.content}", theme == "dark"), callout_style))
                        elif blk.items:
                            for i_idx, item in enumerate(blk.items, 1):
                                marker = f"{i_idx}." if blk.type == "step_list" else "•"
                                story.append(Paragraph(_safe_para_text(f"{marker} {strip_list_prefix(item)}", theme == "dark"), body_style))
                        elif blk.headers and blk.rows:
                            table_data = [[Paragraph(_safe_para_text(h, theme == "dark"), body_style) for h in blk.headers]]
                            for row in blk.rows:
                                table_data.append([Paragraph(_safe_para_text(cell, theme == "dark"), body_style) for cell in row])
                            col_count = max(len(blk.headers), max((len(r) for r in blk.rows), default=1))
                            col_w = (A4[0] - 36 * mm) / max(1, col_count)
                            tbl = Table(table_data, colWidths=[col_w] * col_count, repeatRows=1)
                            tbl.setStyle(
                                TableStyle(
                                    [
                                        ("BACKGROUND", (0, 0), (-1, 0), palette["card_bg"]),
                                        ("GRID", (0, 0), (-1, -1), 0.5, palette["border"]),
                                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                                        ("PADDING", (0, 0), (-1, -1), 5),
                                    ]
                                )
                            )
                            story.append(Spacer(1, 3))
                            story.append(tbl)
                            story.append(Spacer(1, 5))
                        elif blk.content:
                            st_target = callout_style if blk.type in {"analogy", "intuition", "warning", "key_takeaway"} else body_style
                            story.append(Paragraph(_safe_para_text(blk.content, theme == "dark"), st_target))

                if ch.takeaways:
                    story.append(Paragraph("Chapter Key Takeaways", h2_style))
                    for t in ch.takeaways:
                        story.append(Paragraph(_safe_para_text(f"• {strip_list_prefix(t)}", theme == "dark"), body_style))
    else:
        # Legacy v1 Markdown fallback
        raw_md = chat.get("notes") or ""
        for line in raw_md.splitlines():
            stripped = line.strip()
            if not stripped:
                story.append(Spacer(1, 4))
            elif stripped.startswith("## "):
                story.append(Paragraph(_safe_para_text(stripped[3:]), h1_style))
            elif stripped.startswith("### "):
                story.append(Paragraph(_safe_para_text(stripped[4:]), h2_style))
            elif stripped.startswith("# "):
                story.append(Paragraph(_safe_para_text(stripped[2:]), h1_style))
            else:
                clean_line = re.sub(r"\*\*(.*?)\*\*", r"\1", stripped)
                story.append(Paragraph(_safe_para_text(clean_line), body_style))

    pdf_doc.build(
        story,
        onFirstPage=lambda c, d: _draw_page_chrome(c, d, palette, title),
        onLaterPages=lambda c, d: _draw_page_chrome(c, d, palette, title),
    )
    return buffer.getvalue()
