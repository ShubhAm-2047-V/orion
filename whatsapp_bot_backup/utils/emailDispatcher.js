const fs = require("fs");
const path = require("path");
const { exec, execSync } = require("child_process");
const { executeGeminiRequest } = require("./geminiHelper");

let READER_SCRIPT = path.resolve(__dirname, "../../..", "email_reader.py");
if (!fs.existsSync(READER_SCRIPT)) {
  READER_SCRIPT = path.resolve(__dirname, "../..", "email_reader.py");
}
if (!fs.existsSync(READER_SCRIPT)) {
  READER_SCRIPT = "e:\\orion\\email_reader.py";
}

let nodemailer = null;
try {
  nodemailer = require("nodemailer");
} catch (e) {
  // Nodemailer optional
}

/**
 * Checks if the text is intended as an email command
 */
function isEmailCommand(text) {
  if (!text) return false;
  const clean = String(text).trim();
  const hasEmailAddress = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(clean);
  const hasEmailKeyword = /\b(?:email|mail|gmail|outlook)\b/i.test(clean);
  return hasEmailAddress || (hasEmailKeyword && /\b(?:send|compose|write|draft)\b/i.test(clean));
}

/**
 * Checks if the text is asking to read/check/view emails or replies
 */
function isReadEmailCommand(text) {
  if (!text) return false;
  const clean = String(text).trim().toLowerCase();

  // 1. Reply queries: "see is there any reply", "is there any reply of this email", "check reply from ..."
  if (/(?:see|check|is\s+there|any|got|have)\s+(?:any\s+)?(?:reply|replies|response|re)\b/i.test(clean)) {
    return true;
  }
  if (/(?:reply|replies|response)\s+(?:from|of|to)\s+[a-zA-Z0-9._%+-]+/i.test(clean)) {
    return true;
  }
  if (/^(?:check|see|any)\s+repl(?:y|ies)\b/i.test(clean)) {
    return true;
  }

  // 2. Email reading queries: "read my all the emails", "read emails", "check emails of both", "show emails", "my emails"
  if (/\b(?:read|check|show|fetch|get|open|list|view|dekho|padho)\b.*?\b(?:emails?|mails?|gmail|inbox)\b/i.test(clean)) {
    return true;
  }
  if (/\b(?:emails?|mails?|inbox)\b.*?\b(?:read|check|show|fetch|get|dekho|padho)\b/i.test(clean)) {
    return true;
  }
  if (/(?:read\s+my\s+all\s+the\s+emails|both\s+the\s+emails|all\s+emails|both\s+emails|unread\s+emails|inbox\s+status|latest\s+emails|check\s+inbox)/i.test(clean)) {
    return true;
  }

  return false;
}

/**
 * Detects if the user requested sending via the Official / Business email
 * Triggered by:
 * - Ending the command with 'buss', 'biz', 'business', 'office', 'official'
 * - Mentioning 'via buss', 'from business', 'official email', 'business email'
 */
function isBusinessCommand(text) {
  if (!text) return false;
  const clean = String(text).trim();
  if (/\b(?:buss|business|biz|office|official)\b\s*$/i.test(clean)) return true;
  if (/\b(?:from|via|using|on)\s+(?:buss|business|biz|office|official)\b/i.test(clean)) return true;
  if (/\b(?:official|business)\s+(?:email|mail)\b/i.test(clean)) return true;
  return false;
}

/**
 * Uses Gemini AI to turn quick owner notes/instructions into a polished email
 */
async function generateAIEmail(rawInstruction, recipientEmail, isBusiness = false) {
  try {
    const prompt = isBusiness
      ? `You are the Executive Email Assistant for Shubham Vernekar, Founder & Owner of ShubDeep Labs.
Shubham wants to send an official business email on behalf of ShubDeep Labs to: ${recipientEmail}.
His instruction/notes are: "${rawInstruction}".

Task:
1. Create a professional, clear Subject line for this official business email.
2. Create a polite, concise, courteous Body in plain text.
- Include a warm greeting (e.g. "Dear Client," or "Hello,").
- Clearly explain the business update based on Shubham's instruction.
- Include the official executive sign-off:
  "Warm regards,
Shubham Vernekar
Founder, ShubDeep Labs"

Respond ONLY with valid JSON (no markdown formatting, no code fences):
{
  "subject": "...",
  "body": "..."
}`
      : `You are the Email Assistant for Shubham Vernekar.
Shubham wants to send a direct personal email to: ${recipientEmail}.
His instruction/notes are: "${rawInstruction}".

Task:
1. Create a clear, concise Subject line for this email.
2. Create a polite, direct Body in plain text.
- Include a friendly greeting (e.g. "Hi," or "Hello,").
- Clearly convey the message based on Shubham's instruction.
- Include a clean sign-off:
  "Best regards,
Shubham Vernekar"

Respond ONLY with valid JSON (no markdown formatting, no code fences):
{
  "subject": "...",
  "body": "..."
}`;

    const data = await executeGeminiRequest({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 1024,
        responseMimeType: "application/json",
      },
    });

    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const cleanJson = raw.replace(/```json/gi, "").replace(/```/g, "").trim();
    let parsed = null;
    try {
      parsed = JSON.parse(cleanJson);
    } catch (jsonErr) {
      // Fallback: extract subject and body via regex if raw JSON had unescaped newlines
      const subjMatch = cleanJson.match(/"subject"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/i);
      const bodyMatch = cleanJson.match(/"body"\s*:\s*"([\s\S]*?)"\s*\}?$/i);
      if (subjMatch || bodyMatch) {
        parsed = {
          subject: subjMatch ? subjMatch[1].replace(/\\"/g, '"') : null,
          body: bodyMatch ? bodyMatch[1].replace(/\\n/g, "\n").replace(/\\"/g, '"') : null,
        };
      }
    }

    if (parsed && (parsed.subject || parsed.body)) {
      return parsed;
    }
  } catch (err) {
    console.warn("⚠️ AI email generation note:", err.message);
  }
  return null;
}

/**
 * Extracts recipient, subject, and body from user command
 */
function parseEmailCommand(text) {
  if (!text) return null;
  const clean = String(text).trim();

  const emailRegex = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i;
  const emailMatch = clean.match(emailRegex);
  const recipientEmail = emailMatch ? emailMatch[1].trim() : null;

  if (!recipientEmail && !/\b(?:email|mail)\b/i.test(clean)) {
    return null;
  }

  // Detect whether business email is requested
  const isBusiness = isBusinessCommand(clean);

  // Clean off business marker keywords from raw text so body extraction doesn't include "buss"
  let sanitized = clean
    .replace(/\s*[-–—]?\s*(?:via|from|using|on)?\s*\b(?:buss|business|biz|office|official)\b\s*$/i, "")
    .replace(/\b(?:via|from|using|on)\s+(?:buss|business|biz|office|official)\b/gi, "")
    .replace(/\b(?:official|business)\s+(?:email|mail)\b/gi, "email")
    .trim();

  let body = "";
  let subject = "";

  // Pattern 1: Explicit subject: "... with subject <subject> and body <body> ..."
  const subjectBodyMatch = sanitized.match(/(?:with\s+)?subject\s*[:=]\s*["']?([^"'\n]+?)["']?\s+(?:and\s+)?(?:body|message|content|text)\s*[:=]\s*([\s\S]+)$/i);
  if (subjectBodyMatch) {
    subject = subjectBodyMatch[1].trim();
    body = subjectBodyMatch[2].trim().replace(/^["']|["']$/g, "");
  }

  // Pattern 2: "send email/mail to <email>: <message>" or "send email/mail to <email> saying/that <message>"
  if (!body) {
    const p2 = sanitized.match(/^(?:please\s+)?(?:send|draft|compose)\s+(?:an?\s+)?(?:email|mail)\s+(?:to\s+)?([^\s:]+?)(?:\s*:\s*|\s+(?:saying|that|with message)\s+|\s+)([\s\S]+)$/i);
    if (p2) {
      body = p2[2].trim().replace(/^["']|["']$/g, "");
    }
  }

  // Pattern 3: "send <message> to/on/via email <email>" or "send <message> to <email>"
  if (!body && recipientEmail) {
    let remaining = sanitized.replace(/^(?:please\s+)?send\s+/i, "").trim();

    remaining = remaining
      .replace(new RegExp(`(?:on\\s+email\\s+(?:to\\s+)?)?${recipientEmail}(?:\\s+on\\s+email)?`, "i"), "")
      .replace(/\s+(?:to|tu|on|via)\s*$/i, "")
      .trim();

    body = remaining.replace(/^["']|["']$/g, "").trim();
  }

  if (!body && emailMatch) {
    body = sanitized
      .replace(/^(?:please\s+)?(?:send|write|compose)\s+(?:an?\s+)?(?:email|mail)?/i, "")
      .replace(emailMatch[0], "")
      .replace(/\b(?:to|on|via|email|mail)\b/gi, "")
      .replace(/^[:\s-]+|[:\s-]+$/g, "")
      .trim();
  }

  // Strip any trailing "buss" or dashes that might remain
  if (body) {
    body = body.replace(/\s*[-–—]?\s*\b(?:buss|business|biz|office|official)\b\s*$/i, "").trim();
  }

  if (!body) {
    body = "Please see the update.";
  }

  if (!subject) {
    const lowerBody = body.toLowerCase();
    if (lowerBody.includes("meeting")) {
      subject = isBusiness ? "Meeting Update - ShubDeep Labs" : "Meeting Update";
    } else if (lowerBody.includes("postpone") || lowerBody.includes("reschedule")) {
      subject = "Schedule Update Notification";
    } else if (lowerBody.includes("invoice") || lowerBody.includes("quote") || lowerBody.includes("quotation")) {
      subject = "Invoice / Quotation - ShubDeep Labs";
    } else if (lowerBody.includes("project") || lowerBody.includes("website") || lowerBody.includes("proposal")) {
      subject = "Project Update - ShubDeep Labs";
    } else {
      const words = body.split(/\s+/).slice(0, 5).join(" ");
      subject = words ? `${words.charAt(0).toUpperCase() + words.slice(1)}...` : (isBusiness ? "Update from ShubDeep Labs" : "Message from Shubham Vernekar");
    }
  }

  return {
    recipient: recipientEmail,
    subject: subject.trim(),
    body: body.trim(),
    isBusiness,
  };
}

/**
 * Handles generating and sending email automatically via SMTP in background
 */
async function handleEmailDispatch(commandText) {
  if (!isEmailCommand(commandText)) return null;

  const parsed = parseEmailCommand(commandText);
  if (!parsed || !parsed.recipient) {
    return `⚠️ *[EMAIL DISPATCH NOTICE]* 📧\n\nCould not extract recipient email address.\n• *Format:* \`send email to <address@domain.com>: <message>\`\n• *Example:* \`send email to dvernekar897@gmail.com: today's meeting is postponed\`\n• *For Business:* Add \`buss\` at the end (e.g. \`... to test@gmail.com buss\`)`;
  }

  let { recipient, subject, body, isBusiness } = parsed;

  // 1. Determine Sender Configuration (Business vs Normal)
  let smtpUser = "";
  let smtpPass = "";
  let senderHeader = "";
  let accountLabel = "";
  let footerBranding = "";

  if (isBusiness) {
    smtpUser = process.env.BUSINESS_EMAIL_USER || process.env.BIZ_EMAIL_USER || "shubdeeplabs@gmail.com";
    smtpPass = (process.env.BUSINESS_EMAIL_PASS || process.env.BIZ_EMAIL_PASS || "").replace(/\s+/g, "");
    senderHeader = `"ShubDeep Labs" <${smtpUser}>`;
    accountLabel = "🏢 ShubDeep Labs Official Business (`shubdeeplabs@gmail.com`)";
    footerBranding = "Sent via <strong>ShubDeep Labs Official Business Communication</strong>";
  } else {
    smtpUser = process.env.EMAIL_USER || process.env.SMTP_USER || process.env.GMAIL_USER || "dvernekar59@gmail.com";
    smtpPass = (process.env.EMAIL_PASS || process.env.SMTP_PASS || process.env.GMAIL_PASS || "").replace(/\s+/g, "");
    senderHeader = `"Shubham Vernekar" <${smtpUser}>`;
    accountLabel = "👤 Personal Email (`dvernekar59@gmail.com`)";
    footerBranding = "Sent via <strong>Shubham Vernekar</strong>";
  }

  const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
  const smtpPort = parseInt(process.env.SMTP_PORT || "465", 10);

  // Generate polished professional email content with Gemini AI
  console.log(`🤖 [AI EMAIL GENERATOR] Polishing ${isBusiness ? "OFFICIAL BUSINESS" : "PERSONAL"} email for ${recipient}...`);
  const aiDraft = await generateAIEmail(body, recipient, isBusiness);
  if (aiDraft) {
    subject = aiDraft.subject || subject;
    body = aiDraft.body || body;
  }

  // Check if credentials are present
  if (nodemailer && smtpUser && smtpPass) {
    try {
      console.log(`📧 [SENDING EMAIL VIA SMTP] From: ${smtpUser} (${isBusiness ? "BUSINESS" : "PERSONAL"}) | To: ${recipient} | Subject: "${subject}"`);
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });

      await transporter.sendMail({
        from: senderHeader,
        to: recipient,
        subject: subject,
        text: body,
        html: `<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #222; max-width: 600px; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
          <h2 style="color: ${isBusiness ? '#0d47a1' : '#1a73e8'}; margin-top: 0;">${subject}</h2>
          <p style="white-space: pre-line; font-size: 15px;">${body}</p>
          <br>
          <hr style="border: 0; border-top: 1px solid #eee;">
          <p style="font-size: 12px; color: #888;">${footerBranding}</p>
        </div>`,
      });

      console.log(`✅ [EMAIL DISPATCHED AUTOMATICALLY] To: ${recipient} via ${smtpUser}`);
      return (
`📧 *[EMAIL SENT AUTOMATICALLY]* 🚀✨

📤 *Sender Account:* ${accountLabel}
👤 *To:* \`${recipient}\`
📝 *Subject:* ${subject}
💬 *Generated Content:*
${body}

⚡ *Status:* Delivered directly to inbox via SMTP in background! ✅`
      );
    } catch (smtpErr) {
      console.warn("⚠️ SMTP send error:", smtpErr.message);
      return (
`⚠️ *[EMAIL SMTP ERROR]* ❌

Could not deliver email to \`${recipient}\` using \`${smtpUser}\`.
• *Error:* ${smtpErr.message}
• *Check:* Please verify App Password in \`.env\`.`
      );
    }
  }

  // If credentials are missing in .env
  return (
`⚠️ *[EMAIL CREDENTIALS REQUIRED]* 📧🔑

Could not send email because credentials for \`${smtpUser}\` are missing in \`.env\`.
Please ensure \`EMAIL_USER\`, \`EMAIL_PASS\`, \`BUSINESS_EMAIL_USER\`, and \`BUSINESS_EMAIL_PASS\` are set.`
  );
}

/**
 * Cleans quote trails, "On ... wrote:", and forwarded email clutter from an email body/snippet
 */
function cleanReplySnippet(text) {
  if (!text) return "";
  let clean = String(text).replace(/\r\n/g, "\n");

  // 1. Cut off before standard quoted email thread markers
  clean = clean.split(/\bOn\s+(?:[A-Za-z]{3},\s+)?\d{1,2}\s+[A-Za-z]{3}[\s\S]*?wrote:\s*/i)[0];
  clean = clean.split(/-----Original Message-----/i)[0];
  clean = clean.split(/---------- Forwarded message ---------/i)[0];
  clean = clean.split(/\bFrom:\s+.*?\bTo:\s+/is)[0];
  clean = clean.split(/_{10,}/)[0];
  clean = clean.split(/-{10,}/)[0];

  // 2. Filter line-by-line
  const lines = clean.split("\n").map(l => l.trim());
  const validLines = [];
  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith(">")) continue;
    if (/^On\s+.+wrote:?$/i.test(line)) break;
    if (/^wrote:?$/i.test(line)) break;
    validLines.push(line);
  }

  let result = validLines.join("\n").trim();

  // 3. Strip common mobile email signatures
  result = result.replace(/\n*Sent from my (?:iPhone|Galaxy|iPad|Android|phone)[\s\S]*$/i, "");
  result = result.replace(/\n*Get Outlook for (?:iOS|Android)[\s\S]*$/i, "");
  result = result.trim();

  return result || String(text).trim();
}

/**
 * Formats sender string into clean bold Name and backticked email
 */
function formatSender(rawFrom) {
  if (!rawFrom) return "Unknown";
  const match = rawFrom.match(/^(.*?)\s*<([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})>$/);
  if (match) {
    let name = match[1].replace(/["']/g, "").trim();
    const email = match[2].trim();
    if (name) {
      if (name === name.toUpperCase() && name.length > 3) {
        name = name.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
      }
      return `*${name}* (\`${email}\`)`;
    }
    return `\`${email}\``;
  }
  return `*${rawFrom.trim()}*`;
}

/**
 * Formats RFC 822 date to clean readable IST time & date
 */
function formatEmailDate(rawDate) {
  if (!rawDate) return "";
  try {
    const d = new Date(rawDate);
    if (!isNaN(d.getTime())) {
      const timeStr = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
      const dateStr = d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
      return `${timeStr} · ${dateStr}`;
    }
  } catch (e) {}
  return rawDate.replace(/\s*[+-]\d{4}.*$/, "").trim();
}

/**
 * Handles reading emails and checking for replies across both accounts
 */
async function handleEmailRead(commandText, history = []) {
  const clean = String(commandText || "").trim();
  const lower = clean.toLowerCase();

  let targetAccount = "both";
  if (isBusinessCommand(clean) || /\b(?:business|official|buss|biz|office)\b/i.test(lower)) {
    targetAccount = "business";
  } else if (/\bpersonal\b/i.test(lower)) {
    targetAccount = "personal";
  }

  let searchQuery = "";
  const isReplyCheck = /(?:reply|replies|response|re)\b/i.test(lower);

  // Check if an email address is mentioned in the query
  const emailMatch = clean.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i);
  if (emailMatch) {
    searchQuery = emailMatch[0];
  } else if (isReplyCheck) {
    // Check conversation history for recently sent emails or recipients
    if (Array.isArray(history) && history.length > 0) {
      for (let i = history.length - 1; i >= 0; i--) {
        const text = history[i].text || "";
        const histEmail = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i);
        if (histEmail) {
          searchQuery = histEmail[0];
          break;
        }
      }
    }
  }

  try {
    const args = [`"${READER_SCRIPT}"`, `--account ${targetAccount}`, `--limit 4`, `--json`];
    if (searchQuery) {
      args.push(`--query "${searchQuery}"`);
    }

    const execCmd = `python ${args.join(" ")}`;
    console.log(`📬 [EMAIL READER] Fetching emails: ${execCmd}...`);
    const rawOut = execSync(execCmd, { encoding: "utf-8", timeout: 45000 });
    const data = JSON.parse(rawOut);

    const personal = data.personal || [];
    const business = data.business || [];
    const allEmails = [...personal, ...business];

    // If looking specifically for replies and we found replies
    if (isReplyCheck) {
      const replies = allEmails.filter(e => 
        !e.error && (
          e.subject.toLowerCase().startsWith("re:") || 
          (searchQuery && (e.from.toLowerCase().includes(searchQuery.toLowerCase()) || e.snippet.toLowerCase().includes(searchQuery.toLowerCase())))
        )
      );

      if (replies.length > 0) {
        const topReply = replies[0];
        const cleanedSnippet = cleanReplySnippet(topReply.snippet);
        const formattedFrom = formatSender(topReply.from);
        const formattedDate = formatEmailDate(topReply.date);

        // Build prominent WhatsApp blockquote for reply content
        const snippetLines = cleanedSnippet.split("\n").filter(l => l.trim().length > 0);
        let quoteDisplay = "";
        if (snippetLines.length === 1) {
          quoteDisplay = `> 💬 *"${snippetLines[0]}"*`;
        } else if (snippetLines.length > 1) {
          quoteDisplay = snippetLines.map((l, idx) => {
            if (idx === 0) return `> 💬 *"${l}`;
            if (idx === snippetLines.length - 1) return `> ${l}"*`;
            return `> ${l}`;
          }).join("\n");
        } else {
          quoteDisplay = `> 💬 *"(Empty message body)"*`;
        }

        return (
`━━━━━━━━━━━━━━━━━━━━━━━━━━
📬 *NEW EMAIL REPLY DETECTED* ✨
━━━━━━━━━━━━━━━━━━━━━━━━━━

${quoteDisplay}

──────────────────────────
👤 *From:* ${formattedFrom}
📝 *Subject:* ${topReply.subject}
🕒 *Received:* ${formattedDate}
📂 *Inbox:* ${topReply.account_label}
──────────────────────────
⚡ *Status:* Confirmed incoming response in your inbox! ✅`
        );
      } else {
        return (
`📭 *[NO REPLIES FOUND YET]* 🔍

Checked ${targetAccount === "both" ? "both email inboxes" : targetAccount + " email inbox"}${searchQuery ? ` for replies from \`${searchQuery}\`` : ""}.
No new replies have arrived yet. I will continue monitoring your inbox!`
        );
      }
    }

    // General Reading of Emails
    let sections = [];
    if (personal.length > 0) {
      const pLines = personal.slice(0, 3).map((e, idx) => {
        if (e.error) return `• ⚠️ Error: ${e.error}`;
        const sFrom = formatSender(e.from);
        const sDate = formatEmailDate(e.date);
        const sBody = cleanReplySnippet(e.snippet);
        const cleanSnippet = sBody ? (sBody.length > 100 ? sBody.substring(0, 100) + "..." : sBody) : "(No message preview)";
        return `• *#${idx + 1}:* ${e.subject}\n  👤 *From:* ${sFrom}\n  🕒 *Date:* ${sDate}\n  💬 *Message:* "${cleanSnippet}"`;
      }).join("\n\n");
      sections.push(`👤 *1. Personal Email (\`dvernekar59@gmail.com\`):*\n${pLines}`);
    }

    if (business.length > 0) {
      const bLines = business.slice(0, 3).map((e, idx) => {
        if (e.error) return `• ⚠️ Error: ${e.error}`;
        const sFrom = formatSender(e.from);
        const sDate = formatEmailDate(e.date);
        const sBody = cleanReplySnippet(e.snippet);
        const cleanSnippet = sBody ? (sBody.length > 100 ? sBody.substring(0, 100) + "..." : sBody) : "(No message preview)";
        return `• *#${idx + 1}:* ${e.subject}\n  👤 *From:* ${sFrom}\n  🕒 *Date:* ${sDate}\n  💬 *Message:* "${cleanSnippet}"`;
      }).join("\n\n");
      sections.push(`🏢 *2. ShubDeep Labs Business (\`shubdeeplabs@gmail.com\`):*\n${bLines}`);
    }

    if (sections.length === 0) {
      return `📭 *[INBOX STATUS]*\n\nNo emails found in ${targetAccount} inbox.`;
    }

    return (
`━━━━━━━━━━━━━━━━━━━━━━━━━━
📬 *INBOX OVERVIEW — BOTH ACCOUNTS* 📧✨
━━━━━━━━━━━━━━━━━━━━━━━━━━

${sections.join("\n\n──────────────────────────\n\n")}

💡 *Actions:*
• To check a specific reply: \`see is there any reply of this email\`
• To send an email: \`send email to <email>: <message>\` (add \`buss\` for business)`
    );

  } catch (err) {
    console.warn("⚠️ Email reader error:", err.message);
    return `⚠️ *[EMAIL INBOX ERROR]* ❌\n\nCould not fetch emails: ${err.message}`;
  }
}

module.exports = {
  isEmailCommand,
  isReadEmailCommand,
  isBusinessCommand,
  parseEmailCommand,
  generateAIEmail,
  handleEmailDispatch,
  handleEmailRead,
};
