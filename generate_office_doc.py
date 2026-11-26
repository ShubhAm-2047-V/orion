"""
Orion OS Office Document Generator (PPTX & DOCX).
Generates professional presentations and Word documents from structured JSON.
"""
import sys
import json
import os
import io

def generate_pptx(data: dict) -> bytes:
    from pptx import Presentation
    from pptx.util import Inches, Pt
    from pptx.dml.color import RGBColor
    from pptx.enum.text import PP_ALIGN

    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)  # 16:9 Widescreen

    NAVY = RGBColor(15, 23, 42)      # #0f172a
    SLATE = RGBColor(30, 41, 59)     # #1e293b
    BLUE = RGBColor(37, 99, 235)     # #2563eb
    LIGHT_BG = RGBColor(248, 250, 252)
    GRAY = RGBColor(100, 116, 139)
    WHITE = RGBColor(255, 255, 255)

    title_text = data.get("title", "Executive Presentation")
    slides_data = data.get("slides", [])

    blank_layout = prs.slide_layouts[6]

    # Slide 1: Cover Slide
    cover_slide = prs.slides.add_slide(blank_layout)
    bg_shape = cover_slide.shapes.add_shape(1, 0, 0, prs.slide_width, prs.slide_height)  # MSO_SHAPE.RECTANGLE
    bg_shape.fill.solid()
    bg_shape.fill.fore_color.rgb = NAVY
    bg_shape.line.fill.background()

    # Cover Title Box
    title_box = cover_slide.shapes.add_textbox(Inches(1.2), Inches(2.2), Inches(11), Inches(2.2))
    tf = title_box.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = title_text
    p.font.size = Pt(44)
    p.font.bold = True
    p.font.color.rgb = WHITE
    p.font.name = "Arial"

    # Cover Subtitle
    sub_box = cover_slide.shapes.add_textbox(Inches(1.2), Inches(4.5), Inches(11), Inches(1.5))
    tf_sub = sub_box.text_frame
    tf_sub.word_wrap = True
    p_sub = tf_sub.paragraphs[0]
    p_sub.text = data.get("subtitle", "Prepared by Orion OS AI Assistant for Shubham Vernekar")
    p_sub.font.size = Pt(20)
    p_sub.font.color.rgb = RGBColor(148, 163, 184)
    p_sub.font.name = "Arial"

    # Content Slides
    for slide_info in slides_data:
        slide = prs.slides.add_slide(blank_layout)

        # Light Background
        s_bg = slide.shapes.add_shape(1, 0, 0, prs.slide_width, prs.slide_height)
        s_bg.fill.solid()
        s_bg.fill.fore_color.rgb = LIGHT_BG
        s_bg.line.fill.background()

        # Top Accent Header Bar
        top_bar = slide.shapes.add_shape(1, 0, 0, prs.slide_width, Inches(1.1))
        top_bar.fill.solid()
        top_bar.fill.fore_color.rgb = NAVY
        top_bar.line.fill.background()

        # Slide Header Text
        h_box = slide.shapes.add_textbox(Inches(1.0), Inches(0.2), Inches(11.3), Inches(0.8))
        h_tf = h_box.text_frame
        h_tf.word_wrap = True
        h_p = h_tf.paragraphs[0]
        h_p.text = slide_info.get("heading", "Key Insights")
        h_p.font.size = Pt(26)
        h_p.font.bold = True
        h_p.font.color.rgb = WHITE
        h_p.font.name = "Arial"

        # Content Box
        c_box = slide.shapes.add_textbox(Inches(1.2), Inches(1.6), Inches(10.9), Inches(5.2))
        c_tf = c_box.text_frame
        c_tf.word_wrap = True

        points = slide_info.get("points", [])
        for idx, pt in enumerate(points):
            p_pt = c_tf.paragraphs[0] if idx == 0 else c_tf.add_paragraph()
            p_pt.text = f"• {pt}"
            p_pt.font.size = Pt(18)
            p_pt.font.color.rgb = SLATE
            p_pt.font.name = "Arial"
            p_pt.space_after = Pt(14)

    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()


def generate_docx(data: dict) -> bytes:
    import docx
    from docx.shared import Inches, Pt, RGBColor
    from docx.enum.text import WD_ALIGN_PARAGRAPH

    doc = docx.Document()

    # Margins
    sections = doc.sections
    for section in sections:
        section.top_margin = Inches(1)
        section.bottom_margin = Inches(1)
        section.left_margin = Inches(1)
        section.right_margin = Inches(1)

    title_text = data.get("title", "Executive Document")
    title_p = doc.add_paragraph()
    title_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title_run = title_p.add_run(title_text)
    title_run.font.size = Pt(26)
    title_run.font.bold = True
    title_run.font.name = "Arial"
    title_run.font.color.rgb = RGBColor(15, 23, 42)

    subtitle_text = data.get("subtitle", "Prepared for Shubham Vernekar | Orion OS Co-Pilot")
    sub_p = doc.add_paragraph()
    sub_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    sub_run = sub_p.add_run(subtitle_text)
    sub_run.font.size = Pt(12)
    sub_run.font.italic = True
    sub_run.font.color.rgb = RGBColor(100, 116, 139)

    doc.add_paragraph()  # Spacing

    body_sections = data.get("sections", [])
    for sec in body_sections:
        h_text = sec.get("heading", "Section")
        h = doc.add_heading(level=1)
        h_run = h.add_run(h_text)
        h_run.font.size = Pt(16)
        h_run.font.bold = True
        h_run.font.name = "Arial"
        h_run.font.color.rgb = RGBColor(30, 41, 59)

        content = sec.get("content", "")
        if content:
            p = doc.add_paragraph()
            p_run = p.add_run(content)
            p_run.font.size = Pt(11)
            p_run.font.name = "Arial"
            p_run.font.color.rgb = RGBColor(51, 65, 85)

        points = sec.get("points", [])
        for pt in points:
            bp = doc.add_paragraph(style='List Bullet')
            b_run = bp.add_run(pt)
            b_run.font.size = Pt(11)
            b_run.font.name = "Arial"
            b_run.font.color.rgb = RGBColor(51, 65, 85)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"error": "Usage: python generate_office_doc.py <format> <output_path> [input_json_path]"}))
        sys.exit(1)

    fmt = sys.argv[1].lower().strip()
    out_path = sys.argv[2]
    
    if len(sys.argv) >= 4 and os.path.exists(sys.argv[3]):
        with open(sys.argv[3], "r", encoding="utf-8") as f:
            data = json.load(f)
    else:
        # Read from stdin
        raw = sys.stdin.read()
        data = json.loads(raw) if raw.strip() else {}

    if fmt in ("pptx", "ppt"):
        content_bytes = generate_pptx(data)
    elif fmt in ("docx", "doc"):
        content_bytes = generate_docx(data)
    else:
        print(json.dumps({"error": f"Unsupported format: {fmt}"}))
        sys.exit(1)

    with open(out_path, "wb") as f:
        f.write(content_bytes)

    print(json.dumps({"status": "success", "file": out_path, "size": len(content_bytes)}))

if __name__ == "__main__":
    main()

