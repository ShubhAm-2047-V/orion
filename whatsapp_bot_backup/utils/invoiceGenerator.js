const PDFDocument = require("pdfkit");
const path = require("path");
const fs = require("fs");
const { resolveRecipient } = require("./messageScheduler");

function sanitizePdfText(str) {
  if (!str) return "";
  return String(str)
    .replace(/₹/g, "Rs. ")
    .replace(/[^\x20-\x7E\n\r\t]/g, "")
    .trim();
}

async function generateInvoicePDF({ clientName = "Client", totalAmount = "28,000", advancePercent = 50, projectRules = [] }) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margin: 40,
        info: {
          Title: `Official Invoice - ${clientName}`,
          Author: "ShubDeep Labs",
        },
      });

      const buffers = [];
      doc.on("data", (chunk) => buffers.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(buffers)));

      const cleanTotalNum = parseInt(String(totalAmount).replace(/\D/g, ""), 10) || 28000;
      const advanceNum = Math.round(cleanTotalNum * (advancePercent / 100));
      const balanceNum = cleanTotalNum - advanceNum;
      const invoiceNo = `INV-${Date.now().toString().slice(-6)}`;
      const dateStr = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });

      // Header Banner
      doc.rect(0, 0, doc.page.width, 110).fill("#0f172a");

      doc.fillColor("#ffffff").fontSize(22).font("Helvetica-Bold")
        .text("SHUBDEEP LABS", 40, 30);
      doc.fontSize(10).font("Helvetica")
        .fillColor("#94a3b8")
        .text("Enterprise Software, Web & AI Engineering", 40, 58)
        .text("Founder: Shubham Vernekar | +91 90288 33275 | shubdeeplabs@gmail.com", 40, 72);

      doc.fillColor("#38bdf8").fontSize(16).font("Helvetica-Bold")
        .text("OFFICIAL COST RECEIPT & INVOICE", 40, 35, { align: "right" });
      doc.fillColor("#ffffff").fontSize(10).font("Helvetica")
        .text(`Invoice #: ${invoiceNo}`, 40, 60, { align: "right" })
        .text(`Date: ${dateStr}`, 40, 74, { align: "right" });

      // Client Info Block
      doc.roundedRect(40, 130, doc.page.width - 80, 50, 6).fill("#f8fafc").stroke("#e2e8f0");
      doc.fillColor("#475569").fontSize(9).font("Helvetica-Bold").text("BILLED TO:", 55, 142);
      doc.fillColor("#0f172a").fontSize(14).font("Helvetica-Bold").text(sanitizePdfText(clientName).toUpperCase(), 55, 156);

      // Financials Summary Table
      let tableY = 200;
      doc.rect(40, tableY, doc.page.width - 80, 26).fill("#0f172a");
      doc.fillColor("#ffffff").fontSize(9).font("Helvetica-Bold");
      doc.text("ITEM & SCOPE DESCRIPTION", 55, tableY + 8);
      doc.text("MILESTONE", 320, tableY + 8);
      doc.text("AMOUNT (INR)", 450, tableY + 8, { width: doc.page.width - 500, align: "right" });

      tableY += 26;
      doc.rect(40, tableY, doc.page.width - 80, 50).fill("#ffffff").stroke("#cbd5e1");
      doc.fillColor("#0f172a").fontSize(10).font("Helvetica-Bold")
        .text("Full-Stack Digital Platform & AI System Development", 55, tableY + 10);
      doc.fillColor("#64748b").fontSize(8).font("Helvetica")
        .text("Custom Architecture, Responsive UI/UX, Backend APIs & Cloud Deployment", 55, tableY + 26);
      doc.fillColor("#0f172a").fontSize(9).font("Helvetica")
        .text("Total Agreed Deal", 320, tableY + 16);
      doc.fillColor("#0f172a").fontSize(11).font("Helvetica-Bold")
        .text(`Rs. ${cleanTotalNum.toLocaleString("en-IN")}`, 450, tableY + 16, { width: doc.page.width - 500, align: "right" });

      // Breakdown Cards
      const cardY = tableY + 65;
      const cardW = (doc.page.width - 100) / 2;

      // Card 1: 50% Advance Required
      doc.roundedRect(40, cardY, cardW, 70, 6).fill("#f0fdf4").stroke("#86efac");
      doc.fillColor("#166534").fontSize(9).font("Helvetica-Bold").text("BOOKING ADVANCE (50% TO KICK OFF):", 55, cardY + 12);
      doc.fillColor("#15803d").fontSize(18).font("Helvetica-Bold").text(`Rs. ${advanceNum.toLocaleString("en-IN")}`, 55, cardY + 28);
      doc.fontSize(8).font("Helvetica").text("Required upfront to initiate architecture & coding.", 55, cardY + 52);

      // Card 2: Balance on Completion
      doc.roundedRect(50 + cardW, cardY, cardW, 70, 6).fill("#f8fafc").stroke("#e2e8f0");
      doc.fillColor("#475569").fontSize(9).font("Helvetica-Bold").text("FINAL DEMO BALANCE (50%):", 65 + cardW, cardY + 12);
      doc.fillColor("#0f172a").fontSize(18).font("Helvetica-Bold").text(`Rs. ${balanceNum.toLocaleString("en-IN")}`, 65 + cardW, cardY + 28);
      doc.fontSize(8).font("Helvetica").text("Payable upon complete project demonstration & approval.", 65 + cardW, cardY + 52);

      // Section 2: Project Rules & Guidelines
      const rulesY = cardY + 85;
      doc.fillColor("#0f172a").fontSize(11).font("Helvetica-Bold")
        .text("PROJECT RULES & DEVELOPMENT TERMS", 40, rulesY);
      doc.strokeColor("#cbd5e1").lineWidth(1).moveTo(40, rulesY + 15).lineTo(doc.page.width - 40, rulesY + 15).stroke();

      const defaultRules = [
        "1. Advance Deposit: 50% advance payment is mandatory to lock dates and start development.",
        "2. Scope Lock: Any major feature additions outside initial agreement will be estimated separately.",
        "3. Live Previews: Staging links will be shared regularly for design and functional review.",
        "4. Client Testing: Client gets 7 business days of testing before final handover.",
        "5. Source Code: 100% full intellectual property & source code transferred upon final balance clearance.",
        "6. Free Support: 30 days of post-launch bug fixing & maintenance included at zero cost.",
      ];

      const rulesToUse = projectRules.length > 0 ? projectRules : defaultRules;
      let currRuleY = rulesY + 25;
      doc.fillColor("#334155").fontSize(8.5).font("Helvetica");
      for (const r of rulesToUse) {
        doc.text(r, 45, currRuleY, { width: doc.page.width - 90 });
        currRuleY += 15;
      }

      // Payment Methods Box
      const payY = Math.max(currRuleY + 15, 520);
      doc.roundedRect(40, payY, doc.page.width - 80, 75, 6).fill("#eff6ff").stroke("#bfdbfe");
      doc.fillColor("#1e40af").fontSize(10).font("Helvetica-Bold").text("OFFICIAL PAYMENT DETAILS:", 55, payY + 12);
      doc.fillColor("#1e3a8a").fontSize(9).font("Helvetica")
        .text("• UPI ID: 9028833275@ybl / 9028833275@paytm", 55, payY + 28)
        .text("• PhonePe / Google Pay / Paytm: +91 90288 33275 (Shubham Vernekar)", 55, payY + 42)
        .text("• Bank Transfer: Details available upon request.", 55, payY + 56);

      // Footer
      doc.fillColor("#94a3b8").fontSize(8).font("Helvetica")
        .text("Thank you for your business! ShubDeep Labs is committed to your digital success.", 40, 740, { align: "center", width: doc.page.width - 80 });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

async function handleInvoiceCommand(cmd) {
  if (!cmd) return null;
  const clean = cmd.trim();

  const isInvoiceIntent =
    /(?:generate|create|send|make)\s+(?:a\s+)?(?:cost\s+)?(?:receipt|recept|invoice|bill)/i.test(clean) ||
    /(?:deal\s+is\s+closed|deal\s+closed)\s+(?:at|for)?\s*(\d+)/i.test(clean) ||
    /\b(?:cost\s+receipt|cost\s+recept|invoice)\b/i.test(clean);

  if (!isInvoiceIntent) return null;

  // Extract client name
  let clientName = "Client";
  const nameMatch = clean.match(/(?:to|for)\s+([a-zA-Z0-9 +_#@.-]+?)(?:\s+and\s+ask|\s+ask\s+for|$)/i) ||
                    clean.match(/(?:rules|receipt|invoice)\s+(?:to|for)\s+([a-zA-Z0-9 +_#@.-]+)/i);
  if (nameMatch) {
    clientName = nameMatch[1].trim();
  }

  // Extract amount
  let totalAmount = "28,000";
  const amtMatch = clean.match(/(?:closed\s+at|at|amount|price|of|for)\s+(?:rs\.?|inr|₹)?\s*(\d{3,7})/i) ||
                   clean.match(/(\d{4,7})\s*(?:rs|rupees|inr|₹)?/i);
  if (amtMatch) {
    totalAmount = parseInt(amtMatch[1], 10).toLocaleString("en-IN");
  }

  // Extract advance percentage
  let advancePercent = 50;
  const advMatch = clean.match(/(\d{1,2})%\s*(?:payment|advance|deposit)/i);
  if (advMatch) {
    advancePercent = parseInt(advMatch[1], 10);
  }

  console.log(`🧾 [GENERATING COST RECEIPT/INVOICE] Client: ${clientName}, Deal: Rs. ${totalAmount}, Advance: ${advancePercent}%`);

  const pdfBuffer = await generateInvoicePDF({
    clientName,
    totalAmount,
    advancePercent,
  });

  const totalNum = parseInt(totalAmount.replace(/\D/g, ""), 10) || 28000;
  const advanceNum = Math.round(totalNum * (advancePercent / 100));

  const message =
`🧾 *[OFFICIAL COST RECEIPT & PROJECT AGREEMENT]* 📄✨

👤 *Client:* *${clientName}*
💰 *Agreed Total Deal:* Rs. ${totalAmount}
🔒 *Advance to Start (${advancePercent}%):* *Rs. ${advanceNum.toLocaleString("en-IN")}*
📋 *Project Rules & Payment Terms:* Included in attached official PDF!

_Please find the official branded invoice document attached below!_ 🚀`;

  return {
    clientName,
    buffer: pdfBuffer,
    message,
  };
}

module.exports = {
  handleInvoiceCommand,
  generateInvoicePDF,
};
