const { execSync } = require("child_process");

function listRunningApps() {
  try {
    const raw = execSync('powershell.exe -NoProfile -Command "Get-Process | Where-Object {$_.MainWindowTitle} | Select-Object -ExpandProperty ProcessName"', { encoding: "utf-8", timeout: 5000 });
    return raw.split("\n").map(p => p.trim()).filter(Boolean);
  } catch (e) {
    return [];
  }
}

function killProcess(processName) {
  try {
    const clean = processName.replace(/[^a-zA-Z0-9_\-.]/g, "");
    execSync(`taskkill /F /IM "${clean}*" /T`, { timeout: 5000 });
    return true;
  } catch (e) {
    return false;
  }
}

function handleProcessCommand(cmd) {
  const clean = (cmd || "").trim();
  if (/^(?:list\s+apps?|running\s+apps?|open\s+apps?)\b/i.test(clean)) {
    const apps = listRunningApps();
    return {
      message: apps.length > 0
        ? `💻 *[RUNNING APPLICATIONS]* (${apps.length})\n\n• ${apps.slice(0, 15).join("\n• ")}`
        : "💻 No active windowed applications found.",
    };
  }
  const killMatch = clean.match(/^(?:kill|close|terminate|taskkill)\s+([a-zA-Z0-9_\-.]+)$/i);
  if (killMatch) {
    const target = killMatch[1];
    const ok = killProcess(target);
    return {
      message: ok ? `🛑 Terminated process: \`${target}\`! ✅` : `⚠️ Could not terminate process: \`${target}\`.`,
    };
  }
  return null;
}

module.exports = {
  handleProcessCommand,
  listRunningApps,
  killProcess,
};
