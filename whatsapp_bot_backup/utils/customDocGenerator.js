/**
 * ============================================================
 *  SHUBDEEP LABS / ORION OS — UNIVERSAL DOCUMENT GENERATOR
 *  Creates bespoke, publication-grade PPTX presentations,
 *  DOCX Word documents, and PDF reports on demand.
 * ============================================================
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const { execSync } = require("child_process");
const PDFDocument = require("pdfkit");
const { executeGeminiRequest, cleanAndParseJson } = require("./geminiHelper");

const PYTHON_OFFICE_SCRIPT = path.resolve(__dirname, "../../../generate_office_doc.py");

/**
 * Checks if the user command is asking to generate a document
 */
function isCustomDocCommand(text) {
  if (!text) return false;
  const clean = String(text).trim().toLowerCase();
  return (
    /^(?:create|generate|make|build|prepare|write)\s+(?:a\s+|an\s+)?(?:new\s+)?(ppt|pptx|presentation|powerpoint|slides|docx?|word(?:\s+doc(?:ument)?)?|pdf(?:\s+doc(?:ument)?)?|document|report)\b/i.test(clean) ||
    /^(?:ppt|pptx|docx?|pdf)\s+(?:on|about|for)\s+/i.test(clean) ||
    /(?:generate|make|create)\s+[\w\s-]+\s+(?:in|as)\s+(?:a\s+)?(ppt|pptx|docx?|word|pdf)\b/i.test(clean)
  );
}

/**
 * Extracts target format and topic from command
 */
function parseDocCommand(cmd) {
  const clean = String(cmd || "").trim();

  let format = "pdf";
  let topic = "";

  // Pattern 1: "create ppt on Operating Systems", "make docx for project report"
  const m1 = clean.match(/^(?:create|generate|make|build|prepare|write)\s+(?:a\s+|an\s+)?(?:new\s+)?(ppt|pptx|presentation|powerpoint|slides|docx?|word(?:\s+doc(?:ument)?)?|pdf(?:\s+doc(?:ument)?)?|document|report)\s+(?:on|about|for|regarding)?\s*([\s\S]+)$/i);
  if (m1) {
    const rawFmt = m1[1].toLowerCase();
    topic = m1[2].trim();
    if (/(?:ppt|presentation|powerpoint|slides)/i.test(rawFmt)) format = "pptx";
    else if (/(?:docx?|word)/i.test(rawFmt)) format = "docx";
    else format = "pdf";
  } else {
    // Pattern 2: "pptx on Operating Systems"
    const m2 = clean.match(/^(ppt|pptx|docx?|pdf)\s+(?:on|about|for)\s+([\s\S]+)$/i);
    if (m2) {
      const rawFmt = m2[1].toLowerCase();
      topic = m2[2].trim();
      if (/(?:ppt|pptx)/i.test(rawFmt)) format = "pptx";
      else if (/docx?/i.test(rawFmt)) format = "docx";
      else format = "pdf";
    } else {
      // Pattern 3: "generate osy exam notes in ppt"
      const m3 = clean.match(/(?:generate|make|create)\s+([\s\S]+?)\s+(?:in|as)\s+(?:a\s+)?(ppt|pptx|docx?|word|pdf)\b/i);
      if (m3) {
        topic = m3[1].trim();
        const rawFmt = m3[2].toLowerCase();
        if (/(?:ppt|pptx)/i.test(rawFmt)) format = "pptx";
        else if (/(?:docx?|word)/i.test(rawFmt)) format = "docx";
        else format = "pdf";
      } else {
        topic = clean.replace(/^(?:create|generate|make)\s+/i, "");
      }
    }
  }

  // Clean trailing punctuation or qualifiers
  topic = topic.replace(/[\.\?!]+$/g, "").trim();
  if (!topic) topic = "General Overview & Analysis";

  return { format, topic };
}

/**
 * Calls Gemini to generate structured document content in JSON
 */
async function generateDocumentContent(topic, format) {
  const prompt = `You are Orion OS Chief Technical Document Architect.
The user requested a complete, professional, publication-quality ${format.toUpperCase()} on the topic: "${topic}".

Generate comprehensive, well-structured, factually rich content.
Respond STRICTLY with JSON following this exact schema:

${format === "pptx" ? `{
  "title": "Short Impactful Title (Max 6 words)",
  "subtitle": "Informative Subtitle for Shubham Vernekar | Orion OS",
  "slides": [
    {
      "heading": "Slide Title",
      "points": [
        "In-depth key bullet point with details and context",
        "Second substantive bullet point",
        "Third actionable bullet point",
        "Fourth technical or practical takeaway"
      ]
    }
    // Include 5 to 7 detailed, high-value slides covering fundamentals, core mechanisms, real-world architecture, and conclusion.
  ]
}` : `{
  "title": "Executive Document Title",
  "subtitle": "Prepared by Orion OS AI Assistant for Shubham Vernekar",
  "sections": [
    {
      "heading": "Section Heading",
      "content": "A detailed 2-3 sentence introductory explanation.",
      "points": [
        "Detailed technical specification or core insight",
        "Practical implementation detail or critical metric",
        "Strategic recommendation or observation"
      ]
    }
    // Include 4 to 6 comprehensive sections covering background, core analysis, deep-dive mechanisms, case study / practical applications, and summary.
  ]
}`}`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
    },
  };

  const response = await executeGeminiRequest(payload);
  const rawText = response?.candidates?.[0]?.content?.parts?.[0]?.text;
  return cleanAndParseJson(rawText);
}

/**
 * Generates custom PDF from structured sections
 */
function renderCustomPdf(data) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margin: 40,
        info: {
          Title: data.title || "Executive Document",
          Author: "Orion OS Document Engine",
          Subject: data.subtitle || "Prepared for Shubham Vernekar",
        },
      });

      const buffers = [];
      doc.on("data", (b) => buffers.push(b));
      doc.on("end", () => resolve(Buffer.concat(buffers)));

      const pageWidth = doc.page.width;
      const pageHeight = doc.page.height;
      const contentWidth = pageWidth - 80;

      // Header Banner
      doc.rect(40, 40, contentWidth, 75).fill("#0f172a");
      doc.fillColor("#38bdf8").fontSize(9).font("Helvetica-Bold")
        .text("SHUBDEEP LABS  |  ORION OS INTELLIGENCE ENGINE", 55, 52);

      const title = String(data.title || "Executive Report").replace(/[^\x20-\x7E]/g, "");
      doc.fillColor("#ffffff").fontSize(18).font("Helvetica-Bold")
        .text(title.slice(0, 50), 55, 68);

      const subtitle = String(data.subtitle || "Prepared for Shubham Vernekar").replace(/[^\x20-\x7E]/g, "");
      doc.fillColor("#94a3b8").fontSize(9).font("Helvetica")
        .text(subtitle.slice(0, 75), 55, 93);

      let currentY = 135;

      const sections = data.sections || [];
      for (const sec of sections) {
        const heading = String(sec.heading || "Section").replace(/[^\x20-\x7E]/g, "");
        const content = String(sec.content || "").replace(/[^\x20-\x7E]/g, "");
        const points = sec.points || [];

        // Check overflow
        if (currentY + 80 > pageHeight - 50) {
          doc.addPage();
          currentY = 40;
        }

        // Section Heading
        doc.rect(40, currentY, contentWidth, 22).fill("#1e293b");
        doc.fillColor("#38bdf8").fontSize(11).font("Helvetica-Bold")
          .text(heading, 50, currentY + 6, { width: contentWidth - 20 });
        currentY += 28;

        if (content) {
          doc.fillColor("#334155").fontSize(9.5).font("Helvetica")
            .text(content, 45, currentY, { width: contentWidth - 10, align: "justify" });
          currentY += doc.heightOfString(content, { width: contentWidth - 10 }) + 8;
        }

        for (const pt of points) {
          const ptClean = String(pt).replace(/[^\x20-\x7E]/g, "");
          if (currentY + 25 > pageHeight - 50) {
            doc.addPage();
            currentY = 40;
          }
          doc.fillColor("#0284c7").fontSize(10).font("Helvetica-Bold")
            .text("•", 50, currentY);
          doc.fillColor("#1e293b").fontSize(9).font("Helvetica")
            .text(ptClean, 62, currentY, { width: contentWidth - 30 });
          currentY += Math.max(14, doc.heightOfString(ptClean, { width: contentWidth - 30 }) + 4);
        }

        currentY += 10;
      }

      // Footer
      doc.fillColor("#94a3b8").fontSize(8).font("Helvetica")
        .text("Prepared by Orion OS AI Sentinel · Confidential Document for Shubham Vernekar", 40, pageHeight - 35, { align: "center", width: contentWidth });

      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * Primary Handler for Universal Document Generation
 */
async function handleCustomDocCommand(commandText) {
  if (!isCustomDocCommand(commandText)) return null;

  const { format, topic } = parseDocCommand(commandText);
  const safeName = topic.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/_+/g, "_").slice(0, 30);
  console.log(`📑 [DOCUMENT GENERATION REQUEST] Format: ${format.toUpperCase()} | Topic: "${topic}"`);

  let docData = null;
  try {
    docData = await generateDocumentContent(topic, format);
  } catch (err) {
    console.error("Gemini Doc Outline Error:", err.message);
  }

  if (!docData) {
    // Robust fallback outline if AI is temporarily unreachable
    docData = {
      title: topic.toUpperCase(),
      subtitle: `Comprehensive Overview for Shubham Vernekar | Orion OS`,
      slides: [
        { heading: "Executive Overview", points: [`Key insights regarding ${topic}`, "Strategic foundations and core mechanics", "Current landscape and implementations"] },
        { heading: "Core Architecture & Principles", points: ["Fundamental building blocks", "Performance parameters and efficiency metrics", "Security, reliability, and scaling factors"] },
        { heading: "Summary & Actionable Next Steps", points: ["Key conclusions and milestones", "Recommended deployment strategies", "Orion OS integration roadmap"] },
      ],
      sections: [
        { heading: "Executive Overview", content: `This report details the essential aspects and strategic architecture of ${topic}.`, points: ["Foundational background", "Key technical objectives", "Scope of analysis"] },
        { heading: "Technical Breakdown & Key Concepts", content: `Detailed operational mechanisms of ${topic} across core workflows.`, points: ["Core methodologies", "Architecture review", "Security and operational benchmarks"] },
        { heading: "Conclusion & Key Findings", content: "Summary of insights and future trajectory.", points: ["Recommended best practices", "Next phases of execution"] },
      ],
    };
  }

  const tmpId = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;

  if (format === "pptx") {
    const tmpJson = path.join(os.tmpdir(), `orion_doc_${tmpId}.json`);
    const tmpOut = path.join(os.tmpdir(), `orion_presentation_${tmpId}.pptx`);

    try {
      fs.writeFileSync(tmpJson, JSON.stringify(docData, null, 2), "utf-8");
      execSync(`python "${PYTHON_OFFICE_SCRIPT}" pptx "${tmpOut}" "${tmpJson}"`, {
        encoding: "utf-8",
        timeout: 20000,
      });

      if (fs.existsSync(tmpOut)) {
        const pptxBuffer = fs.readFileSync(tmpOut);
        const fileName = `${safeName || "Presentation"}.pptx`;
        const slideCount = (docData.slides || []).length;

        // Clean up temp files
        try { fs.unlinkSync(tmpJson); fs.unlinkSync(tmpOut); } catch (_) {}

        return {
          isDocument: true,
          documentBuffer: pptxBuffer,
          fileName,
          caption: `📊 *[PRESENTATION GENERATED SUCCESSFULLY]* 📑✨\n\n• *Topic:* ${topic}\n• *Slides:* ${slideCount} Presentation Slides\n• *Format:* Microsoft PowerPoint (.pptx)\n• *Design:* Orion OS Executive 16:9 Widescreen\n\n👉 _Tap the file above to open in PowerPoint!_`,
          text: `Generated presentation ${fileName} with ${slideCount} slides.`,
        };
      }
    } catch (e) {
      console.error("PPTX Generation Error:", e.message);
      try { if (fs.existsSync(tmpJson)) fs.unlinkSync(tmpJson); } catch (_) {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch (_) {}
    }
  } else if (format === "docx") {
    const tmpJson = path.join(os.tmpdir(), `orion_doc_${tmpId}.json`);
    const tmpOut = path.join(os.tmpdir(), `orion_document_${tmpId}.docx`);

    try {
      fs.writeFileSync(tmpJson, JSON.stringify(docData, null, 2), "utf-8");
      execSync(`python "${PYTHON_OFFICE_SCRIPT}" docx "${tmpOut}" "${tmpJson}"`, {
        encoding: "utf-8",
        timeout: 20000,
      });

      if (fs.existsSync(tmpOut)) {
        const docxBuffer = fs.readFileSync(tmpOut);
        const fileName = `${safeName || "Document"}.docx`;
        const secCount = (docData.sections || []).length;

        try { fs.unlinkSync(tmpJson); fs.unlinkSync(tmpOut); } catch (_) {}

        return {
          isDocument: true,
          documentBuffer: docxBuffer,
          fileName,
          caption: `📄 *[WORD DOCUMENT GENERATED SUCCESSFULLY]* 📝✨\n\n• *Topic:* ${topic}\n• *Sections:* ${secCount} Structured Chapters\n• *Format:* Microsoft Word (.docx)\n• *Design:* Orion OS Executive Document Standard\n\n👉 _Tap the file above to open in Microsoft Word!_`,
          text: `Generated Word document ${fileName} with ${secCount} sections.`,
        };
      }
    } catch (e) {
      console.error("DOCX Generation Error:", e.message);
      try { if (fs.existsSync(tmpJson)) fs.unlinkSync(tmpJson); } catch (_) {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch (_) {}
    }
  }

  // Fallback or explicit PDF request
  try {
    const pdfBuffer = await renderCustomPdf(docData);
    const fileName = `${safeName || "Report"}.pdf`;
    const secCount = (docData.sections || []).length;

    return {
      isDocument: true,
      documentBuffer: pdfBuffer,
      fileName,
      caption: `📑 *[EXECUTIVE PDF REPORT GENERATED]* 📄✨\n\n• *Topic:* ${topic}\n• *Sections:* ${secCount} Detailed Chapters\n• *Format:* Adobe PDF (.pdf)\n• *Design:* Orion OS Publication Standard\n\n👉 _Tap the file above to view or download!_`,
      text: `Generated PDF report ${fileName}.`,
    };
  } catch (e) {
    console.error("PDF Generation Error:", e.message);
    return {
      text: `⚠️ Could not generate document for "${topic}": ${e.message}`,
    };
  }
}

module.exports = {
  isCustomDocCommand,
  parseDocCommand,
  handleCustomDocCommand,
};

