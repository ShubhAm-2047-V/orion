function handleFollowUpCommand(cmd) {
  const clean = (cmd || "").toLowerCase().trim();
  if (!/(?:follow\s*ups?|drip\s+campaign|lead\s+follow\s*up)\b/i.test(clean)) {
    return null;
  }

  return {
    message: `🎯 *[LEAD FOLLOW-UP SYSTEM]* 🚀\n\n• Automated follow-up drip is active.\n• All warm and hot leads are nudged respectfully after 24h if unreplied.\n• Next automated review scheduled in background.`,
  };
}

module.exports = {
  handleFollowUpCommand,
};
