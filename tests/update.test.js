"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { syncToRemote } = require("../server/update");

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
});
