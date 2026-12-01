/**
 * Test Suite for Availability & Calendar Sentinel
 */

const assert = require("assert");
const {
  detectAvailabilityInquiry,
  parseInquiryDateTime,
  fetchCalendarEvents,
  fetchSchedules,
  checkScheduleAvailability,
  getContactContext,
  formatAvailabilityAlert,
  handleAvailabilityInquiryIfApplicable,
} = require("../utils/availabilitySentinel");

console.log("=================================================");
console.log("  AVAILABILITY & CALENDAR SENTINEL TEST SUITE");
console.log("=================================================\n");

let passedTests = 0;
let totalTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`✅ [PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`❌ [FAIL] ${name}:`, err.message);
  }
}

async function runAsyncTest(name, fn) {
  totalTests++;
  try {
    await fn();
    console.log(`✅ [PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`❌ [FAIL] ${name}:`, err.message);
  }
}

(async () => {
  // Test 1: Intent detection
  runTest("Detect user incoming message: 'Heyy shubham are you free tomorrow at 4 ?'", () => {
    const text = "Heyy shubham are you free tomorrow at 4 ?";
    assert.strictEqual(detectAvailabilityInquiry(text), true);
  });

  runTest("Detect variants: 'can we meet tomorrow at 4', 'free today at 6', 'available on Friday'", () => {
    assert.strictEqual(detectAvailabilityInquiry("Can we meet tomorrow at 4?"), true);
    assert.strictEqual(detectAvailabilityInquiry("are you free today at 6 pm"), true);
    assert.strictEqual(detectAvailabilityInquiry("are you available on Friday at 3"), true);
    assert.strictEqual(detectAvailabilityInquiry("bhetu ka udya 4 vajta"), true);
    assert.strictEqual(detectAvailabilityInquiry("free ahes ka udya"), true);
  });

  runTest("Ignore non-availability messages", () => {
    assert.strictEqual(detectAvailabilityInquiry("Good morning beta"), false);
    assert.strictEqual(detectAvailabilityInquiry("What are you eating?"), false);
    assert.strictEqual(detectAvailabilityInquiry("I am sending photos"), false);
  });

  // Test 2: Date & time extraction
  runTest("Parse 'tomorrow at 4'", () => {
    const slot = parseInquiryDateTime("Heyy shubham are you free tomorrow at 4 ?");
    assert.strictEqual(slot.hasSpecificDate, true);
    assert.strictEqual(slot.hasSpecificTime, true);
    assert.strictEqual(slot.dateSpecified, "tomorrow");
    assert.strictEqual(slot.timeLabel, "4:00 PM");
    assert.ok(slot.displaySlot.includes("Tomorrow"));
    assert.ok(slot.displaySlot.includes("4:00 PM"));
  });

  runTest("Parse range and duration: 'Heyy are you free on 24 for 2 hrs from 4 to 6?'", () => {
    const slot = parseInquiryDateTime("Heyy are you free on 24 for 2 hrs from 4 to 6?");
    assert.strictEqual(slot.hasSpecificDate, true);
    assert.strictEqual(slot.hasSpecificTime, true);
    assert.strictEqual(slot.targetDate.getDate(), 24);
    assert.strictEqual(slot.timeLabel, "4:00 PM – 6:00 PM");
    assert.strictEqual(slot.windowStart.getHours(), 16);
    assert.strictEqual(slot.windowEnd.getHours(), 18);

    const mockEvents = [
      {
        id: "mock_party_24",
        summary: "Party (Busy)",
        start: { dateTime: "2026-10-24T17:00:00" },
        end: { dateTime: "2026-10-24T22:00:00" },
        location: "Personal Schedule",
      },
    ];
    const avail = checkScheduleAvailability(slot, mockEvents);
    assert.strictEqual(avail.isFree, false);
    assert.strictEqual(avail.isPartiallyFree, true);
    assert.strictEqual(avail.freeSlots.length, 1);
    assert.strictEqual(avail.freeSlots[0].durationStr, "1 hr");
    assert.strictEqual(avail.freeSlots[0].slotStr, "04:00 PM to 05:00 PM");

    const alert = formatAvailabilityAlert("Deepa Dinesh Vernekar😊", "112666236477622@lid", "Heyy are you free on 24 for 2 hrs from 4 to 6?", slot, avail);
    assert.ok(alert.includes("PARTIALLY FREE"));
    assert.ok(alert.includes("Free for 1 hr:"));
    assert.ok(alert.includes("04:00 PM to 05:00 PM"));
  });

  // Test 3: Calendar & Schedules fetch
  runTest("Query Google Calendar & Orion Schedules without crash", () => {
    const events = fetchCalendarEvents();
    assert.ok(Array.isArray(events));
    const schedules = fetchSchedules();
    assert.ok(Array.isArray(schedules));
  });

  // Test 4: Contact & Memory resolution
  runTest("Resolve Mummy / Deepa Dinesh Vernekar relationship & memory context", () => {
    const ctx = getContactContext("112666236477622@lid", "Deepa Dinesh Vernekar😊");
    assert.ok(ctx.relationship.includes("Mother") || ctx.relationship.includes("Mummy"));
  });

  // Test 5: Full Alert formatting
  runTest("Format availability alert correctly", () => {
    const slot = parseInquiryDateTime("Heyy shubham are you free tomorrow at 4 ?");
    const avail = checkScheduleAvailability(slot);
    const alert = formatAvailabilityAlert("Deepa Dinesh Vernekar😊", "112666236477622@lid", "Heyy shubham are you free tomorrow at 4 ?", slot, avail);

    assert.ok(alert.includes("[AVAILABILITY CHECK]"));
    assert.ok(alert.includes("Mummy"));
    assert.ok(alert.includes("4:00 PM"));
    assert.ok(alert.includes("You are FREE") || alert.includes("You are NOT FREE"));
  });

  // Test 6: End-to-end handler simulation
  await runAsyncTest("Handle availability inquiry with mock Baileys socket", async () => {
    const dispatchedMessages = [];
    const mockSock = {
      sendMessage: async (jid, content) => {
        dispatchedMessages.push({ jid, content });
        return { key: { id: "mock_msg_123" } };
      },
      ws: { isOpen: true },
    };

    const mockDispatchBotMessage = async (sock, jid, content) => {
      dispatchedMessages.push({ jid, content });
      return { key: { id: "mock_dispatch_123" } };
    };

    const result = await handleAvailabilityInquiryIfApplicable({
      sock: mockSock,
      chatId: "112666236477622@lid",
      senderName: "Deepa Dinesh Vernekar😊",
      combinedText: "Heyy shubham are you free tomorrow at 4 ?",
      getOwnerActiveJid: () => "919028833275@s.whatsapp.net",
      dispatchBotMessage: mockDispatchBotMessage,
    });

    assert.ok(result);
    assert.strictEqual(result.handled, true);
    assert.strictEqual(dispatchedMessages.length, 1);
    // Verified message was sent ONLY to owner, NEVER to Deepa
    assert.strictEqual(dispatchedMessages[0].jid, "919028833275@s.whatsapp.net");
    assert.ok(dispatchedMessages[0].content.text.includes("Mummy"));
    assert.ok(dispatchedMessages[0].content.text.includes("4:00 PM"));
  });

  console.log("\n=================================================");
  console.log(`  RESULTS: ${passedTests}/${totalTests} TESTS PASSED!`);
  console.log("=================================================\n");

  if (passedTests !== totalTests) {
    process.exit(1);
  }
})();
