"use strict";

const { spawn } = require("child_process");
const path = require("path");

const PORT = Number(process.env.PORT || process.env.OSP_PORT || 3780);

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

async function main() {
  // Aktualizacja z aplikacji uruchamia npm install --omit=dev, gdy panel jeszcze działa.
  if (process.env.npm_config_omit !== "dev") return;
  if (!(await panelResponds())) return;

  const child = spawn(process.execPath, [path.join(__dirname, "relaunch.js")], {
    cwd: path.resolve(__dirname, ".."),
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: process.env,
  });
  child.unref();
}

main().catch(() => process.exit(0));
