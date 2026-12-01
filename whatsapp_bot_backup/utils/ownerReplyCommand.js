/**
 * ============================================================
 *  SHUBDEEP LABS — OWNER DIRECT REPLY COMMAND HANDLER
 *  Allows Shubham to instruct the bot:
 *  - "Reply her that I am busy"
 *  - "Reply her that I am busy tomorrow"
 *  - "Reply to her: I am busy"
 *  - "Reply to Mummy that I will call later"
 *  - "Tell her that I am not free"
 * ============================================================
 */

const { getLastInquiryContact } = require("./availabilitySentinel");
const { resolveRecipient } = require("./messageScheduler");

const NON_CONTACT_TARGETS = new Set([
  "me", "us", "you", "yourself", "about", "the", "a", "an",
  "what", "how", "why", "when", "where", "which", "who",
  "this", "that", "it", "something", "anything", "everything",
  "more", "details", "approx", "approximate", "price", "cost",
  "time", "date", "weather", "news", "joke", "story", "status"
]);

/**
 * 1. Detect if message is an instruction to reply to a contact
 */
function isOwnerReplyCommand(text) {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim();

  // Never treat "Tell me ...", "Tell us ...", "Tell about ..." as a WhatsApp reply to a contact
  if (/^tell\s+(?:me|us|about|the|a|an|what|how|why|when|where|which|who)\b/i.test(clean)) {
    return false;
  }

  const m = clean.match(/^(?:reply(?:\s+to)?|tell|text|send\s+reply\s+to)\s+([a-zA-Z0-9_.-]+)\s*(?:that|:|,|\s)\s*(.+)/i);
  if (m) {
    const candidate = m[1].trim().toLowerCase();
    if (NON_CONTACT_TARGETS.has(candidate)) {
      return false;
    }
    return true;
  }

  return /^(?:reply(?:\s+to\s+her|\s+to\s+him|\s+to\s+them)?)\s*(?:that|:|,|\s)\s*(.+)/i.test(clean);
}

/**
 * 2. Parse target contact and message content from instruction
 */
function parseReplyInstruction(text) {
  const clean = text.trim();

  let targetCandidate = null;
  let replyText = "";

  const matchWithTarget = clean.match(/^(?:reply(?:\s+to)?|tell|text|send\s+reply\s+to)\s+(her|him|them|mummy|mom|papa|dad|[a-zA-Z0-9_.-]+)\s*(?:that|:|,|\s)\s*(.+)/i);
  if (matchWithTarget) {
    targetCandidate = matchWithTarget[1].trim();
    replyText = matchWithTarget[2].trim();
  } else {
    const matchSimple = clean.match(/^(?:reply(?:\s+to\s+her|\s+to\s+him|\s+to\s+them)?)\s*(?:that|:|,|\s)\s*(.+)/i);
    if (matchSimple) {
      targetCandidate = "her";
      replyText = matchSimple[1].trim();
    }
  }

  // Clean reply text (remove leading "that", "to", "saying", quotes)
  replyText = replyText.replace(/^(?:that|to|saying)\s+/i, "").replace(/^["'`]|["'`]$/g, "").trim();

  // Normalize spelling (e.g. "buzy" -> "busy")
  replyText = replyText.replace(/\bbuzy\b/gi, "busy");

  // Capitalize first letter
  if (replyText.length > 0) {
    replyText = replyText.charAt(0).toUpperCase() + replyText.slice(1);
  }

  return {
    targetCandidate,
    replyText,
  };
}

/**
 * 3. Execute reply command
 */
async function handleOwnerReplyCommand(userMessage, activeSock, appendToChatMemory = null, dispatchFn = null) {
  if (!isOwnerReplyCommand(userMessage)) {
    return null;
  }

  const { targetCandidate, replyText } = parseReplyInstruction(userMessage);
  if (!replyText) {
    return `⚠️ Please provide the reply text (e.g. \`Reply her that I am busy tomorrow\`).`;
  }

  let resolvedChatId = null;
  let resolvedName = "Contact";

  // Check if target is a pronoun pointing to last inquiry contact
  const isPronoun = !targetCandidate || /^(?:her|him|them)$/i.test(targetCandidate);
  if (isPronoun) {
    const lastInquiry = getLastInquiryContact ? getLastInquiryContact() : null;
    if (lastInquiry && lastInquiry.chatId) {
      resolvedChatId = lastInquiry.chatId;
      resolvedName = lastInquiry.senderName || "Contact";
    }
  }

  // If not resolved from inquiry contact, resolve via contact books
  if (!resolvedChatId && targetCandidate && !isPronoun) {
    const contact = resolveRecipient ? resolveRecipient(targetCandidate) : null;
    if (contact && contact.chatId) {
      resolvedChatId = contact.chatId;
      resolvedName = contact.name || targetCandidate;
    }
  }

  if (!resolvedChatId) {
    return `⚠️ Could not determine who to reply to. Please specify the name, e.g.:\n👉 \`Reply to Mummy that I am busy tomorrow\``;
  }

  // Friendly name display
  let displayName = resolvedName;
  if (/mummy|deepa/i.test(resolvedName)) {
    displayName = "Mummy 😊";
  } else if (/papa|dinesh/i.test(resolvedName)) {
    displayName = "Papa 👔";
  }

  // Dispatch message to recipient (prefer dispatchBotMessage so deviceSentMessage & raw store are handled)
  if (activeSock) {
    try {
      if (typeof dispatchFn === "function") {
        await dispatchFn(activeSock, resolvedChatId, { text: replyText });
      } else {
        await activeSock.sendMessage(resolvedChatId, { text: replyText });
      }
      console.log(`💬 [OWNER DIRECT REPLY] Delivered to ${displayName} (${resolvedChatId}): "${replyText}"`);

      if (typeof appendToChatMemory === "function") {
        appendToChatMemory(resolvedChatId, "assistant", replyText, displayName, true);
      }
    } catch (err) {
      console.error(`⚠️ Failed to deliver reply to ${resolvedChatId}:`, err);
      return `⚠️ Could not dispatch WhatsApp message to ${displayName}: ${err.message}`;
    }
  }

  return (
`💬 *[REPLIED TO ${displayName.toUpperCase()}]* 🚀

• *Recipient:* *${displayName}*
• *Message Sent:* "${replyText}"
• *Status:* Delivered directly on WhatsApp! ✅`
  );
}

module.exports = {
  isOwnerReplyCommand,
  parseReplyInstruction,
  handleOwnerReplyCommand,
};
