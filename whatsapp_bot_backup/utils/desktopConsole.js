const http = require("http");

let server = null;

function setupConsoleServer(commandHandler, getLiveSystemStatus) {
  if (server) return server;
  const PORT = process.env.CONSOLE_PORT || 3030;

  server = http.createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
      res.writeHead(200);
      res.end();
      return;
    }

    if (req.url === "/api/status" && req.method === "GET") {
      const status = typeof getLiveSystemStatus === "function" ? getLiveSystemStatus() : { online: true };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(status));
      return;
    }

    if (req.url === "/api/command" && req.method === "POST") {
      let body = "";
      req.on("data", chunk => { body += chunk; });
      req.on("end", async () => {
        try {
          const parsed = JSON.parse(body || "{}");
          const cmd = parsed.command || "";
          const result = typeof commandHandler === "function" ? await commandHandler(cmd) : { message: "Executed" };
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(result || { message: "Executed" }));
        } catch (e) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  server.listen(PORT, "127.0.0.1", () => {
    console.log(`🖥️ [DESKTOP CONSOLE] Server active on http://127.0.0.1:${PORT}`);
  });

  server.on("error", (err) => {
    console.warn("Desktop console port in use or error:", err.message);
  });

  return server;
}

function openDesktopWindow() {
  console.log("Desktop console window trigger");
}

module.exports = {
  setupConsoleServer,
  openDesktopWindow,
};
