"use strict";

const { spawn } = require("child_process");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT || process.env.OSP_PORT || 3780);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function panelResponds() {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/api/status`, {
      signal: AbortSignal.timeout(700),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function openBrowser() {
  if (process.platform !== "win32") return;
  const opener = spawn("cmd", ["/c", "start", "", `http://localhost:${PORT}`], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  opener.unref();
}

async function main() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline && (await panelResponds())) {
    await sleep(200);
  }

  // start.bat albo start.sh mogą same wznowić panel. Poczekaj, zanim uruchomisz zapasowy proces.
  await sleep(2500);
  if (await panelResponds()) return;

  const child = spawn(process.execPath, [path.join(ROOT, "server", "index.js")], {
    cwd: ROOT,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: process.env,
  });
  child.unref();

  const readyDeadline = Date.now() + 15000;
  while (Date.now() < readyDeadline) {
    if (await panelResponds()) {
      openBrowser();
      return;
    }
    await sleep(200);
  }
}

if (require.main === module) {
  main().catch(() => process.exit(0));
}

module.exports = { panelResponds };
