const fs = require("fs");
const path = require("path");
const {
  isOwnerScheduleCommand,
  isShowScheduleCommand,
  isDeleteScheduleCommand,
  isDeleteAllSchedulesCommand,
  formatAllSchedules,
  deleteAllSchedules,
  handleOwnerScheduleCommand,
} = require("../utils/ownerScheduleCommand");

async function runTests() {
  console.log("=== RUNNING SCHEDULE COMMAND TESTS ===");

  const showQueries = [
    "Show me all my schedules",
    "show all my schedules",
    "Show my schedule",
    "Show schedules",
    "What are my schedules",
    "List all schedules",
    "My schedules",
    "mera schedule kya hai",
    "majha schedule kay aahe",
  ];

  for (const q of showQueries) {
    const isShow = isShowScheduleCommand(q);
    const isOwner = isOwnerScheduleCommand(q);
    console.log(`Query: "${q}" -> isShow: ${isShow}, isOwner: ${isOwner}`);
    if (!isShow || !isOwner) {
      console.error(`FAILED on query: ${q}`);
      process.exit(1);
    }
  }

  const deleteQueries = [
    "Delete this all",
    "delete this all",
    "delete all",
    "Delete this all my schedulea",
    "Delete all my schedules",
    "Delete all schedules",
    "clear all schedules",
    "Clear all",
    "sab schedule delete kar do",
  ];

  console.log("\nTesting isDeleteAllSchedulesCommand:");
  for (const q of deleteQueries) {
    const isDelAll = isDeleteAllSchedulesCommand(q);
    const isDel = isDeleteScheduleCommand(q);
    const isOwner = isOwnerScheduleCommand(q);
    console.log(`Query: "${q}" -> isDelAll: ${isDelAll}, isDel: ${isDel}, isOwner: ${isOwner}`);
    if (!isDelAll || !isDel || !isOwner) {
      console.error(`FAILED on delete query: ${q}`);
      process.exit(1);
    }
  }

  console.log("\nTesting handleOwnerScheduleCommand delete all output:");
  const delReply = await handleOwnerScheduleCommand("Delete this all my schedulea");
  console.log(delReply);

  if (!delReply || !delReply.includes("ALL SCHEDULES & EVENTS DELETED") && !delReply.includes("SCHEDULES ALREADY EMPTY")) {
    console.error("FAILED: Unexpected delete reply format");
    process.exit(1);
  }

  console.log("\nTesting schedules after deletion (should be empty):");
  const postDelReply = await handleOwnerScheduleCommand("Show me all my schedules");
  console.log(postDelReply);

  if (!postDelReply || !postDelReply.includes("no upcoming scheduled events")) {
    console.error("FAILED: Expected empty schedule notice");
    process.exit(1);
  }

  console.log("\n✅ ALL TESTS PASSED SUCCESSFULLY!");
}

runTests();
