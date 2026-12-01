const { execSync } = require("child_process");

function getClipboardText() {
  try {
    return execSync("powershell.exe -NoProfile -Command Get-Clipboard", { encoding: "utf-8", timeout: 4000 }).trim();
  } catch (e) {
    return "";
  }
}

function setClipboardText(text) {
  try {
    const clean = String(text || "").replace(/'/g, "''");
    execSync(`powershell.exe -NoProfile -Command "Set-Clipboard -Value '${clean}'"`, { timeout: 4000 });
    return true;
  } catch (e) {
    return false;
  }
}

function handleClipboardCommand(cmd) {
  const clean = (cmd || "").trim();
  if (/^(?:get\s+clipboard|read\s+clipboard|clipboard|copy)\b/i.test(clean)) {
    const text = getClipboardText();
    return { message: text ? `📋 *[CLIPBOARD CONTENT]*\n\n${text}` : "📋 Clipboard is currently empty." };
  }
  const setMatch = clean.match(/^(?:set\s+clipboard|copy\s+to\s+clipboard)\s+([\s\S]+)$/i);
  if (setMatch) {
    setClipboardText(setMatch[1]);
    return { message: "📋 Copied text to PC clipboard! ✅" };
  }
  return null;
}

module.exports = {
  handleClipboardCommand,
  getClipboardText,
  setClipboardText,
};
