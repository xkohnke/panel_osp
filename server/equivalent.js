"use strict";

const fs = require("fs");
const path = require("path");

const DEFAULT_EQUIVALENT_HTML = fs.readFileSync(path.join(__dirname, "equivalent-template.html"), "utf8");

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function sanitizeTemplate(html) {
  return String(html || "").replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

function setInputValue(html, className, value) {
  if (!value) return html;
  const pattern = new RegExp(`(<input\\b[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*?)(/?)>`, "i");
  return html.replace(pattern, (match, start, slash) => {
    if (/\svalue\s*=/.test(start)) return match;
    return `${start} value="${escapeHtml(value)}"${slash}>`;
  });
}

function prefillIncidentFields(html, state, incident) {
  if (!incident) return html;
  const values = equivalentValues(state, incident);
  let next = setInputValue(html, "field-date", values.date);
  next = setInputValue(next, "field-event", values.incidentTypeLabel || values.incidentName);
  return next;
}

function applyPlaceholders(template, values) {
  return String(template || "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) =>
    escapeHtml(values[key] ?? "")
  );
}

function equivalentValues(state, incident) {
  const members = Array.isArray(state.members) ? state.members : [];
  const participants = (incident && Array.isArray(incident.participantIds) ? incident.participantIds : [])
    .map((id) => members.find((member) => member.id === id))
    .filter(Boolean)
    .map((member) => `${member.lastName} ${member.firstName}`);
  const type = incident ? incident.type : "";
  const typeLabels = { MZ: "Miejscowe zagrożenie", P: "Pożar", ĆW: "Ćwiczenia" };
  return {
    unitName: state.unitName || "",
    incidentNumber: incident ? incident.number : "",
    incidentName: incident ? incident.name : "",
    incidentType: type,
    incidentTypeLabel: typeLabels[type] || type,
    location: incident ? incident.location : "",
    date: incident ? incident.date : "",
    departureTime: incident ? incident.departureTime : "",
    returnTime: incident ? incident.returnTime : "",
    description: incident ? incident.description : "",
    participants: participants.join(", "),
    today: new Date().toISOString().slice(0, 10),
  };
}

function renderEquivalentForm(template, state, incident) {
  const source = sanitizeTemplate(template || DEFAULT_EQUIVALENT_HTML);
  const filled = prefillIncidentFields(applyPlaceholders(source, equivalentValues(state, incident)), state, incident);
  if (/<html[\s>]/i.test(filled)) return filled;
  return `<!DOCTYPE html><html lang="pl"><head><meta charset="UTF-8" /><title>Wniosek o ekwiwalent</title></head><body>${filled}</body></html>`;
}

module.exports = {
  DEFAULT_EQUIVALENT_HTML,
  sanitizeTemplate,
  applyPlaceholders,
  equivalentValues,
  renderEquivalentForm,
};
