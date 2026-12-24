"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawn } = require("child_process");
const { syncToRemote, readLocalVersion, appVersionStatus, RESTART_EXIT_CODE } = require("../server/update");

function git(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "OSP Test",
      GIT_AUTHOR_EMAIL: "osp@example.com",
      GIT_COMMITTER_NAME: "OSP Test",
      GIT_COMMITTER_EMAIL: "osp@example.com",
    },
  }).trim();
}

function commitFile(repo, name, contents, message) {
  fs.writeFileSync(path.join(repo, name), contents);
  git(repo, ["add", name]);
  git(repo, ["commit", "-m", message]);
}

describe("update", () => {
  it("reads the local application version and the latest version from GitHub", async () => {
    const repoRoot = path.resolve(__dirname, "..");
    assert.equal(readLocalVersion(repoRoot), require("../package.json").version);
    const status = await appVersionStatus(repoRoot, "xkohnke/panel_osp", "main");
    assert.equal(status.currentVersion, require("../package.json").version);
    assert.match(status.currentCommit, /^[0-9a-f]{7,}$/);
    assert.equal(status.latestError, "");
    assert.match(status.latestVersion, /^\d+\.\d+\.\d+$/);
    assert.match(status.latestCommit, /^[0-9a-f]{7}$/);
  });

  it("updates a diverged checkout to GitHub and keeps local unit data", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "osp-update-"));
    const remote = path.join(root, "remote");
    const local = path.join(root, "local");
    fs.mkdirSync(remote);
    git(remote, ["init", "-b", "main"]);
    commitFile(remote, "app.txt", "one", "one");
    git(root, ["clone", remote, local]);

    commitFile(local, "local.txt", "local", "local change");
    fs.mkdirSync(path.join(local, "data"));
    fs.writeFileSync(path.join(local, "data", "osp.vault"), "vault-bytes");
    commitFile(remote, "app.txt", "two", "two");

    await assert.rejects(
      () => Promise.resolve().then(() => git(local, ["pull", "--ff-only", "origin", "main"])),
      /fast-forward|diverging/i
    );

    const status = await syncToRemote(local, "main");
    assert.equal(status.branch, "main");
    assert.equal(fs.readFileSync(path.join(local, "app.txt"), "utf8"), "two");
    assert.equal(fs.readFileSync(path.join(local, "data", "osp.vault"), "utf8"), "vault-bytes");
    assert.equal(git(local, ["rev-parse", "HEAD"]), git(remote, ["rev-parse", "HEAD"]));
  });

  it("asks the launcher to restart after an update", async () => {
    const child = spawn(process.execPath, ["-e", "require('./server/update').scheduleRestart()"], {
      cwd: path.resolve(__dirname, ".."),
      env: { ...process.env, PORT: "3793", OSP_PORT: "3793", OSP_NO_RELAUNCH: "1" },
    });
    const code = await new Promise((resolve, reject) => {
      child.on("exit", resolve);
      child.on("error", reject);
    });
    assert.equal(RESTART_EXIT_CODE, 75);
    assert.equal(code, 75);
  });

  it("keeps the Windows launcher ready to restart after an update", () => {
    const bat = fs.readFileSync(path.resolve(__dirname, "..", "start.bat"));
    const text = bat.toString("utf8");
    assert.equal(bat.includes(Buffer.from("\r\n")), true);
    assert.equal(text.replace(/\r\n/g, "").includes("\n"), false);
    assert.match(text, /if "%EXITCODE%"=="75"/);
    assert.match(text, /goto run_server/);
    assert.match(text, /panel-osp-start\.bat/);
    assert.equal(require("../package.json").scripts.postinstall, "node server/postinstall-relaunch.js");
  });

  it("brings the panel back after an update even without a looping launcher", async () => {
    const port = 3792;
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "osp-relaunch-"));
    const env = {
      ...process.env,
      PORT: String(port),
      OSP_PORT: String(port),
      OSP_DATA_DIR: dataDir,
      OSP_HOST: "127.0.0.1",
    };
    const first = spawn(process.execPath, ["server/index.js"], {
      cwd: path.resolve(__dirname, ".."),
      env,
    });
    const waitForPanel = async (wantUp) => {
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline) {
        try {
          const response = await fetch(`http://127.0.0.1:${port}/api/status`);
          if (wantUp && response.ok) return true;
        } catch {
          if (!wantUp) return true;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return false;
    };

    try {
      assert.equal(await waitForPanel(true), true);
      const restarter = spawn(process.execPath, ["-e", "require('./server/update').scheduleRestart()"], {
        cwd: path.resolve(__dirname, ".."),
        env,
      });
      first.kill("SIGTERM");
      await new Promise((resolve) => first.on("exit", resolve));
      await new Promise((resolve, reject) => {
        restarter.on("exit", resolve);
        restarter.on("error", reject);
      });
      assert.equal(await waitForPanel(true), true);
    } finally {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/status`);
        if (response.ok) {
          const killer = spawn("bash", ["-lc", `pid=$(netstat -ltnp 2>/dev/null | awk '/:${port} /{split($7,a,"/"); print a[1]}'); if [ -n "$pid" ]; then kill "$pid"; fi`]);
          await new Promise((resolve) => killer.on("exit", resolve));
        }
      } catch {
        // Panel already stopped.
      }
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it("relaunches the Linux starter after the update restart code", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "osp-start-"));
    const bin = path.join(root, "bin");
    const marker = path.join(root, "count");
    fs.mkdirSync(bin);
    fs.mkdirSync(path.join(root, "node_modules"));
    fs.writeFileSync(marker, "0");
    fs.writeFileSync(
      path.join(bin, "node"),
      `#!/usr/bin/env bash
count=$(cat "${marker}")
count=$((count + 1))
echo "$count" > "${marker}"
if [ "$count" -eq 1 ]; then
  exit 75
fi
exit 0
`
    );
    fs.chmodSync(path.join(bin, "node"), 0o755);
    fs.copyFileSync(path.resolve(__dirname, "..", "start.sh"), path.join(root, "start.sh"));
    const output = execFileSync("bash", [path.join(root, "start.sh")], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    assert.match(output, /Ponowne uruchamianie po aktualizacji/);
    assert.equal(fs.readFileSync(marker, "utf8").trim(), "2");
  });

  it("prints a clear error when the panel port is already taken", async () => {
    const port = 3796;
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "osp-port-"));
    const env = { ...process.env, PORT: String(port), OSP_DATA_DIR: dataDir, OSP_NO_RESTART: "1" };
    const first = spawn(process.execPath, ["server/index.js"], {
      cwd: path.resolve(__dirname, ".."),
      env,
    });
    try {
      await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) reject(error);
          else resolve();
        };
        const timer = setTimeout(() => finish(new Error("Serwer testowy nie wystartował.")), 5000);
        const check = async () => {
          if (settled) return;
          try {
            const response = await fetch(`http://127.0.0.1:${port}/api/status`);
            if (response.ok) {
              finish();
              return;
            }
          } catch {
            // Serwer jeszcze nie nasłuchuje.
          }
          setTimeout(check, 50);
        };
        first.on("exit", (code) => {
          finish(new Error(`Pierwszy serwer zakończył się kodem ${code}.`));
        });
        check();
      });

      const second = spawn(process.execPath, ["server/index.js"], {
        cwd: path.resolve(__dirname, ".."),
        env,
      });
      let stderr = "";
      second.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      const code = await new Promise((resolve, reject) => {
        second.on("exit", resolve);
        second.on("error", reject);
      });
      assert.equal(code, 1);
      assert.match(stderr, /Port 3796 jest już zajęty/);
    } finally {
      first.kill("SIGTERM");
      await new Promise((resolve) => first.on("exit", resolve));
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
