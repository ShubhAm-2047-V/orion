const os = require("os");

function getHardwareTelemetry() {
  const totalMem = (os.totalmem() / (1024 ** 3)).toFixed(1);
  const freeMem = (os.freemem() / (1024 ** 3)).toFixed(1);
  const usedMem = (totalMem - freeMem).toFixed(1);
  const cpus = os.cpus();
  const cpuModel = cpus && cpus[0] ? cpus[0].model.trim() : "Unknown CPU";

  return {
    cpuModel,
    cpuCores: cpus ? cpus.length : 1,
    totalMemGB: totalMem,
    usedMemGB: usedMem,
    freeMemGB: freeMem,
    uptimeHours: (os.uptime() / 3600).toFixed(1),
    platform: os.platform(),
  };
}

function handleHardwareSentinelCommand(cmd) {
  const clean = (cmd || "").toLowerCase().trim();
  if (!/(?:hardware|specs|ram|cpu|telemetry|sentinel\s+status)\b/i.test(clean)) {
    return null;
  }
  const t = getHardwareTelemetry();
  return {
    message: `🖥️ *[HARDWARE TELEMETRY SENTINEL]* ⚙️\n\n• *CPU:* ${t.cpuModel} (${t.cpuCores} cores)\n• *Memory:* ${t.usedMemGB} GB / ${t.totalMemGB} GB (${t.freeMemGB} GB Free)\n• *System Uptime:* ${t.uptimeHours} hours\n• *Platform:* ${t.platform} (Windows)`,
  };
}

function startHardwareSentinel(callback) {
  // Passive background monitoring
}

module.exports = {
  startHardwareSentinel,
  handleHardwareSentinelCommand,
  getHardwareTelemetry,
};
