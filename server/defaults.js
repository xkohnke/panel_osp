"use strict";

const MEMBER_FUNCTIONS = [
  "Zwyczajny",
  "Strażak",
  "MDP",
  "Zarząd",
  "Honorowi",
  "Zmarli",
];

const INCIDENT_TYPES = {
  MZ: "Miejscowe zagrożenie",
  P: "Pożar",
  ĆW: "Ćwiczenia",
};

const PREDEFINED_TRAININGS = [
  "Szkolenie podstawowe strażaków ratowników OSP",
  "Szkolenie dowódców OSP",
  "Szkolenie naczelników OSP",
  "Szkolenie kierowców-konserwatorów sprzętu OSP",
  "Szkolenie z zakresu kwalifikowanej pierwszej pomocy (KPP)",
  "Szkolenie operatorów sprzętu OSP",
  "Szkolenie komendantów gminnych ZOSP RP",
  "Szkolenie z zakresu współdziałania z PSP",
  "Szkolenie kierujących działaniem ratowniczym",
  "Recertyfikacja KPP",
];

function emptyState(unitName) {
  return {
    version: 1,
    unitName: unitName || "Ochotnicza Straż Pożarna",
    members: [],
    tasks: [],
    incidents: [],
    inventory: [],
    failures: [],
    settings: {
      backupPath: "",
      lanHost: "",
      githubRepo: "xkohnke/panel_osp",
      githubBranch: "main",
      lastBackupAt: null,
      lastUpdateAt: null,
      logo: "",
      logoUpdatedAt: null,
      equivalentFormHtml: "",
      equivalentTemplateVersion: 2,
    },
    counters: {
      member: 1,
      task: 1,
      incident: 1,
      inventory: 1,
      failure: 1,
      training: 1,
    },
  };
}

module.exports = {
  MEMBER_FUNCTIONS,
  INCIDENT_TYPES,
  PREDEFINED_TRAININGS,
  emptyState,
};
