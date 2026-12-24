"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { preferredLanAddress, qrBaseUrl, lanCandidates } = require("../server/network");

const windowsLike = {
  "vEthernet (Default Switch)": [
    { address: "172.22.16.1", family: "IPv4", internal: false },
  ],
  "Wi-Fi": [
    { address: "192.168.1.20", family: "IPv4", internal: false },
  ],
  Ethernet: [
    { address: "169.254.10.20", family: "IPv4", internal: false },
  ],
  Loopback: [
    { address: "127.0.0.1", family: "IPv4", internal: true },
  ],
};

describe("network", () => {
  it("prefers a physical Wi-Fi address over a virtual adapter", () => {
    assert.equal(preferredLanAddress(windowsLike), "192.168.1.20");
    assert.equal(lanCandidates(windowsLike)[0].iface, "Wi-Fi");
  });

  it("builds QR links from the configured host, then the browser host, then LAN", () => {
    assert.equal(
      qrBaseUrl({ port: 3780, configuredHost: "192.168.1.20", requestHost: "localhost:3780", interfaces: windowsLike }),
      "http://192.168.1.20:3780"
    );
    assert.equal(
      qrBaseUrl({ port: 3780, configuredHost: "", requestHost: "192.168.1.20:3780", interfaces: windowsLike }),
      "http://192.168.1.20:3780"
    );
    assert.equal(
      qrBaseUrl({ port: 3780, configuredHost: "", requestHost: "localhost:3780", interfaces: windowsLike }),
      "http://192.168.1.20:3780"
    );
  });
});
