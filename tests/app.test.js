"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { encryptJson, decryptJson } = require("../server/crypto");
const { Store } = require("../server/store");
const { detectImageMime } = require("../server/icon");

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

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

describe("icon", () => {
  it("detects PNG image bytes", () => {
    assert.equal(detectImageMime(TINY_PNG), "image/png");
    assert.equal(detectImageMime(Buffer.from("not-an-image")), null);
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

  it("keeps deceased members out of incident participants and failure reports", async () => {
    const deceased = await json("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ firstName: "Piotr", lastName: "Zmarły", functions: ["Zmarli"] }),
    });
    assert.equal(deceased.response.status, 200);

    const living = await json("/api/members", { headers: { cookie } });
    const firefighter = living.body.find((member) => member.functions.includes("Strażak"));
    const inventory = await json("/api/inventory", { headers: { cookie } });
    const incidents = await json("/api/incidents", { headers: { cookie } });

    const blockedParticipant = await json("/api/incidents", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        name: "Ćwiczenia",
        type: "ĆW",
        participantIds: [deceased.body.id],
      }),
    });
    assert.equal(blockedParticipant.response.status, 400);
    assert.match(blockedParticipant.body.error, /Zmarli/);

    const blockedUpdate = await json(`/api/incidents/${incidents.body[0].id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ participantIds: [firefighter.id, deceased.body.id] }),
    });
    assert.equal(blockedUpdate.response.status, 400);

    const blockedFailure = await json("/api/failures", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        inventoryId: inventory.body[0].id,
        description: "Zgłoszenie od osoby zmarłej",
        reporterMemberId: deceased.body.id,
      }),
    });
    assert.equal(blockedFailure.response.status, 400);
    assert.match(blockedFailure.body.error, /Zmarli/);

    const allowed = await json(`/api/incidents/${incidents.body[0].id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ participantIds: [firefighter.id] }),
    });
    assert.equal(allowed.response.status, 200);
    assert.deepEqual(allowed.body.participantIds, [firefighter.id]);

    const former = await json("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ firstName: "Ewa", lastName: "Lis", functions: ["Strażak"] }),
    });
    const historic = await json("/api/incidents", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ name: "Pożar lasu", type: "P", participantIds: [former.body.id] }),
    });
    assert.deepEqual(historic.body.participantIds, [former.body.id]);
    await json(`/api/members/${former.body.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ functions: ["Zmarli"] }),
    });
    const preserved = await json(`/api/incidents/${historic.body.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ participantIds: [firefighter.id] }),
    });
    assert.equal(preserved.response.status, 200);
    assert.deepEqual(preserved.body.participantIds, [firefighter.id, former.body.id]);
  });

  it("uses the unit logo as the application icon", async () => {
    const before = await fetch("http://127.0.0.1:3791/app-icon");
    assert.equal(before.status, 200);
    assert.match(before.headers.get("content-type") || "", /image\/svg\+xml/);

    const rejected = new FormData();
    rejected.append("logo", new Blob(["not-an-image"], { type: "text/plain" }), "logo.txt");
    const bad = await fetch("http://127.0.0.1:3791/api/settings/logo", {
      method: "POST",
      headers: { cookie },
      body: rejected,
    });
    assert.equal(bad.status, 400);

    const upload = new FormData();
    upload.append("logo", new Blob([TINY_PNG], { type: "image/png" }), "logo.png");
    const saved = await fetch("http://127.0.0.1:3791/api/settings/logo", {
      method: "POST",
      headers: { cookie },
      body: upload,
    });
    assert.equal(saved.status, 200);
    const savedBody = await saved.json();
    assert.equal(savedBody.hasLogo, true);
    assert.ok(savedBody.logoUpdatedAt);

    const icon = await fetch("http://127.0.0.1:3791/app-icon");
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get("content-type"), "image/png");
    const iconBytes = Buffer.from(await icon.arrayBuffer());
    assert.equal(iconBytes.equals(TINY_PNG), true);

    const favicon = await fetch("http://127.0.0.1:3791/favicon.ico");
    assert.equal(favicon.headers.get("content-type"), "image/png");

    const status = await json("/api/status");
    assert.equal(status.body.hasLogo, true);

    const manifest = await fetch("http://127.0.0.1:3791/manifest.webmanifest");
    const manifestBody = await manifest.json();
    assert.equal(manifestBody.icons[0].type, "image/png");

    await json("/api/lock", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const lockedIcon = await fetch("http://127.0.0.1:3791/app-icon");
    assert.equal(lockedIcon.headers.get("content-type"), "image/png");
    const lockedStatus = await json("/api/status");
    assert.equal(lockedStatus.body.hasLogo, true);
    assert.equal(lockedStatus.body.unlocked, false);

    const unlocked = await json("/api/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "haslo1234" }),
    });
    cookie = cookieFrom(unlocked.response);

    const backup = await fetch("http://127.0.0.1:3791/api/backup/download", { headers: { cookie } });
    const backupBytes = Buffer.from(await backup.arrayBuffer());

    const removed = await fetch("http://127.0.0.1:3791/api/settings/logo", {
      method: "DELETE",
      headers: { cookie },
    });
    assert.equal(removed.status, 200);
    const defaultIcon = await fetch("http://127.0.0.1:3791/app-icon");
    assert.match(defaultIcon.headers.get("content-type") || "", /image\/svg\+xml/);

    const restoreBody = new FormData();
    restoreBody.append("backup", new Blob([backupBytes]), "kopia.ospbak");
    restoreBody.append("password", "haslo1234");
    const restored = await fetch("http://127.0.0.1:3791/api/backup/restore", {
      method: "POST",
      headers: { cookie },
      body: restoreBody,
    });
    assert.equal(restored.status, 200);
    const restoredIcon = await fetch("http://127.0.0.1:3791/app-icon");
    assert.equal(restoredIcon.headers.get("content-type"), "image/png");
  });

  it("treats a missing vault as first launch and can reset leftover data", async () => {
    const locked = await json("/api/status");
    assert.equal(locked.body.initialized, true);
    assert.equal(locked.body.canReset, true);

    const backup = await fetch("http://127.0.0.1:3791/api/backup/download", { headers: { cookie } });
    const backupBytes = Buffer.from(await backup.arrayBuffer());

    const reset = await json("/api/setup/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(reset.response.status, 200);

    const fresh = await json("/api/status");
    assert.equal(fresh.body.initialized, false);
    assert.equal(fresh.body.unlocked, false);

    const setup = await json("/api/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unitName: "OSP Nowa", password: "nowehaslo" }),
    });
    assert.equal(setup.response.status, 200);
    cookie = cookieFrom(setup.response);

    await json("/api/lock", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const restoreBody = new FormData();
    restoreBody.append("backup", new Blob([backupBytes]), "kopia.ospbak");
    restoreBody.append("password", "haslo1234");
    const restored = await fetch("http://127.0.0.1:3791/api/backup/restore", {
      method: "POST",
      body: restoreBody,
    });
    assert.equal(restored.status, 200);
    cookie = cookieFrom(restored);
    const dash = await json("/api/dashboard", { headers: { cookie } });
    assert.equal(dash.body.unitName, "OSP Lipinki");
  });

  it("opens a fillable equivalent request from a saved HTML template", async () => {
    const incidents = await json("/api/incidents", { headers: { cookie } });
    const incident = incidents.body[0];
    const custom = "<html><body><h1>{{unitName}}</h1><input name=\"applicant\" /><p>{{incidentNumber}}</p><script>alert(1)</script></body></html>";
    const saved = await json("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ equivalentFormHtml: custom }),
    });
    assert.equal(saved.response.status, 200);

    const page = await fetch(`http://127.0.0.1:3791/wniosek/ekwiwalent?incidentId=${incident.id}`, {
      headers: { cookie },
    });
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") || "", /text\/html/);
    const html = await page.text();
    assert.match(html, /OSP Lipinki/);
    assert.match(html, new RegExp(incident.number.replace("/", "\\/")));
    assert.match(html, /<input name="applicant"/);
    assert.equal(html.includes("<script>alert(1)</script>"), true);
    assert.equal(html.includes("osp-print-bar"), false);
    assert.equal(html.includes("Uzupełnij pola i wydrukuj wniosek."), false);
  });

  it("shows the current application version and the latest GitHub version", async () => {
    const status = await json("/api/update/status", { headers: { cookie } });
    assert.equal(status.response.status, 200);
    assert.equal(status.body.currentVersion, require("../package.json").version);
    assert.match(status.body.latestVersion, /^\d+\.\d+\.\d+$/);
    assert.equal(status.body.latestError, "");
  });

  it("serves the Władysławowo equivalent request template by default", async () => {
    await json("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ equivalentFormHtml: "" }),
    });
    const incidents = await json("/api/incidents", { headers: { cookie } });
    const incident = incidents.body[0];
    const page = await fetch(`http://127.0.0.1:3791/wniosek/ekwiwalent?incidentId=${incident.id}`, {
      headers: { cookie },
    });
    const html = await page.text();
    assert.match(html, /Załącznik nr 2 do Zarządzenia nr 51\/2026/);
    assert.match(html, /Burmistrz Władysławowa/);
    assert.match(html, /Kohnke Jakub/);
    assert.match(html, /window\.OSOBY_OSP/);
    assert.match(html, /id="btn-print"/);
    assert.match(html, /class="field-date"[^>]*value="/);
    assert.match(html, /class="field-event"[^>]*value="Pożar"/);
  });
});

describe("store vault header", () => {
  it("does not treat a corrupt vault as an initialized panel", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "osp-corrupt-"));
    fs.writeFileSync(path.join(dir, "osp.vault"), "not-a-vault");
    const local = new Store(dir);
    assert.equal(local.isInitialized(), false);
    local.setup("OSP Test", "haslo1234");
    assert.equal(local.isInitialized(), true);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
