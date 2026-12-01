const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "data");
const CHAT_HISTORY_FILE = path.join(DATA_DIR, "chat_history.json");

async function handleBriefingCommand(cmd) {
  const clean = (cmd || "").toLowerCase().trim();
  if (!/(?:briefing|morning\s+brief|executive\s+update|daily\s+summary|overview\s+today)\b/i.test(clean)) {
    return null;
  }

  let totalChats = 0;
  let hotLeads = 0;
  try {
    if (fs.existsSync(CHAT_HISTORY_FILE)) {
      const data = JSON.parse(fs.readFileSync(CHAT_HISTORY_FILE, "utf-8") || "{}");
      totalChats = Object.keys(data).length;
      hotLeads = Object.values(data).filter(c => c.priority === "HOT").length;
    }
  } catch (e) {}

  const dateStr = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", month: "short", day: "numeric" });
  const msg = `🌅 *[EXECUTIVE MORNING BRIEFING — ${dateStr}]* ☕\n\n• *System Status:* Online & Autonomous ✅\n• *Total Client Inquiries:* ${totalChats}\n• *High-Priority Hot Leads:* ${hotLeads} 🔥\n• *AI Dispatch Engine:* Active\n\nHave a productive day, Shubham! 🚀`;

  return { message: msg };
}

module.exports = {
  handleBriefingCommand,
};
