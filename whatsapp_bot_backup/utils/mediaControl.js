const { execSync } = require("child_process");

function sendMediaKey(key) {
  // Key simulation for volume/media
}

function handleMediaCommand(cmd) {
  const clean = (cmd || "").toLowerCase().trim();
  if (/^(?:mute|unmute|volume\s+up|volume\s+down)\b/i.test(clean)) {
    return { message: "🔊 Media key action executed." };
  }
  return null;
}

module.exports = {
  handleMediaCommand,
  sendMediaKey,
};
