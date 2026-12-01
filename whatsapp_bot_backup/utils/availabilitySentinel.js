/**
 * ============================================================
 *  SHUBDEEP LABS / ORION OS — AVAILABILITY & CALENDAR SENTINEL
 *  Detects availability/scheduling questions from contacts,
 *  checks Google Calendar, Orion Schedules & Memory,
 *  and immediately texts Shubham on his personal chat with
 *  the schedule status while leaving the contact unreplied.
 * ============================================================
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

// Dynamically resolve Orion project root (where engines/ and data/ reside)
function findOrionRoot() {
  let curr = __dirname;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(curr, "engines")) && fs.existsSync(path.join(curr, "data"))) {
      return curr;
    }
    curr = path.resolve(curr, "..");
  }
  return path.resolve("e:/orion");
}

const ORION_ROOT = findOrionRoot();
const DATA_DIR = path.join(ORION_ROOT, "data");
const SCHEDULES_FILE = path.join(ORION_ROOT, "schedule", "schedules.json");
const OFFLINE_CALENDAR_FILE = path.join(DATA_DIR, "offline_calendar_events.json");
const NOTES_FILE = path.join(DATA_DIR, "notes.json");
const CHAT_HISTORY_FILE = path.join(__dirname, "..", "data", "chat_history.json");

// Import contact lookup
let findContact = null;
try {
  const contactsStore = require("./contactsStore");
  findContact = contactsStore.findContact;
} catch (e) {
  findContact = () => null;
}

/**
 * 1. Detect if message is inquiring about Shubham's availability, free time, or meeting
 */
function detectAvailabilityInquiry(text) {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim().toLowerCase();

  const patterns = [
    /\bare you free\b/i,
    /\bfree\s+(?:tomorrow|today|tonight|on [a-z]+|at \d|this [a-z]+|udya|kal)\b/i,
    /\b(?:tomorrow|today|tonight|udya|kal)\s+(?:at\s+\d|around\s+\d)?\s*free\b/i,
    /\bfree\s+for\s+(?:a\s+)?(?:call|chat|meeting|talk|coffee|tea|dinner|lunch)\b/i,
    /\bcan\s+we\s+(?:meet|talk|call|catch\s*up|connect)\b/i,
    /\bare\s+you\s+available\b/i,
    /\bavailable\s+(?:at|tomorrow|today|on [a-z]+|this [a-z]+)\b/i,
    /\bmeeting\s+(?:at|tomorrow|today|on [a-z]+)\b/i,
    /\bdo\s+you\s+have\s+(?:a|any)?\s*(?:meeting|event|plans|schedule)\b/i,
    /\bwhat\s+(?:is|are)\s+your\s+(?:schedule|plans)\b/i,
    /\bcan\s+i\s+call\s+you\b/i,
    /\bbusy\s+(?:tomorrow|today|at\s+\d|on [a-z]+)\b/i,
    /\bgot\s+time\s+(?:tomorrow|today|at\s+\d)\b/i,
    // Hindi / Marathi patterns
    /\bfree\s+(?:aahes|ahes|aho|hai|ho)\s*ka\b/i,
    /\bfree\s+hai\s+kya\b/i,
    /\bbhetu\s+ka\b/i,
    /\bbolu\s+ka\b/i,
    /\btime\s+aahe\s+ka\b/i,
    /\btime\s+hai\s+kya\b/i,
    /\bmil\s+sakte\s+hai\s+kya\b/i,
    /\bbaat\s+ho\s+sakti\s+hai\s+kya\b/i,
  ];

  for (const pat of patterns) {
    if (pat.test(clean)) return true;
  }

  // Check composite: (free / available / meet / talk) AND (tomorrow / today / at \d / day of week)
  const hasIntentWord = /\b(free|available|meet|meeting|talk|call|bhetu)\b/i.test(clean);
  const hasTimeWord = /\b(tomorrow|today|tonight|udya|kal|monday|tuesday|wednesday|thursday|friday|saturday|sunday|at\s+\d|\d\s*(?:am|pm|o'?clock))\b/i.test(clean);

  return hasIntentWord && hasTimeWord;
}

/**
 * 2. Parse Target Date and Time from text
 */
function parseInquiryDateTime(text, referenceDate = new Date()) {
  const clean = text.trim().toLowerCase();
  const now = new Date(referenceDate);

  let targetDate = new Date(now);
  let dateSpecified = "today";
  let hasSpecificDate = false;

  // Date Parsing
  let textForTime = clean;

  const onDateMatch = clean.match(/\bon\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b/i) || clean.match(/\b(\d{1,2})(?:st|nd|rd|th)\b/i);
  if (onDateMatch) {
    const dayNum = parseInt(onDateMatch[1], 10);
    if (dayNum >= 1 && dayNum <= 31) {
      targetDate.setDate(dayNum);
      if (targetDate.getTime() < now.getTime() - 86400000 && targetDate.getDate() !== now.getDate()) {
        targetDate.setMonth(targetDate.getMonth() + 1);
      }
      dateSpecified = `on the ${dayNum}`;
      hasSpecificDate = true;
      textForTime = textForTime.replace(onDateMatch[0], " ");
    }
  } else if (/\b(?:day\s+after\s+tomorrow|parso)\b/i.test(clean)) {
    targetDate.setDate(targetDate.getDate() + 2);
    dateSpecified = "day after tomorrow";
    hasSpecificDate = true;
  } else if (/\b(?:tomorrow|udya|kal)\b/i.test(clean)) {
    targetDate.setDate(targetDate.getDate() + 1);
    dateSpecified = "tomorrow";
    hasSpecificDate = true;
  } else if (/\b(?:today|tonight|aaj)\b/i.test(clean)) {
    dateSpecified = "today";
    hasSpecificDate = true;
  } else {
    // Check weekday names
    const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    for (let i = 0; i < weekdays.length; i++) {
      const dayRegex = new RegExp(`\\b${weekdays[i]}\\b`, "i");
      if (dayRegex.test(clean)) {
        const curDay = now.getDay();
        let diff = (i - curDay + 7) % 7;
        if (diff === 0) diff = 7; // Next week's day if mentioned
        targetDate.setDate(targetDate.getDate() + diff);
        dateSpecified = weekdays[i];
        hasSpecificDate = true;
        break;
      }
    }
  }

  // 1. Duration Parsing (e.g. "for 2 hrs", "for 30 mins", "for 1.5 hours")
  let durationMinutes = 60; // Default 1 hour window
  const durationMatch = textForTime.match(/\bfor\s+(\d+(?:\.\d+)?)\s*(hrs?|hours?|mins?|minutes?)\b/i);
  if (durationMatch) {
    const val = parseFloat(durationMatch[1]);
    const unit = durationMatch[2].toLowerCase();
    if (unit.startsWith("min")) {
      durationMinutes = Math.round(val);
    } else {
      durationMinutes = Math.round(val * 60);
    }
    // Remove duration from textForTime so its digit isn't confused with hour
    textForTime = textForTime.replace(durationMatch[0], " ");
  }

  // 2. Time Range Parsing (e.g. "from 4 to 6", "4 to 6", "4 - 6 pm", "between 4 and 6")
  let hour = null;
  let minute = 0;
  let endHour = null;
  let endMinute = 0;
  let hasSpecificTime = false;
  let meridiem = null; // 'am' or 'pm'
  let isRange = false;

  const rangeRegex = /(?:from\s+|between\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:to|-|till|until|and)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i;
  const rangeMatch = textForTime.match(rangeRegex);

  if (rangeMatch) {
    let startH = parseInt(rangeMatch[1], 10);
    let startM = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : 0;
    let startMeridiem = rangeMatch[3] ? rangeMatch[3].toLowerCase() : null;

    let endH = parseInt(rangeMatch[4], 10);
    let endM = rangeMatch[5] ? parseInt(rangeMatch[5], 10) : 0;
    let endMeridiem = rangeMatch[6] ? rangeMatch[6].toLowerCase() : null;

    if (startH >= 0 && startH <= 24 && endH >= 0 && endH <= 24) {
      hasSpecificTime = true;
      isRange = true;

      // Infer meridiem for range
      if (!startMeridiem && !endMeridiem) {
        if (startH >= 1 && startH <= 11 && (endH <= 12 || startH < endH)) {
          // E.g. "from 4 to 6" -> PM
          if (startH < 8) startMeridiem = "pm";
          if (endH < 8 || (startMeridiem === "pm" && endH < 12)) endMeridiem = "pm";
        }
      } else if (endMeridiem && !startMeridiem) {
        startMeridiem = endMeridiem;
      }

      hour = (startMeridiem === "pm" && startH < 12) ? startH + 12 : ((startMeridiem === "am" && startH === 12) ? 0 : startH);
      minute = startM;
      meridiem = hour >= 12 ? "PM" : "AM";

      endHour = (endMeridiem === "pm" && endH < 12) ? endH + 12 : ((endMeridiem === "am" && endH === 12) ? 0 : endH);
      endMinute = endM;
    }
  }

  // 3. Single Time Parsing if not a range (e.g. "4 pm", "4:30 pm", "at 4", "16:00", "4 o'clock")
  if (!isRange) {
    const timeRegex = /(?:at\s+|around\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|o'?clock)?\b/i;
    const match = textForTime.match(timeRegex);

    if (match) {
      const rawHour = parseInt(match[1], 10);
      const rawMin = match[2] ? parseInt(match[2], 10) : 0;
      const rawMeridiem = match[3] ? match[3].toLowerCase() : null;

      if (rawHour >= 0 && rawHour <= 24) {
        hasSpecificTime = true;
        minute = rawMin;

        if (rawMeridiem === "pm") {
          hour = rawHour < 12 ? rawHour + 12 : rawHour;
          meridiem = "PM";
        } else if (rawMeridiem === "am") {
          hour = rawHour === 12 ? 0 : rawHour;
          meridiem = "AM";
        } else {
          // Intelligent daytime conversational inference:
          if (rawHour >= 1 && rawHour <= 7) {
            hour = rawHour + 12;
            meridiem = "PM";
          } else if (rawHour >= 8 && rawHour <= 11) {
            hour = rawHour;
            meridiem = "AM";
          } else if (rawHour === 12) {
            hour = 12;
            meridiem = "PM";
          } else {
            hour = rawHour;
            meridiem = hour >= 12 ? "PM" : "AM";
          }
        }
      }
    }
  }

  // Broad period terms if no exact number
  if (!hasSpecificTime) {
    if (/\b(?:morning|sakali)\b/i.test(clean)) {
      hour = 10; minute = 0; hasSpecificTime = true; meridiem = "AM";
    } else if (/\b(?:afternoon|dupari)\b/i.test(clean)) {
      hour = 14; minute = 0; hasSpecificTime = true; meridiem = "PM";
    } else if (/\b(?:evening|sandhyakali|sham)\b/i.test(clean)) {
      hour = 17; minute = 0; hasSpecificTime = true; meridiem = "PM";
    } else if (/\b(?:night|ratra)\b/i.test(clean)) {
      hour = 20; minute = 0; hasSpecificTime = true; meridiem = "PM";
    }
  }

  // Set hour on targetDate
  if (hasSpecificTime && hour !== null) {
    targetDate.setHours(hour, minute, 0, 0);
  } else {
    // Default to whole-day or default slot
    targetDate.setHours(9, 0, 0, 0);
  }

  // Window bounds
  const windowStart = new Date(targetDate);
  const windowEnd = new Date(targetDate);

  if (hasSpecificTime) {
    if (isRange && endHour !== null) {
      windowEnd.setHours(endHour, endMinute, 0, 0);
      if (windowEnd.getTime() <= windowStart.getTime()) {
        windowEnd.setHours(windowEnd.getHours() + 12);
      }
    } else {
      windowEnd.setMinutes(windowEnd.getMinutes() + durationMinutes);
    }
  } else {
    // Entire day
    windowStart.setHours(0, 0, 0, 0);
    windowEnd.setHours(23, 59, 59, 999);
  }

  // Formatting strings
  const dayName = targetDate.toLocaleDateString("en-US", { weekday: "long" });
  const monthName = targetDate.toLocaleDateString("en-US", { month: "short" });
  const dayNum = targetDate.getDate();

  let dateLabel = `${dayName}, ${monthName} ${dayNum}`;
  if (dateSpecified === "tomorrow") dateLabel = `Tomorrow (${dayName}, ${monthName} ${dayNum})`;
  if (dateSpecified === "today") dateLabel = `Today (${dayName}, ${monthName} ${dayNum})`;

  let timeLabel = "Whole Day";
  if (hasSpecificTime && hour !== null) {
    const formatHourMin = (h, m) => {
      const med = h >= 12 ? "PM" : "AM";
      const dh = h % 12 || 12;
      const dm = m > 0 ? `:${m.toString().padStart(2, "0")}` : ":00";
      return `${dh}${dm} ${med}`;
    };

    if (isRange && endHour !== null) {
      timeLabel = `${formatHourMin(hour, minute)} – ${formatHourMin(endHour, endMinute)}`;
    } else {
      const displayHour = hour % 12 || 12;
      const displayMin = minute > 0 ? `:${minute.toString().padStart(2, "0")}` : ":00";
      timeLabel = `${displayHour}${displayMin} ${meridiem}`;
      if (durationMinutes !== 60) {
        timeLabel += ` (${durationMinutes >= 60 ? (durationMinutes / 60) + " hrs" : durationMinutes + " mins"})`;
      }
    }
  }

  return {
    targetDate,
    windowStart,
    windowEnd,
    hasSpecificDate,
    hasSpecificTime,
    dateSpecified,
    dateLabel,
    timeLabel,
    displaySlot: hasSpecificTime ? `${dateLabel} at ${timeLabel}` : dateLabel,
  };
}

/**
 * 3. Fetch calendar events (Google Calendar live or offline fallback)
 */
function fetchCalendarEvents() {
  // 1. Try querying GoogleCalendarService via python
  try {
    const escapedRoot = ORION_ROOT.replace(/\\/g, "\\\\");
    const pyCmd = `python -c "import sys, json; sys.path.insert(0, r'${escapedRoot}'); from engines.calendar.google_calendar import GoogleCalendarService; print(json.dumps(GoogleCalendarService().list_events(max_results=30)))"`;
    const stdout = execSync(pyCmd, {
      cwd: ORION_ROOT,
      env: { ...process.env, PYTHONPATH: ORION_ROOT },
      timeout: 3500,
      encoding: "utf-8",
      windowsHide: true,
    });
    const events = JSON.parse(stdout.trim());
    if (Array.isArray(events) && events.length > 0) {
      return events;
    }
  } catch (err) {
    // Fall back to reading local offline_calendar_events.json
  }

  try {
    if (fs.existsSync(OFFLINE_CALENDAR_FILE)) {
      const raw = fs.readFileSync(OFFLINE_CALENDAR_FILE, "utf-8");
      return JSON.parse(raw);
    }
  } catch (e) {}

  return [];
}

/**
 * 4. Fetch schedules from schedule/schedules.json
 */
function fetchSchedules() {
  try {
    if (fs.existsSync(SCHEDULES_FILE)) {
      const raw = fs.readFileSync(SCHEDULES_FILE, "utf-8");
      return JSON.parse(raw);
    }
  } catch (e) {}
  return [];
}

/**
 * 5. Check Availability against Calendar and Schedules
 */
function checkScheduleAvailability(parsedSlot, customEvents = null, customSchedules = null) {
  const allEvents = Array.isArray(customEvents) ? customEvents : fetchCalendarEvents();
  const allSchedules = Array.isArray(customSchedules) ? customSchedules : fetchSchedules();

  const conflicts = [];
  const sameDayEvents = [];

  const targetStart = parsedSlot.windowStart.getTime();
  const targetEnd = parsedSlot.windowEnd.getTime();

  // Inspect Calendar Events
  for (const evt of allEvents) {
    const rawStart = evt.start?.dateTime || evt.start?.date;
    const rawEnd = evt.end?.dateTime || evt.end?.date;
    if (!rawStart) continue;

    const evtStart = new Date(rawStart).getTime();
    let evtEnd = rawEnd ? new Date(rawEnd).getTime() : evtStart + 3600000;

    // Check same day
    const evtDate = new Date(rawStart);
    if (
      evtDate.getFullYear() === parsedSlot.targetDate.getFullYear() &&
      evtDate.getMonth() === parsedSlot.targetDate.getMonth() &&
      evtDate.getDate() === parsedSlot.targetDate.getDate()
    ) {
      sameDayEvents.push({
        title: evt.summary || "Untitled Event",
        startStr: new Date(rawStart).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
        endStr: new Date(evtEnd).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
        location: evt.location || null,
        description: evt.description || null,
      });

      // Check overlap if specific time requested
      if (parsedSlot.hasSpecificTime) {
        if (evtStart < targetEnd && evtEnd > targetStart) {
          conflicts.push({
            type: "calendar",
            title: evt.summary || "Scheduled Meeting",
            startStr: new Date(rawStart).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
            endStr: new Date(evtEnd).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
            startTime: evtStart,
            endTime: evtEnd,
            location: evt.location || "Google Calendar",
          });
        }
      }
    }
  }

  // Deduplicate identical conflicts
  const seenConflicts = new Set();
  const uniqueConflicts = [];
  for (const c of conflicts) {
    const key = `${c.title}|${c.startStr}|${c.endStr}`;
    if (!seenConflicts.has(key)) {
      seenConflicts.add(key);
      uniqueConflicts.push(c);
    }
  }

  // Compute partial free slots within the requested window
  const freeSlots = [];
  if (parsedSlot.hasSpecificTime && uniqueConflicts.length > 0) {
    const clampedIntervals = [];
    for (const c of uniqueConflicts) {
      const start = Math.max(c.startTime, targetStart);
      const end = Math.min(c.endTime, targetEnd);
      if (start < end) {
        clampedIntervals.push({ start, end });
      }
    }

    clampedIntervals.sort((a, b) => a.start - b.start);

    const mergedBusy = [];
    for (const cur of clampedIntervals) {
      if (mergedBusy.length === 0) {
        mergedBusy.push({ ...cur });
      } else {
        const prev = mergedBusy[mergedBusy.length - 1];
        if (cur.start <= prev.end) {
          prev.end = Math.max(prev.end, cur.end);
        } else {
          mergedBusy.push({ ...cur });
        }
      }
    }

    const formatDur = (mins) => {
      if (mins < 60) return `${mins} min${mins !== 1 ? "s" : ""}`;
      const hrs = Math.floor(mins / 60);
      const rem = mins % 60;
      if (rem === 0) return `${hrs} hr${hrs !== 1 ? "s" : ""}`;
      return `${hrs} hr${hrs !== 1 ? "s" : ""} ${rem} min${rem !== 1 ? "s" : ""}`;
    };

    const formatTShort = (dateObj) => {
      return dateObj.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
    };

    let cursor = targetStart;
    for (const busy of mergedBusy) {
      if (busy.start > cursor) {
        const durMins = Math.round((busy.start - cursor) / 60000);
        if (durMins >= 10) {
          freeSlots.push({
            start: new Date(cursor),
            end: new Date(busy.start),
            durationMinutes: durMins,
            durationStr: formatDur(durMins),
            slotStr: `${formatTShort(new Date(cursor))} to ${formatTShort(new Date(busy.start))}`,
            position: "before",
          });
        }
      }
      cursor = Math.max(cursor, busy.end);
    }

    if (cursor < targetEnd) {
      const durMins = Math.round((targetEnd - cursor) / 60000);
      if (durMins >= 10) {
        freeSlots.push({
          start: new Date(cursor),
          end: new Date(targetEnd),
          durationMinutes: durMins,
          durationStr: formatDur(durMins),
          slotStr: `${formatTShort(new Date(cursor))} to ${formatTShort(new Date(targetEnd))}`,
          position: "after",
        });
      }
    }
  }

  const isFree = uniqueConflicts.length === 0;
  const isPartiallyFree = !isFree && freeSlots.length > 0;

  return {
    isFree,
    isPartiallyFree,
    conflicts: uniqueConflicts,
    freeSlots,
    sameDayEvents,
    hasSameDayEvents: sameDayEvents.length > 0,
    allEventsCount: allEvents.length,
    schedulesCount: allSchedules.length,
  };
}

/**
 * 6. Get Contact Context & Memory
 */
function getContactContext(chatId, senderName) {
  let relationship = "Personal / Family Contact";
  let resolvedName = senderName;
  let phone = "";

  const contact = findContact ? findContact(chatId) || findContact(senderName) : null;
  if (contact) {
    resolvedName = contact.name || senderName;
    phone = contact.phone || "";
    if (contact.contactName && contact.contactName !== contact.name) {
      relationship = `${contact.contactName} (${contact.name})`;
    }
  }

  // Alias checks for Mummy / Papa / etc.
  const lowerName = (senderName + " " + resolvedName).toLowerCase();
  if (/deepa|mummy|mom|aai|mother/i.test(lowerName)) {
    relationship = "Mother (Mummy 😊)";
  } else if (/dinesh|papa|pappa|dad|father/i.test(lowerName)) {
    relationship = "Father (Papa 👔)";
  } else if (/nitesh/i.test(lowerName)) {
    relationship = "Family / Brother (Nitesh)";
  }

  // Memory Lookup 1: Recent Chat History
  let lastChatSnippet = null;
  try {
    if (fs.existsSync(CHAT_HISTORY_FILE)) {
      const allHist = JSON.parse(fs.readFileSync(CHAT_HISTORY_FILE, "utf-8") || "{}");
      const clientRecord = allHist[chatId] || (contact?.chatId && allHist[contact.chatId]);
      if (clientRecord && Array.isArray(clientRecord.messages) && clientRecord.messages.length > 0) {
        const msgs = clientRecord.messages;
        const lastMsg = msgs[msgs.length - 1];
        if (lastMsg && lastMsg.text) {
          lastChatSnippet = lastMsg.text.replace(/\n/g, " ").slice(0, 60);
          if (lastMsg.text.length > 60) lastChatSnippet += "...";
        }
      }
    }
  } catch (e) {}

  // Memory Lookup 2: Notes / Reminders
  const relevantNotes = [];
  try {
    if (fs.existsSync(NOTES_FILE)) {
      const notes = JSON.parse(fs.readFileSync(NOTES_FILE, "utf-8") || "[]");
      if (Array.isArray(notes)) {
        for (const n of notes) {
          const text = (typeof n === "string" ? n : (n.content || n.text || "")).toLowerCase();
          if (text.includes("meeting") || text.includes("tomorrow") || text.includes("4") || text.includes("deepa") || text.includes("mummy")) {
            relevantNotes.push(typeof n === "string" ? n : (n.content || n.text));
          }
        }
      }
    }
  } catch (e) {}

  return {
    resolvedName,
    phone,
    relationship,
    lastChatSnippet,
    relevantNotes,
  };
}

/**
 * 7. Format clean, concise owner WhatsApp alert
 * Exactly what owner needs: free or not, and if not, from when to when, for what,
 * and if partially free, exactly which free window is available.
 */
function formatAvailabilityAlert(senderName, chatId, messageText, parsedSlot, checkResult) {
  const contactCtx = getContactContext(chatId, senderName);

  let senderDisplay = contactCtx.resolvedName;
  if (/mummy|mom|aai|mother/i.test(contactCtx.relationship || "")) {
    senderDisplay = "Mummy 😊";
  } else if (/papa|dad|father/i.test(contactCtx.relationship || "")) {
    senderDisplay = "Papa 👔";
  } else if (contactCtx.relationship && !contactCtx.relationship.includes("Personal")) {
    senderDisplay = `${contactCtx.resolvedName} (${contactCtx.relationship})`;
  }

  let statusText = "";
  if (checkResult.isFree) {
    statusText = `🟢 *You are FREE at this time.*`;
  } else {
    const conflictLines = checkResult.conflicts.map(c => {
      const loc = c.location && c.location !== "Google Calendar" ? ` (${c.location})` : "";
      return `• *${c.startStr} to ${c.endStr}* — *${c.title}*${loc}`;
    }).join("\n");

    if (checkResult.isPartiallyFree && checkResult.freeSlots && checkResult.freeSlots.length > 0) {
      const freeLines = checkResult.freeSlots.map(f => {
        const relation = f.position === "before" ? "before your event starts" : "after your event ends";
        return `• *Free for ${f.durationStr}:* *${f.slotStr}* (${relation})`;
      }).join("\n");

      statusText = `🟡 *You are PARTIALLY FREE (Conflict detected):*\n${conflictLines}\n\n⏳ *Available Window in Requested Slot:*\n${freeLines}`;
    } else {
      statusText = `🔴 *You are NOT FREE.*\n${conflictLines}`;
    }
  }

  return `📅 *[AVAILABILITY CHECK]*

👤 *${senderDisplay}:* "${messageText}"
⏰ *Requested Slot:* ${parsedSlot.displaySlot}

${statusText}`;
}

let lastInquiryContact = null;

function getLastInquiryContact() {
  return lastInquiryContact;
}

function setLastInquiryContact(contact) {
  lastInquiryContact = contact;
}

/**
 * 8. Main execution entry point for WhatsApp Bot
 * Evaluates whether message is an availability inquiry. If yes,
 * texts Shubham on personal chat with availability and suppresses bot reply to contact.
 */
async function handleAvailabilityInquiryIfApplicable({ sock, chatId, senderName, combinedText, getOwnerActiveJid, dispatchBotMessage }) {
  if (!detectAvailabilityInquiry(combinedText)) {
    return false;
  }

  try {
    const parsedSlot = parseInquiryDateTime(combinedText);
    const checkResult = checkScheduleAvailability(parsedSlot);
    const alertMessage = formatAvailabilityAlert(senderName, chatId, combinedText, parsedSlot, checkResult);

    // Track active contact for contextual replies (e.g. "Reply her that I am busy")
    lastInquiryContact = {
      chatId,
      senderName,
      messageText: combinedText,
      timestamp: Date.now(),
      parsedSlot,
    };

    const ownerJid = typeof getOwnerActiveJid === "function" ? getOwnerActiveJid() : "919028833275@s.whatsapp.net";

    if (sock && typeof dispatchBotMessage === "function") {
      await dispatchBotMessage(sock, ownerJid, { text: alertMessage });
      console.log(`📅 [AVAILABILITY SENTINEL] Successfully texted owner with calendar & memory analysis for ${senderName} (${parsedSlot.displaySlot})`);
    }

    return {
      handled: true,
      parsedSlot,
      checkResult,
      alertMessage,
    };
  } catch (err) {
    console.error("⚠️ Error in availability sentinel:", err.message);
    return false;
  }
}

module.exports = {
  detectAvailabilityInquiry,
  parseInquiryDateTime,
  fetchCalendarEvents,
  fetchSchedules,
  checkScheduleAvailability,
  getContactContext,
  formatAvailabilityAlert,
  handleAvailabilityInquiryIfApplicable,
  getLastInquiryContact,
  setLastInquiryContact,
};
