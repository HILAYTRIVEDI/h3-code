import { describe, expect, it } from "vite-plus/test";

import { resolveDesktopPairingUrl } from "./pairingUrls";

describe("settings pairing URL helpers", () => {
  it.each([
    ["http://192.168.1.44:3773", "http://192.168.1.44:3773/pair#token=PAIRCODE"],
    [
      "https://host.tailnet.example.ts.net:3773",
      "https://host.tailnet.example.ts.net:3773/pair#token=PAIRCODE",
    ],
  ])("pairs directly with %s, never through a hosted app", (endpoint, expected) => {
    expect(resolveDesktopPairingUrl(endpoint, "PAIRCODE")).toBe(expected);
  });
});
