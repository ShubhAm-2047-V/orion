/**
 * Mobile Client Helper for WhatsApp Bot.
 * Bridges commands from WhatsApp Chat to Orion Mobile Agent Bridge via Python.
 */
const { exec, spawn, execFile } = require("child_process");
const net = require("net");
const path = require("path");
const fs = require("fs");

const WORKSPACE_ROOT = path.resolve(__dirname, "../../..");
const BRIDGE_SCRIPT = path.join(WORKSPACE_ROOT, "engines", "mobile", "bridge.py");
const CONFIG_FILE = path.join(WORKSPACE_ROOT, "engines", "mobile", "contacts.json");

/**
 * Execute a mobile action by calling Python MobileBridge.
 * @param {string} action - 'phone_call' | 'whatsapp_call' | 'open_app' | 'send_sms' | 'get_status'
 * @param {string} target - Contact name or app name (e.g. 'Mummy', 'whatsapp')
 * @param {object} params - Additional options { call_type, phone, message }
 * @returns {Promise<object>}
 */
function tryTcpHost(host, port, payload, timeoutMs) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let done = false;
    let buf = "";
    const finish = (val) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch (_) {}
      resolve(val);
    };

    sock.setTimeout(timeoutMs);
    sock.connect(port, host, () => {
      sock.write(payload);
    });
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      if (buf.includes("\n")) {
        try {
          finish(JSON.parse(buf.trim()));
        } catch (_) {
          finish(null);
        }
      }
    });
    sock.on("timeout", () => finish(null));
    sock.on("error", () => finish(null));
  });
}

async function tryDirectTcp(action, target, params = {}) {
  const hosts = [];
  let port = 8888;
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
      const devCfg = (params?.device_key && cfg?.devices?.[params.device_key]) ? cfg.devices[params.device_key] : cfg?.settings;
      if (devCfg?.wifi_host) hosts.push(devCfg.wifi_host);
      if (Array.isArray(devCfg?.wifi_fallback_hosts)) {
        for (const fh of devCfg.wifi_fallback_hosts) {
          if (fh && !hosts.includes(fh) && !fh.startsWith("100.")) hosts.push(fh);
        }
      }
      if (devCfg?.wifi_port) port = Number(devCfg.wifi_port) || 8888;
    }
  } catch (_) {}
  if (hosts.length === 0 && !params?.device_key) hosts.push("127.0.0.1");

  const payload = JSON.stringify({
    id: `mob_${Date.now()}`,
    action,
    target,
    phone: String(params?.phone || ""),
    call_type: String(params?.call_type || "normal"),
    app_name: String(params?.app_name || ""),
    query: String(params?.query || ""),
    message: String(params?.message || ""),
    title: String(params?.title || ""),
    setting: String(params?.setting || ""),
    state: String(params?.state || ""),
    prompt: String(params?.prompt || ""),
    open_url: Boolean(params?.open_url || false),
    command: String(params?.command || ""),
    level: String(params?.level || ""),
    file_name: String(params?.file_name || ""),
    file_base64: String(params?.file_base64 || ""),
    timestamp: Math.floor(Date.now() / 1000),
  }) + "\n";

  const timeoutMs = (action === "ask_ai" || action === "receive_file" || action === "get_latest_photo") ? 60000 : 1200;
  for (const h of hosts) {
    const res = await tryTcpHost(h, port, payload, timeoutMs);
    if (res && res.status === "success") return res;
  }
  return null;
}

function executeMobileAction(action, target, params = {}) {
  const safeAction = String(action || "phone_call").trim();
  const safeTarget = String(target || "Mummy").trim();
  const paramsStr = JSON.stringify(params || {});

  return new Promise(async (resolve) => {
    // Zero-overhead direct TCP fast-path (avoids spawning Python on every notification/command)
    const needsContactResolve = (safeAction === "phone_call" || safeAction === "whatsapp_call" || safeAction === "send_sms") && !params?.phone;
    if (!needsContactResolve) {
      const direct = await tryDirectTcp(safeAction, safeTarget, params);
      if (direct && direct.status === "success") {
        return resolve(direct);
      }
    }

    const args = [
      BRIDGE_SCRIPT,
      "--action", safeAction,
      "--target", safeTarget,
      "--phone", String(params?.phone || ""),
      "--call-type", String(params?.call_type || "voice"),
      "--params", paramsStr
    ];

    const execTimeout = safeAction === "ask_ai" ? 120000 : 25000;
    execFile("python", args, { timeout: execTimeout }, (error, stdout, stderr) => {
      if (error && !stdout) {
        console.warn("[MobileClient] Execution note:", error.message);
      }
      try {
        const match = (stdout || "").match(/__JSON_START__(.*?)__JSON_END__/s);
        if (match && match[1]) {
          const data = JSON.parse(match[1]);
          return resolve(data);
        }
      } catch (e) {
        console.warn("[MobileClient] Error parsing JSON output:", e.message);
      }

      // Explicit error response if offline or timed out
      resolve({
        status: "error",
        message: `Could not reach mobile phone over Bluetooth/Wi-Fi. Ensure Bluetooth is connected and Orion app is running.`,
        target: safeTarget,
        action: safeAction,
      });
    });
  });
}


/**
 * Trigger normal cellular (SIM) phone call on mobile.
 */
async function triggerMobilePhoneCall(target, phone = "") {
  return executeMobileAction("phone_call", target, { phone, call_type: "normal" });
}

/**
 * Trigger WhatsApp Voice or Video call on mobile.
 */
async function triggerMobileWhatsAppCall(target, callType = "voice", phone = "") {
  return executeMobileAction("whatsapp_call", target, { phone, call_type: callType });
}

/**
 * Open app on mobile.
 */
async function triggerMobileOpenApp(appName) {
  return executeMobileAction("open_app", appName);
}

/**
 * Close app on mobile (return to home screen / finish app).
 */
async function triggerMobileCloseApp(appName) {
  return executeMobileAction("close_app", appName, { app_name: appName });
}

/**
 * Search YouTube on mobile.
 */
async function triggerMobileYouTubeSearch(query) {
  return executeMobileAction("search_youtube", "youtube", { query });
}

/**
 * Open camera, switch to front / selfie camera, and capture photo on mobile.
 */
async function triggerMobileTakeSelfie() {
  return executeMobileAction("take_selfie", "camera", { app_name: "camera", mode: "selfie" });
}

/**
 * Query mobile battery & status.
 */
async function getMobileStatus() {
  return executeMobileAction("get_status", "device");
}

/**
 * Toggle mobile setting (wifi, bluetooth, hotspot, flashlight, location, airplane, mute).
 */
async function triggerMobileToggleSetting(setting, state = "toggle") {
  return executeMobileAction("toggle_setting", setting, { setting, state });
}

/**
 * Open a specific Android Settings screen on mobile.
 */
async function triggerMobileOpenSettings(setting = "") {
  return executeMobileAction("open_settings", setting || "settings", { setting });
}

/**
 * Search Google / Web on mobile browser.
 */
async function triggerMobileWebSearch(query) {
  return executeMobileAction("web_search", "browser", { query });
}

/**
 * Open Play Store and install an app on mobile.
 */
async function triggerMobileInstallApp(appName) {
  return executeMobileAction("install_app", appName, { app_name: appName });
}

/**
 * Show a readable Orion notification on the mobile phone.
 */
async function notifyMobileOwner(title, message) {
  return executeMobileAction("notify", title || "Orion", { title: title || "Orion", message: String(message || "") });
}

/**
 * Query Orion AI app's local Gemma 4 E2B model on mobile.
 */
async function triggerMobileAskAi(prompt) {
  return executeMobileAction("ask_ai", "orion_ai", { prompt });
}

async function triggerMobileSetClipboard(text, openUrl = false) {
  return executeMobileAction("set_clipboard", "clipboard", { text, open_url: openUrl });
}

async function triggerMobileGetClipboard() {
  return executeMobileAction("get_clipboard", "clipboard");
}

async function triggerMobileGetLatestPhoto() {
  return executeMobileAction("get_latest_photo", "camera");
}

async function triggerMobileGetNotifications() {
  return executeMobileAction("get_notifications", "notifications");
}

async function triggerMobileMediaControl(command) {
  return executeMobileAction("media_control", command, { command });
}

async function triggerMobileSetVolume(level) {
  return executeMobileAction("set_volume", String(level), { level: String(level) });
}

async function triggerMobileSendFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { status: "error", message: `File not found: ${filePath}` };
  }
  const stat = fs.statSync(filePath);
  if (stat.size > 15 * 1024 * 1024) {
    return { status: "error", message: "File exceeds 15 MB limit." };
  }
  const b64 = fs.readFileSync(filePath).toString("base64");
  return executeMobileAction("receive_file", path.basename(filePath), {
    file_name: path.basename(filePath),
    file_base64: b64,
  });
}

async function triggerMobileLockPhone() {
  return executeMobileAction("lock_phone", "device");
}

async function triggerMobileGetLocation() {
  return executeMobileAction("get_location", "device");
}

async function triggerMobileGetOtp() {
  return executeMobileAction("get_otp", "notifications");
}

async function triggerMobileGetBattery() {
  return executeMobileAction("get_battery_alert", "device");
}

module.exports = {
  executeMobileAction,
  triggerMobilePhoneCall,
  triggerMobileWhatsAppCall,
  triggerMobileOpenApp,
  triggerMobileCloseApp,
  triggerMobileYouTubeSearch,
  triggerMobileTakeSelfie,
  getMobileStatus,
  triggerMobileToggleSetting,
  triggerMobileOpenSettings,
  triggerMobileWebSearch,
  triggerMobileInstallApp,
  notifyMobileOwner,
  triggerMobileAskAi,
  triggerMobileSetClipboard,
  triggerMobileGetClipboard,
  triggerMobileGetLatestPhoto,
  triggerMobileGetNotifications,
  triggerMobileMediaControl,
  triggerMobileSetVolume,
  triggerMobileSendFile,
  triggerMobileLockPhone,
  triggerMobileGetLocation,
  triggerMobileGetOtp,
  triggerMobileGetBattery,
};
