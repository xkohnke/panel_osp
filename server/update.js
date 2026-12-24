"use strict";

const { execFile, spawn } = require("child_process");
const fs = require("fs");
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

function readLocalVersion(repoRoot) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
    return String(pkg.version || "").trim();
  } catch {
    return "";
  }
}

function safeGithubRepo(repo) {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(repo || "")) ? String(repo) : "";
}

function safeGithubBranch(branch) {
  const value = String(branch || "");
  return /^[A-Za-z0-9._/-]+$/.test(value) && !value.includes("..") ? value : "";
}

async function fetchGithub(url, asJson) {
  const response = await fetch(url, {
    headers: {
      Accept: asJson ? "application/vnd.github+json" : "application/json",
      "User-Agent": "panel-osp",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new Error(`GitHub zwrócił błąd ${response.status}.`);
  }
  return asJson ? response.json() : response.text();
}

async function readRemoteVersion(repo, branch) {
  const safeRepo = safeGithubRepo(repo);
  const safeBranch = safeGithubBranch(branch);
  if (!safeRepo || !safeBranch) {
    throw new Error("Nieprawidłowe repozytorium albo gałąź GitHub.");
  }
  const pkg = JSON.parse(
    await fetchGithub(`https://raw.githubusercontent.com/${safeRepo}/${safeBranch}/package.json`, false)
  );
  let commit = "";
  try {
    const info = await fetchGithub(
      `https://api.github.com/repos/${safeRepo}/commits/${encodeURIComponent(safeBranch)}`,
      true
    );
    commit = String(info.sha || "").slice(0, 7);
  } catch {
    commit = "";
  }
  return {
    version: String(pkg.version || "").trim(),
    commit,
  };
}

async function appVersionStatus(repoRoot, repo, branch) {
  const currentVersion = readLocalVersion(repoRoot);
  let currentCommit = "";
  try {
    currentCommit = (await run("git", ["rev-parse", "HEAD"], repoRoot)).slice(0, 7);
  } catch {
    currentCommit = "";
  }

  let latestVersion = "";
  let latestCommit = "";
  let latestError = "";
  try {
    const remote = await readRemoteVersion(repo, branch);
    latestVersion = remote.version;
    latestCommit = remote.commit;
  } catch (error) {
    latestError = error.message || "Nie udało się odczytać wersji z GitHuba.";
  }

  const updateAvailable = Boolean(
    (latestCommit && currentCommit && latestCommit !== currentCommit) ||
      (latestVersion && currentVersion && latestVersion !== currentVersion)
  );

  return {
    currentVersion,
    currentCommit,
    latestVersion,
    latestCommit,
    latestError,
    updateAvailable,
  };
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

const RESTART_EXIT_CODE = 75;

function scheduleRestart() {
  try {
    if (process.env.OSP_NO_RELAUNCH === "1") {
      throw new Error("skip relaunch");
    }
    const relaunch = spawn(process.execPath, [path.join(__dirname, "relaunch.js")], {
      cwd: path.resolve(__dirname, ".."),
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: process.env,
    });
    relaunch.unref();
  } catch {
    // Jeśli proces pomocniczy nie wstanie, starter nadal może wznowić panel kodem 75.
  }
  setTimeout(() => {
    process.exit(RESTART_EXIT_CODE);
  }, 800);
}

module.exports = {
  gitStatus,
  checkForUpdate,
  syncToRemote,
  applyUpdate,
  scheduleRestart,
  readLocalVersion,
  appVersionStatus,
  repoRoot: path.resolve(__dirname, ".."),
  RESTART_EXIT_CODE,
};
