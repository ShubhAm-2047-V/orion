// ============================================================
//  SHUBDEEP LABS — WHATSAPP CONTACTS & ADDRESS BOOK STORE
//  Live dynamic contact synchronization with high-speed in-memory indexing
// ============================================================

const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "data");
const CONTACTS_FILE = path.join(DATA_DIR, "contacts.json");
const CHAT_HISTORY_FILE = path.join(DATA_DIR, "chat_history.json");
const LEADS_FILE = path.join(__dirname, "..", "leads.json");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Built-in aliases and relationships
const DEFAULT_ALIASES = {
  mummy: { name: "Deepa Dinesh Vernekar", contactName: "Mummy", chatId: "112666236477622@lid", phone: "918329724267" },
  mom: { name: "Deepa Dinesh Vernekar", contactName: "Mummy", chatId: "112666236477622@lid", phone: "918329724267" },
  aai: { name: "Deepa Dinesh Vernekar", contactName: "Mummy", chatId: "112666236477622@lid", phone: "918329724267" },
  mother: { name: "Deepa Dinesh Vernekar", contactName: "Mummy", chatId: "112666236477622@lid", phone: "918329724267" },
  deepa: { name: "Deepa Dinesh Vernekar", contactName: "Mummy", chatId: "112666236477622@lid", phone: "918329724267" },
  "deepa vernekar": { name: "Deepa Dinesh Vernekar", contactName: "Mummy", chatId: "112666236477622@lid", phone: "918329724267" },
  "deepa dinesh vernekar": { name: "Deepa Dinesh Vernekar", contactName: "Mummy", chatId: "112666236477622@lid", phone: "918329724267" },

  papa: { name: "Dinesh Vernekar", contactName: "Papa", chatId: "135235735965794@lid", phone: null },
  pappa: { name: "Dinesh Vernekar", contactName: "Papa", chatId: "135235735965794@lid", phone: null },
  dad: { name: "Dinesh Vernekar", contactName: "Papa", chatId: "135235735965794@lid", phone: null },
  father: { name: "Dinesh Vernekar", contactName: "Papa", chatId: "135235735965794@lid", phone: null },
  dinesh: { name: "Dinesh Vernekar", contactName: "Papa", chatId: "135235735965794@lid", phone: null },

  nitesh: { name: "Nitesh", contactName: "Nitesh", chatId: "255602781646975@lid", phone: null },
  kide: { name: "Kide", contactName: "Kide", chatId: "917020997192@s.whatsapp.net", phone: "917020997192" },
};

// ------------------------------------------------------------
//  IN-MEMORY CACHE & INDEXATION LAYER
// ------------------------------------------------------------
let cachedContacts = null;
let saveTimeout = null;
let isDirty = false;

// Fast lookup indexes
let indexByPhone = new Map();
let indexByAlias = new Map();
let indexByName = new Map();

/**
 * Strips all Unicode emojis, pictographs, decorative symbols, variation selectors, zero-width joiners,
 * and normalizes whitespace so contacts like "Bailya😮‍💨😮‍💨", "Deepa Dinesh Vernekar😊", "Shresht😎"
 * match accurately on plain words like "bailya", "baliya", "deepa".
 */
function cleanNameIgnoringEmojis(text) {
  if (!text || typeof text !== "string") return "";
  return text
    // Normalize stylized leetspeak/symbols (e.g. Shubh@m -> Shubham, Mrun@l -> Mrunal)
    .replace(/@/g, "a")
    // Strip Unicode emojis, emoticons, symbols, pictographs, variation selectors
    .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{2300}-\u{23FF}\u{2B50}\u{FE0E}\u{FE0F}\u{200D}\u{200C}\u{FEFF}]/gu, "")
    // Keep letters, numbers, spaces, and hyphens/underscores
    .replace(/[^\p{L}\p{N}\s_+-]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Computes Jaro-Winkler similarity score (0.0 to 1.0) between two names,
 * accounting for typos, transpositions, and prefix matches.
 */
function jaroWinklerSimilarity(s1, s2) {
  if (!s1 || !s2) return 0;
  const a = s1.toLowerCase().trim();
  const b = s2.toLowerCase().trim();
  if (a === b) return 1.0;
  if (a.length === 0 || b.length === 0) return 0;

  if (a.includes(b) || b.includes(a)) {
    const longer = Math.max(a.length, b.length);
    const shorter = Math.min(a.length, b.length);
    return Math.min(0.99, (shorter / longer) + 0.15);
  }

  const matchWindow = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatches = new Array(a.length).fill(false);
  const bMatches = new Array(b.length).fill(false);

  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - matchWindow);
    const end = Math.min(i + matchWindow + 1, b.length);
    for (let j = start; j < end; j++) {
      if (bMatches[j]) continue;
      if (a[i] !== b[j]) continue;
      aMatches[i] = true;
      bMatches[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatches[i]) continue;
    while (!bMatches[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }

  const sim = (matches / a.length + matches / b.length + (matches - transpositions / 2) / matches) / 3;

  let prefix = 0;
  for (let i = 0; i < Math.min(4, Math.min(a.length, b.length)); i++) {
    if (a[i] === b[i]) prefix++;
    else break;
  }

  return Math.min(1.0, sim + prefix * 0.1 * (1 - sim));
}

function rebuildIndexes(contacts) {
  indexByPhone.clear();
  indexByAlias.clear();
  indexByName.clear();

  for (const [cid, c] of Object.entries(contacts)) {
    const rawPhone = (c.phone || (cid.endsWith("@s.whatsapp.net") ? cid.split("@")[0] : "")).replace(/\D/g, "");
    if (rawPhone && rawPhone.length <= 13) {
      indexByPhone.set(rawPhone, c);
      if (rawPhone.length === 10) indexByPhone.set("91" + rawPhone, c);
      if (rawPhone.length === 12 && rawPhone.startsWith("91")) indexByPhone.set(rawPhone.slice(2), c);
    }
    indexByPhone.set(cid.toLowerCase(), c);

    if (c.name) {
      const lowerName = c.name.trim().toLowerCase();
      indexByName.set(lowerName, c);

      const emojiFree = cleanNameIgnoringEmojis(lowerName).toLowerCase();
      if (emojiFree && !indexByName.has(emojiFree)) {
        indexByName.set(emojiFree, c);
      }

      const cleanFirst = (emojiFree || lowerName).split(" ")[0].replace(/[^a-zA-Z0-9]/g, "");
      if (cleanFirst && cleanFirst.length >= 2 && !indexByName.has(cleanFirst)) {
        indexByName.set(cleanFirst, c);
      }
    }

    if (Array.isArray(c.aliases)) {
      for (const al of c.aliases) {
        if (al) {
          const lowerAl = al.trim().toLowerCase();
          indexByAlias.set(lowerAl, c);
          const emojiFreeAl = cleanNameIgnoringEmojis(lowerAl).toLowerCase();
          if (emojiFreeAl) indexByAlias.set(emojiFreeAl, c);
        }
      }
    }
  }

  // Index built-in default aliases AFTER contacts with highest priority so alias relationships are never corrupted
  for (const [alias, data] of Object.entries(DEFAULT_ALIASES)) {
    indexByAlias.set(alias.toLowerCase(), {
      name: data.name,
      contactName: data.contactName || data.name,
      phone: data.phone,
      chatId: data.chatId,
      isAliasMatch: true,
    });
  }
}

function loadContacts() {
  if (cachedContacts !== null) {
    return cachedContacts;
  }

  let contacts = {};
  try {
    if (fs.existsSync(CONTACTS_FILE)) {
      contacts = JSON.parse(fs.readFileSync(CONTACTS_FILE, "utf-8") || "{}");
    }
  } catch (e) {
    contacts = {};
  }

  // Ensure default seeds exist
  for (const [alias, data] of Object.entries(DEFAULT_ALIASES)) {
    if (!contacts[data.chatId]) {
      contacts[data.chatId] = {
        name: data.name,
        chatId: data.chatId,
        phone: data.phone,
        aliases: [alias],
        lastSeen: Date.now(),
      };
    } else {
      contacts[data.chatId].aliases = Array.from(
        new Set([...(contacts[data.chatId].aliases || []), alias])
      );
    }
  }

  cachedContacts = contacts;
  rebuildIndexes(cachedContacts);
  return cachedContacts;
}

function saveContacts(contacts, immediate = false) {
  cachedContacts = contacts;
  rebuildIndexes(cachedContacts);
  isDirty = true;

  if (immediate) {
    if (saveTimeout) clearTimeout(saveTimeout);
    try {
      fs.writeFileSync(CONTACTS_FILE, JSON.stringify(cachedContacts, null, 2), "utf-8");
      isDirty = false;
    } catch (e) {
      console.warn("⚠️ Could not save contacts immediately:", e.message);
    }
    return;
  }

  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    try {
      if (isDirty && cachedContacts) {
        fs.writeFileSync(CONTACTS_FILE, JSON.stringify(cachedContacts, null, 2), "utf-8");
        isDirty = false;
      }
    } catch (e) {
      console.warn("⚠️ Could not save contacts async:", e.message);
    }
  }, 300);
}

// Flush pending changes on process shutdown
process.on("exit", () => {
  if (isDirty && cachedContacts) {
    try {
      fs.writeFileSync(CONTACTS_FILE, JSON.stringify(cachedContacts, null, 2), "utf-8");
    } catch (e) {}
  }
});

/**
 * Updates a contact from Baileys events (pushName, verifiedName, notify, etc.)
 */
function recordContact(chatId, info = {}) {
  if (!chatId || chatId.endsWith("@g.us") || chatId === "status@broadcast") return;
  const contacts = loadContacts();

  const name = info.name || info.pushName || info.verifiedName || info.notify || contacts[chatId]?.name || chatId.split("@")[0];
  let phone = info.phone;
  if (!phone) {
    if (chatId.endsWith("@s.whatsapp.net")) {
      phone = chatId.split("@")[0].replace(/\D/g, "");
    } else {
      const prevPhone = contacts[chatId]?.phone;
      phone = prevPhone && prevPhone.length <= 13 ? prevPhone : null;
    }
  }

  const existingAliases = contacts[chatId]?.aliases || [];
  const aliasSet = new Set(existingAliases.map(a => a.toLowerCase()));

  // Auto-generate clean emoji-free alias if contact name has emojis
  const cleanName = cleanNameIgnoringEmojis(name);
  if (cleanName && cleanName.toLowerCase() !== name.toLowerCase()) {
    aliasSet.add(cleanName.toLowerCase());
    const firstWord = cleanName.split(" ")[0].toLowerCase();
    if (firstWord.length >= 2) aliasSet.add(firstWord);
  }

  contacts[chatId] = {
    name,
    chatId,
    phone,
    aliases: Array.from(aliasSet),
    lastSeen: Date.now(),
  };

  saveContacts(contacts);
}

/**
 * High-speed contact search across indexes, WhatsApp contacts, CRM chat history, leads, and aliases
 */
function findContact(query) {
  if (!query) return null;
  const raw = String(query).trim();
  const lower = raw.toLowerCase();

  const cleanQuery = cleanNameIgnoringEmojis(lower).toLowerCase();

  // Email address guard: An email address is NEVER a WhatsApp contact!
  if (/@/.test(raw) || /\b(?:@gmail|@yahoo|@outlook|@hotmail|@icloud)\b/i.test(raw)) {
    return null;
  }

  // 1. Direct phone number (10+ digits)
  const digitsOnly = raw.replace(/\D/g, "");
  if (digitsOnly.length >= 10 && digitsOnly.length <= 13) {
    let formattedPhone = digitsOnly;
    if (formattedPhone.length === 10) {
      formattedPhone = "91" + formattedPhone;
    }
    return {
      name: raw.replace(/\d+/g, "").trim() || "Client",
      contactName: raw.replace(/\d+/g, "").trim() || `+${formattedPhone}`,
      phone: formattedPhone,
      chatId: `${formattedPhone}@s.whatsapp.net`,
      isExplicitPhone: true,
    };
  }

  // Ensure cache & indexes are warmed
  const contacts = loadContacts();

  // 2. Fast Index Lookup: Aliases (with and without emojis)
  if (indexByAlias.has(lower) || (cleanQuery && indexByAlias.has(cleanQuery))) {
    const a = indexByAlias.get(lower) || indexByAlias.get(cleanQuery);
    return {
      name: a.name,
      contactName: a.contactName || a.name,
      phone: a.phone,
      chatId: a.chatId,
      isAliasMatch: true,
    };
  }

  // 3. Fast Index Lookup: Exact Phone / ChatId
  if (indexByPhone.has(lower) || (digitsOnly && indexByPhone.has(digitsOnly))) {
    const c = indexByPhone.get(lower) || indexByPhone.get(digitsOnly);
    return {
      name: c.name,
      phone: c.phone || c.chatId.split("@")[0],
      chatId: c.chatId,
      isContactMatch: true,
    };
  }

  // 4. Fast Index Lookup: Exact Name or First Name (with and without emojis)
  if (indexByName.has(lower) || (cleanQuery && indexByName.has(cleanQuery))) {
    const c = indexByName.get(lower) || indexByName.get(cleanQuery);
    return {
      name: c.name,
      phone: c.phone || c.chatId.split("@")[0],
      chatId: c.chatId,
      isContactMatch: true,
    };
  }

  // 5. Token & Substring Match across Contacts (comparing both raw and emoji-free names)
  const queryTokens = (cleanQuery || lower).split(/\s+/).filter(t => t.length >= 2);

  for (const [cid, c] of Object.entries(contacts)) {
    const cname = (c.name || "").toLowerCase();
    const cnameClean = cleanNameIgnoringEmojis(cname).toLowerCase();
    const cleanFirst = (cnameClean || cname).split(" ")[0].replace(/[^a-zA-Z0-9]/g, "");
    const nameTokens = (cnameClean || cname).split(/[\s@._\-+]+/).filter(t => t.length >= 2);

    const matchesAlias = (c.aliases || []).some(a => {
      const al = a.toLowerCase();
      const alClean = cleanNameIgnoringEmojis(al).toLowerCase();
      return (
        (al && al === lower) ||
        (alClean && alClean === cleanQuery) ||
        (alClean && alClean.length >= 2 && (lower.includes(alClean) || cleanQuery.includes(alClean))) ||
        (queryTokens.length > 0 && alClean && alClean.length >= 2 && queryTokens.some(qt => alClean.includes(qt)))
      );
    });

    const matchesExact =
      (cname && cname === lower) ||
      (cnameClean && cnameClean === cleanQuery) ||
      (cnameClean && cnameClean.length >= 2 && (cleanQuery.includes(cnameClean) || cnameClean.includes(cleanQuery))) ||
      (cname && cname.length >= 2 && (lower.includes(cname) || cname.includes(lower)));

    const matchesFirst = cleanFirst && cleanFirst.length >= 2 && (cleanQuery.includes(cleanFirst) || cleanFirst.includes(cleanQuery));
    const matchesToken = queryTokens.length > 0 && queryTokens.some(qt => nameTokens.some(nt => nt.includes(qt) || qt.includes(nt)));

    if (matchesAlias || matchesExact || matchesFirst || matchesToken) {
      return {
        name: c.name,
        phone: c.phone || cid.split("@")[0],
        chatId: cid,
        isContactMatch: true,
      };
    }
  }

  // 6. Search CRM Chat History (with emoji stripping)
  try {
    if (fs.existsSync(CHAT_HISTORY_FILE)) {
      const allChatData = JSON.parse(fs.readFileSync(CHAT_HISTORY_FILE, "utf-8") || "{}");
      for (const [cid, c] of Object.entries(allChatData)) {
        const cname = (c.name || "").toLowerCase();
        const cnameClean = cleanNameIgnoringEmojis(cname).toLowerCase();
        const cleanFirst = (cnameClean || cname).split(" ")[0].replace(/[^a-zA-Z0-9]/g, "");
        const nameTokens = (cnameClean || cname).split(/[\s@._\-+]+/).filter(t => t.length >= 2);

        const matchesExact =
          (cname && cname === lower) ||
          (cnameClean && cnameClean === cleanQuery) ||
          (cnameClean && cnameClean.length >= 2 && (cleanQuery.includes(cnameClean) || cnameClean.includes(cleanQuery))) ||
          (cname && cname.length >= 2 && (lower.includes(cname) || cname.includes(lower)));

        const matchesFirst = cleanFirst && cleanFirst.length >= 2 && (cleanQuery.includes(cleanFirst) || cleanFirst.includes(cleanQuery));
        const matchesToken = queryTokens.length > 0 && queryTokens.some(qt => nameTokens.some(nt => nt.includes(qt) || qt.includes(nt)));

        if (matchesExact || matchesFirst || matchesToken) {
          return {
            name: c.name || raw,
            phone: cid.split("@")[0],
            chatId: cid,
            isHistoryMatch: true,
          };
        }
      }
    }
  } catch (e) {}

  // 7. Search leads.json (with emoji stripping)
  try {
    if (fs.existsSync(LEADS_FILE)) {
      const leads = JSON.parse(fs.readFileSync(LEADS_FILE, "utf-8") || "[]");
      for (const lead of leads) {
        const lname = (lead.name || "").toLowerCase();
        const lnameClean = cleanNameIgnoringEmojis(lname).toLowerCase();
        const cleanFirst = (lnameClean || lname).split(" ")[0].replace(/[^a-zA-Z0-9]/g, "");
        const nameTokens = (lnameClean || lname).split(/[\s@._\-+]+/).filter(t => t.length >= 2);

        const matchesExact =
          lname === lower ||
          lnameClean === cleanQuery ||
          lnameClean.includes(cleanQuery) ||
          cleanQuery.includes(lnameClean) ||
          lname.includes(lower) ||
          lower.includes(lname);

        const matchesFirst = cleanFirst && cleanFirst.length >= 2 && (cleanQuery.includes(cleanFirst) || cleanFirst.includes(cleanQuery));
        const matchesToken = queryTokens.length > 0 && queryTokens.some(qt => nameTokens.some(nt => nt.includes(qt) || qt.includes(nt)));

        if (matchesExact || matchesFirst || matchesToken) {
          const rawPhone = (lead.phone || "").replace(/\D/g, "");
          const cleanPhone = rawPhone.length === 10 ? "91" + rawPhone : rawPhone;
          return {
            name: lead.name || raw,
            phone: cleanPhone,
            chatId: lead.chatId || (cleanPhone ? `${cleanPhone}@s.whatsapp.net` : null),
            isLeadMatch: true,
          };
        }
      }
    }
  } catch (e) {}

  // 8. Closest Fuzzy Match (Jaro-Winkler Similarity across all contacts & aliases)
  let bestMatch = null;
  let bestScore = 0;

  const candidatePool = [];

  // 8A. Gather contacts
  for (const [cid, c] of Object.entries(contacts)) {
    const rawName = c.name || "";
    const cleanCName = cleanNameIgnoringEmojis(rawName);
    candidatePool.push({
      name: rawName,
      contactName: cleanCName || rawName,
      cleanName: cleanCName,
      phone: c.phone || cid.split("@")[0],
      chatId: cid,
      aliases: c.aliases || [],
    });
  }

  // 8B. Gather default aliases
  for (const [alias, data] of Object.entries(DEFAULT_ALIASES)) {
    candidatePool.push({
      name: data.name,
      contactName: data.contactName || data.name,
      cleanName: cleanNameIgnoringEmojis(data.name),
      phone: data.phone,
      chatId: data.chatId,
      aliases: [alias],
    });
  }

  const targetStr = (cleanQuery || lower).trim();

  for (const cand of candidatePool) {
    const stringsToTest = [
      cand.cleanName,
      cand.name,
      cand.cleanName.split(" ")[0], // First name
      cand.name.split(" ")[0],
      ...(cand.aliases || []).map(a => cleanNameIgnoringEmojis(a)),
      ...(cand.aliases || []),
    ].filter(Boolean);

    for (const testStr of stringsToTest) {
      const score = jaroWinklerSimilarity(targetStr, testStr);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = {
          name: cand.name,
          contactName: cand.contactName || cand.name,
          phone: cand.phone,
          chatId: cand.chatId,
          isClosestMatch: true,
          similarityScore: score,
        };
      }
    }
  }

  // Accept closest match if similarity is at least 0.70 (very close phonetic/spelling match)
  if (bestMatch && bestScore >= 0.70) {
    console.log(`🔍 [CLOSEST CONTACT MATCH] "${query}" matched to "${bestMatch.name}" (${Math.round(bestScore * 100)}% similarity)`);
    return bestMatch;
  }

  return null;
}

function isFamilyOrPersonalContact(chatId, name = "") {
  if (!chatId) return false;
  const lowerName = (name || "").toLowerCase();
  for (const alias of Object.keys(DEFAULT_ALIASES)) {
    if (lowerName.includes(alias)) return true;
  }
  const found = findContact(chatId) || findContact(name);
  if (found && (found.isAliasMatch || DEFAULT_ALIASES[found.name?.toLowerCase()])) return true;
  return false;
}

function saveCustomContact(name, phone, aliases = []) {
  if (!name || !phone) return null;
  const rawPhone = String(phone).replace(/\D/g, "");
  if (!rawPhone || rawPhone.length < 10) return null;
  const formattedPhone = rawPhone.length === 10 ? "91" + rawPhone : rawPhone;
  const chatId = `${formattedPhone}@s.whatsapp.net`;
  const contacts = loadContacts();

  const cleanName = name.trim();
  const emojiFree = cleanNameIgnoringEmojis(cleanName);
  const aliasList = Array.from(new Set([
    cleanName.toLowerCase(),
    ...(emojiFree ? [emojiFree.toLowerCase()] : []),
    ...aliases.map(a => String(a).trim().toLowerCase()),
    ...aliases.map(a => cleanNameIgnoringEmojis(String(a)).toLowerCase()),
  ])).filter(Boolean);

  contacts[chatId] = {
    name: cleanName,
    chatId,
    phone: formattedPhone,
    aliases: aliasList,
    lastSeen: Date.now(),
  };

  saveContacts(contacts, true);
  return contacts[chatId];
}

module.exports = {
  loadContacts,
  saveContacts,
  recordContact,
  findContact,
  isFamilyOrPersonalContact,
  saveCustomContact,
  cleanNameIgnoringEmojis,
  DEFAULT_ALIASES,
};
