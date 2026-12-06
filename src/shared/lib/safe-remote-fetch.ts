import dns from "node:dns/promises";
import net from "node:net";

export interface DnsLookupEntry {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsLookupEntry[]>;
export type FetchFn = (
  input: string,
  init?: RequestInit
) => Promise<Response>;

export interface SafeRemoteFetchOptions {
  allowedMimeTypes: ReadonlySet<string>;
  maxBytes: number;
  timeoutMs?: number;
  maxRedirects?: number;
  explicitMimeType?: string | null;
  fallbackFileName?: string | null;
  headers?: Record<string, string>;
  lookupFn?: DnsLookupFn;
  fetchFn?: FetchFn;
}

export interface SafeRemoteFetchResult {
  bytes: Uint8Array;
  mimeType: string;
  finalUrl: string;
  fileName: string | null;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_REDIRECTS = 2;

const EXTENSION_MIME_MAP: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  pdf: "application/pdf",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  aac: "audio/aac",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function defaultDnsLookup(hostname: string): Promise<DnsLookupEntry[]> {
  return dns.lookup(hostname, { all: true, verbatim: true });
}

function stripIpv6Brackets(host: string): string {
  if (host.startsWith("[") && host.endsWith("]")) {
    return host.slice(1, -1);
  }
  return host;
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0 || value > 255) return null;
    nums.push(value);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return true;
  const [a, b, c] = octets;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (Loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (Link-local / Cloud IMDS)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true; // 6to4 relay
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast + Reserved + Broadcast (224.0.0.0/3)

  return false;
}

function expandIpv6ToGroups(ip: string): number[] | null {
  // Quitar zone ID si existe (ej. fe80::1%eth0)
  const clean = ip.split("%")[0].toLowerCase();

  // Manejar sufijo IPv4 embebido (ej. ::ffff:127.0.0.1)
  let normalized = clean;
  const lastColon = clean.lastIndexOf(":");
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes(".")) {
    const ipv4Part = clean.slice(lastColon + 1);
    const octets = parseIpv4Octets(ipv4Part);
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${clean.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = normalized.split("::");
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0]
    ? doubleColonParts[0].split(":").filter(Boolean)
    : [];
  const right =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(":").filter(Boolean)
      : [];

  if (doubleColonParts.length === 1 && left.length !== 8) {
    return null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;

  const fullStrGroups = [
    ...left,
    ...Array.from({ length: doubleColonParts.length === 2 ? missing : 0 }, () => "0"),
    ...right,
  ];
  if (fullStrGroups.length !== 8) return null;

  const groups: number[] = [];
  for (const seg of fullStrGroups) {
    if (!/^[0-9a-f]{1,4}$/.test(seg)) return null;
    groups.push(parseInt(seg, 16));
  }
  return groups;
}

/**
 * Retorna true si la IP (IPv4 o IPv6, incluyendo IPv4-mapped IPv6)
 * pertenece a rangos privados, loopback, link-local, CGNAT, multicast o reservados.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = stripIpv6Brackets(rawIp.trim());
  if (!ip) return true;

  const version = net.isIP(ip);
  if (version === 4) {
    return isPrivateOrReservedIpv4(ip);
  }

  if (version === 6) {
    const groups = expandIpv6ToGroups(ip);
    if (!groups) return true;

    const allZeroExceptLast =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0;

    // :: (unspecified) y ::1 (loopback)
    if (allZeroExceptLast && groups[6] === 0 && (groups[7] === 0 || groups[7] === 1)) {
      return true;
    }

    // ::ffff:0:0/96 (IPv4-mapped IPv6) y ::/96 (IPv4-compatible)
    if (
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      (groups[5] === 0xffff || groups[5] === 0)
    ) {
      const a = (groups[6] >> 8) & 0xff;
      const b = groups[6] & 0xff;
      const c = (groups[7] >> 8) & 0xff;
      const d = groups[7] & 0xff;
      return isPrivateOrReservedIpv4(`${a}.${b}.${c}.${d}`);
    }

    // 64:ff9b::/96 (NAT64 well-known prefix -> embeds IPv4 in last 32 bits)
    if (
      groups[0] === 0x0064 &&
      groups[1] === 0xff9b &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0
    ) {
      const a = (groups[6] >> 8) & 0xff;
      const b = groups[6] & 0xff;
      const c = (groups[7] >> 8) & 0xff;
      const d = groups[7] & 0xff;
      return isPrivateOrReservedIpv4(`${a}.${b}.${c}.${d}`);
    }

    // 100::/64 (discard-only)
    if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) {
      return true;
    }

    // fc00::/7 (Unique Local Address)
    if ((groups[0] & 0xfe00) === 0xfc00) return true;

    // fe80::/10 (Link-local) y fec0::/10 (Site-local deprecated)
    if ((groups[0] & 0xffc0) === 0xfe80 || (groups[0] & 0xffc0) === 0xfec0) {
      return true;
    }

    // ff00::/8 (Multicast)
    if ((groups[0] & 0xff00) === 0xff00) return true;

    // 2001:db8::/32 (Documentation)
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true;

    return false;
  }

  return true;
}

export function isBlockedHostname(hostname: string): boolean {
  const normalized = stripIpv6Brackets(hostname.trim().toLowerCase()).replace(
    /\.+$/,
    ""
  );
  if (!normalized) return true;

  if (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".internal") ||
    normalized.endsWith(".home.arpa") ||
    normalized.endsWith(".lan") ||
    normalized === "metadata.google.internal" ||
    normalized === "metadata"
  ) {
    return true;
  }

  // Si ya es IP literal (v4 o v6), validar rangos privados
  if (net.isIP(normalized) !== 0) {
    return isPrivateOrReservedIp(normalized);
  }

  // Rechazar notaciones numéricas/octales/hex de IPv4 (ej. 2130706433, 0x7f000001, 0177.0.0.1)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(normalized)) {
    return true;
  }
  if (/^[0-9xXa-fA-F.]+$/.test(normalized) && normalized.includes(".")) {
    return true;
  }

  // Debe contener al menos un punto (FQDN público)
  if (!normalized.includes(".")) {
    return true;
  }

  return false;
}

export async function assertSafePublicHttpsUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultDnsLookup
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("URL remota inválida.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Solo se permiten URLs HTTPS públicas.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("No se permiten credenciales embebidas en la URL.");
  }

  if (parsed.port && parsed.port !== "443") {
    throw new Error("Solo se permite el puerto HTTPS estándar (443).");
  }

  const host = stripIpv6Brackets(parsed.hostname.trim().toLowerCase()).replace(
    /\.+$/,
    ""
  );
  if (isBlockedHostname(host)) {
    throw new Error("Host de descarga no permitido por política anti-SSRF.");
  }

  if (net.isIP(host) === 0) {
    let records: DnsLookupEntry[];
    try {
      records = await lookupFn(host);
    } catch {
      throw new Error("No se pudo resolver el dominio remoto de descarga.");
    }

    if (!Array.isArray(records) || records.length === 0) {
      throw new Error("El dominio remoto no resolvió ninguna dirección IP válida.");
    }

    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new Error(
          "El dominio remoto apunta a una IP privada o reservada (bloqueado por política anti-SSRF)."
        );
      }
    }
  }

  return parsed;
}

function normalizeCleanMime(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.split(";")[0]?.trim().toLowerCase() ?? "";
  return clean.length > 0 ? clean : null;
}

export function resolveAllowedMimeType(params: {
  responseContentType: string | null;
  explicitMimeType?: string | null;
  fileName?: string | null;
  allowedMimeTypes: ReadonlySet<string>;
}): string | null {
  const remoteMime = normalizeCleanMime(params.responseContentType);

  // Si el servidor remoto devolvió un Content-Type concreto distinto a binario genérico,
  // debemos exigir que ese tipo esté permitido (evita descargar text/html o image/svg+xml).
  if (
    remoteMime &&
    remoteMime !== "application/octet-stream" &&
    remoteMime !== "binary/octet-stream"
  ) {
    return params.allowedMimeTypes.has(remoteMime) ? remoteMime : null;
  }

  const explicitMime = normalizeCleanMime(params.explicitMimeType);
  if (explicitMime && params.allowedMimeTypes.has(explicitMime)) {
    return explicitMime;
  }

  const ext = params.fileName?.split(".").pop()?.trim().toLowerCase();
  if (ext && EXTENSION_MIME_MAP[ext]) {
    const inferred = EXTENSION_MIME_MAP[ext];
    if (params.allowedMimeTypes.has(inferred)) {
      return inferred;
    }
  }

  return null;
}

async function readResponseWithByteLimit(
  response: Response,
  maxBytes: number
): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error(
        `El archivo remoto supera el límite permitido de ${Math.round(maxBytes / (1024 * 1024))} MB.`
      );
    }
  }

  if (!response.body) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new Error(
        `El archivo remoto supera el límite permitido de ${Math.round(maxBytes / (1024 * 1024))} MB.`
      );
    }
    return new Uint8Array(ab);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(
          `El archivo remoto supera el límite permitido de ${Math.round(maxBytes / (1024 * 1024))} MB.`
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/**
 * Descarga un recurso binario remoto aplicando protección estricta contra SSRF:
 * - Solo HTTPS público en puerto 443 y sin credenciales en URL.
 * - Resolución DNS previa bloqueando IPv4/IPv6 privadas, loopback, link-local, CGNAT y reservadas.
 * - Validación hop-by-hop de redirecciones (sin permitir salto a hosts privados o HTTP).
 * - Timeout acotado + lectura por stream con tope estricto de bytes + validación de MIME.
 */
export async function fetchSafeRemoteBinary(
  rawUrl: string,
  options: SafeRemoteFetchOptions
): Promise<SafeRemoteFetchResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const lookupFn = options.lookupFn ?? defaultDnsLookup;
  const fetchFn = options.fetchFn ?? ((url, init) => fetch(url, init));

  let currentUrl = (await assertSafePublicHttpsUrl(rawUrl, lookupFn)).toString();
  let response: Response | null = null;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const res = await fetchFn(currentUrl, {
      method: "GET",
      redirect: "manual",
      headers: options.headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) {
        throw new Error("Redirección remota sin cabecera Location.");
      }
      if (hop === maxRedirects) {
        throw new Error("Demasiadas redirecciones al descargar el archivo remoto.");
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = (await assertSafePublicHttpsUrl(nextUrl, lookupFn)).toString();
      continue;
    }

    response = res;
    break;
  }

  if (!response) {
    throw new Error("No se recibió respuesta del servidor remoto.");
  }

  if (!response.ok) {
    throw new Error(`Descarga fallida (HTTP ${response.status}).`);
  }

  const finalParsed = new URL(currentUrl);
  const urlFileName =
    finalParsed.pathname.split("/").filter(Boolean).pop() ?? null;
  const mimeType = resolveAllowedMimeType({
    responseContentType: response.headers.get("content-type"),
    explicitMimeType: options.explicitMimeType,
    fileName: options.fallbackFileName ?? urlFileName,
    allowedMimeTypes: options.allowedMimeTypes,
  });

  if (!mimeType) {
    throw new Error("Tipo de archivo remoto no admitido.");
  }

  const bytes = await readResponseWithByteLimit(response, options.maxBytes);
  if (bytes.byteLength === 0) {
    throw new Error("El archivo descargado está vacío.");
  }

  return {
    bytes,
    mimeType,
    finalUrl: currentUrl,
    fileName: options.fallbackFileName?.trim() || urlFileName,
  };
}
