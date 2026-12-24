"use strict";

const fs = require("fs");
const path = require("path");

function stamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function writeBackupFile(store, targetDir) {
  if (!targetDir) {
    throw new Error("Nie wskazano lokalizacji kopii zapasowej.");
  }
  fs.mkdirSync(targetDir, { recursive: true });
  const filename = `osp-backup-${stamp()}.ospbak`;
  const fullPath = path.join(targetDir, filename);
  fs.writeFileSync(fullPath, store.exportBackup());
  store.state.settings.lastBackupAt = new Date().toISOString();
  store.persist();
  return fullPath;
}

module.exports = { writeBackupFile };
