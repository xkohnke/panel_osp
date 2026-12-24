"use strict";

const os = require("os");

const VIRTUAL_IFACE = /vethernet|wsl|hyper-v|virtualbox|vmware|docker|br-|veth|tailscale|zerotier|hamachi|vpn|bluetooth|npcap|openvpn|wireguard|\btap\b|\btun\b|loopback|pseudo|teredo|isatap|docker0|veth/i;
const PREFERRED_IFACE = /wi-?fi|wlan|wireless|ethernet|eth\d*|enp|eno|lan/i;

function isIpv4(entry) {
  return entry && (entry.family === "IPv4" || entry.family === 4);
}

function isLinkLocal(address) {
  return String(address).startsWith("169.254.");
}

function isLoopbackHost(host) {
  const value = String(host || "").replace(/^\[|\]$/g, "").toLowerCase();
  return !value || value === "localhost" || value === "127.0.0.1" || value === "::1";
}

function isPrivateIpv4(address) {
  const parts = String(address).split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function scoreCandidate(iface, address) {
  let score = 0;
  if (isLinkLocal(address)) score -= 100;
  if (VIRTUAL_IFACE.test(iface)) score -= 50;
  if (PREFERRED_IFACE.test(iface)) score += 20;
  if (String(address).startsWith("192.168.")) score += 10;
  else if (String(address).startsWith("10.")) score += 6;
  else if (isPrivateIpv4(address)) score += 3;
  return score;
}

function lanCandidates(interfaces = os.networkInterfaces()) {
  const candidates = [];
  for (const [iface, entries] of Object.entries(interfaces || {})) {
    for (const entry of entries || []) {
      if (!isIpv4(entry) || entry.internal) continue;
      candidates.push({
        iface,
        address: entry.address,
        score: scoreCandidate(iface, entry.address),
        virtual: VIRTUAL_IFACE.test(iface),
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));
  return candidates;
}

function lanAddresses(interfaces) {
  return lanCandidates(interfaces).map((item) => item.address);
}

function reachableLanCandidates(interfaces) {
  return lanCandidates(interfaces).filter((item) => !item.virtual && !isLinkLocal(item.address));
}

function publicBaseUrls(port, interfaces) {
  const urls = [`http://localhost:${port}`];
  for (const item of reachableLanCandidates(interfaces)) {
    urls.push(`http://${item.address}:${port}`);
  }
  return urls;
}

function lanAccessInfo(port, configuredHost, interfaces) {
  const localUrl = `http://localhost:${port}`;
  const lanUrls = [];
  const configured = normalizeHost(configuredHost);
  if (configured && !isLoopbackHost(configured)) {
    lanUrls.push(`http://${configured}:${port}`);
  }
  for (const item of reachableLanCandidates(interfaces)) {
    const url = `http://${item.address}:${port}`;
    if (!lanUrls.includes(url)) lanUrls.push(url);
  }
  return {
    localUrl,
    recommendedUrl: lanUrls[0] || localUrl,
    lanUrls,
  };
}

function preferredLanAddress(interfaces) {
  const candidates = reachableLanCandidates(interfaces);
  return (candidates[0] || {}).address || "";
}

function preferredLanBase(port, interfaces) {
  const address = preferredLanAddress(interfaces);
  return address ? `http://${address}:${port}` : `http://localhost:${port}`;
}

function hostFromHeader(header) {
  const raw = String(header || "").trim();
  if (!raw) return "";
  if (raw.startsWith("[")) {
    const end = raw.indexOf("]");
    return end === -1 ? raw : raw.slice(1, end);
  }
  return raw.split(":")[0];
}

function normalizeHost(value) {
  return String(value || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
}

function qrBaseUrl({ port, configuredHost, requestHost, interfaces }) {
  const configured = normalizeHost(configuredHost);
  if (configured && !isLoopbackHost(configured)) {
    return `http://${configured}:${port}`;
  }
  const requested = hostFromHeader(requestHost);
  if (requested && !isLoopbackHost(requested)) {
    return `http://${requested}:${port}`;
  }
  return preferredLanBase(port, interfaces);
}

module.exports = {
  lanCandidates,
  lanAddresses,
  reachableLanCandidates,
  publicBaseUrls,
  lanAccessInfo,
  preferredLanAddress,
  preferredLanBase,
  qrBaseUrl,
  isLoopbackHost,
  normalizeHost,
};
