"use strict";

const os = require("os");

function lanAddresses() {
  const nets = os.networkInterfaces();
  const addresses = [];
  for (const entries of Object.values(nets)) {
    for (const entry of entries || []) {
      if (entry.family === "IPv4" && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

function publicBaseUrls(port) {
  const urls = [`http://localhost:${port}`];
  for (const address of lanAddresses()) {
    urls.push(`http://${address}:${port}`);
  }
  return urls;
}

function preferredLanBase(port) {
  const addresses = lanAddresses();
  if (addresses.length) {
    return `http://${addresses[0]}:${port}`;
  }
  return `http://localhost:${port}`;
}

module.exports = {
  lanAddresses,
  publicBaseUrls,
  preferredLanBase,
};
