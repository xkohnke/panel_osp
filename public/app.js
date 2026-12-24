const state = {
  status: null,
  view: "start",
  members: [],
  selectedMemberId: null,
  memberTab: "dane",
  memberFilter: "",
  incidents: [],
  selectedIncidentId: null,
  incidentTab: "dane",
  inventory: [],
  selectedInventoryId: null,
  dashboard: null,
  settings: null,
  updateStatus: null,
  equivalentEditorMode: "visual",
  equivalentDraftHtml: null,
  message: "",
  error: "",
};

const app = document.getElementById("app");

function $(selector, root = document) {
  return root.querySelector(selector);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("pl-PL");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: options.body instanceof FormData ? options.headers : {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await response.json() : await response.blob();
  if (!response.ok) {
    throw new Error(payload.error || "Wystąpił błąd.");
  }
  return payload;
}

function setFlash(message, error = "") {
  state.message = message;
  state.error = error;
}

function currentPath() {
  return window.location.pathname;
}

function routeFromPath() {
  const path = currentPath();
  if (path.startsWith("/e/")) return "qr";
  if (path.startsWith("/czlonkowie")) return "members";
  if (path.startsWith("/akcje")) return "incidents";
  if (path.startsWith("/inwentarz")) return "inventory";
  if (path.startsWith("/ustawienia")) return "settings";
  return "start";
}

function navigate(path) {
  history.pushState({}, "", path);
  state.view = routeFromPath();
  setFlash("");
  render();
}

function memberName(member) {
  return member ? `${member.lastName} ${member.firstName}` : "—";
}

function isDeceased(member) {
  return Boolean(member && Array.isArray(member.functions) && member.functions.includes("Zmarli"));
}

function selectableMembers() {
  return state.members.filter((member) => !isDeceased(member));
}

function itemAssigneeIds(item) {
  if (Array.isArray(item.assignedMemberIds)) return item.assignedMemberIds;
  return item.assignedMemberId ? [item.assignedMemberId] : [];
}

function itemAssigneeNames(item) {
  const names = itemAssigneeIds(item)
    .map((id) => state.members.find((member) => member.id === id))
    .filter(Boolean)
    .map(memberName);
  return names.length ? names.join(", ") : "Magazyn jednostki";
}

function initials(member) {
  return `${(member.firstName || "?").slice(0, 1)}${(member.lastName || "?").slice(0, 1)}`.toUpperCase();
}

function appIconUrl() {
  const stamp = state.status?.logoUpdatedAt || "default";
  return `/app-icon?v=${encodeURIComponent(stamp)}`;
}

function brandMarkHtml() {
  if (state.status?.hasLogo) {
    return `<img class="brand-mark" src="${appIconUrl()}" alt="Logo jednostki" />`;
  }
  return `<div class="brand-mark">OSP</div>`;
}

function applyAppIcon() {
  const href = appIconUrl();
  document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach((link) => {
    link.setAttribute("href", href);
  });
}

function typeBadge(type) {
  const cls = type === "P" ? "p" : type === "ĆW" ? "cw" : "mz";
  return `<span class="badge ${cls}">${escapeHtml(type)}</span>`;
}

async function refreshStatus() {
  state.status = await api("/api/status");
  applyAppIcon();
}

async function loadDashboard() {
  state.dashboard = await api("/api/dashboard");
}

async function loadMembers() {
  const query = state.memberFilter ? `?function=${encodeURIComponent(state.memberFilter)}` : "";
  state.members = await api(`/api/members${query}`);
  if (state.selectedMemberId && !state.members.some((item) => item.id === state.selectedMemberId)) {
    state.selectedMemberId = state.members[0]?.id || null;
  }
}

async function loadAllMembers() {
  state.members = await api("/api/members");
}

async function loadIncidents() {
  state.incidents = await api("/api/incidents");
  if (state.selectedIncidentId && !state.incidents.some((item) => item.id === state.selectedIncidentId)) {
    state.selectedIncidentId = state.incidents[0]?.id || null;
  }
}

async function loadInventory() {
  state.inventory = await api("/api/inventory");
  const qrMatch = currentPath().match(/^\/e\/([^/]+)/);
  if (qrMatch) {
    const found = state.inventory.find((item) => item.code === decodeURIComponent(qrMatch[1]));
    state.selectedInventoryId = found ? found.id : null;
  } else if (state.selectedInventoryId && !state.inventory.some((item) => item.id === state.selectedInventoryId)) {
    state.selectedInventoryId = state.inventory[0]?.id || null;
  }
}

async function loadSettings() {
  state.settings = await api("/api/settings");
  try {
    state.updateStatus = await api("/api/update/status");
  } catch (error) {
    state.updateStatus = { latestError: error.message };
  }
}

function versionText(version, commit) {
  if (version && commit) return `${version} (${commit})`;
  return version || commit || "nieznana";
}

function flashHtml() {
  if (state.error) return `<div class="notice error">${escapeHtml(state.error)}</div>`;
  if (state.message) return `<div class="notice okbox">${escapeHtml(state.message)}</div>`;
  return "";
}

function renderGate() {
  const initialized = state.status?.initialized;
  app.innerHTML = `
    <div class="gate">
      <form class="gate-card" id="gate-form">
        <div class="brand">
          ${brandMarkHtml()}
          <div>
            <h1>${initialized ? "Odblokuj Panel OSP" : "Pierwsze uruchomienie"}</h1>
            <p class="muted">${initialized
              ? `${escapeHtml(state.status.unitName)}. Panel był już skonfigurowany. Wpisz hasło ustawione przy pierwszym uruchomieniu.`
              : "Ustaw nazwę jednostki i hasło szyfrujące dane. To hasło będzie potrzebne przy każdym kolejnym uruchomieniu."}</p>
          </div>
        </div>
        ${flashHtml()}
        ${initialized ? "" : `<label>Nazwa jednostki</label><input name="unitName" required placeholder="OSP Przykład" />`}
        <label>Hasło</label>
        <input name="password" type="password" required minlength="8" />
        ${initialized ? "" : `<label>Powtórz hasło</label><input name="password2" type="password" required minlength="8" />`}
        <div class="row" style="margin-top:16px">
          <button class="btn" type="submit">${initialized ? "Odblokuj" : "Utwórz i uruchom"}</button>
        </div>
        <p class="muted" style="margin-top:16px">Aplikacja będzie dostępna także z innych urządzeń w tej samej sieci lokalnej.</p>
      </form>
      ${initialized ? `
        <div class="gate-card" style="margin-top:16px">
          <h2>Nie pamiętam hasła</h2>
          <p class="muted">Możesz przywrócić kopię zapasową albo, na komputerze jednostki, usunąć lokalne dane i przeprowadzić pierwsze uruchomienie od nowa.</p>
          <form id="recover-form">
            <label>Przywróć z pliku .ospbak</label>
            <input type="file" name="backup" accept=".ospbak,application/octet-stream" required />
            <label>Hasło kopii</label>
            <input type="password" name="password" required minlength="8" />
            <button class="btn secondary" type="submit" style="margin-top:12px">Odzyskaj dane</button>
          </form>
          ${state.status?.canReset ? `
            <button class="btn danger" id="reset-btn" type="button" style="margin-top:16px">Rozpocznij od nowa</button>
          ` : `<p class="muted" style="margin-top:16px">Reset danych można wykonać tylko na komputerze jednostki.</p>`}
        </div>
      ` : ""}
    </div>
    ${footerHtml()}
  `;
  $("#gate-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    try {
      if (!initialized) {
        if (data.get("password") !== data.get("password2")) {
          throw new Error("Hasła nie są takie same.");
        }
        await api("/api/setup", {
          method: "POST",
          body: JSON.stringify({ unitName: data.get("unitName"), password: data.get("password") }),
        });
      } else {
        await api("/api/unlock", {
          method: "POST",
          body: JSON.stringify({ password: data.get("password") }),
        });
      }
      setFlash("");
      await bootApp();
    } catch (error) {
      setFlash("", error.message);
      render();
    }
  });
  const recoverForm = $("#recover-form");
  if (recoverForm) {
    recoverForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        await api("/api/backup/restore", { method: "POST", body: new FormData(event.target) });
        setFlash("Przywrócono dane z kopii zapasowej.");
        await bootApp();
      } catch (error) {
        setFlash("", error.message);
        render();
      }
    });
  }
  const resetBtn = $("#reset-btn");
  if (resetBtn) {
    resetBtn.addEventListener("click", async () => {
      if (!confirm("Usunąć lokalne dane i rozpocząć pierwsze uruchomienie od nowa? Bez kopii zapasowej nie da się ich odzyskać.")) {
        return;
      }
      try {
        await api("/api/setup/reset", { method: "POST", body: "{}" });
        setFlash("Usunięto lokalne dane. Ustaw jednostkę i nowe hasło.");
        await bootApp();
      } catch (error) {
        setFlash("", error.message);
        render();
      }
    });
  }
}

function footerHtml() {
  return `
    <footer class="app-footer">
      <span>kontakt: <a href="mailto:jakub@kohnke.pl">jakub@kohnke.pl</a></span>
      <a class="footer-github" href="https://github.com/xkohnke/" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82A7.65 7.65 0 0 1 8 3.87c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"></path>
        </svg>
        <span>github.com/xkohnke/</span>
      </a>
    </footer>
  `;
}

function navHtml() {
  const items = [
    ["/", "Start", "start"],
    ["/czlonkowie", "Członkowie", "members"],
    ["/akcje", "Akcje", "incidents"],
    ["/inwentarz", "Inwentarz", "inventory"],
    ["/ustawienia", "Ustawienia", "settings"],
  ];
  return items
    .map(([href, label, view]) => `<a href="${href}" data-nav="${href}" class="${state.view === view || (view === "inventory" && state.view === "qr") ? "active" : ""}">${label}</a>`)
    .join("");
}

function shell(content) {
  app.innerHTML = `
    <div class="shell">
      <aside class="nav">
        <div class="brand">
          ${brandMarkHtml()}
          <div>
            <strong>${escapeHtml(state.status.unitName)}</strong>
            <div class="muted">Panel jednostki</div>
          </div>
        </div>
        ${navHtml()}
        <button class="linkish" id="lock-btn">Zablokuj</button>
      </aside>
      <main class="main">
        ${flashHtml()}
        ${content}
      </main>
    </div>
    ${footerHtml()}
  `;
  document.querySelectorAll("[data-nav]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      navigate(link.getAttribute("href"));
    });
  });
  $("#lock-btn").addEventListener("click", async () => {
    await api("/api/lock", { method: "POST", body: "{}" });
    state.status.unlocked = false;
    render();
  });
}

function renderStart() {
  const dash = state.dashboard;
  shell(`
    <div class="topbar">
      <div>
        <h1>Ekran startowy</h1>
        <p class="muted">Terminy, zadania i zgłoszenia sprzętu.</p>
      </div>
    </div>
    <div class="grid-3" style="margin-bottom:16px">
      <div class="stat"><span class="muted">Członkowie</span><strong>${dash.counts.members}</strong></div>
      <div class="stat"><span class="muted">Akcje</span><strong>${dash.counts.incidents}</strong></div>
      <div class="stat"><span class="muted">Otwarte awarie</span><strong>${dash.counts.openFailures}</strong></div>
    </div>
    <div class="grid-3">
      <section class="panel">
        <h2>Zbliżające się badania lekarskie</h2>
        ${dash.medical.length ? dash.medical.map((item) => `
          <div class="plain-item">
            <div class="grow">
              <strong>${escapeHtml(item.name)}</strong>
              <div class="muted">Ważne do ${formatDate(item.medicalExamUntil)}</div>
            </div>
            <span class="badge ${item.overdue ? "overdue" : "soon"}">${item.overdue ? "po terminie" : `${item.days} dni`}</span>
          </div>
        `).join("") : `<div class="empty">Brak zbliżających się terminów.</div>`}
      </section>
      <section class="panel">
        <h2>Zadania do wykonania</h2>
        <form id="task-form" class="stack" style="margin-bottom:12px">
          <input name="title" placeholder="Nowe zadanie" required />
          <div class="row">
            <input class="grow" type="date" name="dueDate" />
            <button class="btn" type="submit">Dodaj</button>
          </div>
        </form>
        ${dash.tasks.length ? dash.tasks.map((task) => `
          <div class="plain-item">
            <input type="checkbox" data-task-done="${task.id}" ${task.done ? "checked" : ""} />
            <div class="grow">
              <strong class="task-title">${escapeHtml(task.title)}</strong>
              <div class="muted">${task.dueDate ? formatDate(task.dueDate) : "Bez terminu"}</div>
            </div>
            <button class="btn secondary" data-task-del="${task.id}">Usuń</button>
          </div>
        `).join("") : `<div class="empty">Brak zadań.</div>`}
      </section>
      <section class="panel">
        <h2>Awarie i uwagi sprzętu</h2>
        ${dash.failures.length ? dash.failures.map((item) => `
          <div class="plain-item">
            <div class="grow">
              <strong>${escapeHtml(item.equipmentName)}</strong>
              <div class="muted">${escapeHtml(item.description)}</div>
              <div class="muted">Zgłosił: ${escapeHtml(item.reporterName)}</div>
            </div>
            <button class="btn ok" data-fail-resolve="${item.id}">Zamknij</button>
          </div>
        `).join("") : `<div class="empty">Brak otwartych zgłoszeń.</div>`}
      </section>
    </div>
  `);

  $("#task-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    await api("/api/tasks", {
      method: "POST",
      body: JSON.stringify({ title: data.get("title"), dueDate: data.get("dueDate") }),
    });
    await loadDashboard();
    setFlash("Dodano zadanie.");
    render();
  });
  document.querySelectorAll("[data-task-done]").forEach((input) => {
    input.addEventListener("change", async () => {
      await api(`/api/tasks/${input.dataset.taskDone}`, {
        method: "PUT",
        body: JSON.stringify({ done: input.checked }),
      });
      await loadDashboard();
      render();
    });
  });
  document.querySelectorAll("[data-task-del]").forEach((button) => {
    button.addEventListener("click", async () => {
      await api(`/api/tasks/${button.dataset.taskDel}`, { method: "DELETE" });
      await loadDashboard();
      render();
    });
  });
  document.querySelectorAll("[data-fail-resolve]").forEach((button) => {
    button.addEventListener("click", async () => {
      await api(`/api/failures/${button.dataset.failResolve}`, {
        method: "PUT",
        body: JSON.stringify({ resolved: true }),
      });
      await loadDashboard();
      render();
    });
  });
}

function selectedMember() {
  return state.members.find((item) => item.id === state.selectedMemberId) || null;
}

function renderMembers() {
  const member = selectedMember();
  const functions = state.status.functions;
  shell(`
    <div class="topbar">
      <div>
        <h1>Ewidencja członków</h1>
        <p class="muted">Filtruj według funkcji i otwórz kartę członkowską.</p>
      </div>
    </div>
    <form id="add-member-form" class="row" style="margin-bottom:12px">
      <input class="grow" name="firstName" placeholder="Imię" required />
      <input class="grow" name="lastName" placeholder="Nazwisko" required />
      <button class="btn" type="submit">Dodaj członka</button>
    </form>
    <div class="chips">
      <button class="chip ${state.memberFilter === "" ? "active" : ""}" data-filter="">Wszyscy</button>
      ${functions.map((fn) => `<button class="chip ${state.memberFilter === fn ? "active" : ""}" data-filter="${escapeHtml(fn)}">${escapeHtml(fn)}</button>`).join("")}
    </div>
    <div class="split">
      <section class="list-pane">
        <div class="member-list">
          ${state.members.length ? state.members.map((item) => `
            <button class="member-tile ${item.id === state.selectedMemberId ? "active" : ""}" data-member="${item.id}">
              ${item.photo ? `<img class="avatar" src="${item.photo}" alt="" />` : `<div class="avatar">${initials(item)}</div>`}
              <div>
                <strong>${escapeHtml(memberName(item))}</strong>
                <div class="muted">${escapeHtml(item.functions.join(", "))}</div>
              </div>
            </button>
          `).join("") : `<div class="empty">Brak członków w tym widoku.</div>`}
        </div>
      </section>
      <section class="detail-pane">
        ${member ? memberCardHtml(member) : `<div class="empty">Wybierz członka z listy, aby zobaczyć kartę.</div>`}
      </section>
    </div>
  `);

  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.memberFilter = button.dataset.filter;
      await loadMembers();
      render();
    });
  });
  document.querySelectorAll("[data-member]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedMemberId = Number(button.dataset.member);
      state.memberTab = "dane";
      render();
    });
  });
  $("#add-member-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    try {
      const memberCreated = await api("/api/members", {
        method: "POST",
        body: JSON.stringify({
          firstName: data.get("firstName"),
          lastName: data.get("lastName"),
          functions: [state.memberFilter || "Zwyczajny"],
        }),
      });
      await loadMembers();
      state.selectedMemberId = memberCreated.id;
      setFlash("Dodano członka.");
      render();
    } catch (error) {
      setFlash("", error.message);
      render();
    }
  });
  bindMemberCard(member);
}

function memberCardHtml(member) {
  return `
    <div class="row">
      ${member.photo ? `<img class="photo" src="${member.photo}" alt="" />` : `<div class="photo">${initials(member)}</div>`}
      <div class="grow">
        <h2>${escapeHtml(memberName(member))}</h2>
        <div class="muted">${escapeHtml(member.functions.join(", "))}</div>
        <div class="badge ${member.feePaid ? "cw" : "p"}">${member.feePaid ? "Składka opłacona" : "Składka nieopłacona"}</div>
      </div>
    </div>
    <div class="tabs">
      <button class="tab ${state.memberTab === "dane" ? "active" : ""}" data-tab="dane">Dane osobowe i kontakt</button>
      <button class="tab ${state.memberTab === "badania" ? "active" : ""}" data-tab="badania">Badania i uprawnienia</button>
      <button class="tab ${state.memberTab === "sprzet" ? "active" : ""}" data-tab="sprzet">Wyposażenie</button>
    </div>
    ${state.memberTab === "dane" ? memberDataHtml(member) : ""}
    ${state.memberTab === "badania" ? memberTrainingsHtml(member) : ""}
    ${state.memberTab === "sprzet" ? memberEquipmentHtml(member) : ""}
  `;
}

function memberDataHtml(member) {
  return `
    <form id="member-form">
      <div class="grid-2">
        <div><label>Imię</label><input name="firstName" value="${escapeHtml(member.firstName)}" required /></div>
        <div><label>Nazwisko</label><input name="lastName" value="${escapeHtml(member.lastName)}" required /></div>
      </div>
      <label>Funkcje</label>
      <div class="chips">
        ${state.status.functions.map((fn) => `
          <label class="chip ${member.functions.includes(fn) ? "active" : ""}">
            <input type="checkbox" name="functions" value="${escapeHtml(fn)}" ${member.functions.includes(fn) ? "checked" : ""} hidden />
            ${escapeHtml(fn)}
          </label>
        `).join("")}
      </div>
      <div class="grid-2">
        <div><label>Telefon</label><input name="phone" value="${escapeHtml(member.phone)}" /></div>
        <div><label>E-mail</label><input name="email" value="${escapeHtml(member.email)}" /></div>
      </div>
      <label>Adres</label><input name="address" value="${escapeHtml(member.address)}" />
      <div class="grid-2">
        <div><label>Data urodzenia</label><input type="date" name="birthDate" value="${escapeHtml(member.birthDate)}" /></div>
        <div><label>Data wstąpienia</label><input type="date" name="joinDate" value="${escapeHtml(member.joinDate)}" /></div>
      </div>
      <label>PESEL</label><input name="pesel" value="${escapeHtml(member.pesel)}" />
      <div class="grid-2">
        <div>
          <label>Składka członkowska</label>
          <select name="feePaid">
            <option value="true" ${member.feePaid ? "selected" : ""}>Opłacona</option>
            <option value="false" ${!member.feePaid ? "selected" : ""}>Nieopłacona</option>
          </select>
        </div>
        <div><label>Rok składki</label><input name="feeYear" value="${escapeHtml(member.feeYear)}" /></div>
      </div>
      <label>Zdjęcie członka</label>
      <input type="file" id="photo-input" accept="image/*" />
      <label>Uwagi</label><textarea name="notes">${escapeHtml(member.notes)}</textarea>
      <div class="row" style="margin-top:12px">
        <button class="btn" type="submit">Zapisz kartę</button>
        <button class="btn danger" type="button" id="delete-member">Usuń członka</button>
      </div>
    </form>
  `;
}

function memberTrainingsHtml(member) {
  return `
    <form id="exam-form" class="grid-2">
      <div>
        <label>Badanie lekarskie ważne do</label>
        <input type="date" name="medicalExamUntil" value="${escapeHtml(member.medicalExamUntil)}" />
      </div>
      <div class="row" style="align-items:end">
        <button class="btn" type="submit">Zapisz termin badania</button>
      </div>
    </form>
    <form id="training-form" class="grid-2" style="margin-top:12px">
      <div>
        <label>Szkolenie</label>
        <select name="name">
          ${state.status.trainings.map((name) => `<option>${escapeHtml(name)}</option>`).join("")}
        </select>
      </div>
      <div>
        <label>Ważne do</label>
        <input type="date" name="validUntil" required />
      </div>
      <div class="row"><button class="btn" type="submit">Dodaj szkolenie</button></div>
    </form>
    <div class="plain-list" style="margin-top:12px">
      ${member.trainings.length ? member.trainings.map((item) => `
        <div class="plain-item">
          <div class="grow">
            <strong>${escapeHtml(item.name)}</strong>
            <div class="muted">Ważne do ${formatDate(item.validUntil)}</div>
          </div>
          <button class="btn secondary" data-training-del="${item.id}">Usuń</button>
        </div>
      `).join("") : `<div class="empty">Brak zapisanych szkoleń.</div>`}
    </div>
  `;
}

function memberEquipmentHtml(member) {
  const assigned = state.inventory.filter((item) => member.equipmentIds.includes(item.id) || itemAssigneeIds(item).includes(member.id));
  const available = state.inventory.filter((item) => !assigned.some((entry) => entry.id === item.id));
  return `
    <form id="assign-form" class="row">
      <select class="grow" name="inventoryId">
        <option value="">Wybierz wyposażenie z inwentarza</option>
        ${available.map((item) => `<option value="${item.id}">${escapeHtml(item.code)} — ${escapeHtml(item.name)}</option>`).join("")}
      </select>
      <button class="btn" type="submit">Dodaj na stan</button>
    </form>
    <div class="plain-list" style="margin-top:12px">
      ${assigned.length ? assigned.map((item) => `
        <div class="plain-item">
          <div class="grow">
            <strong>${escapeHtml(item.name)}</strong>
            <div class="muted">Nr ${escapeHtml(item.code)}</div>
          </div>
          <button class="btn secondary" data-unassign="${item.id}">Zdejmij</button>
        </div>
      `).join("") : `<div class="empty">Ten członek nie ma przypisanego wyposażenia.</div>`}
    </div>
  `;
}

function bindMemberCard(member) {
  if (!member) return;
  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.memberTab = button.dataset.tab;
      if (state.memberTab === "sprzet") await loadInventory();
      render();
    });
  });
  const form = $("#member-form");
  if (form) {
    form.querySelectorAll(".chip input").forEach((input) => {
      input.parentElement.addEventListener("click", (event) => {
        event.preventDefault();
        input.checked = !input.checked;
        input.parentElement.classList.toggle("active", input.checked);
      });
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = new FormData(form);
      await api(`/api/members/${member.id}`, {
        method: "PUT",
        body: JSON.stringify({
          firstName: data.get("firstName"),
          lastName: data.get("lastName"),
          phone: data.get("phone"),
          email: data.get("email"),
          address: data.get("address"),
          birthDate: data.get("birthDate"),
          joinDate: data.get("joinDate"),
          pesel: data.get("pesel"),
          feePaid: data.get("feePaid") === "true",
          feeYear: data.get("feeYear"),
          notes: data.get("notes"),
          functions: data.getAll("functions"),
        }),
      });
      await loadMembers();
      setFlash("Zapisano kartę członka.");
      render();
    });
    $("#photo-input").addEventListener("change", async (event) => {
      const file = event.target.files[0];
      if (!file) return;
      const body = new FormData();
      body.append("photo", file);
      await api(`/api/members/${member.id}/photo`, { method: "POST", body });
      await loadMembers();
      setFlash("Zaktualizowano zdjęcie.");
      render();
    });
    $("#delete-member").addEventListener("click", async () => {
      if (!confirm("Usunąć tego członka?")) return;
      await api(`/api/members/${member.id}`, { method: "DELETE" });
      state.selectedMemberId = null;
      await loadMembers();
      render();
    });
  }
  const examForm = $("#exam-form");
  if (examForm) {
    examForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = new FormData(examForm);
      await api(`/api/members/${member.id}`, {
        method: "PUT",
        body: JSON.stringify({ medicalExamUntil: data.get("medicalExamUntil") }),
      });
      await loadMembers();
      setFlash("Zapisano termin badania.");
      render();
    });
  }
  const trainingForm = $("#training-form");
  if (trainingForm) {
    trainingForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = new FormData(trainingForm);
      await api(`/api/members/${member.id}/trainings`, {
        method: "POST",
        body: JSON.stringify({ name: data.get("name"), validUntil: data.get("validUntil") }),
      });
      await loadMembers();
      render();
    });
  }
  document.querySelectorAll("[data-training-del]").forEach((button) => {
    button.addEventListener("click", async () => {
      await api(`/api/members/${member.id}/trainings/${button.dataset.trainingDel}`, { method: "DELETE" });
      await loadMembers();
      render();
    });
  });
  const assignForm = $("#assign-form");
  if (assignForm) {
    assignForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const inventoryId = Number(new FormData(assignForm).get("inventoryId"));
      if (!inventoryId) return;
      await api(`/api/inventory/${inventoryId}`, {
        method: "PUT",
        body: JSON.stringify({ addMemberId: member.id }),
      });
      await loadInventory();
      await loadMembers();
      render();
    });
  }
  document.querySelectorAll("[data-unassign]").forEach((button) => {
    button.addEventListener("click", async () => {
      await api(`/api/inventory/${button.dataset.unassign}`, {
        method: "PUT",
        body: JSON.stringify({ removeMemberId: member.id }),
      });
      await loadInventory();
      await loadMembers();
      render();
    });
  });
}

function selectedIncident() {
  return state.incidents.find((item) => item.id === state.selectedIncidentId) || null;
}

function renderIncidents() {
  const incident = selectedIncident();
  shell(`
    <div class="topbar">
      <div>
        <h1>Akcje ratowniczo-gaśnicze</h1>
        <p class="muted">Ewidencja zdarzeń jednostki.</p>
      </div>
      <div class="row">
        <button class="btn secondary" type="button" id="edit-equivalent">Edytuj wygląd wniosku</button>
        <button class="btn gold" type="button" id="print-equivalent">Drukuj wniosek o ekwiwalent</button>
      </div>
    </div>
    <form id="add-incident-form" class="row" style="margin-bottom:12px">
      <input class="grow" name="name" placeholder="Nazwa zdarzenia" required />
      <select name="type">
        ${Object.entries(state.status.incidentTypes).map(([code, label]) => `<option value="${code}">${code} — ${escapeHtml(label)}</option>`).join("")}
      </select>
      <button class="btn" type="submit">Nowa akcja</button>
    </form>
    <div class="split">
      <section class="list-pane">
        <table>
          <thead><tr><th>Numer</th><th>Nazwa</th><th>Rodzaj</th></tr></thead>
          <tbody>
            ${state.incidents.map((item) => `
              <tr data-incident="${item.id}" class="${item.id === state.selectedIncidentId ? "active" : ""}" style="cursor:pointer">
                <td>${escapeHtml(item.number)}</td>
                <td>${escapeHtml(item.name)}</td>
                <td>${typeBadge(item.type)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
        ${state.incidents.length ? "" : `<div class="empty">Brak zapisanych akcji.</div>`}
      </section>
      <section class="detail-pane">
        ${incident ? incidentCardHtml(incident) : `<div class="empty">Wybierz zdarzenie z listy.</div>`}
      </section>
    </div>
  `);
  $("#edit-equivalent").addEventListener("click", () => {
    state.equivalentEditorMode = "visual";
    navigate("/ustawienia");
  });
  $("#print-equivalent").addEventListener("click", () => {
    const incidentId = state.selectedIncidentId ? `?incidentId=${state.selectedIncidentId}` : "";
    const popup = window.open(`/wniosek/ekwiwalent${incidentId}`, "osp-equivalent-form", "width=900,height=1000");
    if (!popup) {
      setFlash("", "Przeglądarka zablokowała osobne okno wniosku. Zezwól na wyskakujące okna.");
      render();
    }
  });
  $("#add-incident-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    const incidentCreated = await api("/api/incidents", {
      method: "POST",
      body: JSON.stringify({ name: data.get("name"), type: data.get("type") }),
    });
    await loadIncidents();
    state.selectedIncidentId = incidentCreated.id;
    setFlash("Dodano akcję.");
    render();
  });
  document.querySelectorAll("[data-incident]").forEach((row) => {
    row.addEventListener("click", () => {
      state.selectedIncidentId = Number(row.dataset.incident);
      state.incidentTab = "dane";
      render();
    });
  });
  bindIncidentCard(incident);
}

function incidentCardHtml(incident) {
  return `
    <h2>${escapeHtml(incident.number)} — ${escapeHtml(incident.name)}</h2>
    <div class="tabs">
      <button class="tab ${state.incidentTab === "dane" ? "active" : ""}" data-incident-tab="dane">Karta zdarzenia</button>
      <button class="tab ${state.incidentTab === "uczestnicy" ? "active" : ""}" data-incident-tab="uczestnicy">Uczestnicy</button>
    </div>
    ${state.incidentTab === "dane" ? `
      <form id="incident-form">
        <label>Nazwa zdarzenia</label><input name="name" value="${escapeHtml(incident.name)}" />
        <label>Rodzaj</label>
        <select name="type">
          ${Object.entries(state.status.incidentTypes).map(([code, label]) => `<option value="${code}" ${incident.type === code ? "selected" : ""}>${code} — ${escapeHtml(label)}</option>`).join("")}
        </select>
        <label>Lokalizacja</label><input name="location" value="${escapeHtml(incident.location)}" />
        <div class="grid-2">
          <div><label>Data zdarzenia</label><input type="date" name="date" value="${escapeHtml(incident.date)}" /></div>
          <div><label>Godzina wyjazdu</label><input type="time" name="departureTime" value="${escapeHtml(incident.departureTime)}" /></div>
        </div>
        <label>Godzina powrotu</label><input type="time" name="returnTime" value="${escapeHtml(incident.returnTime)}" />
        <label>Opis zdarzenia</label><textarea name="description">${escapeHtml(incident.description)}</textarea>
        <div class="row" style="margin-top:12px">
          <button class="btn" type="submit">Zapisz kartę</button>
          <button class="btn danger" type="button" id="delete-incident">Usuń</button>
        </div>
      </form>
    ` : `
      <form id="participants-form">
        <div class="plain-list">
          ${selectableMembers().map((member) => `
            <label class="plain-item">
              <input type="checkbox" name="participantIds" value="${member.id}" ${incident.participantIds.includes(member.id) ? "checked" : ""} />
              <span>${escapeHtml(memberName(member))}</span>
            </label>
          `).join("") || `<div class="empty">Brak członków, których można wybrać jako uczestników.</div>`}
        </div>
        <button class="btn" type="submit" style="margin-top:12px">Zapisz uczestników</button>
      </form>
    `}
  `;
}

function bindIncidentCard(incident) {
  if (!incident) return;
  document.querySelectorAll("[data-incident-tab]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.incidentTab = button.dataset.incidentTab;
      if (state.incidentTab === "uczestnicy") await loadAllMembers();
      render();
    });
  });
  const form = $("#incident-form");
  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = new FormData(form);
      await api(`/api/incidents/${incident.id}`, {
        method: "PUT",
        body: JSON.stringify(Object.fromEntries(data.entries())),
      });
      await loadIncidents();
      setFlash("Zapisano kartę zdarzenia.");
      render();
    });
    $("#delete-incident").addEventListener("click", async () => {
      if (!confirm("Usunąć to zdarzenie?")) return;
      await api(`/api/incidents/${incident.id}`, { method: "DELETE" });
      state.selectedIncidentId = null;
      await loadIncidents();
      render();
    });
  }
  const participants = $("#participants-form");
  if (participants) {
    participants.addEventListener("submit", async (event) => {
      event.preventDefault();
      const ids = new FormData(participants).getAll("participantIds").map(Number);
      const keptDeceased = incident.participantIds.filter((id) => {
        const member = state.members.find((item) => item.id === id);
        return isDeceased(member);
      });
      await api(`/api/incidents/${incident.id}`, {
        method: "PUT",
        body: JSON.stringify({ participantIds: [...ids, ...keptDeceased] }),
      });
      await loadIncidents();
      setFlash("Zapisano uczestników.");
      render();
    });
  }
}

function selectedInventory() {
  return state.inventory.find((item) => item.id === state.selectedInventoryId) || null;
}

function renderInventory() {
  const item = selectedInventory();
  shell(`
    <div class="topbar">
      <div>
        <h1>Inwentarz</h1>
        <p class="muted">Wyposażenie jednostki, numery i kody QR.</p>
      </div>
    </div>
    <form id="add-item-form" class="row" style="margin-bottom:12px">
      <input class="grow" name="name" placeholder="Nazwa wyposażenia" required />
      <button class="btn" type="submit">Dodaj wyposażenie</button>
    </form>
    <div class="split">
      <section class="list-pane">
        <div class="plain-list">
          ${state.inventory.map((entry) => `
            <button class="plain-item ${entry.id === state.selectedInventoryId ? "active" : ""}" data-item="${entry.id}">
              <div class="grow">
                <strong>${escapeHtml(entry.name)}</strong>
                <div class="muted">Nr ${escapeHtml(entry.code)}</div>
              </div>
            </button>
          `).join("") || `<div class="empty">Brak wyposażenia.</div>`}
        </div>
      </section>
      <section class="detail-pane">
        ${item ? inventoryCardHtml(item) : `<div class="empty">Wybierz przedmiot albo zeskanuj kod QR.</div>`}
      </section>
    </div>
  `);
  $("#add-item-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = new FormData(event.target).get("name");
    const created = await api("/api/inventory", { method: "POST", body: JSON.stringify({ name }) });
    await loadInventory();
    state.selectedInventoryId = created.id;
    setFlash("Dodano wyposażenie.");
    render();
  });
  document.querySelectorAll("[data-item]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedInventoryId = Number(button.dataset.item);
      navigate(`/e/${state.inventory.find((entry) => entry.id === state.selectedInventoryId).code}`);
    });
  });
  bindInventoryCard(item);
}

function inventoryCardHtml(item) {
  const assigneeIds = itemAssigneeIds(item);
  return `
    <div class="row">
      <div class="grow">
        <h2>${escapeHtml(item.name)}</h2>
        <div class="muted">Numer identyfikacyjny: <strong>${escapeHtml(item.code)}</strong></div>
        <div class="muted">Na stanie: ${escapeHtml(itemAssigneeNames(item))}</div>
        <div class="muted">Adres QR: ${escapeHtml((state.settings && state.settings.qrBaseUrl) || window.location.origin)}/e/${escapeHtml(item.code)}</div>
      </div>
      <img class="qr" src="/api/inventory/${item.id}/qr?v=${encodeURIComponent((state.settings && state.settings.qrBaseUrl) || "")}" alt="Kod QR" />
    </div>
    <form id="item-form">
      <label>Nazwa</label><input name="name" value="${escapeHtml(item.name)}" />
      <label>Kategoria</label><input name="category" value="${escapeHtml(item.category)}" />
      <label>Opis</label><textarea name="description">${escapeHtml(item.description)}</textarea>
      <label>Przypisani członkowie</label>
      <div class="plain-list">
        ${state.members.map((member) => `
          <label class="plain-item">
            <input type="checkbox" name="assignedMemberIds" value="${member.id}" ${assigneeIds.includes(member.id) ? "checked" : ""} />
            <span>${escapeHtml(memberName(member))}</span>
          </label>
        `).join("") || `<div class="empty">Najpierw dodaj członków jednostki.</div>`}
      </div>
      <div class="row" style="margin-top:12px">
        <button class="btn" type="submit">Zapisz</button>
        <button class="btn danger" type="button" id="delete-item">Usuń</button>
      </div>
    </form>
    <h3 style="margin-top:18px">Zgłoś uwagę lub awarię</h3>
    <form id="failure-form">
      <label>Opis</label><textarea name="description" required></textarea>
      <label>Imię i nazwisko zgłaszającego</label>
      <select name="reporterMemberId" required>
        <option value="">Wybierz członka</option>
        ${selectableMembers().map((member) => `<option value="${member.id}">${escapeHtml(memberName(member))}</option>`).join("")}
      </select>
      <div class="row" style="margin-top:8px">
        <button class="btn" type="submit">Wyślij zgłoszenie</button>
      </div>
    </form>
  `;
}

function bindInventoryCard(item) {
  if (!item) return;
  $("#item-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    await api(`/api/inventory/${item.id}`, {
      method: "PUT",
      body: JSON.stringify({
        name: data.get("name"),
        category: data.get("category"),
        description: data.get("description"),
        assignedMemberIds: data.getAll("assignedMemberIds").map(Number),
      }),
    });
    await loadInventory();
    setFlash("Zapisano kartę wyposażenia.");
    render();
  });
  $("#delete-item").addEventListener("click", async () => {
    if (!confirm("Usunąć ten przedmiot?")) return;
    await api(`/api/inventory/${item.id}`, { method: "DELETE" });
    state.selectedInventoryId = null;
    navigate("/inwentarz");
  });
  $("#failure-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    await api("/api/failures", {
      method: "POST",
      body: JSON.stringify({
        inventoryId: item.id,
        description: data.get("description"),
        reporterMemberId: Number(data.get("reporterMemberId")),
      }),
    });
    setFlash("Zgłoszenie awarii zostało zapisane i jest widoczne na ekranie startowym.");
    render();
  });
}

function stripEditorScripts(html) {
  return String(html || "").replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

function equivalentFrameDocument() {
  const frame = $("#equivalent-preview");
  return frame && frame.contentDocument ? frame.contentDocument : null;
}

function serializeEquivalentFrame() {
  const doc = equivalentFrameDocument();
  if (!doc || !doc.documentElement) return $("#equivalent-html")?.value || "";
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}

function currentEquivalentHtml() {
  if (state.equivalentEditorMode === "html") return $("#equivalent-html")?.value || "";
  return serializeEquivalentFrame();
}

function loadEquivalentFrame(html, editable) {
  const frame = $("#equivalent-preview");
  if (!frame) return;
  frame.onload = () => {
    const doc = frame.contentDocument;
    if (!doc) return;
    doc.designMode = editable ? "on" : "off";
  };
  frame.srcdoc = stripEditorScripts(html);
}

function bindEquivalentEditor() {
  const htmlField = $("#equivalent-html");
  if (!htmlField) return;
  loadEquivalentFrame(htmlField.value, state.equivalentEditorMode === "visual");

  document.querySelectorAll("[data-equivalent-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      const nextMode = button.dataset.equivalentMode;
      state.equivalentDraftHtml = currentEquivalentHtml();
      state.equivalentEditorMode = nextMode;
      render();
    });
  });

  document.querySelectorAll("[data-equivalent-cmd]").forEach((button) => {
    button.addEventListener("click", () => {
      const doc = equivalentFrameDocument();
      if (!doc) return;
      doc.designMode = "on";
      if (button.dataset.equivalentCmd === "heading") doc.execCommand("formatBlock", false, "h1");
      else doc.execCommand(button.dataset.equivalentCmd, false, null);
      htmlField.value = serializeEquivalentFrame();
    });
  });

  document.querySelectorAll("[data-equivalent-insert]").forEach((button) => {
    button.addEventListener("click", () => {
      const doc = equivalentFrameDocument();
      if (!doc || !doc.body) return;
      doc.designMode = "on";
      const kind = button.dataset.equivalentInsert;
      let html = "<p>Nowy tekst wniosku</p>";
      if (kind === "input") html = `<label>Nowe pole</label><input name="pole_${Date.now()}" />`;
      if (kind === "textarea") html = `<label>Nowe dłuższe pole</label><textarea name="opis_${Date.now()}"></textarea>`;
      doc.body.insertAdjacentHTML("beforeend", html);
      htmlField.value = serializeEquivalentFrame();
    });
  });

  $("#equivalent-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const equivalentFormHtml = currentEquivalentHtml();
    await api("/api/settings", { method: "PUT", body: JSON.stringify({ equivalentFormHtml }) });
    state.equivalentDraftHtml = null;
    await loadSettings();
    setFlash("Zapisano wygląd wniosku o ekwiwalent.");
    render();
  });
  $("#equivalent-preview-window").addEventListener("click", async () => {
    const equivalentFormHtml = currentEquivalentHtml();
    await api("/api/settings", { method: "PUT", body: JSON.stringify({ equivalentFormHtml }) });
    state.equivalentDraftHtml = null;
    await loadSettings();
    const popup = window.open("/wniosek/ekwiwalent", "osp-equivalent-form", "width=900,height=1000");
    if (!popup) {
      setFlash("", "Przeglądarka zablokowała osobne okno podglądu. Zezwól na wyskakujące okna.");
      render();
    }
  });
  $("#equivalent-reset").addEventListener("click", async () => {
    await api("/api/settings", { method: "PUT", body: JSON.stringify({ equivalentFormHtml: "" }) });
    state.equivalentDraftHtml = null;
    await loadSettings();
    state.equivalentEditorMode = "visual";
    setFlash("Przywrócono domyślny wzór wniosku.");
    render();
  });
}

function renderSettings() {
  const settings = state.settings;
  shell(`
    <div class="topbar">
      <div>
        <h1>Ustawienia</h1>
        <p class="muted">Sieć lokalna, kopie zapasowe i aktualizacja.</p>
      </div>
    </div>
    <div class="grid-2">
      <section class="panel">
        <h2>Logo jednostki</h2>
        <p class="muted">Wgrane logo staje się ikoną aplikacji w karcie przeglądarki, na ekranie blokady i w menu.</p>
        <div class="row" style="align-items:center; margin-bottom:12px">
          ${settings.hasLogo
            ? `<img class="logo-preview" src="${appIconUrl()}" alt="Aktualne logo jednostki" />`
            : `<div class="logo-preview">OSP</div>`}
        </div>
        <form id="logo-form">
          <label>Plik logo</label>
          <input type="file" name="logo" accept="image/png,image/jpeg,image/webp,image/gif" required />
          <button class="btn" type="submit" style="margin-top:12px">Ustaw jako ikonę aplikacji</button>
        </form>
        ${settings.hasLogo ? `<button class="btn secondary" id="logo-reset" type="button" style="margin-top:12px">Przywróć domyślną ikonę</button>` : ""}
      </section>
      <section class="panel">
        <h2>Dostęp w sieci lokalnej</h2>
        <p class="muted">Na telefonie lub tablecie w tej samej sieci otwórz poniższy adres. Pomijamy karty wirtualne i adresy, których inne urządzenia nie widzą.</p>
        <div class="plain-item"><strong>Adres dla innych urządzeń</strong><div><a href="${escapeHtml(settings.recommendedUrl || "")}">${escapeHtml(settings.recommendedUrl || "brak adresu sieci lokalnej")}</a></div></div>
        ${(settings.lanUrls || []).filter((url) => url !== settings.recommendedUrl).map((url) => `<div class="plain-item"><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></div>`).join("")}
        <div class="plain-item"><span class="muted">Tylko na tym komputerze:</span> <a href="${escapeHtml(settings.localUrl || "http://localhost:3780")}">${escapeHtml(settings.localUrl || "http://localhost:3780")}</a></div>
        <form id="unit-form">
          <label>Adres używany w kodach QR</label>
          <select name="lanHost">
            <option value="">Automatycznie (najlepszy adres sieci lokalnej)</option>
            ${(settings.lanCandidates || []).map((item) => `
              <option value="${escapeHtml(item.address)}" ${settings.settings.lanHost === item.address ? "selected" : ""}>
                ${escapeHtml(item.address)} (${escapeHtml(item.iface)})
              </option>
            `).join("")}
          </select>
          <p class="muted">Kody QR muszą wskazywać adres komputera w sieci lokalnej, a nie localhost ani kartę wirtualną.</p>
          <label>Nazwa jednostki</label>
          <input name="unitName" value="${escapeHtml(settings.unitName)}" />
          <label>Repozytorium GitHub</label>
          <input name="githubRepo" value="${escapeHtml(settings.settings.githubRepo)}" />
          <label>Gałąź</label>
          <input name="githubBranch" value="${escapeHtml(settings.settings.githubBranch)}" />
          <button class="btn" type="submit" style="margin-top:12px">Zapisz ustawienia</button>
        </form>
      </section>
      <section class="panel">
        <h2>Kopie zapasowe</h2>
        <p class="muted">Ostatnia kopia: ${settings.settings.lastBackupAt ? formatDate(settings.settings.lastBackupAt) : "brak"}</p>
        <div class="row">
          <a class="btn gold" href="/api/backup/download">Pobierz dane</a>
        </div>
        <form id="backup-form">
          <label>Folder kopii na tym komputerze</label>
          <input name="backupPath" value="${escapeHtml(settings.settings.backupPath)}" placeholder="D:\\KopieOSP" />
          <button class="btn" type="submit" style="margin-top:12px">Zapisz backup w folderze</button>
        </form>
        <form id="restore-form" style="margin-top:16px">
          <label>Przywróć z pliku .ospbak</label>
          <input type="file" name="backup" accept=".ospbak,application/octet-stream" required />
          <label>Hasło kopii</label>
          <input type="password" name="password" required />
          <button class="btn secondary" type="submit" style="margin-top:12px">Odzyskaj dane</button>
        </form>
      </section>
      <section class="panel">
        <h2>Aktualizacja</h2>
        <p class="muted">Jednym kliknięciem pobiera najnowszą wersję z GitHuba i uruchamia aplikację ponownie. Dane jednostki zostają na miejscu.</p>
        <div class="plain-item"><strong>Aktualna wersja</strong><div>${escapeHtml(versionText(state.updateStatus?.currentVersion, state.updateStatus?.currentCommit))}</div></div>
        <div class="plain-item"><strong>Najnowsza wersja z GitHub</strong><div>${escapeHtml(state.updateStatus?.latestError ? "nie udało się sprawdzić" : versionText(state.updateStatus?.latestVersion, state.updateStatus?.latestCommit))}</div></div>
        ${state.updateStatus?.latestError ? `<p class="muted">${escapeHtml(state.updateStatus.latestError)}</p>` : ""}
        ${state.updateStatus?.updateAvailable ? `<p class="muted">Na GitHubie jest nowsza wersja aplikacji.</p>` : ""}
        <button class="btn" id="update-btn">Aktualizuj z GitHub</button>
      </section>
      <section class="panel">
        <h2>Hasło szyfrujące</h2>
        <form id="password-form">
          <label>Obecne hasło</label><input type="password" name="currentPassword" required />
          <label>Nowe hasło</label><input type="password" name="nextPassword" minlength="8" required />
          <button class="btn" type="submit" style="margin-top:12px">Zmień hasło</button>
        </form>
      </section>
    </div>
    <section class="panel equivalent-editor" id="equivalent-editor">
      <h2>Wygląd wniosku o ekwiwalent</h2>
      <p class="muted">Edytuj wniosek wizualnie albo w kodzie HTML. Pola do uzupełnienia zostają puste przy drukowaniu. Znaczniki danych akcji: {{unitName}}, {{incidentNumber}}, {{incidentName}}, {{incidentTypeLabel}}, {{location}}, {{date}}, {{departureTime}}, {{returnTime}}, {{description}}, {{participants}}, {{today}}.</p>
      <div class="tabs">
        <button class="tab ${state.equivalentEditorMode === "preview" ? "active" : ""}" type="button" data-equivalent-mode="preview">Podgląd</button>
        <button class="tab ${state.equivalentEditorMode === "visual" ? "active" : ""}" type="button" data-equivalent-mode="visual">Edycja wyglądu</button>
        <button class="tab ${state.equivalentEditorMode === "html" ? "active" : ""}" type="button" data-equivalent-mode="html">Kod HTML</button>
      </div>
      <div class="equivalent-toolbar ${state.equivalentEditorMode === "visual" ? "" : "hidden"}" id="equivalent-toolbar">
        <button class="btn secondary" type="button" data-equivalent-cmd="bold">Pogrubienie</button>
        <button class="btn secondary" type="button" data-equivalent-cmd="heading">Nagłówek</button>
        <button class="btn secondary" type="button" data-equivalent-insert="input">Dodaj pole</button>
        <button class="btn secondary" type="button" data-equivalent-insert="textarea">Dodaj dłuższe pole</button>
        <button class="btn secondary" type="button" data-equivalent-insert="paragraph">Dodaj akapit</button>
      </div>
      <iframe id="equivalent-preview" class="equivalent-preview ${state.equivalentEditorMode === "html" ? "hidden" : ""}" title="Podgląd wniosku o ekwiwalent"></iframe>
      <form id="equivalent-form">
        <label class="${state.equivalentEditorMode === "html" ? "" : "hidden"}">Kod HTML wniosku</label>
        <textarea id="equivalent-html" name="equivalentFormHtml" class="code-editor ${state.equivalentEditorMode === "html" ? "" : "hidden"}">${escapeHtml(state.equivalentDraftHtml ?? settings.equivalentFormHtml ?? "")}</textarea>
        <div class="row" style="margin-top:12px">
          <button class="btn" type="submit">Zapisz wygląd wniosku</button>
          <button class="btn secondary" type="button" id="equivalent-preview-window">Otwórz podgląd</button>
          <button class="btn secondary" type="button" id="equivalent-reset">Przywróć domyślny wzór</button>
        </div>
      </form>
    </section>
  `);

  $("#logo-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const file = new FormData(event.target).get("logo");
    if (!file || !file.size) {
      setFlash("", "Wybierz plik logo.");
      render();
      return;
    }
    try {
      const body = new FormData();
      body.append("logo", file);
      await api("/api/settings/logo", { method: "POST", body });
      await refreshStatus();
      await loadSettings();
      setFlash("Logo jednostki jest teraz ikoną aplikacji.");
      render();
    } catch (error) {
      setFlash("", error.message);
      render();
    }
  });
  const logoReset = $("#logo-reset");
  if (logoReset) {
    logoReset.addEventListener("click", async () => {
      try {
        await api("/api/settings/logo", { method: "DELETE" });
        await refreshStatus();
        await loadSettings();
        setFlash("Przywrócono domyślną ikonę aplikacji.");
        render();
      } catch (error) {
        setFlash("", error.message);
        render();
      }
    });
  }
  bindEquivalentEditor();
  $("#unit-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    await api("/api/settings", {
      method: "PUT",
      body: JSON.stringify({
        unitName: data.get("unitName"),
        lanHost: data.get("lanHost"),
        githubRepo: data.get("githubRepo"),
        githubBranch: data.get("githubBranch"),
      }),
    });
    await refreshStatus();
    await loadSettings();
    setFlash("Zapisano ustawienia.");
    render();
  });
  $("#backup-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const backupPath = new FormData(event.target).get("backupPath");
    await api("/api/settings", { method: "PUT", body: JSON.stringify({ backupPath }) });
    const result = await api("/api/backup/run", { method: "POST", body: JSON.stringify({ backupPath }) });
    await loadSettings();
    setFlash(`Zapisano kopię: ${result.path}`);
    render();
  });
  $("#restore-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = new FormData(event.target);
    await api("/api/backup/restore", { method: "POST", body });
    setFlash("Przywrócono dane z kopii zapasowej.");
    await bootApp();
  });
  $("#update-btn").addEventListener("click", async () => {
    try {
      setFlash("Trwa aktualizacja...");
      render();
      const result = await api("/api/update", { method: "POST", body: "{}" });
      setFlash(`Zaktualizowano do ${result.commit}. Aplikacja uruchomi się ponownie.`);
      render();
    } catch (error) {
      setFlash("", error.message);
      render();
    }
  });
  $("#password-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    await api("/api/settings/password", {
      method: "POST",
      body: JSON.stringify({
        currentPassword: data.get("currentPassword"),
        nextPassword: data.get("nextPassword"),
      }),
    });
    setFlash("Hasło zostało zmienione.");
    render();
  });
}

async function render() {
  if (!state.status?.unlocked) {
    renderGate();
    return;
  }
  try {
    if (state.view === "start") {
      await loadDashboard();
      renderStart();
    } else if (state.view === "members") {
      await loadMembers();
      await loadInventory();
      renderMembers();
    } else if (state.view === "incidents") {
      await loadIncidents();
      await loadAllMembers();
      renderIncidents();
    } else if (state.view === "inventory" || state.view === "qr") {
      await loadInventory();
      await loadAllMembers();
      await loadSettings();
      renderInventory();
    } else if (state.view === "settings") {
      await loadSettings();
      renderSettings();
    }
  } catch (error) {
    if (String(error.message).includes("zablokowana")) {
      state.status.unlocked = false;
      renderGate();
      return;
    }
    setFlash("", error.message);
    shell(`<div class="notice error">${escapeHtml(error.message)}</div>`);
  }
}

async function bootApp() {
  await refreshStatus();
  state.view = routeFromPath();
  await render();
}

window.addEventListener("popstate", () => {
  state.view = routeFromPath();
  setFlash("");
  render();
});

bootApp().catch((error) => {
  app.innerHTML = `<div class="gate"><div class="gate-card"><h1>Nie można uruchomić aplikacji</h1><p>${escapeHtml(error.message)}</p></div></div>${footerHtml()}`;
});
