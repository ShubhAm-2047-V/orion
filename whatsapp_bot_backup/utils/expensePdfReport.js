/**
 * ============================================================
 *  SHUBDEEP LABS / ORION OS — EXECUTIVE EXPENSE PDF GENERATOR
 *  Generates publication-quality financial ledger statements
 *  and itemized transaction reports with tables and analytics.
 * ============================================================
 */

const PDFDocument = require("pdfkit");

function sanitizeText(str) {
  if (!str) return "";
  return String(str)
    .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F900}-\u{1F9FF}\u{1F018}-\u{1F270}]/gu, "")
    .replace(/₹/g, "Rs. ")
    .replace(/[^\x20-\x7E\n\r\t]/g, "")
    .trim();
}

/**
 * Generates an executive PDF report buffer for an array of expenses
 * @param {Array} expenses 
 * @param {string} periodName 
 * @returns {Promise<Buffer>}
 */
function generateExpenseReportPDF(expenses = [], periodName = null) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margin: 40,
        info: {
          Title: `Expense Statement - ${periodName || "Current Period"}`,
          Author: "Orion OS Executive Financial Sentinel",
          Subject: "Shubham Vernekar Expense Ledger",
        },
      });

      const buffers = [];
      doc.on("data", (b) => buffers.push(b));
      doc.on("end", () => resolve(Buffer.concat(buffers)));

      const pageWidth = doc.page.width; // 595.28 pt for A4
      const pageHeight = doc.page.height;
      const contentWidth = pageWidth - 80;

      const now = new Date();
      const currentPeriod = periodName || now.toLocaleString("en-IN", { month: "long", year: "numeric" });
      const genTimeStr = now.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });

      // 1. Top Header Banner
      doc.rect(40, 40, contentWidth, 75).fill("#0f172a");

      doc.fillColor("#38bdf8").fontSize(9).font("Helvetica-Bold")
        .text("SHUBDEEP LABS  |  ORION OS FINANCIAL SENTINEL", 55, 52);

      doc.fillColor("#ffffff").fontSize(18).font("Helvetica-Bold")
        .text("EXECUTIVE EXPENSE & PAYMENT STATEMENT", 55, 68);

      doc.fillColor("#94a3b8").fontSize(9).font("Helvetica")
        .text(`Statement Period: ${currentPeriod}  ·  Account: Shubham Vernekar`, 55, 93);

      doc.fillColor("#38bdf8").fontSize(9).font("Helvetica-Bold")
        .text(`Generated: ${genTimeStr}`, pageWidth - 200, 93, { width: 145, align: "right" });

      // 2. Financial Summary Cards
      const totalAmount = expenses.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
      const totalCount = expenses.length;
      
      // Calculate category breakdown
      const breakdown = {};
      for (const e of expenses) {
        const cat = e.category || "General";
        breakdown[cat] = (breakdown[cat] || 0) + (parseFloat(e.amount) || 0);
      }
      let topCategory = "N/A";
      let topCategoryAmt = 0;
      for (const [c, amt] of Object.entries(breakdown)) {
        if (amt > topCategoryAmt) {
          topCategoryAmt = amt;
          topCategory = c;
        }
      }

      const cardY = 125;
      const cardW = (contentWidth - 20) / 3;
      const cardH = 50;

      // Card 1: Total Spent
      doc.roundedRect(40, cardY, cardW, cardH, 4).fill("#f1f5f9");
      doc.fillColor("#64748b").fontSize(8).font("Helvetica-Bold").text("TOTAL MONTH EXPENDITURE", 50, cardY + 10);
      doc.fillColor("#0f172a").fontSize(14).font("Helvetica-Bold").text(`Rs. ${Math.round(totalAmount).toLocaleString("en-IN")}`, 50, cardY + 24);

      // Card 2: Transactions Count
      doc.roundedRect(40 + cardW + 10, cardY, cardW, cardH, 4).fill("#f1f5f9");
      doc.fillColor("#64748b").fontSize(8).font("Helvetica-Bold").text("RECORDED TRANSACTIONS", 50 + cardW + 10, cardY + 10);
      doc.fillColor("#0f172a").fontSize(14).font("Helvetica-Bold").text(`${totalCount} Payments Logged`, 50 + cardW + 10, cardY + 24);

      // Card 3: Top Category
      doc.roundedRect(40 + (cardW + 10) * 2, cardY, cardW, cardH, 4).fill("#f1f5f9");
      doc.fillColor("#64748b").fontSize(8).font("Helvetica-Bold").text("TOP SPENDING CATEGORY", 50 + (cardW + 10) * 2, cardY + 10);
      doc.fillColor("#0284c7").fontSize(12).font("Helvetica-Bold").text(`${topCategory}`, 50 + (cardW + 10) * 2, cardY + 26, { width: cardW - 20, lineBreak: false });

      // 3. Itemized Transaction Ledger Header
      let currentY = 190;
      doc.fillColor("#0f172a").fontSize(11).font("Helvetica-Bold")
        .text("ITEMIZED TRANSACTION HISTORY & LEDGER", 40, currentY);

      currentY += 18;

      // Table Header Row
      doc.rect(40, currentY, contentWidth, 22).fill("#1e293b");

      const colDate = 45;
      const colPayee = 125;
      const colCat = 285;
      const colRef = 385;
      const colAmt = 465;

      doc.fillColor("#ffffff").fontSize(8).font("Helvetica-Bold")
        .text("DATE", colDate, currentY + 7, { width: 75 })
        .text("MERCHANT / DESCRIPTION", colPayee, currentY + 7, { width: 155 })
        .text("CATEGORY", colCat, currentY + 7, { width: 95 })
        .text("UPI REF / TXN ID", colRef, currentY + 7, { width: 75 })
        .text("AMOUNT (Rs.)", colAmt, currentY + 7, { width: 85, align: "right" });

      currentY += 22;

      // Table Data Rows
      if (expenses.length === 0) {
        doc.rect(40, currentY, contentWidth, 30).fill("#f8fafc");
        doc.fillColor("#64748b").fontSize(9).font("Helvetica-Oblique")
          .text("No transactions recorded for this period.", 50, currentY + 10, { align: "center", width: contentWidth - 20 });
        currentY += 30;
      } else {
        const rows = [...expenses].reverse(); // Most recent first
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const isEven = i % 2 === 0;
          const rowH = 22;

          // Check for page overflow
          if (currentY + rowH > pageHeight - 60) {
            doc.addPage();
            currentY = 40;
            // Draw table header on new page
            doc.rect(40, currentY, contentWidth, 20).fill("#1e293b");
            doc.fillColor("#ffffff").fontSize(8).font("Helvetica-Bold")
              .text("DATE", colDate, currentY + 6, { width: 75 })
              .text("MERCHANT / DESCRIPTION", colPayee, currentY + 6, { width: 155 })
              .text("CATEGORY", colCat, currentY + 6, { width: 95 })
              .text("UPI REF / TXN ID", colRef, currentY + 6, { width: 75 })
              .text("AMOUNT (Rs.)", colAmt, currentY + 6, { width: 85, align: "right" });
            currentY += 20;
          }

          doc.rect(40, currentY, contentWidth, rowH).fill(isEven ? "#ffffff" : "#f8fafc");

          const dText = sanitizeText(row.dateStr || row.timeStr || "Recent");
          const payeeText = sanitizeText(row.payee || row.note || "Daily Expense");
          const catText = sanitizeText(row.category || "General");
          const refText = sanitizeText(row.upiRef || "Verified");
          const amtText = `Rs. ${(parseFloat(row.amount) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;

          doc.fillColor("#334155").fontSize(8).font("Helvetica")
            .text(dText, colDate, currentY + 6, { width: 75, lineBreak: false })
            .text(payeeText, colPayee, currentY + 6, { width: 155, lineBreak: false })
            .text(catText, colCat, currentY + 6, { width: 95, lineBreak: false })
            .text(refText, colRef, currentY + 6, { width: 75, lineBreak: false });

          doc.fillColor("#0f172a").fontSize(8).font("Helvetica-Bold")
            .text(amtText, colAmt, currentY + 6, { width: 85, align: "right" });

          currentY += rowH;
        }
      }

      // 4. Total Ledger Bar
      currentY += 5;
      doc.rect(40, currentY, contentWidth, 24).fill("#0f172a");
      doc.fillColor("#ffffff").fontSize(9).font("Helvetica-Bold")
        .text("TOTAL DISBURSEMENTS / EXPENDITURE:", colDate, currentY + 7, { width: 300 });
      doc.fillColor("#38bdf8").fontSize(10).font("Helvetica-Bold")
        .text(`Rs. ${Math.round(totalAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, colAmt, currentY + 7, { width: 85, align: "right" });

      currentY += 35;

      // 5. Category Breakdown Section
      if (Object.keys(breakdown).length > 0 && currentY + 80 < pageHeight - 60) {
        doc.fillColor("#0f172a").fontSize(10).font("Helvetica-Bold")
          .text("CATEGORY BREAKDOWN & ALLOCATION", 40, currentY);
        currentY += 15;

        for (const [cat, amt] of Object.entries(breakdown)) {
          const pct = totalAmount > 0 ? Math.round((amt / totalAmount) * 100) : 0;
          doc.fillColor("#475569").fontSize(8).font("Helvetica")
            .text(`• ${cat}: Rs. ${Math.round(amt).toLocaleString("en-IN")} (${pct}%)`, 50, currentY);
          currentY += 13;
        }
      }

      // 6. Footer (Page numbers and confidentiality stamp)
      doc.fillColor("#94a3b8").fontSize(8).font("Helvetica")
        .text("Generated securely by Orion OS Executive Financial Sentinel · Confidential Report for Shubham Vernekar", 40, pageHeight - 35, { align: "center", width: contentWidth });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  generateExpenseReportPDF,
};

