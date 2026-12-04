require("dotenv").config();
const { Client } = require("ssh2");
const http = require("http");

const SSH_HOST = "ssh.instabox.sh";
const SSH_PORT = 2222;
const INTERVAL_MS = 30 * 60 * 1000; // 30 minutes

// Collect all env vars named token1, token2, ..., tokenN (case-insensitive)
function getTokens() {
  return Object.entries(process.env)
    .filter(([key, value]) => /^token\d+$/i.test(key) && value.trim() !== "")
    .sort(([a], [b]) => {
      const numA = parseInt(a.replace(/\D/g, ""), 10);
      const numB = parseInt(b.replace(/\D/g, ""), 10);
      return numA - numB;
    })
    .map(([key, value]) => ({ key, token: value.trim() }));
}

function triggerInstabox({ key, token }) {
  return new Promise((resolve) => {
    console.log(`[${new Date().toISOString()}] Connecting ${key} (${token})...`);
    const conn = new Client();

    const timeout = setTimeout(() => {
      console.log(`[${key}] Connection timed out.`);
      conn.end();
      resolve();
    }, 15000);

    conn
      .on("ready", () => {
        conn.exec("echo keepalive", (err, stream) => {
          if (err) {
            console.error(`[${key}] Exec error:`, err.message);
            clearTimeout(timeout);
            conn.end();
            return resolve();
          }
          stream
            .on("close", () => {
              console.log(`[${key}] Keep-alive succeeded.`);
              clearTimeout(timeout);
              conn.end();
              resolve();
            })
            .on("data", () => {}) // consume stdout
            .stderr.on("data", () => {}); // consume stderr
        });
      })
      .on("error", (err) => {
        console.error(`[${key}] SSH error:`, err.message);
        clearTimeout(timeout);
        resolve();
      })
      .connect({
        host: SSH_HOST,
        port: SSH_PORT,
        username: token,
        readyTimeout: 10000,
      });
  });
}

async function runAll() {
  const tokens = getTokens();
  if (tokens.length === 0) {
    console.log("No tokens found. Add token1, token2, ... to your .env or Railway variables.");
    return;
  }

  console.log(`Found ${tokens.length} token(s). Running keep-alive...`);
  for (const item of tokens) {
    await triggerInstabox(item);
  }
}

// Run immediately on startup, then every 30 minutes
runAll();
setInterval(runAll, INTERVAL_MS);

// Minimal HTTP server so Railway Web Service healthchecks pass
const PORT = process.env.PORT || 3000;
http
  .createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("Instabox keep-alive is running.\n");
  })
  .listen(PORT, () => {
    console.log(`Healthcheck server listening on port ${PORT}`);
  });
