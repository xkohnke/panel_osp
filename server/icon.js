"use strict";

const fs = require("fs");
const path = require("path");

const DEFAULT_ICON_PATH = path.join(__dirname, "..", "public", "favicon.svg");

function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return "image/png";
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (buffer.slice(0, 3).toString("ascii") === "GIF") {
    return "image/gif";
  }
  if (buffer.slice(0, 4).toString("ascii") === "RIFF" && buffer.slice(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  return null;
}

function parseDataUrl(dataUrl) {
  const match = String(dataUrl || "").match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const buffer = Buffer.from(match[2], "base64");
  const mime = detectImageMime(buffer);
  if (!mime) return null;
  return { mime, buffer };
}

function iconPaths(dataDir) {
  return {
    bin: path.join(dataDir, "unit-icon.bin"),
    meta: path.join(dataDir, "unit-icon.json"),
  };
}

function writePublicIcon(dataDir, buffer, mime, updatedAt) {
  fs.mkdirSync(dataDir, { recursive: true });
  const paths = iconPaths(dataDir);
  const tmpBin = `${paths.bin}.tmp`;
  const tmpMeta = `${paths.meta}.tmp`;
  fs.writeFileSync(tmpBin, buffer);
  fs.writeFileSync(tmpMeta, JSON.stringify({ mime, updatedAt }, null, 2));
  fs.renameSync(tmpBin, paths.bin);
  fs.renameSync(tmpMeta, paths.meta);
}

function clearPublicIcon(dataDir) {
  const paths = iconPaths(dataDir);
  for (const file of [paths.bin, paths.meta, `${paths.bin}.tmp`, `${paths.meta}.tmp`]) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}

function readPublicIcon(dataDir) {
  const paths = iconPaths(dataDir);
  if (!fs.existsSync(paths.bin) || !fs.existsSync(paths.meta)) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(paths.meta, "utf8"));
    const buffer = fs.readFileSync(paths.bin);
    const mime = detectImageMime(buffer);
    if (!mime || !meta.updatedAt) return null;
    return { mime, buffer, updatedAt: meta.updatedAt };
  } catch {
    return null;
  }
}

function syncPublicIconFromState(dataDir, state) {
  const parsed = parseDataUrl(state && state.settings ? state.settings.logo : "");
  if (!parsed) {
    clearPublicIcon(dataDir);
    return null;
  }
  const updatedAt = (state.settings && state.settings.logoUpdatedAt) || new Date().toISOString();
  writePublicIcon(dataDir, parsed.buffer, parsed.mime, updatedAt);
  return { ...parsed, updatedAt };
}

function defaultIcon() {
  return {
    mime: "image/svg+xml",
    buffer: fs.readFileSync(DEFAULT_ICON_PATH),
    updatedAt: null,
  };
}

module.exports = {
  detectImageMime,
  parseDataUrl,
  writePublicIcon,
  clearPublicIcon,
  readPublicIcon,
  syncPublicIconFromState,
  defaultIcon,
};
