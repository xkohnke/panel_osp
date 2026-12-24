"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { encryptJson, decryptJson } = require("../server/crypto");
const { Store } = require("../server/store");

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "osp-test-"));
process.env.OSP_DATA_DIR = dataDir;
process.env.PORT = "3791";
process.env.OSP_NO_RESTART = "1";

const { start, store } = require("../server/index");

function cookieFrom(response) {
  const raw = response.headers.get("set-cookie") || "";
  return raw.split(";")[0];
}

async function json(pathname, options = {}) {
  const response = await fetch(`http://127.0.0.1:3791${pathname}`, options);
  const body = await response.json();
  return { response, body };
}

describe("crypto", () => {
  it("encrypts and decrypts JSON with a password", () => {
    const payload = { hello: "osp", n: 7 };
    const encrypted = encryptJson(payload, "tajnehaslo");
    assert.notEqual(encrypted.toString("utf8").includes("tajnehaslo"), true);
    assert.deepEqual(decryptJson(encrypted, "tajnehaslo"), payload);
    assert.throws(() => decryptJson(encrypted, "zlehaslo"));
  });
});

describe("store", () => {
  it("persists encrypted vault data", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "osp-store-"));
    const local = new Store(dir);
    local.setup("OSP Test", "haslo1234");
    local.state.members.push({ id: 1, lastName: "Kowalski" });
    local.persist();
    const raw = fs.readFileSync(path.join(dir, "osp.vault"));
    assert.equal(raw.includes(Buffer.from("Kowalski")), false);
    const again = new Store(dir);
    again.unlock("haslo1234");
    assert.equal(again.state.members[0].lastName, "Kowalski");
  });
});

describe("http api", () => {
  let server;
  let cookie;

  before(async () => {
    server = start();
    await new Promise((resolve) => server.once("listening", resolve));
  });

  after(async () => {
    store.lock();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("sets up, unlocks and serves the dashboard", async () => {
    const setup = await json("/api/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unitName: "OSP Lipinki", password: "haslo1234" }),
    });
    assert.equal(setup.response.status, 200);
    cookie = cookieFrom(setup.response);

    const member = await json("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        firstName: "Jan",
        lastName: "Nowak",
        functions: ["Strażak"],
        medicalExamUntil: "2026-12-30",
      }),
    });
    assert.equal(member.body.lastName, "Nowak");

    const task = await json("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ title: "Sprawdzić autopompę" }),
    });
    assert.equal(task.body.title, "Sprawdzić autopompę");

    const item = await json("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ name: "Radiotelefon" }),
    });
    assert.match(item.body.code, /^\d{6}$/);

    const failure = await json("/api/failures", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        inventoryId: item.body.id,
        description: "Brak ładowania",
        reporterMemberId: member.body.id,
      }),
    });
    assert.equal(failure.body.resolved, false);
    assert.equal(failure.body.reporterMemberId, member.body.id);

    const second = await json("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ firstName: "Anna", lastName: "Kowalska", functions: ["Strażak"] }),
    });
    const assigned = await json(`/api/inventory/${item.body.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ assignedMemberIds: [member.body.id, second.body.id] }),
    });
    assert.deepEqual(assigned.body.assignedMemberIds, [member.body.id, second.body.id]);

    const incident = await json("/api/incidents", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        name: "Pożar trawy",
        type: "P",
        location: "Lipinki",
        participantIds: [member.body.id],
      }),
    });
    assert.equal(incident.body.type, "P");
    assert.match(incident.body.number, /^\d{4}\/\d{3}$/);

    const dash = await json("/api/dashboard", { headers: { cookie } });
    assert.equal(dash.body.unitName, "OSP Lipinki");
    assert.equal(dash.body.tasks.length, 1);
    assert.equal(dash.body.failures.length, 1);
    assert.equal(dash.body.medical.length, 1);

    const qr = await fetch(`http://127.0.0.1:3791/api/inventory/${item.body.id}/qr`, { headers: { cookie } });
    assert.equal(qr.status, 200);
    assert.equal(qr.headers.get("content-type"), "image/png");

    const backup = await fetch("http://127.0.0.1:3791/api/backup/download", { headers: { cookie } });
    assert.equal(backup.status, 200);
    const backupBytes = Buffer.from(await backup.arrayBuffer());
    assert.equal(backupBytes.subarray(0, 9).toString(), "OSPVAULT1");

    const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), "osp-backup-"));
    const saved = await json("/api/backup/run", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ backupPath: backupDir }),
    });
    assert.equal(saved.response.status, 200);
    assert.equal(fs.existsSync(saved.body.path), true);

    await json("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ title: "Zadanie do skasowania przez restore" }),
    });
    const restoreBody = new FormData();
    restoreBody.append("backup", new Blob([backupBytes]), "kopia.ospbak");
    restoreBody.append("password", "haslo1234");
    const restored = await fetch("http://127.0.0.1:3791/api/backup/restore", {
      method: "POST",
      headers: { cookie },
      body: restoreBody,
    });
    assert.equal(restored.status, 200);
    const tasks = await json("/api/tasks", { headers: { cookie } });
    assert.equal(tasks.body.some((item) => item.title === "Zadanie do skasowania przez restore"), false);
    fs.rmSync(backupDir, { recursive: true, force: true });
  });

  it("rejects failure reports without a reporter", async () => {
    const inventory = await json("/api/inventory", { headers: { cookie } });
    const result = await json("/api/failures", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        inventoryId: inventory.body[0].id,
        description: "Uwaga",
      }),
    });
    assert.equal(result.response.status, 400);
  });

  it("accepts a failure report with only the reporter name selected", async () => {
    const inventory = await json("/api/inventory", { headers: { cookie } });
    const members = await json("/api/members", { headers: { cookie } });
    const result = await json("/api/failures", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        inventoryId: inventory.body[0].id,
        description: "Uwaga bez podpisu",
        reporterMemberId: members.body[0].id,
      }),
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.signature, undefined);
  });
});
