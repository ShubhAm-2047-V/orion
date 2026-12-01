/**
 * ============================================================
 *  SHUBDEEP LABS / ORION OS — MULTIMODAL OCR & PAYMENT EXTRACTOR
 *  Automatically parses UPI payment receipts (Google Pay, PhonePe,
 *  Paytm, BHIM, Bank Transfers) and logs them into expenses,
 *  or extracts text & executive insights from general images.
 * ============================================================
 */

const { executeGeminiRequest, cleanAndParseJson } = require("./geminiHelper");
const { recordExpense } = require("./expenseLogger");

/**
 * Inspects an image buffer using Gemini Vision.
 * Identifies UPI payment screenshots or general documents/photos.
 * @param {Buffer} imageBuffer 
 * @param {string} userCaption 
 * @returns {Promise<{ isPayment: boolean, message: string, expense?: object, ocrText?: string }>}
 */
async function processIncomingImage(imageBuffer, userCaption = "") {
  if (!imageBuffer) return null;

  const base64Data = imageBuffer.toString("base64");
  const caption = (userCaption || "").trim();

  const prompt = `You are Orion OS Chief Multimodal Vision & OCR AI Sentinel for Shubham Vernekar.
Carefully inspect the attached image.

Determine if this image is a payment receipt, UPI payment screenshot, bank transfer, money sent/received confirmation (e.g., Google Pay, PhonePe, Paytm, BHIM, Cred, Amazon Pay, Bank SMS/App screenshot).

Return STRICTLY a JSON object with this exact structure:
{
  "isPayment": true or false,
  "confidence": 0.95,

  // If isPayment is true:
  "amount": number (e.g. 500 or 1250.50, without currency symbol),
  "payee": string (Merchant name, recipient name, store name, or UPI ID, e.g. "Swiggy", "Chai Point", "Shubham", "Ayan"),
  "payer": string or null,
  "app": string (e.g. "Google Pay", "PhonePe", "Paytm", "BHIM", "Cred", "Amazon Pay", "Bank Transfer"),
  "upiRef": string (UTR, UPI Transaction ID, Reference Number, or Txn ID),
  "dateStr": string (Date and time seen on screen, e.g. "14 Nov 2026, 04:30 PM"),
  "status": string ("SUCCESS", "PAID", "COMPLETED", "PROCESSING"),
  "category": string (Intelligently categorize: "Food & Dining", "Travel & Fuel", "Bills & Utilities", "Business & Tech", "Personal & Shopping", "Education & Exam Fees", "General"),
  "note": string (Brief summary note, e.g. "Payment to Swiggy via PhonePe"),

  // If isPayment is false (General photo, screenshot, document, error log, book page, handwritten text):
  "documentType": string (e.g. "Official Document", "Code Error", "Notes", "Technical Diagram", "Photo"),
  "summary": string (Crisp, executive 2-3 sentence breakdown of the visual content),
  "ocrText": string (Full text transcribed verbatim from the image),
  "answerToUser": string (If the user asked: "${caption.replace(/"/g, '\\"')}", provide a direct, helpful answer based on what you see in the image)
}`;

  try {
    const payload = {
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: "image/jpeg",
                data: base64Data,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    };

    const response = await executeGeminiRequest(payload);
    const candidateText = response?.candidates?.[0]?.content?.parts?.[0]?.text;
    const data = cleanAndParseJson(candidateText);

    if (!data) {
      return {
        isPayment: false,
        message: "👁️ *[IMAGE OCR RECEIVED]* Visual analyzed. Please make sure the image is sharp and legible.",
      };
    }

    // 1. UPI Payment Receipt Detected
    if (data.isPayment && (data.amount > 0 || data.payee)) {
      const amt = parseFloat(data.amount) || 0;
      const payee = data.payee || "Merchant";
      const cat = data.category || "General";
      const note = data.note || `Paid to ${payee}`;
      const upiRef = data.upiRef || `TXN${Date.now()}`;
      const app = data.app || "UPI App";
      const dateStr = data.dateStr || new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });

      // Automatically store in expenses ledger
      const recorded = recordExpense(amt, cat, note, {
        payee,
        upiRef,
        app,
        dateStr,
        status: data.status || "SUCCESS",
      });

      const card =
`🧾 *[UPI PAYMENT DETECTED & SAVED TO EXPENSES]* 💰✅
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💸 *Amount Paid:* *Rs. ${amt.toLocaleString("en-IN")}*
👤 *Merchant / Payee:* *${payee}*
📱 *Payment App:* ${app}
🏷️ *Category:* ${cat}
🔢 *UPI Ref / UTR:* \`${upiRef}\`
📅 *Date & Time:* ${dateStr}
📝 *Description:* ${note}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 *Monthly Ledger:* Automatically recorded into your expense tracker!
💡 _Say "show my expenses" or "expense report in pdf" to view your full itemized statement!_`;

      console.log(`💰 [AUTO-EXPENSE RECORDED VIA OCR]: Rs. ${amt} to ${payee} (${upiRef})`);
      return {
        isPayment: true,
        message: card,
        expense: recorded,
      };
    }

    // 2. General Image / Document OCR
    const summary = data.summary || "Image content inspected.";
    const ocrSnippet = (data.ocrText || "").trim();
    const answer = data.answerToUser ? `\n\n💬 *Answer to your inquiry:*\n${data.answerToUser}` : "";

    const card =
`👁️ *[ORION OS — IMAGE OCR & ANALYSIS]* 📸📄
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📋 *Content Type:* ${data.documentType || "Visual Document"}
📝 *Executive Summary:*
${summary}
${ocrSnippet ? `\n📑 *Extracted Text / OCR:*\n${ocrSnippet.length > 600 ? ocrSnippet.slice(0, 600) + "\n... _(more content detected)_" : ocrSnippet}` : ""}${answer}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💡 _Need this exported as a Word (.docx), PowerPoint (.pptx), or PDF? Just say "create docx from this" or "create ppt on <topic>"!_`;

    return {
      isPayment: false,
      message: card,
      ocrText: data.ocrText,
    };
  } catch (err) {
    console.error("OCR Extraction Error:", err.message);
    return {
      isPayment: false,
      message: `⚠️ *[OCR PROCESSING ERROR]*: ${err.message}`,
    };
  }
}

module.exports = {
  processIncomingImage,
};

