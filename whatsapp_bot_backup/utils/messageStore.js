/**
 * ============================================================
 *  SHUBDEEP LABS / ORION OS — PERSISTENT RAW MESSAGE STORE
 *  Eliminates "Waiting for this message. This may take a while"
 *  by permanently retaining raw message objects on disk so
 *  Baileys getMessage() can always respond to WhatsApp retry
 *  handshakes across server reloads and network reconnects.
 * ============================================================
 */

const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "data");
const RAW_MESSAGES_FILE = path.join(DATA_DIR, "raw_messages.json");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// In-memory cache
const memoryStore = new Map();
let isDirty = false;
let saveDebounceTimer = null;

// Load persisted raw messages on startup
function initStore() {
  try {
    if (fs.existsSync(RAW_MESSAGES_FILE)) {
      const data = JSON.parse(fs.readFileSync(RAW_MESSAGES_FILE, "utf-8") || "{}");
      for (const [id, msg] of Object.entries(data)) {
        memoryStore.set(id, msg);
      }
      console.log(`📦 [MESSAGE STORE] Loaded ${memoryStore.size} persistent messages for E2EE auto-retry.`);
    }
  } catch (err) {
    console.warn("Could not load raw messages from disk:", err.message);
  }
}

initStore();

function flushToDisk() {
  if (!isDirty) return;
  try {
    const obj = {};
    for (const [id, msg] of memoryStore.entries()) {
      obj[id] = msg;
    }
    fs.writeFileSync(RAW_MESSAGES_FILE, JSON.stringify(obj), "utf-8");
    isDirty = false;
  } catch (err) {
    console.warn("Could not write raw messages to disk:", err.message);
  }
}

function normalizeToProtoMessage(message) {
  if (!message) return null;
  if (typeof message === "string") {
    return { conversation: message };
  }
  if (message.text && !message.conversation && !message.extendedTextMessage) {
    return { conversation: message.text };
  }
  if (message.caption && !message.imageMessage && !message.videoMessage) {
    return { conversation: message.caption };
  }
  return message;
}

function saveRawMessage(msgId, message) {
  if (!msgId || !message) return;
  const normalized = normalizeToProtoMessage(message);
  memoryStore.set(msgId, normalized);
  isDirty = true;

  if (memoryStore.size > 3000) {
    const firstKey = memoryStore.keys().next().value;
    memoryStore.delete(firstKey);
  }

  if (!saveDebounceTimer) {
    saveDebounceTimer = setTimeout(() => {
      saveDebounceTimer = null;
      flushToDisk();
    }, 1500);
  }
}

function getRawMessage(msgId) {
  if (!msgId) return null;
  const inMem = memoryStore.get(msgId);
  if (inMem) return normalizeToProtoMessage(inMem);

  // Fallback to direct disk check
  try {
    if (fs.existsSync(RAW_MESSAGES_FILE)) {
      const data = JSON.parse(fs.readFileSync(RAW_MESSAGES_FILE, "utf-8") || "{}");
      if (data[msgId]) {
        const norm = normalizeToProtoMessage(data[msgId]);
        memoryStore.set(msgId, norm);
        return norm;
      }
    }
  } catch (e) {}

  return null;
}

function hasRawMessage(msgId) {
  return memoryStore.has(msgId);
}

// Flush on process exit
process.on("exit", () => {
  flushToDisk();
});

module.exports = {
  saveRawMessage,
  getRawMessage,
  hasRawMessage,
  memoryStore,
  normalizeToProtoMessage,
};
