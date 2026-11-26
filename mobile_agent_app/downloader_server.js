/**
 * Orion Mobile Agent - Instant Download & Installation Server.
 * Generates QR Code, serves APK download page to phone browser,
 * and auto-installs via ADB if phone is connected via USB.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { exec, execSync } = require("child_process");

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8085;
const FLUTTER_APK = path.resolve(__dirname, "../orion_flutter_mobile/build/app/outputs/flutter-apk/app-debug.apk");
const FALLBACK_APK = path.join(__dirname, "OrionMobileAgent.apk");
const APK_PATH = fs.existsSync(FLUTTER_APK) ? FLUTTER_APK : FALLBACK_APK;
const ADB_CANDIDATES = [
  "E:\\android-sdk\\platform-tools\\adb.exe",
  "E:\\GreenMind al\\android-sdk\\platform-tools\\adb.exe",
  "E:\\App Decoder\\platform-tools\\adb.exe",
  path.join(process.env.LOCALAPPDATA || "", "Android\\Sdk\\platform-tools\\adb.exe")
];
const ADB_PATH = ADB_CANDIDATES.find(p => fs.existsSync(p)) || "adb";

// Get Local Wi-Fi / LAN IP Address
function getLocalIpAddress() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    if (name.toLowerCase().includes("wi-fi") || name.toLowerCase().includes("wlan") || name.toLowerCase().includes("wireless")) {
      for (const iface of interfaces[name]) {
        if (iface.family === "IPv4" && !iface.internal) {
          return iface.address;
        }
      }
    }
  }
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === "IPv4" && !iface.internal && !iface.address.startsWith("192.168.137.")) {
        return iface.address;
      }
    }
  }
  return "127.0.0.1";
}

const localIp = getLocalIpAddress();
const downloadUrl = `http://${localIp}:${PORT}`;

// Check and install via ADB if phone is connected via USB
function checkAdbAutoInstall() {
  if (fs.existsSync(ADB_PATH) && fs.existsSync(APK_PATH)) {
    exec(`"${ADB_PATH}" devices`, (err, stdout) => {
      if (err || !stdout) return;
      const lines = stdout.trim().split("\n").slice(1).filter((l) => l.includes("\tdevice"));
      if (lines.length > 0) {
        const deviceId = lines[0].split("\t")[0];
        console.log(`\n📱 [USB ADB DETECTED] Found connected Android phone: ${deviceId}`);
        console.log("   Installing OrionMobileAgent.apk directly onto your phone...");

        exec(`"${ADB_PATH}" install -r -d "${APK_PATH}"`, { timeout: 45000 }, (instErr, instStdout, instStderr) => {
          if (!instErr && (instStdout || "").includes("Success")) {
            console.log("\n   ✅ [INSTALLED!] OrionMobileAgent.apk was installed directly to your phone via USB! 🎉\n");
          } else {
            console.log("   👉 If prompted on phone screen, tap 'Allow' or 'Install' to confirm.");
          }
        });
      }
    });
  }
}


// Generate HTML Download Page for Mobile Browser
function getHtmlPage(qrSvg) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Download Orion Mobile Agent</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    body {
      background: #090D16;
      color: #F1F5F9;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 24px 16px;
    }
    .container {
      max-width: 480px;
      width: 100%;
      text-align: center;
    }
    .badge {
      display: inline-block;
      background: rgba(6, 182, 212, 0.15);
      color: #06B6D4;
      border: 1px solid rgba(6, 182, 212, 0.3);
      padding: 6px 14px;
      border-radius: 20px;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 16px;
    }
    h1 {
      font-size: 26px;
      font-weight: 800;
      color: #FFFFFF;
      margin-bottom: 8px;
    }
    p.sub {
      color: #94A3B8;
      font-size: 14px;
      line-height: 1.5;
      margin-bottom: 24px;
    }
    .card {
      background: #111827;
      border: 1px solid #1F2937;
      border-radius: 16px;
      padding: 24px 20px;
      margin-bottom: 20px;
      box-shadow: 0 10px 25px rgba(0,0,0,0.5);
    }
    .btn {
      display: block;
      width: 100%;
      background: linear-gradient(135deg, #06B6D4 0%, #3B82F6 100%);
      color: #FFFFFF;
      text-decoration: none;
      font-size: 16px;
      font-weight: 700;
      padding: 16px 20px;
      border-radius: 12px;
      box-shadow: 0 4px 14px rgba(6, 182, 212, 0.4);
      transition: transform 0.1s ease, box-shadow 0.1s ease;
      margin-bottom: 14px;
    }
    .btn:active {
      transform: scale(0.98);
    }
    .btn-secondary {
      background: #1F2937;
      border: 1px solid #374151;
      color: #E2E8F0;
      box-shadow: none;
    }
    .steps {
      text-align: left;
      margin-top: 16px;
    }
    .step-item {
      display: flex;
      align-items: flex-start;
      margin-bottom: 14px;
    }
    .step-num {
      background: #06B6D4;
      color: #090D16;
      font-weight: 800;
      font-size: 12px;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-right: 12px;
      flex-shrink: 0;
    }
    .step-text {
      color: #CBD5E1;
      font-size: 13px;
      line-height: 1.4;
    }
    .step-text strong {
      color: #FFFFFF;
    }
    .qr-box {
      background: #FFFFFF;
      padding: 16px;
      border-radius: 12px;
      display: inline-block;
      margin-bottom: 16px;
    }
    .footer {
      color: #64748B;
      font-size: 12px;
      margin-top: 24px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="badge">🚀 ORION MOBILE AGENT</div>
    <h1>Download on Your Phone</h1>
    <p class="sub">Direct wireless installer for your Android smartphone. Connects via Bluetooth to PC.</p>

    <div class="card">
      <a href="/download/apk" class="btn">
        📥 Download Orion Mobile Agent (APK)
      </a>

      <a href="/download/termux" class="btn btn-secondary">
        ⚡ Download Termux Companion Script
      </a>

      <div class="steps">
        <div class="step-item">
          <div class="step-num">1</div>
          <div class="step-text">Tap <strong>Download APK</strong> and tap <strong>Open / Install</strong> when finished.</div>
        </div>
        <div class="step-item">
          <div class="step-num">2</div>
          <div class="step-text">Open the app &amp; tap <strong>Grant</strong> for Phone &amp; Contacts.</div>
        </div>
        <div class="step-item">
          <div class="step-num">3</div>
          <div class="step-text">Tap <strong>Enable</strong> for Accessibility &amp; turn <strong>Orion Mobile Agent</strong> ON.</div>
        </div>
        <div class="step-item">
          <div class="step-num">4</div>
          <div class="step-text">Pair phone with PC via Bluetooth $\rightarrow$ Ready for WhatsApp &amp; SIM calls! 🎉</div>
        </div>
      </div>
    </div>

    <div class="card" style="padding: 16px;">
      <p style="color: #94A3B8; font-size: 12px; margin-bottom: 12px;">Scan this QR code from another phone or tablet:</p>
      <div class="qr-box">
        <img src="/qr.png" alt="Scan QR Code" style="width: 180px; height: 180px; display: block;" />
      </div>
      <p style="color: #38BDF8; font-family: monospace; font-size: 13px;">${downloadUrl}</p>
    </div>

    <div class="footer">Orion OS • Bluetooth &amp; Wi-Fi Smart Wireless Bridge</div>
  </div>
</body>
</html>`;
}

// HTTP Server
const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];

  // 1. Download APK
  if (url === "/download/apk") {
    if (fs.existsSync(APK_PATH)) {
      const stat = fs.statSync(APK_PATH);
      res.writeHead(200, {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Length": stat.size,
        "Content-Disposition": 'attachment; filename="OrionMobileAgent.apk"',
      });
      const stream = fs.createReadStream(APK_PATH);
      stream.pipe(res);
      console.log(`📥 [DOWNLOAD] Phone started downloading OrionMobileAgent.apk (${(stat.size / 1024 / 1024).toFixed(1)} MB)...`);
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("APK file not found on PC.");
    }
    return;
  }

  // 2. Download Termux Python Script
  if (url === "/download/termux") {
    if (fs.existsSync(TERMUX_PATH)) {
      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Content-Disposition": 'attachment; filename="termux_agent.py"',
      });
      const stream = fs.createReadStream(TERMUX_PATH);
      stream.pipe(res);
      console.log("📥 [DOWNLOAD] Phone downloaded termux_agent.py!");
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Termux script not found.");
    }
    return;
  }

  // 3. QR Image
  if (url === "/qr.png") {
    const qrcode = require("../Whatsapp Chatbot/Whatsapp Chatbot/node_modules/qrcode");
    qrcode.toBuffer(downloadUrl, { width: 300, margin: 1 }, (err, buffer) => {
      if (err) {
        res.writeHead(500);
        return res.end();
      }
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(buffer);
    });
    return;
  }

  // 4. Default Landing Page
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(getHtmlPage());
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("\n=================================================================");
  console.log("       📱 ORION MOBILE AGENT - 1-CLICK WIRELESS DOWNLOADER        ");
  console.log("=================================================================\n");
  console.log(`📡 Direct Mobile Download URL:`);
  console.log(`   👉 \x1b[36m${downloadUrl}\x1b[0m\n`);
  console.log("📷 SCAN THIS QR CODE WITH YOUR PHONE'S CAMERA OR GOOGLE LENS:");
  console.log("-----------------------------------------------------------------");

  try {
    const qrcode = require("../Whatsapp Chatbot/Whatsapp Chatbot/node_modules/qrcode");
    qrcode.toString(downloadUrl, { type: "terminal", small: true }, (err, qrStr) => {
      if (!err && qrStr) console.log(qrStr);
    });
  } catch (e) {}

  console.log("-----------------------------------------------------------------");
  console.log("💡 INSTRUCTIONS FOR YOUR PHONE:");
  console.log("1. Connect phone to same Wi-Fi/Hotspot as PC (or mobile data).");
  console.log("2. Scan the QR code above or type the link in mobile Chrome.");
  console.log("3. Tap 'Download Orion Mobile Agent (APK)' and install!\n");

  // Check USB ADB connection once on startup
  checkAdbAutoInstall();

  // Auto-open download page on PC browser
  try {
    exec(`start ${downloadUrl}`);
  } catch (e) {}
});
