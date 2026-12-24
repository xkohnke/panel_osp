"use strict";

const fs = require("fs");
const path = require("path");
const { encryptJson, decryptJson } = require("./crypto");
const { emptyState } = require("./defaults");

const VAULT_MAGIC = Buffer.from("OSPVAULT1");

function vaultLooksValid(vaultPath) {
  if (!fs.existsSync(vaultPath)) return false;
  try {
    const fd = fs.openSync(vaultPath, "r");
    const header = Buffer.alloc(VAULT_MAGIC.length);
    const bytes = fs.readSync(fd, header, 0, VAULT_MAGIC.length, 0);
    fs.closeSync(fd);
    return bytes === VAULT_MAGIC.length && header.equals(VAULT_MAGIC);
  } catch {
    return false;
  }
}

class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.vaultPath = path.join(dataDir, "osp.vault");
    this.metaPath = path.join(dataDir, "meta.json");
    this.state = null;
    this.password = null;
  }

  ensureDir() {
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  isInitialized() {
    return vaultLooksValid(this.vaultPath);
  }

  vaultPresent() {
    return fs.existsSync(this.vaultPath);
  }

  removeVaultFiles() {
    for (const file of [this.vaultPath, `${this.vaultPath}.tmp`, this.metaPath]) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  }

  reset() {
    this.lock();
    this.removeVaultFiles();
  }

  isUnlocked() {
    return Boolean(this.state && this.password);
  }

  readMeta() {
    if (!fs.existsSync(this.metaPath)) {
      return { unitName: "Ochotnicza Straż Pożarna" };
    }
    try {
      return JSON.parse(fs.readFileSync(this.metaPath, "utf8"));
    } catch {
      return { unitName: "Ochotnicza Straż Pożarna" };
    }
  }

  writeMeta(meta) {
    this.ensureDir();
    fs.writeFileSync(this.metaPath, JSON.stringify(meta, null, 2));
  }

  setup(unitName, password) {
    if (this.isInitialized()) {
      throw new Error("Aplikacja jest już skonfigurowana.");
    }
    this.removeVaultFiles();
    if (!password || String(password).length < 8) {
      throw new Error("Hasło musi mieć co najmniej 8 znaków.");
    }
    this.ensureDir();
    this.state = emptyState(unitName);
    this.password = password;
    this.normalizeSettings();
    this.writeMeta({ unitName: this.state.unitName });
    this.persist();
  }

  unlock(password) {
    if (!this.isInitialized()) {
      throw new Error("Aplikacja nie została jeszcze skonfigurowana.");
    }
    const buffer = fs.readFileSync(this.vaultPath);
    this.state = decryptJson(buffer, password);
    this.password = password;
    this.normalizeAssignments();
    this.normalizeSettings();
    this.writeMeta({ unitName: this.state.unitName });
  }

  normalizeSettings() {
    if (!this.state) return;
    if (!this.state.settings || typeof this.state.settings !== "object") {
      this.state.settings = emptyState(this.state.unitName).settings;
    }
    if (typeof this.state.settings.logo !== "string") this.state.settings.logo = "";
    if (!this.state.settings.logoUpdatedAt) this.state.settings.logoUpdatedAt = null;
    if (typeof this.state.settings.equivalentFormHtml !== "string") this.state.settings.equivalentFormHtml = "";
    if (this.state.settings.equivalentTemplateVersion !== 2) {
      this.state.settings.equivalentFormHtml = "";
      this.state.settings.equivalentTemplateVersion = 2;
    }
  }

  normalizeAssignments() {
    if (!this.state || !Array.isArray(this.state.inventory)) return;
    for (const item of this.state.inventory) {
      const ids = Array.isArray(item.assignedMemberIds)
        ? item.assignedMemberIds
        : item.assignedMemberId
          ? [item.assignedMemberId]
          : [];
      item.assignedMemberIds = [...new Set(ids.map(Number).filter((id) => Number.isFinite(id) && id > 0))];
      delete item.assignedMemberId;
    }
    if (Array.isArray(this.state.members)) {
      for (const member of this.state.members) {
        member.equipmentIds = this.state.inventory
          .filter((item) => item.assignedMemberIds.includes(member.id))
          .map((item) => item.id);
      }
    }
  }

  lock() {
    this.state = null;
    this.password = null;
  }

  persist() {
    if (!this.isUnlocked()) {
      throw new Error("Magazyn danych jest zablokowany.");
    }
    this.ensureDir();
    const encrypted = encryptJson(this.state, this.password);
    const tmp = `${this.vaultPath}.tmp`;
    fs.writeFileSync(tmp, encrypted);
    fs.renameSync(tmp, this.vaultPath);
    this.writeMeta({ unitName: this.state.unitName });
  }

  exportBackup() {
    if (!this.isUnlocked()) {
      throw new Error("Magazyn danych jest zablokowany.");
    }
    return encryptJson(
      {
        kind: "osp-backup",
        exportedAt: new Date().toISOString(),
        state: this.state,
      },
      this.password
    );
  }

  importBackup(buffer, password) {
    const payload = decryptJson(buffer, password);
    const state = payload && payload.kind === "osp-backup" ? payload.state : payload;
    if (!state || !Array.isArray(state.members) || !Array.isArray(state.inventory)) {
      throw new Error("Plik kopii zapasowej ma nieprawidłową strukturę.");
    }
    this.state = state;
    this.password = password;
    this.normalizeAssignments();
    this.normalizeSettings();
    this.persist();
  }

  changePassword(currentPassword, nextPassword) {
    if (!this.isUnlocked()) {
      throw new Error("Magazyn danych jest zablokowany.");
    }
    if (currentPassword !== this.password) {
      throw new Error("Obecne hasło jest nieprawidłowe.");
    }
    if (!nextPassword || String(nextPassword).length < 8) {
      throw new Error("Nowe hasło musi mieć co najmniej 8 znaków.");
    }
    this.password = nextPassword;
    this.persist();
  }

  nextId(kind) {
    const id = this.state.counters[kind]++;
    return id;
  }

  nextInventoryCode() {
    const used = new Set(this.state.inventory.map((item) => item.code));
    let n = 100001;
    while (used.has(String(n))) n += 1;
    return String(n);
  }

  nextIncidentNumber() {
    const year = new Date().getFullYear();
    const prefix = `${year}/`;
    const nums = this.state.incidents
      .map((item) => item.number)
      .filter((value) => String(value).startsWith(prefix))
      .map((value) => Number(String(value).slice(prefix.length)))
      .filter((value) => Number.isFinite(value));
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    return `${prefix}${String(next).padStart(3, "0")}`;
  }
}

module.exports = { Store };
