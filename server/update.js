"use strict";

const { execFile } = require("child_process");
const path = require("path");

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd, windowsHide: true, timeout: 120000 }, (error, stdout, stderr) => {
      if (error) {
        const message = (stderr || stdout || error.message || "").trim();
        reject(new Error(message || `Polecenie ${command} zakończyło się błędem.`));
        return;
      }
      resolve(String(stdout || "").trim());
    });
  });
}

async function gitStatus(repoRoot) {
  const branch = await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], repoRoot);
  const commit = await run("git", ["rev-parse", "--short", "HEAD"], repoRoot);
  const remote = await run("git", ["remote", "get-url", "origin"], repoRoot).catch(() => "");
  return { branch, commit, remote };
}

async function checkForUpdate(repoRoot, branch) {
  await run("git", ["fetch", "origin", branch], repoRoot);
  const local = await run("git", ["rev-parse", "HEAD"], repoRoot);
  const remote = await run("git", ["rev-parse", `origin/${branch}`], repoRoot);
  const behind = await run("git", ["rev-list", "--count", `HEAD..origin/${branch}`], repoRoot);
  return {
    local,
    remote,
    behind: Number(behind) || 0,
    upToDate: local === remote,
  };
}

async function applyUpdate(repoRoot, branch) {
  await run("git", ["fetch", "origin", branch], repoRoot);
  await run("git", ["pull", "--ff-only", "origin", branch], repoRoot);
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  await run(npmCmd, ["install", "--omit=dev"], repoRoot);
  return gitStatus(repoRoot);
}

function scheduleRestart() {
  setTimeout(() => {
    process.exit(0);
  }, 800);
}

module.exports = {
  gitStatus,
  checkForUpdate,
  applyUpdate,
  scheduleRestart,
  repoRoot: path.resolve(__dirname, ".."),
};
