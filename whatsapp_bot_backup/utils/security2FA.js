const pendingChallenges = new Map(); // code -> { command, expiresAt }

function isHighRiskCommand(cmd) {
  const clean = (cmd || "").toLowerCase().trim();
  return /^(?:shutdown\s+pc|restart\s+pc|format|wipe\s+all\s+data|delete\s+system)\b/i.test(clean);
}

function create2FAChallenge(cmd) {
  const code = Math.floor(1000 + Math.random() * 9000).toString();
  pendingChallenges.set(code, { command: cmd, expiresAt: Date.now() + 120000 });
  return {
    code,
    message: `⚠️ *[SECURITY 2FA CONFIRMATION REQUIRED]* 🔒\n\nYou requested a high-risk system command:\n\`${cmd}\`\n\n👉 To confirm execution within 2 minutes, reply:\n\`confirm ${code}\``,
  };
}

function verify2FAConfirmation(cmd) {
  const clean = (cmd || "").trim().toLowerCase();
  const match = clean.match(/^confirm\s+(\d{4})$/i);
  if (!match) return null;

  const code = match[1];
  const challenge = pendingChallenges.get(code);
  if (!challenge) {
    return {
      handled: true,
      success: false,
      message: `❌ *[INVALID OR EXPIRED 2FA CODE]*\nThe confirmation code is invalid or has expired.`,
    };
  }

  if (Date.now() > challenge.expiresAt) {
    pendingChallenges.delete(code);
    return {
      handled: true,
      success: false,
      message: `⏰ *[2FA CODE EXPIRED]*\nThis confirmation code has expired. Please run the command again.`,
    };
  }

  pendingChallenges.delete(code);
  return {
    handled: true,
    success: true,
    approvedCommand: challenge.command,
    message: `✅ *[2FA CONFIRMED]* Executing authorized command...`,
  };
}

module.exports = {
  isHighRiskCommand,
  create2FAChallenge,
  verify2FAConfirmation,
};
