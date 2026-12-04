require("dotenv").config();
const { spawn } = require("child_process");
const http = require("http");

const INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const COMMAND_TIMEOUT_MS = 15 * 1000; // 15 seconds max per run so interactive shells don't hang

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
    console.log(`[${new Date().toISOString()}] Triggering ${key}...`);

    // Adjust the env var name (e.g. INSTABOX_TOKEN) or CLI args if instabox requires a specific format
    const child = spawn("npx", ["-y", "instabox@latest", "sh"], {
      env: { ...process.env, INSTABOX_TOKEN: token, TOKEN: token },
      stdio: ["pipe", "inherit", "inherit"],
    });

    // Send "exit" in case it opens an interactive shell
    child.stdin.write("exit\n");
    child.stdin.end();

    const timer = setTimeout(() => {
      console.log(`[${key}] Timed out, closing process.`);
      child.kill("SIGTERM");
      resolve();
    }, COMMAND_TIMEOUT_MS);

    child.on("close", (code) => {
      clearTimeout(timer);
      console.log(`[${key}] Finished with exit code ${code}`);
      resolve();
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      console.error(`[${key}] Error:`, err.message);
      resolve();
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