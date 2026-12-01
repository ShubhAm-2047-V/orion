const fs = require("fs");
const path = require("path");
const { loadContacts, isFamilyOrPersonalContact } = require("./contactsStore");

const DATA_DIR = path.join(__dirname, "..", "data");
const RULES_FILE = path.join(DATA_DIR, "reply_rules.json");
const IMPORTANT_FILE = path.join(DATA_DIR, "important_contacts.json");

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

let rulesCache = null;
let importantCache = null;
const pendingAlerts = new Map(); // chatId -> { senderName, text, timestamp, reminded }
let alertSettings = { delayMinutes: 15 };

function getReplyRules() {
  if (rulesCache) return rulesCache;
  try {
    if (fs.existsSync(RULES_FILE)) {
      rulesCache = JSON.parse(fs.readFileSync(RULES_FILE, "utf-8"));
      return rulesCache;
    }
  } catch (e) {}
  rulesCache = {
    globalDefault: "auto_reply",
    personalContactsDefault: "command_only",
    contactModes: {},
  };
  return rulesCache;
}

function saveReplyRules() {
  try {
    fs.writeFileSync(RULES_FILE, JSON.stringify(rulesCache || {}, null, 2), "utf-8");
  } catch (e) {}
}

function getReplyModeForContact(chatId, senderName = "", isPersonal = false, isGroup = false) {
  const rules = getReplyRules();
  if (isGroup) return { mode: "completely_off", reason: "Group chat ignored by policy", isExplicit: false };

  const cleanChat = (chatId || "").toLowerCase();
  if (rules.contactModes && rules.contactModes[cleanChat]) {
    return { mode: rules.contactModes[cleanChat], reason: "Explicit contact rule set by owner", isExplicit: true };
  }

  if (isPersonal || (typeof isFamilyOrPersonalContact === "function" && isFamilyOrPersonalContact(chatId, senderName))) {
    return { mode: rules.personalContactsDefault || "command_only", reason: "Personal/family contact default", isExplicit: false };
  }

  return { mode: rules.globalDefault || "auto_reply", reason: "Global default", isExplicit: false };
}

function setContactReplyMode(query, mode) {
  const rules = getReplyRules();
  const clean = String(query).trim().toLowerCase();
  rules.contactModes[clean] = mode;
  saveReplyRules();
  return { name: query, mode };
}

function removeContactReplyMode(query) {
  const rules = getReplyRules();
  const clean = String(query).trim().toLowerCase();
  delete rules.contactModes[clean];
  saveReplyRules();
  return true;
}

function isCommandTrigger(text) {
  if (!text) return false;
  const clean = text.trim();
  return clean.startsWith("#") || /^(?:send|quote|update|cancel|stats|leads|pause|resume|help|pc|lock|screenshot|call)\b/i.test(clean);
}

function classifyFormalVsPersonalMessage(text) {
  const isBusiness = /(?:price|cost|quote|proposal|service|website|app|developer|portfolio|hire|business|deal|project)\b/i.test(text || "");
  return isBusiness ? "formal" : "personal";
}

function getCompanyInfoResponse() {
  return "🏢 *ShubDeep Labs* — Enterprise Web, Mobile & AI Solutions. Founder: Shubham Vernekar (+91 90288 33275).";
}

function schedulePersonalUnrepliedAlert(chatId, info = {}) {
  if (!chatId) return;
  pendingAlerts.set(chatId, {
    chatId,
    senderName: info.senderName || chatId.split("@")[0],
    text: info.text || "",
    timestamp: Date.now(),
    reminded: false,
  });
}

function clearPersonalUnrepliedAlert(chatId) {
  if (!chatId) return;
  pendingAlerts.delete(chatId);
}

function getPendingPersonalAlerts() {
  const now = Date.now();
  const res = [];
  for (const [cid, alert] of pendingAlerts.entries()) {
    const elapsedMinutes = Math.floor((now - alert.timestamp) / 60000);
    const remainingMinutes = Math.max(0, alertSettings.delayMinutes - elapsedMinutes);
    res.push({
      chatId: cid,
      senderName: alert.senderName,
      text: alert.text,
      elapsedMinutes,
      remainingMinutes,
      reminded: alert.reminded,
    });
  }
  return res;
}

function dismissPendingAlert(target) {
  const clean = String(target).trim().toLowerCase();
  for (const [cid, alert] of pendingAlerts.entries()) {
    if (cid.toLowerCase().includes(clean) || (alert.senderName && alert.senderName.toLowerCase().includes(clean))) {
      pendingAlerts.delete(cid);
      return true;
    }
  }
  return false;
}

function updatePersonalAlertSettings(settings = {}) {
  alertSettings = { ...alertSettings, ...settings };
}

function loadImportantContacts() {
  if (importantCache) return importantCache;
  try {
    if (fs.existsSync(IMPORTANT_FILE)) {
      importantCache = JSON.parse(fs.readFileSync(IMPORTANT_FILE, "utf-8"));
      return importantCache;
    }
  } catch (e) {}
  importantCache = [];
  return importantCache;
}

function saveImportantContacts() {
  try {
    fs.writeFileSync(IMPORTANT_FILE, JSON.stringify(importantCache || [], null, 2), "utf-8");
  } catch (e) {}
}

function markImportantContact(target) {
  const imps = loadImportantContacts();
  const clean = String(target).trim();
  const existing = imps.find((c) => c.id.toLowerCase() === clean.toLowerCase() || c.name.toLowerCase() === clean.toLowerCase());
  if (!existing) {
    const newEntry = { id: clean, name: clean, phone: clean.replace(/\D/g, ""), category: "VIP", effectiveMode: "auto_reply" };
    imps.push(newEntry);
    saveImportantContacts();
    return newEntry;
  }
  return existing;
}

function unmarkImportantContact(target) {
  const imps = loadImportantContacts();
  const clean = String(target).trim().toLowerCase();
  const idx = imps.findIndex((c) => c.id.toLowerCase() === clean || c.name.toLowerCase() === clean);
  if (idx !== -1) {
    const removed = imps.splice(idx, 1)[0];
    saveImportantContacts();
    return removed;
  }
  return { name: target };
}

function toggleImportantContact(target) {
  const imps = loadImportantContacts();
  const clean = String(target).trim().toLowerCase();
  const idx = imps.findIndex((c) => c.id.toLowerCase() === clean || c.name.toLowerCase() === clean);
  if (idx !== -1) {
    imps.splice(idx, 1);
    saveImportantContacts();
    return false;
  } else {
    markImportantContact(target);
    return true;
  }
}

function isImportantContact(target) {
  const imps = loadImportantContacts();
  const clean = String(target).trim().toLowerCase();
  return imps.some((c) => c.id.toLowerCase() === clean || c.name.toLowerCase() === clean);
}

function getImportantContacts() {
  return loadImportantContacts();
}

function getUnseenChats(allHistory = {}) {
  const unseen = [];
  for (const [chatId, c] of Object.entries(allHistory)) {
    if (!c || !c.messages || c.messages.length === 0) continue;
    const lastMsg = c.messages[c.messages.length - 1];
    if (lastMsg.role === "user") {
      const elapsedMinutes = Math.floor((Date.now() - (lastMsg.timestamp || c.lastInteraction || Date.now())) / 60000);
      unseen.push({
        chatId,
        name: c.name || chatId.split("@")[0],
        lastMessage: lastMsg.text || "",
        unseenCount: 1,
        elapsedMinutes,
        isImportant: isImportantContact(chatId),
        category: c.isBusinessChat ? "Lead" : "Personal",
      });
    }
  }
  return unseen;
}

function getAllContactsWithModes() {
  const contacts = loadContacts();
  return Object.values(contacts).map((c) => {
    const policy = getReplyModeForContact(c.chatId, c.name);
    return {
      chatId: c.chatId,
      name: c.name,
      phone: c.phone,
      isGroup: false,
      effectiveMode: policy.mode,
    };
  });
}

module.exports = {
  getReplyRules,
  getReplyModeForContact,
  setContactReplyMode,
  removeContactReplyMode,
  isCommandTrigger,
  classifyFormalVsPersonalMessage,
  getCompanyInfoResponse,
  schedulePersonalUnrepliedAlert,
  clearPersonalUnrepliedAlert,
  getPendingPersonalAlerts,
  dismissPendingAlert,
  updatePersonalAlertSettings,
  toggleImportantContact,
  markImportantContact,
  unmarkImportantContact,
  isImportantContact,
  getImportantContacts,
  getUnseenChats,
  getAllContactsWithModes,
};
