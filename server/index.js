"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const QRCode = require("qrcode");
const { Store } = require("./store");
const { MEMBER_FUNCTIONS, INCIDENT_TYPES, PREDEFINED_TRAININGS } = require("./defaults");
const { publicBaseUrls, lanCandidates, reachableLanCandidates, lanAccessInfo, qrBaseUrl, normalizeHost } = require("./network");
const { DEFAULT_EQUIVALENT_HTML, renderEquivalentForm } = require("./equivalent");
const { writeBackupFile } = require("./backup");
const update = require("./update");
const {
  detectImageMime,
  writePublicIcon,
  clearPublicIcon,
  readPublicIcon,
  syncPublicIconFromState,
  defaultIcon,
} = require("./icon");

const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = process.env.OSP_DATA_DIR || path.join(ROOT, "data");
const PORT = Number(process.env.PORT || process.env.OSP_PORT || 3780);
const HOST = process.env.OSP_HOST || "0.0.0.0";

const store = new Store(DATA_DIR);
const sessions = new Map();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(ROOT, "public")));

function parseCookies(header) {
  const out = {};
  String(header || "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((part) => {
      const idx = part.indexOf("=");
      if (idx === -1) return;
      out[part.slice(0, idx)] = decodeURIComponent(part.slice(idx + 1));
    });
  return out;
}

function createSession() {
  const token = crypto.randomBytes(24).toString("hex");
  sessions.set(token, { createdAt: Date.now() });
  return token;
}

function requireUnlock(req, res, next) {
  const token = parseCookies(req.headers.cookie).osp_session;
  if (!store.isUnlocked() || !token || !sessions.has(token)) {
    res.status(401).json({ error: "Aplikacja jest zablokowana." });
    return;
  }
  next();
}

function sendError(res, error, status = 400) {
  res.status(status).json({ error: error.message || String(error) });
}

function isLocalRequest(req) {
  const address = String(req.socket.remoteAddress || "");
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function memberPublic(member) {
  return member;
}

function isDeceased(member) {
  return Boolean(member && Array.isArray(member.functions) && member.functions.includes("Zmarli"));
}

function participantIdsForSave(ids, existingIds = []) {
  const requested = uniqueMemberIds(ids);
  const existing = new Set(uniqueMemberIds(existingIds));
  const kept = [];
  for (const id of requested) {
    const member = store.state.members.find((entry) => entry.id === id);
    if (!member) continue;
    if (isDeceased(member) && !existing.has(id)) {
      throw new Error("Członek z funkcją Zmarli nie może być uczestnikiem akcji.");
    }
    kept.push(id);
  }
  for (const id of existing) {
    const member = store.state.members.find((entry) => entry.id === id);
    if (isDeceased(member) && !kept.includes(id)) kept.push(id);
  }
  return kept;
}

function uniqueMemberIds(ids) {
  return [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((id) => Number.isFinite(id) && id > 0))];
}

function syncInventoryAssignments(item, memberIds) {
  item.assignedMemberIds = uniqueMemberIds(memberIds).filter((id) =>
    store.state.members.some((member) => member.id === id)
  );
  delete item.assignedMemberId;
  store.state.members.forEach((member) => {
    member.equipmentIds = member.equipmentIds.filter((itemId) => itemId !== item.id);
    if (item.assignedMemberIds.includes(member.id)) member.equipmentIds.push(item.id);
  });
}

function currentAppIcon() {
  return readPublicIcon(DATA_DIR) || defaultIcon();
}

function iconStatus() {
  const icon = readPublicIcon(DATA_DIR);
  return {
    hasLogo: Boolean(icon),
    logoUpdatedAt: icon ? icon.updatedAt : null,
  };
}

function sendAppIcon(res) {
  const icon = currentAppIcon();
  res.setHeader("Content-Type", icon.mime);
  res.setHeader("Cache-Control", "no-store");
  res.send(icon.buffer);
}

function currentQrBase(req) {
  return qrBaseUrl({
    port: PORT,
    configuredHost: store.isUnlocked() ? store.state.settings.lanHost : "",
    requestHost: req && req.headers ? req.headers.host : "",
  });
}

function dashboardPayload() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const horizon = new Date(today);
  horizon.setDate(horizon.getDate() + 90);

  const medical = store.state.members
    .filter((member) => member.medicalExamUntil && !member.functions.includes("Zmarli"))
    .map((member) => {
      const until = new Date(member.medicalExamUntil);
      const days = Math.round((until - today) / 86400000);
      return {
        memberId: member.id,
        name: `${member.lastName} ${member.firstName}`,
        medicalExamUntil: member.medicalExamUntil,
        days,
        overdue: days < 0,
      };
    })
    .filter((item) => item.days <= 90)
    .sort((a, b) => a.days - b.days);

  const tasks = store.state.tasks
    .slice()
    .sort((a, b) => Number(a.done) - Number(b.done) || String(a.dueDate || "").localeCompare(String(b.dueDate || "")));

  const failures = store.state.failures
    .filter((item) => !item.resolved)
    .map((item) => {
      const equipment = store.state.inventory.find((entry) => entry.id === item.inventoryId);
      const reporter = store.state.members.find((entry) => entry.id === item.reporterMemberId);
      return {
        ...item,
        equipmentName: equipment ? equipment.name : "Usunięty sprzęt",
        equipmentCode: equipment ? equipment.code : "",
        reporterName: reporter ? `${reporter.lastName} ${reporter.firstName}` : "Nieznany",
      };
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  return {
    unitName: store.state.unitName,
    medical,
    tasks,
    failures,
    counts: {
      members: store.state.members.length,
      incidents: store.state.incidents.length,
      inventory: store.state.inventory.length,
      openFailures: failures.length,
    },
  };
}

app.get("/api/status", (req, res) => {
  const meta = store.readMeta();
  res.json({
    initialized: store.isInitialized(),
    vaultPresent: store.vaultPresent(),
    canReset: isLocalRequest(req),
    unlocked: store.isUnlocked() && sessions.has(parseCookies(req.headers.cookie).osp_session),
    unitName: store.isUnlocked() ? store.state.unitName : meta.unitName,
    ...iconStatus(),
    port: PORT,
    lanUrls: lanAccessInfo(PORT, "").lanUrls,
    functions: MEMBER_FUNCTIONS,
    incidentTypes: INCIDENT_TYPES,
    trainings: PREDEFINED_TRAININGS,
  });
});

app.post("/api/setup", (req, res) => {
  try {
    store.setup(req.body.unitName, req.body.password);
    clearPublicIcon(DATA_DIR);
    const token = createSession();
    res.setHeader("Set-Cookie", `osp_session=${token}; HttpOnly; Path=/; SameSite=Lax`);
    res.json({ ok: true, unitName: store.state.unitName });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/unlock", (req, res) => {
  try {
    store.unlock(req.body.password);
    syncPublicIconFromState(DATA_DIR, store.state);
    const token = createSession();
    res.setHeader("Set-Cookie", `osp_session=${token}; HttpOnly; Path=/; SameSite=Lax`);
    res.json({ ok: true, unitName: store.state.unitName });
  } catch (error) {
    sendError(res, error, 401);
  }
});

app.post("/api/setup/reset", (req, res) => {
  if (!isLocalRequest(req)) {
    res.status(403).json({ error: "Reset danych jest możliwy tylko na komputerze jednostki." });
    return;
  }
  sessions.clear();
  store.reset();
  clearPublicIcon(DATA_DIR);
  res.setHeader("Set-Cookie", "osp_session=; HttpOnly; Path=/; Max-Age=0");
  res.json({ ok: true });
});

app.post("/api/lock", (req, res) => {
  const token = parseCookies(req.headers.cookie).osp_session;
  if (token) sessions.delete(token);
  store.lock();
  res.setHeader("Set-Cookie", "osp_session=; HttpOnly; Path=/; Max-Age=0");
  res.json({ ok: true });
});

app.get("/api/dashboard", requireUnlock, (req, res) => {
  res.json(dashboardPayload());
});

app.get("/api/members", requireUnlock, (req, res) => {
  const fn = req.query.function;
  let members = store.state.members.slice();
  if (fn) {
    members = members.filter((member) => member.functions.includes(fn));
  }
  members.sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, "pl"));
  res.json(members.map(memberPublic));
});

app.post("/api/members", requireUnlock, (req, res) => {
  try {
    const firstName = String(req.body.firstName || "").trim();
    const lastName = String(req.body.lastName || "").trim();
    if (!firstName || !lastName) {
      throw new Error("Imię i nazwisko są wymagane.");
    }
    const functions = Array.isArray(req.body.functions) && req.body.functions.length
      ? req.body.functions.filter((item) => MEMBER_FUNCTIONS.includes(item))
      : ["Zwyczajny"];
    const member = {
      id: store.nextId("member"),
      firstName,
      lastName,
      functions,
      pesel: String(req.body.pesel || "").trim(),
      birthDate: req.body.birthDate || "",
      address: String(req.body.address || "").trim(),
      phone: String(req.body.phone || "").trim(),
      email: String(req.body.email || "").trim(),
      joinDate: req.body.joinDate || "",
      photo: "",
      feePaid: Boolean(req.body.feePaid),
      feeYear: req.body.feeYear || new Date().getFullYear(),
      medicalExamUntil: req.body.medicalExamUntil || "",
      trainings: [],
      equipmentIds: [],
      notes: String(req.body.notes || "").trim(),
    };
    store.state.members.push(member);
    store.persist();
    res.json(member);
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/members/:id", requireUnlock, (req, res) => {
  const member = store.state.members.find((item) => item.id === Number(req.params.id));
  if (!member) {
    res.status(404).json({ error: "Nie znaleziono członka." });
    return;
  }
  res.json(member);
});

app.put("/api/members/:id", requireUnlock, (req, res) => {
  try {
    const member = store.state.members.find((item) => item.id === Number(req.params.id));
    if (!member) {
      res.status(404).json({ error: "Nie znaleziono członka." });
      return;
    }
    const fields = [
      "firstName",
      "lastName",
      "pesel",
      "birthDate",
      "address",
      "phone",
      "email",
      "joinDate",
      "feeYear",
      "medicalExamUntil",
      "notes",
    ];
    for (const field of fields) {
      if (req.body[field] !== undefined) member[field] = req.body[field];
    }
    if (req.body.feePaid !== undefined) member.feePaid = Boolean(req.body.feePaid);
    if (Array.isArray(req.body.functions)) {
      member.functions = req.body.functions.filter((item) => MEMBER_FUNCTIONS.includes(item));
    }
    if (Array.isArray(req.body.equipmentIds)) {
      member.equipmentIds = req.body.equipmentIds.map(Number);
    }
    store.persist();
    res.json(member);
  } catch (error) {
    sendError(res, error);
  }
});

app.delete("/api/members/:id", requireUnlock, (req, res) => {
  const id = Number(req.params.id);
  store.state.members = store.state.members.filter((item) => item.id !== id);
  store.state.incidents.forEach((incident) => {
    incident.participantIds = incident.participantIds.filter((memberId) => memberId !== id);
  });
  store.state.inventory.forEach((item) => {
    item.assignedMemberIds = (item.assignedMemberIds || []).filter((memberId) => memberId !== id);
  });
  store.persist();
  res.json({ ok: true });
});

app.post("/api/members/:id/photo", requireUnlock, upload.single("photo"), (req, res) => {
  try {
    const member = store.state.members.find((item) => item.id === Number(req.params.id));
    if (!member) {
      res.status(404).json({ error: "Nie znaleziono członka." });
      return;
    }
    if (!req.file) throw new Error("Nie przesłano zdjęcia.");
    if (!/^image\/(jpeg|png|webp|gif)$/.test(req.file.mimetype)) {
      throw new Error("Dozwolone są zdjęcia JPG, PNG, WEBP lub GIF.");
    }
    member.photo = `data:${req.file.mimetype};base64,${req.file.buffer.toString("base64")}`;
    store.persist();
    res.json({ photo: member.photo });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/members/:id/trainings", requireUnlock, (req, res) => {
  try {
    const member = store.state.members.find((item) => item.id === Number(req.params.id));
    if (!member) {
      res.status(404).json({ error: "Nie znaleziono członka." });
      return;
    }
    const name = String(req.body.name || "").trim();
    if (!name) throw new Error("Wybierz szkolenie.");
    const training = {
      id: store.nextId("training"),
      name,
      validUntil: req.body.validUntil || "",
    };
    member.trainings.push(training);
    store.persist();
    res.json(training);
  } catch (error) {
    sendError(res, error);
  }
});

app.delete("/api/members/:id/trainings/:trainingId", requireUnlock, (req, res) => {
  const member = store.state.members.find((item) => item.id === Number(req.params.id));
  if (!member) {
    res.status(404).json({ error: "Nie znaleziono członka." });
    return;
  }
  member.trainings = member.trainings.filter((item) => item.id !== Number(req.params.trainingId));
  store.persist();
  res.json({ ok: true });
});

app.get("/api/tasks", requireUnlock, (req, res) => {
  res.json(store.state.tasks);
});

app.post("/api/tasks", requireUnlock, (req, res) => {
  try {
    const title = String(req.body.title || "").trim();
    if (!title) throw new Error("Treść zadania jest wymagana.");
    const task = {
      id: store.nextId("task"),
      title,
      dueDate: req.body.dueDate || "",
      done: false,
      createdAt: new Date().toISOString(),
    };
    store.state.tasks.push(task);
    store.persist();
    res.json(task);
  } catch (error) {
    sendError(res, error);
  }
});

app.put("/api/tasks/:id", requireUnlock, (req, res) => {
  const task = store.state.tasks.find((item) => item.id === Number(req.params.id));
  if (!task) {
    res.status(404).json({ error: "Nie znaleziono zadania." });
    return;
  }
  if (req.body.title !== undefined) task.title = String(req.body.title).trim();
  if (req.body.dueDate !== undefined) task.dueDate = req.body.dueDate;
  if (req.body.done !== undefined) task.done = Boolean(req.body.done);
  store.persist();
  res.json(task);
});

app.delete("/api/tasks/:id", requireUnlock, (req, res) => {
  store.state.tasks = store.state.tasks.filter((item) => item.id !== Number(req.params.id));
  store.persist();
  res.json({ ok: true });
});

app.get("/api/incidents", requireUnlock, (req, res) => {
  const incidents = store.state.incidents
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id);
  res.json(incidents);
});

app.post("/api/incidents", requireUnlock, (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    if (!name) throw new Error("Nazwa zdarzenia jest wymagana.");
    const type = INCIDENT_TYPES[req.body.type] ? req.body.type : "MZ";
    const incident = {
      id: store.nextId("incident"),
      number: store.nextIncidentNumber(),
      name,
      type,
      location: String(req.body.location || "").trim(),
      date: req.body.date || new Date().toISOString().slice(0, 10),
      departureTime: req.body.departureTime || "",
      returnTime: req.body.returnTime || "",
      description: String(req.body.description || "").trim(),
      participantIds: participantIdsForSave(req.body.participantIds),
    };
    store.state.incidents.push(incident);
    store.persist();
    res.json(incident);
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/incidents/:id", requireUnlock, (req, res) => {
  const incident = store.state.incidents.find((item) => item.id === Number(req.params.id));
  if (!incident) {
    res.status(404).json({ error: "Nie znaleziono zdarzenia." });
    return;
  }
  res.json(incident);
});

app.put("/api/incidents/:id", requireUnlock, (req, res) => {
  try {
    const incident = store.state.incidents.find((item) => item.id === Number(req.params.id));
    if (!incident) {
      res.status(404).json({ error: "Nie znaleziono zdarzenia." });
      return;
    }
    ["name", "location", "date", "departureTime", "returnTime", "description"].forEach((field) => {
      if (req.body[field] !== undefined) incident[field] = req.body[field];
    });
    if (req.body.type && INCIDENT_TYPES[req.body.type]) incident.type = req.body.type;
    if (Array.isArray(req.body.participantIds)) {
      incident.participantIds = participantIdsForSave(req.body.participantIds, incident.participantIds);
    }
    store.persist();
    res.json(incident);
  } catch (error) {
    sendError(res, error);
  }
});

app.delete("/api/incidents/:id", requireUnlock, (req, res) => {
  store.state.incidents = store.state.incidents.filter((item) => item.id !== Number(req.params.id));
  store.persist();
  res.json({ ok: true });
});

app.get("/api/inventory", requireUnlock, (req, res) => {
  res.json(store.state.inventory.slice().sort((a, b) => a.code.localeCompare(b.code)));
});

app.post("/api/inventory", requireUnlock, (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    if (!name) throw new Error("Nazwa wyposażenia jest wymagana.");
    const item = {
      id: store.nextId("inventory"),
      code: store.nextInventoryCode(),
      name,
      category: String(req.body.category || "").trim(),
      description: String(req.body.description || "").trim(),
      assignedMemberIds: [],
      createdAt: new Date().toISOString(),
    };
    store.state.inventory.push(item);
    const initialIds = req.body.assignedMemberIds !== undefined
      ? req.body.assignedMemberIds
      : req.body.assignedMemberId
        ? [req.body.assignedMemberId]
        : [];
    syncInventoryAssignments(item, initialIds);
    store.persist();
    res.json(item);
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/inventory/code/:code", requireUnlock, (req, res) => {
  const item = store.state.inventory.find((entry) => entry.code === String(req.params.code));
  if (!item) {
    res.status(404).json({ error: "Nie znaleziono wyposażenia." });
    return;
  }
  res.json(item);
});

app.get("/api/inventory/:id", requireUnlock, (req, res) => {
  const item = store.state.inventory.find((entry) => entry.id === Number(req.params.id));
  if (!item) {
    res.status(404).json({ error: "Nie znaleziono wyposażenia." });
    return;
  }
  res.json(item);
});

app.put("/api/inventory/:id", requireUnlock, (req, res) => {
  const item = store.state.inventory.find((entry) => entry.id === Number(req.params.id));
  if (!item) {
    res.status(404).json({ error: "Nie znaleziono wyposażenia." });
    return;
  }
  ["name", "category", "description"].forEach((field) => {
    if (req.body[field] !== undefined) item[field] = req.body[field];
  });
  if (req.body.assignedMemberIds !== undefined) {
    syncInventoryAssignments(item, req.body.assignedMemberIds);
  } else if (req.body.addMemberId) {
    syncInventoryAssignments(item, [...(item.assignedMemberIds || []), Number(req.body.addMemberId)]);
  } else if (req.body.removeMemberId) {
    syncInventoryAssignments(
      item,
      (item.assignedMemberIds || []).filter((id) => id !== Number(req.body.removeMemberId))
    );
  } else if (req.body.assignedMemberId !== undefined) {
    syncInventoryAssignments(item, req.body.assignedMemberId ? [req.body.assignedMemberId] : []);
  }
  store.persist();
  res.json(item);
});

app.delete("/api/inventory/:id", requireUnlock, (req, res) => {
  const id = Number(req.params.id);
  store.state.inventory = store.state.inventory.filter((item) => item.id !== id);
  store.state.members.forEach((member) => {
    member.equipmentIds = member.equipmentIds.filter((itemId) => itemId !== id);
  });
  store.persist();
  res.json({ ok: true });
});

app.get("/api/inventory/:id/qr", requireUnlock, async (req, res) => {
  try {
    const item = store.state.inventory.find((entry) => entry.id === Number(req.params.id));
    if (!item) {
      res.status(404).json({ error: "Nie znaleziono wyposażenia." });
      return;
    }
    const url = `${currentQrBase(req)}/e/${item.code}`;
    const png = await QRCode.toBuffer(url, { type: "png", width: 320, margin: 1 });
    res.setHeader("Content-Type", "image/png");
    res.send(png);
  } catch (error) {
    sendError(res, error, 500);
  }
});

app.get("/api/failures", requireUnlock, (req, res) => {
  res.json(store.state.failures);
});

app.post("/api/failures", requireUnlock, (req, res) => {
  try {
    const inventoryId = Number(req.body.inventoryId);
    const item = store.state.inventory.find((entry) => entry.id === inventoryId);
    if (!item) throw new Error("Wybierz sprzęt.");
    const description = String(req.body.description || "").trim();
    if (!description) throw new Error("Opisz usterkę lub uwagę.");
    const reporterMemberId = Number(req.body.reporterMemberId);
    const reporter = store.state.members.find((entry) => entry.id === reporterMemberId);
    if (!reporter) throw new Error("Wskaż osobę zgłaszającą.");
    if (isDeceased(reporter)) throw new Error("Członek z funkcją Zmarli nie może zgłosić awarii sprzętu.");
    const failure = {
      id: store.nextId("failure"),
      inventoryId,
      description,
      reporterMemberId,
      createdAt: new Date().toISOString(),
      resolved: false,
    };
    store.state.failures.push(failure);
    store.persist();
    res.json(failure);
  } catch (error) {
    sendError(res, error);
  }
});

app.put("/api/failures/:id", requireUnlock, (req, res) => {
  const failure = store.state.failures.find((item) => item.id === Number(req.params.id));
  if (!failure) {
    res.status(404).json({ error: "Nie znaleziono zgłoszenia." });
    return;
  }
  if (req.body.resolved !== undefined) failure.resolved = Boolean(req.body.resolved);
  store.persist();
  res.json(failure);
});

app.get(["/app-icon", "/favicon.ico"], (req, res) => {
  sendAppIcon(res);
});

app.get("/manifest.webmanifest", (req, res) => {
  const icon = currentAppIcon();
  const meta = store.readMeta();
  const unitName = store.isUnlocked() ? store.state.unitName : meta.unitName;
  res.setHeader("Content-Type", "application/manifest+json");
  res.setHeader("Cache-Control", "no-store");
  res.json({
    name: unitName || "Panel OSP",
    short_name: "OSP",
    start_url: "/",
    display: "standalone",
    background_color: "#16110f",
    theme_color: "#c4332a",
    icons: [
      {
        src: `/app-icon?v=${encodeURIComponent(icon.updatedAt || "default")}`,
        sizes: "192x192",
        type: icon.mime,
        purpose: "any",
      },
    ],
  });
});

app.get("/api/settings", requireUnlock, (req, res) => {
  res.json({
    unitName: store.state.unitName,
    settings: store.state.settings,
    ...iconStatus(),
    ...lanAccessInfo(PORT, store.state.settings.lanHost),
    lanCandidates: reachableLanCandidates(),
    qrBaseUrl: currentQrBase(req),
    equivalentFormHtml: store.state.settings.equivalentFormHtml || DEFAULT_EQUIVALENT_HTML,
    port: PORT,
  });
});

app.put("/api/settings", requireUnlock, (req, res) => {
  try {
    if (req.body.unitName) store.state.unitName = String(req.body.unitName).trim();
    if (req.body.backupPath !== undefined) store.state.settings.backupPath = String(req.body.backupPath).trim();
    if (req.body.lanHost !== undefined) store.state.settings.lanHost = normalizeHost(req.body.lanHost);
    if (req.body.githubRepo) store.state.settings.githubRepo = String(req.body.githubRepo).trim();
    if (req.body.githubBranch) store.state.settings.githubBranch = String(req.body.githubBranch).trim();
    if (req.body.equivalentFormHtml !== undefined) {
      store.state.settings.equivalentFormHtml = String(req.body.equivalentFormHtml);
    }
    store.persist();
    res.json({ unitName: store.state.unitName, settings: store.state.settings });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/settings/logo", requireUnlock, upload.single("logo"), (req, res) => {
  try {
    if (!req.file) throw new Error("Nie przesłano logo.");
    const mime = detectImageMime(req.file.buffer);
    if (!mime) {
      throw new Error("Dozwolone są pliki JPG, PNG, WEBP lub GIF.");
    }
    const updatedAt = new Date().toISOString();
    store.state.settings.logo = `data:${mime};base64,${req.file.buffer.toString("base64")}`;
    store.state.settings.logoUpdatedAt = updatedAt;
    store.persist();
    writePublicIcon(DATA_DIR, req.file.buffer, mime, updatedAt);
    res.json({ ok: true, ...iconStatus() });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete("/api/settings/logo", requireUnlock, (req, res) => {
  store.state.settings.logo = "";
  store.state.settings.logoUpdatedAt = null;
  store.persist();
  clearPublicIcon(DATA_DIR);
  res.json({ ok: true, ...iconStatus() });
});

app.post("/api/settings/password", requireUnlock, (req, res) => {
  try {
    store.changePassword(req.body.currentPassword, req.body.nextPassword);
    res.json({ ok: true });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/backup/download", requireUnlock, (req, res) => {
  const buffer = store.exportBackup();
  const filename = `osp-backup-${new Date().toISOString().slice(0, 10)}.ospbak`;
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(buffer);
});

app.post("/api/backup/run", requireUnlock, (req, res) => {
  try {
    const target = req.body.backupPath || store.state.settings.backupPath;
    const fullPath = writeBackupFile(store, target);
    res.json({ ok: true, path: fullPath, lastBackupAt: store.state.settings.lastBackupAt });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/backup/restore", upload.single("backup"), (req, res) => {
  try {
    if (!req.file) throw new Error("Wybierz plik kopii zapasowej.");
    const password = req.body.password || store.password;
    if (!password) throw new Error("Podaj hasło kopii zapasowej.");
    store.importBackup(req.file.buffer, password);
    syncPublicIconFromState(DATA_DIR, store.state);
    const token = createSession();
    res.setHeader("Set-Cookie", `osp_session=${token}; HttpOnly; Path=/; SameSite=Lax`);
    res.json({ ok: true, unitName: store.state.unitName });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/update/status", requireUnlock, async (req, res) => {
  try {
    const branch = store.state.settings.githubBranch || "main";
    const repo = store.state.settings.githubRepo || "xkohnke/panel_osp";
    const versions = await update.appVersionStatus(update.repoRoot, repo, branch);
    let status = { branch: "", commit: versions.currentCommit, remote: "" };
    try {
      status = await update.gitStatus(update.repoRoot);
    } catch {
      // Kopia z ZIP-a nie ma repozytorium Git, ale wersję z package.json nadal można pokazać.
    }
    res.json({ ...status, ...versions, lastUpdateAt: store.state.settings.lastUpdateAt });
  } catch (error) {
    sendError(res, error, 500);
  }
});

app.post("/api/update", requireUnlock, async (req, res) => {
  try {
    const result = await update.applyUpdate(update.repoRoot, store.state.settings.githubBranch || "main");
    store.state.settings.lastUpdateAt = new Date().toISOString();
    store.persist();
    res.json({ ok: true, ...result, restart: true });
    if (process.env.OSP_NO_RESTART !== "1") {
      update.scheduleRestart();
    }
  } catch (error) {
    sendError(res, error, 500);
  }
});

app.get("/wniosek/ekwiwalent", requireUnlock, (req, res) => {
  const incidentId = Number(req.query.incidentId);
  const incident = Number.isFinite(incidentId)
    ? store.state.incidents.find((item) => item.id === incidentId)
    : null;
  const html = renderEquivalentForm(
    store.state.settings.equivalentFormHtml || DEFAULT_EQUIVALENT_HTML,
    store.state,
    incident || null
  );
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
});

app.get(["/e/:code", "/czlonkowie", "/akcje", "/inwentarz", "/ustawienia"], (req, res) => {
  res.sendFile(path.join(ROOT, "public", "index.html"));
});

function start() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const server = app.listen(PORT, HOST, () => {
    const access = lanAccessInfo(PORT, "");
    console.log(`Panel OSP działa na:`);
    console.log(`  ${access.localUrl}`);
    access.lanUrls.forEach((url) => console.log(`  ${url}`));
  });
  server.on("error", (error) => {
    if (error && error.code === "EADDRINUSE") {
      console.error(`Port ${PORT} jest już zajęty. Panel OSP może być już uruchomiony.`);
      console.error(`Otwórz http://localhost:${PORT} albo zamknij poprzednie okno i uruchom aplikację ponownie.`);
    } else {
      console.error(error && error.message ? error.message : error);
    }
    if (require.main === module) {
      process.exit(1);
    }
  });
  return server;
}

if (require.main === module) {
  start();
}

module.exports = { app, start, store, PORT };
