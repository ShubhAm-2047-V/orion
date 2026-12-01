/**
 * ============================================================
 *  SHUBDEEP LABS / ORION OS — OWNER CALENDAR & SCHEDULE MANAGER
 *  Allows Shubham to create, edit, or update calendar events &
 *  busy slots directly via WhatsApp self-chat.
 *  e.g.:
 *  - "On 23 at buzy for a party so mark this"
 *  - "Edit this On 23 at 5 to 10 buzy for a party so mark this"
 *  - "Mark me busy on 23 from 5 to 10 for party"
 * ============================================================
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

// Dynamically resolve Orion project root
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
const OFFLINE_CALENDAR_FILE = path.join(DATA_DIR, "offline_calendar_events.json");

/**
 * 0. Detect if a command is to view / list all schedules or calendar events
 */
function isShowScheduleCommand(text) {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim().toLowerCase();
  return (
    /^(?:show|get|list|tell|view|display|what\s+is|what\s+are|check)\s+(?:me\s+)?(?:all\s+)?(?:my\s+)?(?:schedules?|calendar|events?|meetings?|busy\s+slots?)\b/i.test(clean) ||
    /^(?:all\s+my\s+schedules?|my\s+schedules?|all\s+schedules?|upcoming\s+schedules?|upcoming\s+events?|my\s+calendar)\b/i.test(clean) ||
    /\b(?:schedule|schedules|calendar)\s+(?:dakhav|kya\s+hai|kay\s+aahe|batao|sang|bata)\b/i.test(clean) ||
    /\b(?:mera|majha)\s+schedule\b/i.test(clean)
  );
}

/**
 * 1A. Detect if a command is to delete ALL schedules or calendar events
 */
function isDeleteAllSchedulesCommand(text) {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim().toLowerCase();

  // Guard against direct reply
  if (/^(?:reply|tell|text|send\s+reply)\b/i.test(clean)) return false;

  // "delete this all", "delete all", "delete all of this", "delete all of these", "remove this all", "clear all"
  if (/^(?:delete|remove|clear|cancel|wipe|empty)\s+(?:this\s+)?all(?:\s+(?:of\s+)?(?:this|these|them))?$/i.test(clean)) {
    return true;
  }

  // "delete this all my schedulea", "delete all schedules", "delete all my schedules", "clear all schedules", "delete this all schedule"
  if (/^(?:delete|remove|clear|cancel|wipe|empty)\s+(?:this\s+)?all\s+(?:my\s+)?(?:schedules?|schedulea?|scheds?|calendars?|events?|meetings?|busy\s+slots?|parties)?/i.test(clean)) {
    return true;
  }

  // "delete all schedules", "clear all schedules", "delete every schedule", "delete my schedules", "clear my schedules"
  if (/^(?:delete|remove|clear|cancel|wipe|empty)\s+(?:all\s+|every\s+|all\s+my\s+|my\s+)?(?:schedules?|schedulea?|scheds?|calendars?|events?|meetings?|busy\s+slots?)$/i.test(clean)) {
    if (!/\b(?:today|tomorrow|udya|kal|on\s+\d|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(clean)) {
      return true;
    }
  }

  // Hinglish / Marathi: "sab schedule delete kar", "sarva schedule kadh", "sagla delete kar"
  if (/\b(?:sab|sare|sarva|sagla|sagale)\s+(?:schedules?|events?)?\s*(?:delete|hatao|kadh|clear)\b/i.test(clean)) {
    return true;
  }

  return false;
}

/**
 * 1. Detect if a command is to delete or cancel a schedule/calendar event
 */
function isDeleteScheduleCommand(text) {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim().toLowerCase();

  // STRICT GUARD: Do not treat direct reply instructions as calendar commands
  if (/^(?:reply|tell|text|send\s+reply)\b/i.test(clean)) {
    return false;
  }

  if (isDeleteAllSchedulesCommand(text)) {
    return true;
  }

  return (
    /^(?:delete|remove|cancel|clear)\s+.*(?:schedules?|schedulea?|scheds?|calendars?|events?|meetings?|busy\s+slots?|party)\b/i.test(clean) ||
    /\b(?:schedules?|schedulea?|calendar|event)\s+(?:delete|remove|cancel|clear|hatao)\b/i.test(clean)
  );
}

/**
 * 2. Detect if an owner self-chat message is a calendar/schedule instruction
 */
function isOwnerScheduleCommand(text) {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim().toLowerCase();

  // STRICT GUARD: Do not treat direct reply instructions as calendar commands
  if (/^(?:reply|tell|text|send\s+reply)\b/i.test(clean)) {
    return false;
  }

  if (isExamOrEventQuery(text)) {
    return true;
  }

  if (isShowScheduleCommand(text)) {
    return true;
  }

  if (isDeleteScheduleCommand(text)) {
    return true;
  }

  const hasScheduleIntent =
    /\b(?:schedule|calendar|busy|buzy|event|party|meeting|reminder|appointment|exam|exams|test|tests|paper|quiz|viva|interview|presentation|submission|deadline)\b/i.test(clean) ||
    /\b(?:i\s+have|got)\s+(?:a|an)?\s*.+?\s*(?:on|at|tomorrow|today|kal|udya|\d{1,2})\b/i.test(clean) ||
    /\bmark\s+(?:this|me|it)\b/i.test(clean) ||
    /\badd\s+(?:event|meeting|schedule|party|exam|test)\b/i.test(clean) ||
    /^(?:edit|change|update)\s+.*(?:schedule|calendar|busy|buzy|party|meeting|event|exam|test|on\s+\d)/i.test(clean);

  const hasTimeOrDate =
    /\b(?:on\s+\d{1,2}|today|tomorrow|udya|kal|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(?:st|nd|rd|th)|at\s+\d|\d{1,2}\s*(?:to|-)\s*\d{1,2})\b/i.test(clean);

  return hasScheduleIntent && hasTimeOrDate;
}

/**
 * 1B. Detect if the user is asking when a specific exam or event is
 */
function isExamOrEventQuery(text) {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim().toLowerCase();

  // "when is my osy exam", "when are my exams", "when is osy exam", "when is my exam", "when is osy"
  if (/\bwhen\s+(?:is|are)\s+(?:the\s+|my\s+|all\s+)?(.+)/i.test(clean)) {
    return true;
  }
  // "what date is my exam", "what is the date of my osy exam", "tell me my exam date"
  if (/\b(?:what\s+is\s+the\s+date|what\s+date|tell\s+me\s+(?:the\s+)?date|check\s+(?:the\s+)?date)\s+(?:of\s+)?(?:my\s+)?(.+)/i.test(clean)) {
    return true;
  }
  // "what are my exams", "show my exams", "list my exams", "my exams"
  if (/\b(?:what\s+are|show|list|tell\s+me)\s+(?:all\s+)?(?:my\s+)?exams?\b/i.test(clean) || /^(?:all\s+)?(?:my\s+)?exams?$/i.test(clean)) {
    return true;
  }
  // "when do i have ... exam"
  if (/\bwhen\s+do\s+i\s+have\b/i.test(clean)) {
    return true;
  }
  // "what time is my ... exam"
  if (/\bwhat\s+time\s+is\s+(?:the\s+|my\s+)?(.+)/i.test(clean)) {
    return true;
  }
  // "osy exam kab hai", "exam kab hai"
  if (/\b(?:kab\s+hai|kadhi\s+aahe)\b/i.test(clean)) {
    return true;
  }
  return false;
}

/**
 * Formats custom extracted title into clean title case / acronyms
 */
function formatCustomTitle(title) {
  if (!title) return "Scheduled Event";
  let t = title.replace(/^(?:a|an|my|the)\s+/i, "").trim();
  return t.split(/\s+/).map(w => {
    if (w.length <= 4 && !/^(on|at|for|to|with|and|the|in|my|of)$/i.test(w)) {
      return w.toUpperCase();
    }
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }).join(" ");
}

/**
 * Extracts custom title from natural language statements like "i have osy exam on 17"
 */
function extractCustomTitle(clean) {
  // Pattern 1: "i have osy exam on 17", "remember that i have osy exam on 17"
  const m1 = clean.match(/(?:i\s+have\s+(?:a|an)?\s*|remember\s+(?:that\s+)?(?:i\s+have\s+)?)(.+?)(?:\s+on\b|\s+at\b|\s+from\b|\s+tomorrow|\s+today|\s+kal|\s+udya|$)/i);
  if (m1 && m1[1] && m1[1].trim().length > 1) {
    return formatCustomTitle(m1[1].trim());
  }

  // Pattern 2: "osy exam on 17", "operating systems exam on 17"
  const m2 = clean.match(/^(.+?)\s+(?:exam|test|paper|quiz|viva|presentation|interview|meeting)\s+on\b/i);
  if (m2 && m2[1] && m2[1].trim().length > 1) {
    const word = clean.match(/\b(exam|test|paper|quiz|viva|presentation|interview|meeting)\b/i)[0];
    return formatCustomTitle(m2[1].trim() + " " + word);
  }

  // Pattern 3: general word before exam/test: e.g. "osy exam"
  const m3 = clean.match(/\b([a-zA-Z0-9_-]+)\s+(?:exam|test|paper|quiz|viva|presentation|interview)\b/i);
  if (m3) {
    return formatCustomTitle(m3[0].trim());
  }

  return null;
}

/**
 * 2. Parse date, time range, and event name from owner instruction
 */
function parseScheduleDetails(text, referenceDate = new Date()) {
  const clean = text.trim().toLowerCase();
  const now = new Date(referenceDate);

  let targetDate = new Date(now);
  let dateSpecified = "today";

  // Check specific day of month (e.g. "on 23", "on the 23rd", "23rd")
  const dayOfMonthMatch = clean.match(/\bon\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b/i) || clean.match(/\b(\d{1,2})(?:st|nd|rd|th)\b/i);
  if (dayOfMonthMatch) {
    const dayNum = parseInt(dayOfMonthMatch[1], 10);
    if (dayNum >= 1 && dayNum <= 31) {
      targetDate.setDate(dayNum);
      // If date already passed in current month, advance to next month
      if (targetDate.getTime() < now.getTime() - 86400000 && targetDate.getDate() !== now.getDate()) {
        targetDate.setMonth(targetDate.getMonth() + 1);
      }
      dateSpecified = `on the ${dayNum}`;
    }
  } else if (/\b(?:day\s+after\s+tomorrow|parso)\b/i.test(clean)) {
    targetDate.setDate(targetDate.getDate() + 2);
    dateSpecified = "day after tomorrow";
  } else if (/\b(?:tomorrow|udya|kal)\b/i.test(clean)) {
    targetDate.setDate(targetDate.getDate() + 1);
    dateSpecified = "tomorrow";
  } else {
    // Check weekday names
    const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    for (let i = 0; i < weekdays.length; i++) {
      if (new RegExp(`\\b${weekdays[i]}\\b`, "i").test(clean)) {
        const curDay = now.getDay();
        let diff = (i - curDay + 7) % 7;
        if (diff === 0) diff = 7;
        targetDate.setDate(targetDate.getDate() + diff);
        dateSpecified = weekdays[i];
        break;
      }
    }
  }

  // Parse Time Range: e.g. "5 to 10", "5pm to 10pm", "from 5 to 10", "at 4", "5-10"
  let startHour = 18; // default evening
  let startMin = 0;
  let endHour = 22;
  let endMin = 0;
  let hasSpecificTime = false;

  const rangeMatch = clean.match(/(?:at\s+|from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:to|-)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (rangeMatch) {
    hasSpecificTime = true;
    let rawStart = parseInt(rangeMatch[1], 10);
    startMin = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : 0;
    const startM = rangeMatch[3] ? rangeMatch[3].toLowerCase() : null;

    let rawEnd = parseInt(rangeMatch[4], 10);
    endMin = rangeMatch[5] ? parseInt(rangeMatch[5], 10) : 0;
    const endM = rangeMatch[6] ? rangeMatch[6].toLowerCase() : null;

    // Normalization to 24h: in meeting/party contexts (1 to 7 are PM)
    if (startM === "pm" || (!startM && rawStart >= 1 && rawStart <= 7)) {
      startHour = rawStart < 12 ? rawStart + 12 : rawStart;
    } else {
      startHour = rawStart;
    }

    if (endM === "pm" || (!endM && rawEnd >= 1 && rawEnd <= 11 && rawEnd < startHour)) {
      endHour = rawEnd < 12 ? rawEnd + 12 : rawEnd;
    } else if (endM === "pm" || (!endM && rawEnd >= 1 && rawEnd <= 7)) {
      endHour = rawEnd < 12 ? rawEnd + 12 : rawEnd;
    } else {
      endHour = rawEnd;
    }
  } else {
    // Single time: e.g. "at 4", "at 5pm"
    const singleMatch = clean.match(/(?:at\s+|around\s+)(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
    if (singleMatch) {
      hasSpecificTime = true;
      let rawH = parseInt(singleMatch[1], 10);
      startMin = singleMatch[2] ? parseInt(singleMatch[2], 10) : 0;
      const m = singleMatch[3] ? singleMatch[3].toLowerCase() : null;
      if (m === "pm" || (!m && rawH >= 1 && rawH <= 7)) {
        startHour = rawH < 12 ? rawH + 12 : rawH;
      } else {
        startHour = rawH;
      }
      endHour = startHour + 2; // Default 2 hours duration
    }
  }

  // Parse event title / keyword (exam, test, party, meeting, dinner, wedding, etc.)
  let summary = extractCustomTitle(clean);
  if (!summary) {
    summary = "Busy";
    if (/\bparty\b/i.test(clean)) {
      summary = "Party (Busy)";
    } else if (/\bmeeting\b/i.test(clean)) {
      summary = "Meeting (Busy)";
    } else if (/\bdinner\b/i.test(clean)) {
      summary = "Dinner (Busy)";
    } else if (/\bwedding\b/i.test(clean)) {
      summary = "Wedding Function";
    } else if (/\bgym\b/i.test(clean)) {
      summary = "Gym Workout";
    } else if (/\btrip|travel|journey\b/i.test(clean)) {
      summary = "Travel / Trip";
    }
  }

  // Construct start and end dates in local time
  const startDate = new Date(targetDate);
  startDate.setHours(startHour, startMin, 0, 0);

  const endDate = new Date(targetDate);
  endDate.setHours(endHour, endMin, 0, 0);

  const pad = (n) => n.toString().padStart(2, "0");
  const toLocalIso = (d) => {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  // Formatted labels
  const dateFormatted = targetDate.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  
  const formatHourMin = (h, m) => {
    const dispH = h % 12 || 12;
    const dispM = m > 0 ? `:${m.toString().padStart(2, "0")}` : ":00";
    const merid = h >= 12 ? "PM" : "AM";
    return `${dispH}${dispM} ${merid}`;
  };

  const timeFormatted = hasSpecificTime
    ? `${formatHourMin(startHour, startMin)} – ${formatHourMin(endHour, endMin)}`
    : "All Day / Time not specified";

  return {
    summary,
    startDate,
    endDate,
    dateFormatted,
    timeFormatted,
    hasSpecificTime,
    startIso: toLocalIso(startDate),
    endIso: toLocalIso(endDate),
  };
}

/**
 * 3. Save or update event in offline calendar & Google Calendar
 */
function saveOrUpdateCalendarEvent(details) {
  let events = [];
  try {
    if (fs.existsSync(OFFLINE_CALENDAR_FILE)) {
      events = JSON.parse(fs.readFileSync(OFFLINE_CALENDAR_FILE, "utf-8") || "[]");
    }
  } catch (e) {
    events = [];
  }

  // Check if an existing event matches same date and summary
  let updatedExisting = false;
  const targetDay = details.startDate.getDate();
  const targetMonth = details.startDate.getMonth();
  const targetYear = details.startDate.getFullYear();

  for (let i = 0; i < events.length; i++) {
    const evt = events[i];
    const rawStart = evt.start?.dateTime || evt.start?.date;
    if (!rawStart) continue;

    const d = new Date(rawStart);
    const sum = (evt.summary || "").toLowerCase();
    const detSum = details.summary.toLowerCase();

    // Check if same summary or same date busy slot
    if (sum.includes(detSum) || detSum.includes(sum) || 
       (d.getDate() === targetDay && d.getMonth() === targetMonth && d.getFullYear() === targetYear && (sum.includes("party") || sum.includes("busy")))) {
      evt.summary = details.summary;
      evt.start = { dateTime: details.startIso, date: details.startIso.slice(0, 10) };
      evt.end = { dateTime: details.endIso, date: details.endIso.slice(0, 10) };
      evt.hasSpecificTime = details.hasSpecificTime;
      evt.description = "Updated via WhatsApp self-chat";
      updatedExisting = true;
      break;
    }
  }

  if (!updatedExisting) {
    events.push({
      id: `evt_${Date.now()}`,
      summary: details.summary,
      start: { dateTime: details.startIso, date: details.startIso.slice(0, 10) },
      end: { dateTime: details.endIso, date: details.endIso.slice(0, 10) },
      description: `Added via WhatsApp self-chat (${details.hasSpecificTime ? "Time: " + details.timeFormatted : "All Day / Time not set"})`,
      hasSpecificTime: details.hasSpecificTime,
    });
  }

  // Save to file
  fs.writeFileSync(OFFLINE_CALENDAR_FILE, JSON.stringify(events, null, 2), "utf-8");

  // Sync with Python GoogleCalendarService in background
  try {
    const escapedRoot = ORION_ROOT.replace(/\\/g, "\\\\");
    const pyCmd = `python -c "import sys; sys.path.insert(0, r'${escapedRoot}'); from engines.calendar.google_calendar import GoogleCalendarService; s = GoogleCalendarService(); s.create_event('${details.summary}', '${details.startIso}', '${details.endIso}', 'Added via WhatsApp', 'Personal');"`;
    execSync(pyCmd, { cwd: ORION_ROOT, timeout: 3500, stdio: "ignore", windowsHide: true });
  } catch (err) {}

  return { success: true, updatedExisting };
}

/**
 * Handles answering queries about when an exam or event is scheduled
 */
function handleExamOrEventQuery(userMessage) {
  const clean = userMessage.trim().toLowerCase().replace(/[?.,!]/g, "");
  let target = clean
    .replace(/^(?:when\s+(?:is|are)\s+(?:the\s+|my\s+|all\s+)?|what\s+is\s+the\s+date\s+of\s+(?:the\s+|my\s+)?|what\s+date\s+is\s+(?:the\s+|my\s+)?|what\s+are\s+(?:all\s+)?(?:my\s+)?|tell\s+me\s+(?:the\s+date\s+of\s+)?(?:my\s+)?|check\s+(?:my\s+)?|what\s+time\s+is\s+(?:the\s+|my\s+)?|show\s+(?:all\s+)?(?:my\s+)?|list\s+(?:all\s+)?(?:my\s+)?)/i, "")
    .replace(/\s*(?:kab\s+hai|kadhi\s+aahe)$/i, "")
    .trim();

  let events = [];
  try {
    if (fs.existsSync(OFFLINE_CALENDAR_FILE)) {
      events = JSON.parse(fs.readFileSync(OFFLINE_CALENDAR_FILE, "utf-8") || "[]");
    }
  } catch (e) {}

  // Check if query is asking for ALL exams (e.g. "when are my exams", "my exams", "all exams")
  const isAllExamsQuery = /^(?:all\s+)?(?:my\s+)?exams?$/i.test(target);
  if (isAllExamsQuery) {
    const examEvents = events.filter(e => {
      const s = (e.summary || "").toLowerCase();
      return s.includes("exam") || s.includes("test") || s.includes("paper");
    });

    if (examEvents.length > 0) {
      // Deduplicate by summary (case-insensitive)
      const uniqueExams = [];
      const seenSummaries = new Set();
      for (const evt of examEvents) {
        const sKey = (evt.summary || "").trim().toLowerCase();
        if (seenSummaries.has(sKey)) continue;
        seenSummaries.add(sKey);
        uniqueExams.push(evt);
      }

      uniqueExams.sort((a, b) => {
        const da = new Date(a.start?.dateTime || a.start?.date || 0);
        const db = new Date(b.start?.dateTime || b.start?.date || 0);
        return da.getTime() - db.getTime();
      });

      const now = new Date();
      const examCards = uniqueExams.map(evt => {
        const rStart = evt.start?.dateTime || evt.start?.date;
        const rEnd = evt.end?.dateTime || evt.end?.date;
        const sDate = rStart ? new Date(rStart) : new Date();
        const eDate = rEnd ? new Date(rEnd) : new Date(sDate.getTime() + 7200000);
        const dFmt = sDate.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
        const diffD = Math.ceil((sDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        const cStr = diffD === 0 ? "Today!" : diffD === 1 ? "Tomorrow!" : diffD > 1 ? `${diffD} days remaining` : `${Math.abs(diffD)} days ago`;

        let tStr = "_All Day (Time not specified)_";
        if (evt.hasSpecificTime !== false && rStart && rStart.includes("T")) {
          const formatH = (d) => {
            let h = d.getHours();
            let m = d.getMinutes();
            const merid = h >= 12 ? "PM" : "AM";
            const dispH = h % 12 || 12;
            const dispM = m > 0 ? `:${m.toString().padStart(2, "0")}` : ":00";
            return `${dispH}${dispM} ${merid}`;
          };
          tStr = `*${formatH(sDate)} – ${formatH(eDate)}*`;
        }

        return `• 📝 *${evt.summary}*\n  🗓️ *Date:* *${dFmt}*\n  ⏰ *Time:* ${tStr}\n  ⏳ *Countdown:* *${cStr}*`;
      }).join("\n\n");

      const allExamPhrases = [
        "Have you done your preparation for all these papers? Let me know which subject you want to tackle first!",
        "How is your preparation going, Shubham? Should I help you plan a quick revision timetable?",
        "Keep your revision consistent! Should I help you with notes, formulas, or practice questions for any of these?",
        "Are you ready for these exams? Let me know if you need any study material or quick summary!"
      ];
      const allPhrase = allExamPhrases[Math.floor(Math.random() * allExamPhrases.length)];

      return (
`━━━━━━━━━━━━━━━━━━━━━━━━━━
🎓 *[UPCOMING EXAMS SCHEDULE]* 📅✨
━━━━━━━━━━━━━━━━━━━━━━━━━━

${examCards}

──────────────────────────
💬 *Study Co-Pilot:* _${allPhrase}_
⚡ _Good luck with all your exams, Shubham!_`
      );
    }
  }

  // Words to match against event summaries
  const words = target.split(/\s+/).filter(w => w.length > 1 && !/^(my|the|is|on|at|of|when|what|a|an)$/i.test(w));

  // Score matches
  let bestMatch = null;
  let bestScore = 0;

  for (const evt of events) {
    const summary = (evt.summary || "").toLowerCase();
    let score = 0;
    if (target && summary.includes(target)) {
      score += 100;
    }
    for (const w of words) {
      if (summary.includes(w)) {
        score += 40;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = evt;
    }
  }

  if (!bestMatch || bestScore === 0) {
    const displayTarget = target ? target.toUpperCase() : "that event";
    return (
`🔍 *[NO SCHEDULE FOUND]*

I could not find any exam or schedule matching "*${displayTarget}*".
💡 _You can ask me to store it anytime: "I have ${displayTarget} on 17 at 10 am"_`
    );
  }

  // Found matching event
  const rawStart = bestMatch.start?.dateTime || bestMatch.start?.date;
  const rawEnd = bestMatch.end?.dateTime || bestMatch.end?.date;
  const startDate = rawStart ? new Date(rawStart) : new Date();
  const endDate = rawEnd ? new Date(rawEnd) : new Date(startDate.getTime() + 7200000);

  const dateFormatted = startDate.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  
  const now = new Date();
  const diffDays = Math.ceil((startDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  let countdownStr = "";
  if (diffDays === 0) countdownStr = "Today!";
  else if (diffDays === 1) countdownStr = "Tomorrow!";
  else if (diffDays > 1) countdownStr = `${diffDays} days remaining`;
  else countdownStr = `${Math.abs(diffDays)} days ago`;

  const hasSpecificTime = bestMatch.hasSpecificTime !== false && rawStart && rawStart.includes("T");
  let timeStr = "";
  if (hasSpecificTime) {
    const formatH = (d) => {
      let h = d.getHours();
      let m = d.getMinutes();
      const merid = h >= 12 ? "PM" : "AM";
      const dispH = h % 12 || 12;
      const dispM = m > 0 ? `:${m.toString().padStart(2, "0")}` : ":00";
      return `${dispH}${dispM} ${merid}`;
    };
    timeStr = `${formatH(startDate)} – ${formatH(endDate)}`;
  }

  const isExam = /\b(?:exam|test|paper|quiz|viva)\b/i.test(bestMatch.summary);
  const icon = isExam ? "🎓" : "📅";

  const studyPhrases = [
    "Have you done your preparation? Should I help you with any topic or notes?",
    "How is your preparation going, Shubham? Let me know if you need any study material or quick review!",
    "Are you done with your revision? Should I help you summarize any chapter or test you with questions?",
    "Need any assistance with preparation, formulas, or key concepts? Just ask me!"
  ];
  const phrase = isExam ? studyPhrases[Math.floor(Math.random() * studyPhrases.length)] : null;

  return (
`━━━━━━━━━━━━━━━━━━━━━━━━━━
${icon} *[${isExam ? "EXAM SCHEDULE DETAILS" : "EVENT SCHEDULE DETAILS"}]* 📅✨
━━━━━━━━━━━━━━━━━━━━━━━━━━

📝 *Event:* *${bestMatch.summary}*
🗓️ *Date:* *${dateFormatted}*
${hasSpecificTime ? `⏰ *Time:* *${timeStr}*` : `⏰ *Time:* _All Day (Time not specified)_`}
⏳ *Countdown:* *${countdownStr}*
──────────────────────────
${phrase ? `💬 *Study Co-Pilot:* _${phrase}_\n` : ""}⚡ _Good luck with your preparation, Shubham!_`
  );
}

/**
 * 4. Delete calendar event from offline calendar & Google Calendar
 */
function deleteCalendarEvent(userMessage) {
  const clean = userMessage.trim().toLowerCase();
  let events = [];
  try {
    if (fs.existsSync(OFFLINE_CALENDAR_FILE)) {
      events = JSON.parse(fs.readFileSync(OFFLINE_CALENDAR_FILE, "utf-8") || "[]");
    }
  } catch (e) {
    events = [];
  }

  if (events.length === 0) {
    return { success: false, message: "No calendar events found to delete." };
  }

  const now = new Date();
  let targetDate = null;

  if (/\b(?:tomorrow|udya|kal)\b/i.test(clean)) {
    targetDate = new Date(now);
    targetDate.setDate(targetDate.getDate() + 1);
  } else if (/\b(?:today|aaj)\b/i.test(clean)) {
    targetDate = new Date(now);
  } else {
    const dayMatch = clean.match(/\bon\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b/i) || clean.match(/\b(\d{1,2})(?:st|nd|rd|th)\b/i);
    if (dayMatch) {
      const dNum = parseInt(dayMatch[1], 10);
      targetDate = new Date(now);
      targetDate.setDate(dNum);
    }
  }

  let deletedEvent = null;

  if (targetDate) {
    const tDay = targetDate.getDate();
    const tMonth = targetDate.getMonth();
    const tYear = targetDate.getFullYear();

    for (let i = events.length - 1; i >= 0; i--) {
      const evt = events[i];
      const rawStart = evt.start?.dateTime || evt.start?.date;
      if (!rawStart) continue;
      const d = new Date(rawStart);
      if (d.getDate() === tDay && d.getMonth() === tMonth && d.getFullYear() === tYear) {
        deletedEvent = events.splice(i, 1)[0];
        break;
      }
    }
  } else {
    // "Delete that schedule" or "Delete this schedule" -> delete the most recently added event
    for (let i = events.length - 1; i >= 0; i--) {
      const evt = events[i];
      if (evt.id && (evt.id.startsWith("evt_") || evt.description?.includes("WhatsApp"))) {
        deletedEvent = events.splice(i, 1)[0];
        break;
      }
    }
    if (!deletedEvent && events.length > 0) {
      deletedEvent = events.pop();
    }
  }

  if (deletedEvent) {
    fs.writeFileSync(OFFLINE_CALENDAR_FILE, JSON.stringify(events, null, 2), "utf-8");

    try {
      const escapedRoot = ORION_ROOT.replace(/\\/g, "\\\\");
      const pyCmd = `python -c "import sys; sys.path.insert(0, r'${escapedRoot}'); from engines.calendar.google_calendar import GoogleCalendarService; s = GoogleCalendarService(); s.delete_event('${deletedEvent.id}');"`;
      execSync(pyCmd, { cwd: ORION_ROOT, timeout: 3500, stdio: "ignore", windowsHide: true });
    } catch (e) {}

    const rawStart = deletedEvent.start?.dateTime || deletedEvent.start?.date;
    const rawEnd = deletedEvent.end?.dateTime || deletedEvent.end?.date;
    const dStart = rawStart ? new Date(rawStart) : new Date();
    const dEnd = rawEnd ? new Date(rawEnd) : null;
    const dateFormatted = dStart.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    const timeFormatted = dEnd
      ? `${dStart.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })} – ${dEnd.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`
      : dStart.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });

    return {
      success: true,
      deletedEvent,
      dateFormatted,
      timeFormatted,
    };
  }

  return { success: false, message: "Could not find a matching schedule to delete." };
}

/**
 * 4B. Format and list all upcoming schedules and calendar events
 */
function formatAllSchedules() {
  let events = [];
  try {
    if (fs.existsSync(OFFLINE_CALENDAR_FILE)) {
      events = JSON.parse(fs.readFileSync(OFFLINE_CALENDAR_FILE, "utf-8") || "[]");
    }
  } catch (e) {
    events = [];
  }

  // Try querying Google Calendar live if available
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
    const liveEvents = JSON.parse(stdout.trim());
    if (Array.isArray(liveEvents) && liveEvents.length > 0) {
      for (const le of liveEvents) {
        if (!events.some(e => e.id === le.id)) {
          events.push(le);
        }
      }
    }
  } catch (_) {}

  // Deduplicate and filter upcoming / active events
  const now = new Date();
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);

  const validEvents = [];
  const seenKeys = new Set();

  for (const evt of events) {
    const rawStart = evt.start?.dateTime || evt.start?.date;
    const rawEnd = evt.end?.dateTime || evt.end?.date;
    if (!rawStart) continue;

    const startDate = new Date(rawStart);
    const endDate = rawEnd ? new Date(rawEnd) : new Date(startDate.getTime() + 3600000);

    // Keep events from today onwards
    if (endDate.getTime() < startOfDay.getTime()) {
      continue;
    }

    const key = `${startDate.toISOString().slice(0, 10)}_${(evt.summary || "").toLowerCase()}_${startDate.getHours()}:${startDate.getMinutes()}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    validEvents.push({
      id: evt.id,
      summary: evt.summary || "Scheduled Event",
      location: evt.location || "Personal Schedule",
      startDate,
      endDate,
    });
  }

  // Sort chronologically
  validEvents.sort((a, b) => a.startDate.getTime() - b.startDate.getTime());

  if (validEvents.length === 0) {
    return (
`📅 *[YOUR SCHEDULES & CALENDAR]* 📋

🟢 *You have no upcoming scheduled events or busy slots!*
✨ _You are currently marked as FREE for any meeting or inquiry._`
    );
  }

  let reply = `📅 *[YOUR UPCOMING SCHEDULES & CALENDAR]* 📋✨\n\n`;

  // Group by date
  const groups = new Map();
  for (const evt of validEvents) {
    const dateKey = evt.startDate.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
    if (!groups.has(dateKey)) {
      groups.set(dateKey, []);
    }
    groups.get(dateKey).push(evt);
  }

  for (const [dateStr, evts] of groups.entries()) {
    reply += `🗓️ *${dateStr}*\n`;
    for (const evt of evts) {
      const timeStr = `${evt.startDate.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })} – ${evt.endDate.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;
      reply += `  • ⏰ *${timeStr}* — *${evt.summary}*\n`;
    }
    reply += `\n`;
  }

  reply += `✨ _Outside these scheduled hours, you are marked as FREE. Whenever anyone asks if you're free, I will intelligently check these slots!_ 🤝`;
  return reply.trim();
}

/**
 * 4C. Delete ALL calendar events / schedules
 */
function deleteAllSchedules() {
  let events = [];
  try {
    if (fs.existsSync(OFFLINE_CALENDAR_FILE)) {
      events = JSON.parse(fs.readFileSync(OFFLINE_CALENDAR_FILE, "utf-8") || "[]");
    }
  } catch (e) {
    events = [];
  }

  const count = events.length;
  const eventDetails = events.map(e => {
    const rawStart = e.start?.dateTime || e.start?.date;
    const d = rawStart ? new Date(rawStart) : null;
    const dateStr = d ? d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "";
    return `  • *${e.summary || "Scheduled Event"}* ${dateStr ? `(${dateStr})` : ""}`;
  });

  const eventIds = events.map(e => e.id).filter(Boolean);

  // Clear offline calendar events file completely
  fs.writeFileSync(OFFLINE_CALENDAR_FILE, JSON.stringify([], null, 2), "utf-8");

  // Call Google Calendar to delete all events if connected
  try {
    if (eventIds.length > 0) {
      const escapedRoot = ORION_ROOT.replace(/\\/g, "\\\\");
      const idsJson = JSON.stringify(eventIds).replace(/"/g, '\\"');
      const pyCmd = `python -c "import sys, json; sys.path.insert(0, r'${escapedRoot}'); from engines.calendar.google_calendar import GoogleCalendarService; s = GoogleCalendarService(); [s.delete_event(eid) for eid in json.loads('${idsJson}')]"`;
      execSync(pyCmd, { cwd: ORION_ROOT, timeout: 5000, stdio: "ignore", windowsHide: true });
    }
  } catch (err) {}

  if (count === 0) {
    return {
      success: true,
      count: 0,
      message: (
`📅 *[SCHEDULES ALREADY EMPTY]* 🟢

You have no active calendar schedules or busy slots. You are currently 100% FREE! ✨`
      ),
    };
  }

  const eventsListStr = eventDetails.join("\n");

  return {
    success: true,
    count,
    message: (
`🗑️ *[ALL SCHEDULES & EVENTS DELETED]* ✅

• *Total Schedules Removed:* *${count}*
• *Cleared Events:*
${eventsListStr}

✨ _All schedules have been completely cleared from Google Calendar & Orion Schedule! You are now marked as 100% FREE._ 🟢`
    ),
  };
}

/**
 * 5. Main execution entry point for WhatsApp self-chat
 */
/**
 * Splits compound sentences describing multiple events/exams into individual clauses
 * e.g. "See i have osy exam on 17 and a ste exam on 20 and dan exam on 25"
 */
function splitMultipleEvents(text) {
  let clean = text.trim();
  clean = clean.replace(/^(?:see\s+|hey\s+|orion\s+|jarvis\s+|please\s+)+/i, "");

  // Split on delimiters: ' and a ', ' and an ', ' and ', ' , and ', ' , ', ' ; ', ' \n ', ' also '
  const rawChunks = clean.split(/\s*(?:,\s*and\s+|\s+and\s+(?:also\s+)?(?:a|an)?\s*|\s*;\s*|\s*,\s*|\n+|\s+also\s+)\s*/i);

  const validChunks = rawChunks.filter(c => /\bon\s+\d{1,2}|today|tomorrow|\d{1,2}(?:st|nd|rd|th)|monday|tuesday|wednesday|thursday|friday|saturday|sunday/i.test(c));
  return validChunks.length > 1 ? validChunks : [clean];
}

async function handleOwnerScheduleCommand(userMessage) {
  if (!isOwnerScheduleCommand(userMessage)) {
    return null;
  }

  // Handle query asking when an exam or event is (e.g. "when is my osy exam", "what date is my exam", "when are my exams")
  if (isExamOrEventQuery(userMessage)) {
    return handleExamOrEventQuery(userMessage);
  }

  // Handle listing all schedules (e.g. "Show me all my schedules")
  if (isShowScheduleCommand(userMessage)) {
    return formatAllSchedules();
  }

  // Handle deleting ALL schedules (e.g. "Delete this all", "Delete this all my schedulea", "Delete all schedules")
  if (isDeleteAllSchedulesCommand(userMessage)) {
    const delAllRes = deleteAllSchedules();
    return delAllRes.message;
  }

  // Handle single schedule deletion
  if (isDeleteScheduleCommand(userMessage)) {
    const delRes = deleteCalendarEvent(userMessage);
    if (delRes.success) {
      return (
`🗑️ *[SCHEDULE DELETED]* ✅

• *Removed Event:* *${delRes.deletedEvent.summary || "Scheduled Event"}*
• *Date:* ${delRes.dateFormatted}
• *Time:* ${delRes.timeFormatted}

✨ _Removed from Google Calendar & Orion Schedule! You are now marked as FREE._`
      );
    } else {
      return `⚠️ ${delRes.message}`;
    }
  }

  try {
    const chunks = splitMultipleEvents(userMessage);
    if (chunks.length > 1) {
      const detailsList = [];
      for (const chunk of chunks) {
        try {
          const det = parseScheduleDetails(chunk);
          saveOrUpdateCalendarEvent(det);
          detailsList.push(det);
        } catch (e) {}
      }

      if (detailsList.length > 0) {
        const count = detailsList.length;
        const allExams = detailsList.every(d => /\b(?:exam|test|paper|quiz|viva)\b/i.test(d.summary));
        const headerTitle = allExams ? `${count} EXAMS SCHEDULED & REMEMBERED` : `${count} SCHEDULES RECORDED`;
        const icon = allExams ? "🎓" : "📅";

        const lines = detailsList.map(d => {
          const timeLine = d.hasSpecificTime 
            ? `⏰ *Time:* *${d.timeFormatted}*`
            : `⏰ *Time:* _All Day (Time not specified)_`;
          return `• 📝 *${d.summary}*\n  🗓️ *Date:* *${d.dateFormatted}*\n  ${timeLine}`;
        }).join("\n\n");

        return (
`━━━━━━━━━━━━━━━━━━━━━━━━━━
${icon} *[${headerTitle}]* ✨
━━━━━━━━━━━━━━━━━━━━━━━━━━

${lines}

──────────────────────────
💡 _All ${count} events saved to Orion Schedule & Calendar! Ask me anytime: "When is my ${detailsList[0].summary}?" or "When are my exams?"_`
        );
      }
    }

    // Single event
    const details = parseScheduleDetails(userMessage);
    const saveResult = saveOrUpdateCalendarEvent(details);

    const isExam = /\b(?:exam|test|paper|quiz|viva|presentation|interview)\b/i.test(details.summary);
    const headerTitle = isExam ? "EXAM SCHEDULED & REMEMBERED" : (saveResult.updatedExisting ? "SCHEDULE UPDATED" : "SCHEDULE RECORDED");
    const icon = isExam ? "🎓" : "📅";

    return (
`━━━━━━━━━━━━━━━━━━━━━━━━━━
${icon} *[${headerTitle}]* ✨
━━━━━━━━━━━━━━━━━━━━━━━━━━

📝 *Event:* *${details.summary}*
🗓️ *Date:* *${details.dateFormatted}*
${details.hasSpecificTime ? `⏰ *Time:* *${details.timeFormatted}*` : `⏰ *Time:* _All Day (Time not specified)_`}

💡 _Saved to Orion Schedule & Calendar! Ask me anytime: "When is my ${details.summary}?"_`
    );
  } catch (err) {
    console.error("Error in handleOwnerScheduleCommand:", err);
    return `⚠️ Could not update schedule: ${err.message}`;
  }
}

module.exports = {
  isOwnerScheduleCommand,
  isShowScheduleCommand,
  isDeleteScheduleCommand,
  isDeleteAllSchedulesCommand,
  isExamOrEventQuery,
  handleExamOrEventQuery,
  parseScheduleDetails,
  saveOrUpdateCalendarEvent,
  deleteCalendarEvent,
  deleteAllSchedules,
  formatAllSchedules,
  splitMultipleEvents,
  handleOwnerScheduleCommand,
};

