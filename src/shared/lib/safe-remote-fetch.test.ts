import { describe, expect, it } from "vitest";
import {
  assertSafePublicHttpsUrl,
  fetchSafeRemoteBinary,
  isBlockedHostname,
  isPrivateOrReservedIp,
} from "./safe-remote-fetch";

const ALLOWED_IMAGES = new Set(["image/jpeg", "image/png", "application/pdf"]);

describe("safe-remote-fetch (protección anti-SSRF)", () => {
  it("bloquea rangos IPv4 privados, loopback, CGNAT, link-local/IMDS y multicast", () => {
    const blocked = [
      "127.0.0.1",
      "127.255.255.254",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "255.255.255.255",
    ];
    for (const ip of blocked) {
      expect(isPrivateOrReservedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }

    expect(isPrivateOrReservedIp("8.8.8.8")).toBe(false);
    expect(isPrivateOrReservedIp("1.1.1.1")).toBe(false);
    expect(isPrivateOrReservedIp("172.32.0.1")).toBe(false);
  });

  it("bloquea rangos IPv6 loopback, ULA, link-local e IPv4-mapped privados", () => {
    const blockedV6 = [
      "::1",
      "::",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:10.0.0.5",
      "::ffff:7f00:1",
      "64:ff9b::10.0.0.1",
    ];
    for (const ip of blockedV6) {
      expect(isPrivateOrReservedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }

    expect(isPrivateOrReservedIp("2606:4700:4700::1111")).toBe(false);
    expect(isPrivateOrReservedIp("::ffff:8.8.8.8")).toBe(false);
  });

  it("bloquea hostnames locales, internos, sin TLD y representaciones ofuscadas", () => {
    expect(isBlockedHostname("localhost")).toBe(true);
    expect(isBlockedHostname("sub.localhost")).toBe(true);
    expect(isBlockedHostname("db.internal")).toBe(true);
    expect(isBlockedHostname("printer.local")).toBe(true);
    expect(isBlockedHostname("metadata.google.internal")).toBe(true);
    expect(isBlockedHostname("2130706433")).toBe(true);
    expect(isBlockedHostname("0x7f000001")).toBe(true);
    expect(isBlockedHostname("cdn.example.com")).toBe(false);
  });

  it("rechaza HTTP no cifrado, puertos no 443, credenciales embebidas y DNS que resuelva a IP privada", async () => {
    const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const privateLookup = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ];

    await expect(
      assertSafePublicHttpsUrl("http://cdn.example.com/foto.jpg", publicLookup)
    ).rejects.toThrow(/HTTPS/i);

    await expect(
      assertSafePublicHttpsUrl("https://cdn.example.com:8443/foto.jpg", publicLookup)
    ).rejects.toThrow(/443/);

    await expect(
      assertSafePublicHttpsUrl("https://user:pass@cdn.example.com/foto.jpg", publicLookup)
    ).rejects.toThrow(/credenciales/i);

    await expect(
      assertSafePublicHttpsUrl("https://rebind.example.com/foto.jpg", privateLookup)
    ).rejects.toThrow(/SSRF/i);

    const safe = await assertSafePublicHttpsUrl(
      "https://cdn.example.com/foto.jpg",
      publicLookup
    );
    expect(safe.hostname).toBe("cdn.example.com");
  });

  it("bloquea redirecciones hacia hosts internos o HTTP y respeta tope de bytes y MIME", async () => {
    const publicLookup = async (host: string) => {
      if (host === "internal.evil.test") {
        return [{ address: "10.0.0.12", family: 4 }];
      }
      return [{ address: "93.184.216.34", family: 4 }];
    };

    // 1. Redirección maliciosa a IP privada vía DNS
    await expect(
      fetchSafeRemoteBinary("https://cdn.example.com/start.jpg", {
        allowedMimeTypes: ALLOWED_IMAGES,
        maxBytes: 1024,
        lookupFn: publicLookup,
        fetchFn: async () =>
          new Response(null, {
            status: 302,
            headers: { location: "https://internal.evil.test/secret" },
          }),
      })
    ).rejects.toThrow(/SSRF/i);

    // 2. Rechaza MIME HTML aunque la URL termine en .jpg
    await expect(
      fetchSafeRemoteBinary("https://cdn.example.com/fake.jpg", {
        allowedMimeTypes: ALLOWED_IMAGES,
        maxBytes: 1024,
        lookupFn: publicLookup,
        fetchFn: async () =>
          new Response("<html>evil</html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      })
    ).rejects.toThrow(/no admitido/i);

    // 3. Rechaza stream que excede maxBytes aunque no envíe Content-Length
    const bigChunk = new Uint8Array(600).fill(65);
    await expect(
      fetchSafeRemoteBinary("https://cdn.example.com/huge.jpg", {
        allowedMimeTypes: ALLOWED_IMAGES,
        maxBytes: 500,
        lookupFn: publicLookup,
        fetchFn: async () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(bigChunk);
                controller.close();
              },
            }),
            {
              status: 200,
              headers: { "content-type": "image/jpeg" },
            }
          ),
      })
    ).rejects.toThrow(/supera el límite/i);

    // 4. Descarga exitosa en HTTPS público con MIME válido y dentro del tope
    const validBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const result = await fetchSafeRemoteBinary("https://cdn.example.com/ok.jpg", {
      allowedMimeTypes: ALLOWED_IMAGES,
      maxBytes: 1024,
      lookupFn: publicLookup,
      fetchFn: async () =>
        new Response(validBytes, {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        }),
    });

    expect(result.mimeType).toBe("image/jpeg");
    expect(result.bytes.byteLength).toBe(4);
    expect(result.fileName).toBe("ok.jpg");
  });
});
