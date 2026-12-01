const assert = require("assert");
const {
  cleanNameIgnoringEmojis,
  saveCustomContact,
  findContact,
} = require("../utils/contactsStore");

function runTests() {
  console.log("=== TESTING EMOJI-IGNORING CONTACT RESOLUTION ===");

  // Test 1: cleanNameIgnoringEmojis
  assert.strictEqual(cleanNameIgnoringEmojis("Bailya😮‍💨😮‍💨"), "Bailya");
  assert.strictEqual(cleanNameIgnoringEmojis("Deepa Dinesh Vernekar😊"), "Deepa Dinesh Vernekar");
  assert.strictEqual(cleanNameIgnoringEmojis("Pooja Sohan Vernekar ❤️"), "Pooja Sohan Vernekar");
  assert.strictEqual(cleanNameIgnoringEmojis("Reshu❤️🥰"), "Reshu");
  assert.strictEqual(cleanNameIgnoringEmojis("Shresht😎"), "Shresht");
  console.log("✅ [PASS] cleanNameIgnoringEmojis strips all emojis and decorative symbols.");

  // Test 2: Save contact with emojis and find with plain text
  const saved = saveCustomContact("Bailya😮‍💨😮‍💨", "919876543219", ["baliya"]);
  assert.ok(saved);
  console.log("✅ [PASS] Saved contact with emojis: Bailya😮‍💨😮‍💨");

  // Query variations
  const q1 = findContact("Bailya");
  assert.ok(q1, "Must find by plain 'Bailya'");
  assert.strictEqual(q1.phone, "919876543219");

  const q2 = findContact("bailya");
  assert.ok(q2, "Must find by lowercase 'bailya'");
  assert.strictEqual(q2.phone, "919876543219");

  const q3 = findContact("Baliya");
  assert.ok(q3, "Must find by alias 'Baliya'");
  assert.strictEqual(q3.phone, "919876543219");

  const q4 = findContact("Bailya😮‍💨😮‍💨");
  assert.ok(q4, "Must find by exact emoji query 'Bailya😮‍💨😮‍💨'");
  assert.strictEqual(q4.phone, "919876543219");

  // Test 3: Command parsing for direct sends and follow-up replies
  const { parseScheduleCommand } = require("../utils/messageScheduler");
  
  const cmd1 = parseScheduleCommand("Remind this to bailya");
  assert.ok(cmd1 && cmd1.isDirectSendCommand);
  assert.strictEqual(cmd1.recipient, "bailya");
  assert.strictEqual(cmd1.message, "Hi, reminder from Shubham: Please settle the ₹3,000 petrol expense.");

  const cmd2 = parseScheduleCommand("His name is Bailya");
  assert.ok(cmd2 && cmd2.isDirectRecipientReply);
  assert.strictEqual(cmd2.recipient, "Bailya");

  const cmd3 = parseScheduleCommand("His name is Bailya😮‍💨😮‍💨");
  assert.ok(cmd3 && cmd3.isDirectRecipientReply);
  assert.strictEqual(cmd3.recipient, "Bailya😮‍💨😮‍💨");

  const cmd4 = parseScheduleCommand("saved as Bailya");
  assert.ok(cmd4 && cmd4.isDirectRecipientReply);
  assert.strictEqual(cmd4.recipient, "Bailya");

  const cmd5 = parseScheduleCommand("remind bailya: please settle the 3000");
  assert.ok(cmd5 && cmd5.isDirectSendCommand);
  assert.strictEqual(cmd5.recipient, "bailya");
  assert.strictEqual(cmd5.message, "please settle the 3000");

  // Test 4: Dynamic conversation memory resolution for "Send this to bailya"
  const { extractContextMessageFromHistory } = require("../utils/messageScheduler");
  const sampleHistory = [
    { role: "user", text: "I have spent 3000 on petrol of my friend so remind me tomorrow to take it from bailya and remind him also" },
    { role: "assistant", text: "Understood, Shubham! I will remind you." },
  ];

  const dynamicMsg = extractContextMessageFromHistory(sampleHistory);
  assert.ok(dynamicMsg.includes("3000") && dynamicMsg.includes("petrol"));

  const cmd6 = parseScheduleCommand("Send this to bailya", sampleHistory);
  assert.ok(cmd6 && cmd6.isDirectSendCommand);
  assert.strictEqual(cmd6.recipient, "bailya");
  assert.ok(cmd6.message.includes("3000") && cmd6.message.includes("petrol"));

  const cmd7 = parseScheduleCommand("Send that reminder to bailya", sampleHistory);
  assert.ok(cmd7 && cmd7.isDirectSendCommand);
  assert.strictEqual(cmd7.recipient, "bailya");
  assert.ok(cmd7.message.includes("3000") && cmd7.message.includes("petrol"));

  const cmd8 = parseScheduleCommand("Send this reminder to bailya", sampleHistory);
  assert.ok(cmd8 && cmd8.isDirectSendCommand);
  assert.strictEqual(cmd8.recipient, "bailya");
  assert.ok(cmd8.message.includes("3000") && cmd8.message.includes("petrol"));

  const cmd9 = parseScheduleCommand("Remind that to bailya", sampleHistory);
  assert.ok(cmd9 && cmd9.isDirectSendCommand);
  assert.strictEqual(cmd9.recipient, "bailya");
  assert.ok(cmd9.message.includes("3000") && cmd9.message.includes("petrol"));

  console.log("✅ [PASS] Direct send & follow-up commands parse correctly with remind, his name is, and emojis!");
  console.log("✅ [PASS] Conversation memory dynamically resolves 'this', 'that', 'that reminder', 'this reminder' to petrol/expense topic!");

  // Clean up test contact from contacts.json
  const fs = require("fs");
  const path = require("path");
  const cFile = path.join(__dirname, "..", "data", "contacts.json");
  if (fs.existsSync(cFile)) {
    const raw = JSON.parse(fs.readFileSync(cFile, "utf-8") || "{}");
    delete raw["919876543219@s.whatsapp.net"];
    fs.writeFileSync(cFile, JSON.stringify(raw, null, 2), "utf-8");
  }

  console.log("\n🎉 ALL EMOJI CONTACT RESOLUTION TESTS PASSED!");
}

runTests();
