"use strict";

const DEFAULT_EQUIVALENT_HTML = `<!DOCTYPE html>
<html lang="pl">
  <head>
    <meta charset="UTF-8" />
    <title>Wniosek o ekwiwalent</title>
    <style>
      body { font-family: "Times New Roman", serif; color: #111; margin: 24px; }
      h1 { text-align: center; font-size: 22px; margin-bottom: 4px; }
      h2 { text-align: center; font-size: 16px; font-weight: normal; margin-top: 0; }
      table { width: 100%; border-collapse: collapse; margin: 16px 0; }
      th, td { border: 1px solid #333; padding: 6px; text-align: left; vertical-align: top; }
      label { display: block; margin-top: 10px; font-weight: bold; }
      input, textarea { width: 100%; box-sizing: border-box; font: inherit; padding: 4px; }
      .sign { display: flex; justify-content: space-between; margin-top: 36px; }
      .sign div { width: 40%; text-align: center; border-top: 1px solid #333; padding-top: 6px; }
    </style>
  </head>
  <body>
    <h1>Wniosek o wypłatę ekwiwalentu</h1>
    <h2>{{unitName}}</h2>
    <label>Imię i nazwisko wnioskodawcy</label>
    <input name="applicantName" />
    <label>Adres zamieszkania</label>
    <input name="applicantAddress" />
    <label>Numer akcji</label>
    <input name="incidentNumber" value="{{incidentNumber}}" />
    <label>Nazwa zdarzenia</label>
    <input name="incidentName" value="{{incidentName}}" />
    <label>Rodzaj</label>
    <input name="incidentType" value="{{incidentTypeLabel}}" />
    <label>Miejsce zdarzenia</label>
    <input name="location" value="{{location}}" />
    <label>Data zdarzenia</label>
    <input name="date" value="{{date}}" />
    <label>Godzina wyjazdu</label>
    <input name="departureTime" value="{{departureTime}}" />
    <label>Godzina powrotu</label>
    <input name="returnTime" value="{{returnTime}}" />
    <label>Opis udziału</label>
    <textarea name="description">{{description}}</textarea>
    <label>Uczestnicy</label>
    <textarea name="participants">{{participants}}</textarea>
    <label>Liczba godzin</label>
    <input name="hours" />
    <label>Numer rachunku bankowego</label>
    <input name="bankAccount" />
    <div class="sign">
      <div>Podpis wnioskodawcy</div>
      <div>Podpis naczelnika</div>
    </div>
  </body>
</html>
`;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function sanitizeTemplate(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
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
  const filled = applyPlaceholders(source, equivalentValues(state, incident));
  const toolbar = `
    <div class="osp-print-bar" style="position:sticky;top:0;background:#fff;padding:8px 0 12px;border-bottom:1px solid #ccc;margin-bottom:16px;font-family:Segoe UI,sans-serif">
      <button type="button" onclick="window.print()" style="padding:8px 14px;font:inherit;cursor:pointer">Drukuj</button>
      <span style="margin-left:8px;color:#444">Uzupełnij pola i wydrukuj wniosek.</span>
    </div>
    <style>@media print { .osp-print-bar { display: none !important; } }</style>
  `;
  if (/<body[^>]*>/i.test(filled)) {
    return filled.replace(/<body[^>]*>/i, (match) => `${match}${toolbar}`);
  }
  return `<!DOCTYPE html><html lang="pl"><head><meta charset="UTF-8" /><title>Wniosek o ekwiwalent</title></head><body>${toolbar}${filled}</body></html>`;
}

module.exports = {
  DEFAULT_EQUIVALENT_HTML,
  sanitizeTemplate,
  applyPlaceholders,
  equivalentValues,
  renderEquivalentForm,
};
