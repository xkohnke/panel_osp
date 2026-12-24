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

async function isAncestor(repoRoot, maybeAncestor, descendant) {
  try {
    await run("git", ["merge-base", "--is-ancestor", maybeAncestor, descendant], repoRoot);
    return true;
  } catch {
    return false;
  }
}

async function hasTrackedChanges(repoRoot) {
  const status = await run("git", ["status", "--porcelain", "--untracked-files=no"], repoRoot);
  return Boolean(status);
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

async function syncToRemote(repoRoot, branch) {
  await run("git", ["fetch", "origin", branch], repoRoot);
  if (await hasTrackedChanges(repoRoot)) {
    throw new Error(
      "Aktualizacja została przerwana, bo w folderze aplikacji są zmienione pliki programu. Dane jednostki zostają na miejscu. Usuń albo zapisz te zmiany i spróbuj ponownie."
    );
  }

  const currentBranch = await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], repoRoot);
  const head = await run("git", ["rev-parse", "HEAD"], repoRoot);
  const remote = await run("git", ["rev-parse", `origin/${branch}`], repoRoot);
  const canFastForward = await isAncestor(repoRoot, head, remote);
  const localAheadOnly = await isAncestor(repoRoot, remote, head);

  if (currentBranch === branch && (canFastForward || localAheadOnly)) {
    if (canFastForward && head !== remote) {
      await run("git", ["merge", "--ff-only", `origin/${branch}`], repoRoot);
    }
    return gitStatus(repoRoot);
  }

  await run("git", ["checkout", "-B", branch, `origin/${branch}`], repoRoot);
  return gitStatus(repoRoot);
}

async function applyUpdate(repoRoot, branch) {
  await syncToRemote(repoRoot, branch);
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
  syncToRemote,
  applyUpdate,
  scheduleRestart,
  repoRoot: path.resolve(__dirname, ".."),
};
