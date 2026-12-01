const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const { GEMINI_API_KEY, GEMINI_API_KEYS } = require("../config");

const GEMINI_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-1.5-flash",
  "gemini-1.5-pro",
];

function getAllApiKeys() {
  const fromEnv = [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_1,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GEMINI_API_KEY_4,
    process.env.GEMINI_API_KEY_5,
  ].filter(Boolean);

  const combined = Array.from(new Set([...fromEnv, ...(GEMINI_API_KEYS || []), GEMINI_API_KEY].filter(Boolean)));
  return combined;
}

let activeKeyIndex = 0;
const keyCooldowns = new Map();

async function executeGeminiRequest(payload) {
  const keys = getAllApiKeys();
  if (keys.length === 0) {
    throw new Error("No Gemini API keys configured!");
  }

  const now = Date.now();
  const totalKeys = keys.length;

  const availableIndices = [];
  for (let i = 0; i < totalKeys; i++) {
    const k = keys[i];
    const cooldown = keyCooldowns.get(k) || 0;
    if (now >= cooldown) {
      availableIndices.push(i);
    }
  }

  const indicesToTry = availableIndices.length > 0
    ? availableIndices
    : Array.from({ length: totalKeys }, (_, i) => i);

  for (let attempt = 0; attempt < indicesToTry.length; attempt++) {
    const keyIdx = indicesToTry[(activeKeyIndex + attempt) % indicesToTry.length];
    const key = keys[keyIdx];

    for (const model of GEMINI_MODELS) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
        let res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (res.status === 429) {
          continue;
        }

        if (res.status === 400 && payload.tools) {
          const { tools, ...payloadNoTools } = payload;
          res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payloadNoTools),
          });
        }

        if (!res.ok) continue;

        const data = await res.json();
        activeKeyIndex = (keyIdx + 1) % totalKeys;
        return data;
      } catch (err) {
        // Continue to fallback
      }
    }
    keyCooldowns.set(key, Date.now() + 30000);
  }

  throw new Error("All Gemini API keys & fallback models are currently unavailable.");
}

function cleanAndParseJson(rawText) {
  if (!rawText) return null;
  try {
    let clean = String(rawText)
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();

    const firstBrace = clean.indexOf("{");
    const lastBrace = clean.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace !== -1) {
      clean = clean.substring(firstBrace, lastBrace + 1);
    }

    return JSON.parse(clean);
  } catch (e) {
    try {
      const relaxed = String(rawText)
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .replace(/(['"])?([a-zA-Z0-9_]+)(['"])?:/g, '"$2":')
        .replace(/'/g, '"');
      const firstBrace = relaxed.indexOf("{");
      const lastBrace = relaxed.lastIndexOf("}");
      if (firstBrace !== -1 && lastBrace !== -1) {
        return JSON.parse(relaxed.substring(firstBrace, lastBrace + 1));
      }
    } catch (_) {}
  }
  return null;
}

module.exports = {
  executeGeminiRequest,
  cleanAndParseJson,
  getAllApiKeys,
};
