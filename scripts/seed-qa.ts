/**
 * Script CLI masivo, rápido e idempotente de seeding QA para Gest / Gest AI.
 * Simula una inmobiliaria mediana con 12 meses de actividad real acumulada
 * + un segundo tenant para pruebas estrictas de aislamiento Multi-Tenant RLS.
 *
 * SOLO ENTORNO DE DESARROLLO — vive exclusivamente en `scripts/seed-qa.ts`.
 *
 * Uso:
 *   npm run qa:seed   -> Limpia los tenants [QA] previos y regenera el escenario completo.
 *   npm run qa:reset  -> Elimina por completo las organizaciones [QA], Storage y usuarios @gest.test.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { Database, Json } from "../src/shared/db/database.generated";

const QA_PASSWORD = "GestQA2026!";
const QA_EMAIL_DOMAIN = "@gest.test";
const QA_TIMEZONE = "America/Argentina/Buenos_Aires";

const QA_ORG_SLUGS = [
  "qa-costa-sur-propiedades",
  "qa-norte-real-estate-rls",
] as const;

const QA_ORG_NAMES = [
  "[QA] Costa Sur Propiedades",
  "[QA] Norte Real Estate — RLS",
] as const;

const ALL_PERMISSIONS = [
  "dashboard:read",
  "properties:read",
  "properties:write",
  "contacts:read",
  "contacts:write",
  "team:manage",
  "deals:read",
  "deals:write",
  "chat:read",
  "chat:write",
  "leases:read",
  "leases:write",
  "billing:read",
  "billing:write",
  "maintenance:read",
  "maintenance:write",
  "calendar:read",
  "calendar:write",
  "ai:use",
  "logs:read",
] as const;

type AdminClient = SupabaseClient<Database>;
type PublicTables = Database["public"]["Tables"];
type TableName = keyof PublicTables;
type OrgScopedTable = Exclude<TableName, "organizations" | "users">;

// ---------------------------------------------------------------------------
// 1. Carga nativa de .env.local + helpers de concurrencia y chunks
// ---------------------------------------------------------------------------

function loadEnvLocal(): void {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `Falta la variable de entorno ${name}. Verifica tu archivo .env.local.`
    );
  }
  return value;
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function runLane(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const lanes = Math.min(Math.max(concurrency, 1), items.length);
  await Promise.all(Array.from({ length: lanes }, () => runLane()));
  return results;
}

async function insertInChunks<T extends TableName>(
  admin: AdminClient,
  table: T,
  rows: PublicTables[T]["Insert"][],
  chunkSize = 80
): Promise<PublicTables[T]["Row"][]> {
  if (rows.length === 0) return [];
  const inserted: PublicTables[T]["Row"][] = [];

  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { data, error } = await admin
      .from(table)
      .insert(chunk as never)
      .select("*");
    if (error) {
      throw new Error(
        `Error insertando lote en ${String(table)} (offset ${i}): ${error.message}`
      );
    }
    if (data) {
      inserted.push(...(data as unknown as PublicTables[T]["Row"][]));
    }
  }

  return inserted;
}

function must<
  R extends { data: unknown; error: { message: string } | null },
>(result: R, label: string): NonNullable<R["data"]> {
  if (result.error || result.data === null || result.data === undefined) {
    throw new Error(
      `Error en ${label}: ${result.error?.message ?? "sin datos devueltos"}`
    );
  }
  return result.data as NonNullable<R["data"]>;
}

// ---------------------------------------------------------------------------
// 2. Utilidades de fechas relativas a HOY en America/Argentina/Buenos_Aires
// ---------------------------------------------------------------------------

function getTodayIsoInTz(timezone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "12";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function shiftIsoDays(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function addMonthsIso(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const targetMonthIndex = m - 1 + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const maxDay = new Date(
    Date.UTC(targetYear, normalizedMonth + 1, 0)
  ).getUTCDate();
  const safeDay = Math.min(d, maxDay);
  return `${targetYear}-${String(normalizedMonth + 1).padStart(2, "0")}-${String(safeDay).padStart(2, "0")}`;
}

function getMonthDayIso(
  baseTodayIso: string,
  monthOffset: number,
  dayOfMonth: number
): string {
  const [y, m] = baseTodayIso.split("-").map(Number);
  const targetMonthIndex = m - 1 + monthOffset;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const maxDay = new Date(
    Date.UTC(targetYear, normalizedMonth + 1, 0)
  ).getUTCDate();
  const safeDay = Math.min(Math.max(dayOfMonth, 1), maxDay);
  return `${targetYear}-${String(normalizedMonth + 1).padStart(2, "0")}-${String(safeDay).padStart(2, "0")}`;
}

function getMonthPeriodDate(baseTodayIso: string, monthOffset: number): string {
  return getMonthDayIso(baseTodayIso, monthOffset, 1);
}

function artLocalToUtcIso(isoDate: string, hhmm: string): string {
  return new Date(`${isoDate}T${hhmm}:00-03:00`).toISOString();
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------------
// 3. Generadores en memoria: 12 PNGs válidos y 3 PDFs válidos (bucket-allowed MIME)
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const lengthBuf = Buffer.alloc(4);
  lengthBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBytes, Buffer.from(data)]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lengthBuf, typeBytes, Buffer.from(data), crcBuf]);
}

function generateValidPngBuffer(params: {
  width: number;
  height: number;
  primaryRgb: [number, number, number];
  secondaryRgb: [number, number, number];
  accentRgb: [number, number, number];
  pattern: "grid" | "diagonal" | "frame" | "horizon";
}): Uint8Array {
  const { width, height, primaryRgb, secondaryRgb, accentRgb, pattern } = params;
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    const ty = y / Math.max(height - 1, 1);

    for (let x = 0; x < width; x += 1) {
      const tx = x / Math.max(width - 1, 1);
      const isBorder = x < 8 || x >= width - 8 || y < 8 || y >= height - 8;
      let isAccent = false;

      if (pattern === "grid") {
        isAccent = x % 48 < 3 || y % 48 < 3;
      } else if (pattern === "diagonal") {
        isAccent = Math.abs(tx - ty) < 0.08 || Math.abs(tx + ty - 1) < 0.05;
      } else if (pattern === "frame") {
        isAccent =
          x > width * 0.25 &&
          x < width * 0.75 &&
          y > height * 0.3 &&
          y < height * 0.7 &&
          (x < width * 0.28 ||
            x > width * 0.72 ||
            y < height * 0.34 ||
            y > height * 0.66);
      } else {
        isAccent = Math.abs(ty - 0.62) < 0.025;
      }

      let r: number;
      let g: number;
      let b: number;

      if (isBorder) {
        r = accentRgb[0];
        g = accentRgb[1];
        b = accentRgb[2];
      } else if (isAccent) {
        r = Math.round(primaryRgb[0] * 0.35 + accentRgb[0] * 0.65);
        g = Math.round(primaryRgb[1] * 0.35 + accentRgb[1] * 0.65);
        b = Math.round(primaryRgb[2] * 0.35 + accentRgb[2] * 0.65);
      } else {
        const mix = (tx * 0.45 + ty * 0.55);
        r = Math.round(primaryRgb[0] * (1 - mix) + secondaryRgb[0] * mix);
        g = Math.round(primaryRgb[1] * (1 - mix) + secondaryRgb[1] * mix);
        b = Math.round(primaryRgb[2] * (1 - mix) + secondaryRgb[2] * mix);
      }

      const px = rowStart + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return new Uint8Array(
    Buffer.concat([
      signature,
      makePngChunk("IHDR", ihdr),
      makePngChunk("IDAT", idat),
      makePngChunk("IEND", Buffer.alloc(0)),
    ])
  );
}

async function generatePdfBuffer(params: {
  title: string;
  subtitle: string;
  lines: string[];
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 420]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);

  page.drawRectangle({
    x: 0,
    y: 348,
    width: 595,
    height: 72,
    color: rgb(0.05, 0.07, 0.06),
  });
  page.drawText(params.title, {
    x: 36,
    y: 382,
    size: 15,
    font: bold,
    color: rgb(0.2, 0.83, 0.6),
  });
  page.drawText(params.subtitle, {
    x: 36,
    y: 362,
    size: 10,
    font: regular,
    color: rgb(0.84, 0.87, 0.86),
  });

  let y = 312;
  for (const line of params.lines) {
    const isHighlight = line.startsWith("NETO") || line.startsWith("TOTAL");
    page.drawText(line, {
      x: 36,
      y,
      size: isHighlight ? 12 : 10.5,
      font: isHighlight ? bold : regular,
      color: isHighlight ? rgb(0.04, 0.45, 0.31) : rgb(0.16, 0.18, 0.17),
    });
    y -= 23;
  }

  return doc.save();
}

// ---------------------------------------------------------------------------
// 4. Storage helpers + Reset seguro y completo
// ---------------------------------------------------------------------------

async function uploadPrivateAsset(params: {
  admin: AdminClient;
  bucket: string;
  organizationId: string;
  folder: string;
  fileName: string;
  bytes: Uint8Array;
  contentType: string;
}): Promise<string> {
  const safeFile = params.fileName.toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  const storagePath = `${params.organizationId}/${params.folder}/${crypto.randomUUID()}-${safeFile}`;

  const { error } = await params.admin.storage
    .from(params.bucket)
    .upload(storagePath, params.bytes, {
      contentType: params.contentType,
      upsert: true,
    });

  if (error) {
    throw new Error(`Error subiendo ${storagePath}: ${error.message}`);
  }
  return storagePath;
}

async function listAllStoragePathsUnderPrefix(
  admin: AdminClient,
  bucket: string,
  prefix: string
): Promise<string[]> {
  const collected: string[] = [];

  async function walk(currentPrefix: string): Promise<void> {
    let offset = 0;
    const limit = 100;

    while (true) {
      const { data, error } = await admin.storage
        .from(bucket)
        .list(currentPrefix, { limit, offset });

      if (error || !data || data.length === 0) break;

      for (const item of data) {
        const fullPath = currentPrefix
          ? `${currentPrefix}/${item.name}`
          : item.name;
        if (!item.id || !item.metadata) {
          await walk(fullPath);
        } else {
          collected.push(fullPath);
        }
      }

      if (data.length < limit) break;
      offset += limit;
    }
  }

  await walk(prefix);
  return collected;
}

async function deleteStoragePrefix(
  admin: AdminClient,
  bucket: string,
  orgId: string
): Promise<number> {
  const paths = await listAllStoragePathsUnderPrefix(admin, bucket, orgId);
  if (paths.length === 0) return 0;

  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100);
    const { error } = await admin.storage.from(bucket).remove(batch);
    if (error) {
      throw new Error(`Error limpiando Storage ${orgId}: ${error.message}`);
    }
  }
  return paths.length;
}

async function resetQaData(
  admin: AdminClient,
  bucket: string
): Promise<{
  deletedOrgs: number;
  deletedStorageFiles: number;
  deletedAuthUsers: number;
}> {
  const { data: qaOrgs, error: orgsErr } = await admin
    .from("organizations")
    .select("id, name, slug")
    .or(`slug.in.(${QA_ORG_SLUGS.join(",")}),name.ilike.[QA]%`);

  if (orgsErr) {
    throw new Error(`Error buscando organizaciones QA: ${orgsErr.message}`);
  }

  const orgList = (qaOrgs ?? []).filter(
    (org) =>
      (QA_ORG_SLUGS as readonly string[]).includes(org.slug) ||
      (QA_ORG_NAMES as readonly string[]).includes(org.name) ||
      org.name.startsWith("[QA] ")
  );

  let deletedStorageFiles = 0;

  for (const org of orgList) {
    deletedStorageFiles += await deleteStoragePrefix(admin, bucket, org.id);

    // Romper referencia circular work_orders.settled_in_entry_id -> financial_entries
    await admin
      .from("work_orders")
      .update({ settled_in_entry_id: null })
      .eq("organization_id", org.id);

    const tablesInOrder: readonly OrgScopedTable[] = [
      "audit_logs",
      "ai_action_proposals",
      "team_messages",
      "messages",
      "conversations",
      "tenant_surveys",
      "service_reviews",
      "calendar_events",
      "daily_schedule_items",
      "tasks",
      "financial_entries",
      "work_orders",
      "contracts",
      "deals",
      "property_media",
      "properties",
      "contacts",
      "channel_connections",
      "push_subscriptions",
      "webhook_events",
      "organization_members",
      "role_permissions",
      "roles",
    ];

    for (const table of tablesInOrder) {
      const { error } = await admin
        .from(table)
        .delete()
        .eq("organization_id", org.id);
      if (error) {
        throw new Error(
          `Error limpiando ${String(table)} en ${org.name}: ${error.message}`
        );
      }
    }

    const { error: deleteOrgErr } = await admin
      .from("organizations")
      .delete()
      .eq("id", org.id);
    if (deleteOrgErr) {
      throw new Error(
        `Error eliminando organización ${org.name}: ${deleteOrgErr.message}`
      );
    }
  }

  // Eliminar usuarios @gest.test en public.users y auth.users
  await admin.from("users").delete().ilike("email", `%${QA_EMAIL_DOMAIN}`);

  const qaAuthUserIds: string[] = [];
  let page = 1;
  const perPage = 200;

  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`Error listando auth.users: ${error.message}`);
    }
    const users = data?.users ?? [];
    for (const u of users) {
      if (u.email?.toLowerCase().endsWith(QA_EMAIL_DOMAIN)) {
        qaAuthUserIds.push(u.id);
      }
    }
    if (users.length < perPage) break;
    page += 1;
  }

  await runWithConcurrency(qaAuthUserIds, 5, async (userId) => {
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) {
      throw new Error(`Error eliminando auth user ${userId}: ${error.message}`);
    }
  });

  return {
    deletedOrgs: orgList.length,
    deletedStorageFiles,
    deletedAuthUsers: qaAuthUserIds.length,
  };
}

// ---------------------------------------------------------------------------
// 5. Helpers de Auth / Roles + Pools de Datos Argentinos Realistas
// ---------------------------------------------------------------------------

interface QaUserSeedSpec {
  key: string;
  email: string;
  fullName: string;
  phone: string;
  mustChangePassword: boolean;
}

async function createQaUsersBatch(
  admin: AdminClient,
  specs: readonly QaUserSeedSpec[]
): Promise<Map<string, string>> {
  const created = await runWithConcurrency(specs, 5, async (spec) => {
    const { data, error } = await admin.auth.admin.createUser({
      email: spec.email,
      password: QA_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: spec.fullName },
    });
    if (error || !data.user) {
      throw new Error(
        `No se pudo crear usuario ${spec.email}: ${error?.message ?? "sin datos"}`
      );
    }
    return {
      key: spec.key,
      id: data.user.id,
      email: spec.email,
      fullName: spec.fullName,
      phone: spec.phone,
      mustChangePassword: spec.mustChangePassword,
    };
  });

  await insertInChunks(
    admin,
    "users",
    created.map((u) => ({
      id: u.id,
      email: u.email,
      full_name: u.fullName,
      phone: u.phone,
      avatar_storage_path: null,
      must_change_password: u.mustChangePassword,
      password_changed_at: u.mustChangePassword ? null : new Date().toISOString(),
    })),
    50
  );

  return new Map(created.map((u) => [u.key, u.id]));
}

async function createRolesBatch(
  admin: AdminClient,
  organizationId: string,
  specs: Array<{
    key: string;
    name: string;
    description: string;
    isSystemOwner: boolean;
    permissions: readonly string[];
  }>
): Promise<Map<string, string>> {
  const insertedRoles = await insertInChunks(
    admin,
    "roles",
    specs.map((s) => ({
      organization_id: organizationId,
      name: s.name,
      description: s.description,
      is_system_owner: s.isSystemOwner,
    })),
    20
  );

  const roleIdByName = new Map(insertedRoles.map((r) => [r.name, r.id]));
  const roleIdByKey = new Map<string, string>();
  const permRows: PublicTables["role_permissions"]["Insert"][] = [];

  for (const s of specs) {
    const roleId = roleIdByName.get(s.name)!;
    roleIdByKey.set(s.key, roleId);
    for (const permissionKey of s.permissions) {
      permRows.push({
        organization_id: organizationId,
        role_id: roleId,
        permission_key: permissionKey,
      });
    }
  }

  await insertInChunks(admin, "role_permissions", permRows, 80);
  return roleIdByKey;
}

const FIRST_NAMES_AR = [
  "Roberto", "Elena", "Hernán", "Agustina", "Facundo", "Valeria", "Tomás", "Julieta",
  "Nicolás", "Carolina", "Matías", "Sofía", "Federico", "Mariana", "Lucas", "Florencia",
  "Gabriel", "Romina", "Alejandro", "Paula", "Ignacio", "Cecilia", "Sebastián", "Andrea",
  "Esteban", "Natalia", "Rodrigo", "Vanesa", "Gonzalo", "Lorena", "Damián", "Verónica",
  "Ezequiel", "Silvina", "Maximiliano", "Gisela", "Leandro", "Melina", "Patricio", "Daniela",
  "Gustavo", "Micaela", "Cristian", "Yamila", "Mariano", "Belen", "Franco", "Noelia",
  "Ramiro", "Guadalupe", "Mauro", "Cintia", "Juan Cruz", "Lourdes", "Joaquín", "Antonella",
  "Bruno", "Milagros", "Bautista", "Catalina", "Rafael", "Pilar", "Adrián", "Clara",
  "Oscar", "Graciela", "Horacio", "Patricia", "Sergio", "Mónica", "Claudio", "Laura",
  "Eduardo", "Beatriz", "Néstor",
] as const;

const LAST_NAMES_AR = [
  "Salgado", "Vázquez", "Domínguez", "Morales", "Benítez", "Soria", "Ibarra", "Peralta",
  "Romero", "Méndez", "Álvarez", "Fernández", "Gutiérrez", "Suárez", "Cabrera", "Castro",
  "Medina", "Acosta", "Herrera", "Aguirre", "Giménez", "Molina", "Silva", "Ríos",
  "Ortiz", "Núñez", "Luna", "Juárez", "Ponce", "Rojas", "Ledesma", "Navarro",
  "Quiroga", "Vega", "Campos", "Arias", "Córdoba", "Sosa", "Figueroa", "Maldonado",
  "Ferreyra", "Paz", "Lozano", "Ramos", "Villalba", "Mansilla", "Carrizo", "Bustos",
  "Correa", "Cardozo", "Godoy", "Ocampo", "Pacheco", "Miranda", "Roldán", "Escobar",
  "Serrano", "Funes", "Cáceres", "Montenegro", "Báez", "Duarte", "Galván", "Valdez",
  "Toledo", "Arce", "Oliva", "Bravo", "Rivas", "Barrera", "Calvo", "Sánchez",
  "Delgado", "Espinoza", "Paredes",
] as const;

const NEIGHBORHOODS = [
  { neighborhood: "Palermo", city: "CABA", province: "Buenos Aires", street: "Honduras" },
  { neighborhood: "Belgrano", city: "CABA", province: "Buenos Aires", street: "Melián" },
  { neighborhood: "Recoleta", city: "CABA", province: "Buenos Aires", street: "Av. Quintana" },
  { neighborhood: "Caballito", city: "CABA", province: "Buenos Aires", street: "Pedro Goyena" },
  { neighborhood: "Güemes", city: "Mar del Plata", province: "Buenos Aires", street: "Güemes" },
  { neighborhood: "Playa Grande", city: "Mar del Plata", province: "Buenos Aires", street: "Alem" },
  { neighborhood: "Chauvín", city: "Mar del Plata", province: "Buenos Aires", street: "San Luis" },
  { neighborhood: "Constitución", city: "Mar del Plata", province: "Buenos Aires", street: "Av. Constitución" },
  { neighborhood: "San José", city: "Mar del Plata", province: "Buenos Aires", street: "Independencia" },
  { neighborhood: "Nordelta", city: "Tigre", province: "Buenos Aires", street: "Av. de los Lagos" },
] as const;

const CONTACT_TAG_POOL = [
  "VIP",
  "Inversor",
  "Crédito Hipotecario",
  "Garantía Propietaria",
  "Seguro de Caución",
  "Urgente",
  "Referido",
  "Dueño Directo",
] as const;

// ---------------------------------------------------------------------------
// 6. Seeding Principal: Tenant A (Carga Pesada 12 Meses) + Tenant B (RLS)
// ---------------------------------------------------------------------------

interface SeedSummaryCounts {
  organizations: number;
  users: number;
  roles: number;
  members: number;
  contacts: number;
  properties: number;
  propertyMedia: number;
  contracts: number;
  tenantSurveys: number;
  workOrders: number;
  serviceReviews: number;
  financialEntries: number;
  deals: number;
  calendarEvents: number;
  tasks: number;
  dailyScheduleItems: number;
  channelConnections: number;
  conversations: number;
  messages: number;
  teamMessages: number;
  aiActionProposals: number;
  auditLogs: number;
  storageAssets: number;
}

async function seedAllQaData(admin: AdminClient, bucket: string) {
  const todayIso = getTodayIsoInTz(QA_TIMEZONE);
  const tomorrowIso = shiftIsoDays(todayIso, 1);
  const currentMonthIso = todayIso.slice(0, 7);
  const currentPeriodDate = `${currentMonthIso}-01`;

  // =========================================================================
  // A. PREPARAR BUFFERS EN MEMORIA (12 PNGs + 3 PDFs + 1 WAV)
  // =========================================================================
  const propertyPngDefs: Array<{
    name: string;
    primaryRgb: [number, number, number];
    secondaryRgb: [number, number, number];
    accentRgb: [number, number, number];
    pattern: "grid" | "diagonal" | "frame" | "horizon";
  }> = [
    { name: "prop-palermo-living.png", primaryRgb: [16, 52, 42], secondaryRgb: [10, 22, 19], accentRgb: [52, 211, 153], pattern: "frame" },
    { name: "prop-belgrano-balcon.png", primaryRgb: [20, 64, 54], secondaryRgb: [12, 30, 26], accentRgb: [110, 231, 183], pattern: "horizon" },
    { name: "prop-recoleta-cocina.png", primaryRgb: [28, 44, 62], secondaryRgb: [14, 22, 34], accentRgb: [52, 211, 153], pattern: "grid" },
    { name: "prop-guemes-fachada.png", primaryRgb: [32, 54, 48], secondaryRgb: [16, 26, 23], accentRgb: [167, 243, 208], pattern: "diagonal" },
    { name: "prop-playagrande-vista.png", primaryRgb: [14, 62, 74], secondaryRgb: [9, 30, 38], accentRgb: [94, 234, 212], pattern: "horizon" },
    { name: "prop-nordelta-jardin.png", primaryRgb: [22, 72, 46], secondaryRgb: [12, 34, 22], accentRgb: [74, 222, 128], pattern: "frame" },
    { name: "prop-caballito-ph.png", primaryRgb: [52, 46, 36], secondaryRgb: [24, 22, 18], accentRgb: [52, 211, 153], pattern: "grid" },
    { name: "prop-oficina-moderna.png", primaryRgb: [34, 38, 44], secondaryRgb: [16, 18, 22], accentRgb: [110, 231, 183], pattern: "diagonal" },
  ];

  const avatarPngDefs: Array<{
    name: string;
    primaryRgb: [number, number, number];
    secondaryRgb: [number, number, number];
    accentRgb: [number, number, number];
    pattern: "grid" | "diagonal" | "frame" | "horizon";
  }> = [
    { name: "avatar-emerald.png", primaryRgb: [16, 72, 56], secondaryRgb: [9, 30, 24], accentRgb: [52, 211, 153], pattern: "diagonal" },
    { name: "avatar-slate.png", primaryRgb: [28, 44, 60], secondaryRgb: [14, 22, 32], accentRgb: [110, 231, 183], pattern: "frame" },
    { name: "avatar-amber.png", primaryRgb: [62, 44, 24], secondaryRgb: [30, 22, 14], accentRgb: [251, 191, 36], pattern: "diagonal" },
    { name: "avatar-teal.png", primaryRgb: [16, 62, 68], secondaryRgb: [10, 28, 34], accentRgb: [94, 234, 212], pattern: "frame" },
  ];

  const propertyPngBuffers = propertyPngDefs.map((d) => ({
    name: d.name,
    bytes: generateValidPngBuffer({ width: 400, height: 260, ...d }),
  }));
  const avatarPngBuffers = avatarPngDefs.map((d) => ({
    name: d.name,
    bytes: generateValidPngBuffer({ width: 200, height: 200, ...d }),
  }));

  const [settlementPdfArs, settlementPdfUsd, receiptPdf] = await Promise.all([
    generatePdfBuffer({
      title: "[QA] Costa Sur Propiedades — Liquidacion Mensual ARS",
      subtitle: `Periodo ${currentMonthIso} | Emitido por Gest`,
      lines: [
        "Documento QA de liquidacion mensual a propietario (ARS).",
        "Alquiler bruto cobrado:           ARS $1.000.000,00",
        "Comision inmobiliaria (5%):      -ARS $50.000,00",
        "Deducciones / Mantenimiento:     -ARS $0,00",
        "----------------------------------------------------",
        "NETO A TRANSFERIR AL PROPIETARIO: ARS $950.000,00",
      ],
    }),
    generatePdfBuffer({
      title: "[QA] Costa Sur Propiedades — Liquidacion Mensual USD",
      subtitle: `Periodo ${currentMonthIso} | Emitido por Gest`,
      lines: [
        "Documento QA de liquidacion mensual a propietario (USD).",
        "Alquiler bruto cobrado:           USD $1.400,00",
        "Comision inmobiliaria (5%):      -USD $70,00",
        "Deducciones / Mantenimiento:     -USD $0,00",
        "----------------------------------------------------",
        "NETO A TRANSFERIR AL PROPIETARIO: USD $1.330,00",
      ],
    }),
    generatePdfBuffer({
      title: "Comprobante de Pago / Recibo Adjunto — QA",
      subtitle: `Generado ${todayIso} | Gest Storage Privado`,
      lines: [
        "Comprobante de transferencia bancaria / recibo de ingresos.",
        "Entidad emisora: Banco Galicia / Transferencia Inmediata",
        "Referencia operacion: QA-TRF-2026-009184",
        "Estado: Acreditado",
        "----------------------------------------------------",
        "TOTAL ACREDITADO: VERIFICADO",
      ],
    }),
  ]);

  // =========================================================================
  // B. CREAR ORGANIZACIONES A Y B
  // =========================================================================
  const orgA = must(
    await admin
      .from("organizations")
      .insert({
        name: "[QA] Costa Sur Propiedades",
        slug: "qa-costa-sur-propiedades",
        default_region: "AR",
        default_currency: "ARS",
        timezone: QA_TIMEZONE,
        lead_assignment_mode: "by_property_then_manual",
        ai_auto_reply_enabled: true,
        business_hours: {
          monday: { enabled: true, open: "09:00", close: "19:00" },
          tuesday: { enabled: true, open: "09:00", close: "19:00" },
          wednesday: { enabled: true, open: "09:00", close: "19:00" },
          thursday: { enabled: true, open: "09:00", close: "19:00" },
          friday: { enabled: true, open: "09:00", close: "19:00" },
          saturday: { enabled: true, open: "09:30", close: "13:30" },
          sunday: { enabled: false, open: "09:00", close: "13:00" },
        },
      })
      .select("id, name")
      .single(),
    "crear Tenant A"
  );

  const orgB = must(
    await admin
      .from("organizations")
      .insert({
        name: "[QA] Norte Real Estate — RLS",
        slug: "qa-norte-real-estate-rls",
        default_region: "AR",
        default_currency: "USD",
        timezone: QA_TIMEZONE,
        lead_assignment_mode: "manual",
        ai_auto_reply_enabled: true,
        business_hours: {
          monday: { enabled: true, open: "09:00", close: "18:00" },
          tuesday: { enabled: true, open: "09:00", close: "18:00" },
          wednesday: { enabled: true, open: "09:00", close: "18:00" },
          thursday: { enabled: true, open: "09:00", close: "18:00" },
          friday: { enabled: true, open: "09:00", close: "18:00" },
          saturday: { enabled: false, open: "09:00", close: "13:00" },
          sunday: { enabled: false, open: "09:00", close: "13:00" },
        },
      })
      .select("id, name")
      .single(),
    "crear Tenant B"
  );

  // =========================================================================
  // C. SUBIR ASSETS PRIVADOS EN PARALELO (CONCURRENCIA MÁX. 6)
  // =========================================================================
  type UploadJob = {
    key: string;
    organizationId: string;
    folder: string;
    fileName: string;
    bytes: Uint8Array;
    contentType: string;
  };

  const uploadJobs: UploadJob[] = [
    ...propertyPngBuffers.map((p, idx) => ({
      key: `orgA_prop_${idx}`,
      organizationId: orgA.id,
      folder: "properties",
      fileName: p.name,
      bytes: p.bytes,
      contentType: "image/png",
    })),
    ...avatarPngBuffers.map((a, idx) => ({
      key: `orgA_avatar_${idx}`,
      organizationId: orgA.id,
      folder: "contacts",
      fileName: a.name,
      bytes: a.bytes,
      contentType: "image/png",
    })),
    {
      key: "orgA_settlement_ars",
      organizationId: orgA.id,
      folder: "settlements",
      fileName: `liquidacion-ars-${currentMonthIso}.pdf`,
      bytes: settlementPdfArs,
      contentType: "application/pdf",
    },
    {
      key: "orgA_settlement_usd",
      organizationId: orgA.id,
      folder: "settlements",
      fileName: `liquidacion-usd-${currentMonthIso}.pdf`,
      bytes: settlementPdfUsd,
      contentType: "application/pdf",
    },
    {
      key: "orgA_receipt_pdf",
      organizationId: orgA.id,
      folder: "receipts",
      fileName: `comprobante-transferencia-${currentMonthIso}.pdf`,
      bytes: receiptPdf,
      contentType: "application/pdf",
    },
    {
      key: "orgA_chat_img_1",
      organizationId: orgA.id,
      folder: "chat",
      fileName: "comprobante-transferencia-wa.png",
      bytes: propertyPngBuffers[0].bytes,
      contentType: "image/png",
    },
    {
      key: "orgA_chat_img_2",
      organizationId: orgA.id,
      folder: "chat",
      fileName: "foto-rotura-cocina-wa.png",
      bytes: propertyPngBuffers[2].bytes,
      contentType: "image/png",
    },
    {
      key: "orgA_chat_pdf",
      organizationId: orgA.id,
      folder: "chat",
      fileName: "recibo-sueldo-garantia.pdf",
      bytes: receiptPdf,
      contentType: "application/pdf",
    },
    {
      key: "orgA_chat_pdf_2",
      organizationId: orgA.id,
      folder: "chat",
      fileName: "ficha-reserva-propiedad.pdf",
      bytes: settlementPdfArs,
      contentType: "application/pdf",
    },
    // Tenant B assets aislados bajo `{orgB.id}/...`
    {
      key: "orgB_prop_0",
      organizationId: orgB.id,
      folder: "properties",
      fileName: "norte-propiedad-1.png",
      bytes: propertyPngBuffers[5].bytes,
      contentType: "image/png",
    },
    {
      key: "orgB_avatar_0",
      organizationId: orgB.id,
      folder: "contacts",
      fileName: "norte-avatar-1.png",
      bytes: avatarPngBuffers[1].bytes,
      contentType: "image/png",
    },
    {
      key: "orgB_settlement_pdf",
      organizationId: orgB.id,
      folder: "settlements",
      fileName: `norte-liquidacion-${currentMonthIso}.pdf`,
      bytes: settlementPdfUsd,
      contentType: "application/pdf",
    },
  ];

  const uploadedPaths = new Map<string, string>();
  const uploadResults = await runWithConcurrency(uploadJobs, 6, async (job) => {
    const storagePath = await uploadPrivateAsset({
      admin,
      bucket,
      organizationId: job.organizationId,
      folder: job.folder,
      fileName: job.fileName,
      bytes: job.bytes,
      contentType: job.contentType,
    });
    return { key: job.key, storagePath };
  });
  for (const r of uploadResults) {
    uploadedPaths.set(r.key, r.storagePath);
  }

  const orgAPropPaths = propertyPngBuffers.map(
    (_, idx) => uploadedPaths.get(`orgA_prop_${idx}`)!
  );
  const orgAAvatarPaths = avatarPngBuffers.map(
    (_, idx) => uploadedPaths.get(`orgA_avatar_${idx}`)!
  );

  // =========================================================================
  // D. CREAR 10 USUARIOS (9 ORG A + 1 ORG B) Y ROLES RBAC EN PARALELO
  // =========================================================================
  const userIds = await createQaUsersBatch(admin, [
    {
      key: "broker",
      email: "broker.qa@gest.test",
      fullName: "Martín Echeverría",
      phone: "+54 9 223 540-1001",
      mustChangePassword: false,
    },
    {
      key: "admin",
      email: "admin.qa@gest.test",
      fullName: "Lucía Ferreyra",
      phone: "+54 9 223 540-1002",
      mustChangePassword: false,
    },
    {
      key: "ventas1",
      email: "ventas1.qa@gest.test",
      fullName: "Santiago Pereyra",
      phone: "+54 9 223 540-1003",
      mustChangePassword: false,
    },
    {
      key: "ventas2",
      email: "ventas2.qa@gest.test",
      fullName: "Valentina Morales",
      phone: "+54 9 11 5400-1004",
      mustChangePassword: false,
    },
    {
      key: "tecnico1",
      email: "tecnico1.qa@gest.test",
      fullName: "Carlos Gómez",
      phone: "+54 9 223 540-1005",
      mustChangePassword: false,
    },
    {
      key: "tecnico2",
      email: "tecnico2.qa@gest.test",
      fullName: "Diego Benítez",
      phone: "+54 9 223 540-1006",
      mustChangePassword: false,
    },
    {
      key: "recepcion",
      email: "recepcion.qa@gest.test",
      fullName: "Camila Duarte",
      phone: "+54 9 223 540-1007",
      mustChangePassword: false,
    },
    {
      key: "lectura",
      email: "lectura.qa@gest.test",
      fullName: "Matías Quiroga",
      phone: "+54 9 223 540-1009",
      mustChangePassword: true,
    },
    {
      key: "inactivo",
      email: "inactivo.qa@gest.test",
      fullName: "Julián Paz",
      phone: "+54 9 223 540-1008",
      mustChangePassword: false,
    },
    {
      key: "brokerB",
      email: "broker.b@gest.test",
      fullName: "Esteban Alvear (Norte)",
      phone: "+54 9 11 5900-2001",
      mustChangePassword: false,
    },
  ]);

  const brokerUid = userIds.get("broker")!;
  const adminUid = userIds.get("admin")!;
  const ventas1Uid = userIds.get("ventas1")!;
  const ventas2Uid = userIds.get("ventas2")!;
  const tecnico1Uid = userIds.get("tecnico1")!;
  const tecnico2Uid = userIds.get("tecnico2")!;
  const recepcionUid = userIds.get("recepcion")!;
  const lecturaUid = userIds.get("lectura")!;
  const inactivoUid = userIds.get("inactivo")!;
  const brokerBUid = userIds.get("brokerB")!;

  const [rolesA, rolesB] = await Promise.all([
    createRolesBatch(admin, orgA.id, [
      {
        key: "owner",
        name: "Propietario (Owner)",
        description: "Control total de la inmobiliaria, roles, finanzas y auditoría.",
        isSystemOwner: true,
        permissions: ALL_PERMISSIONS,
      },
      {
        key: "admin",
        name: "Administración y Alquileres",
        description:
          "Gestión de alquileres, cobranzas, liquidaciones, caja y mantenimiento sin team:manage.",
        isSystemOwner: false,
        permissions: [
          "dashboard:read",
          "properties:read",
          "contacts:read",
          "contacts:write",
          "leases:read",
          "leases:write",
          "billing:read",
          "billing:write",
          "maintenance:read",
          "maintenance:write",
          "calendar:read",
          "calendar:write",
          "ai:use",
        ],
      },
      {
        key: "sales",
        name: "Asesor Comercial",
        description:
          "Operación comercial (propiedades, contactos, embudo, chat y calendario) sin finanzas ni equipo.",
        isSystemOwner: false,
        permissions: [
          "dashboard:read",
          "properties:read",
          "properties:write",
          "contacts:read",
          "contacts:write",
          "deals:read",
          "deals:write",
          "chat:read",
          "chat:write",
          "calendar:read",
          "calendar:write",
          "ai:use",
        ],
      },
      {
        key: "maintenance",
        name: "Mantenimiento",
        description: "Órdenes de trabajo y chat interno sin permisos financieros ni gestión de equipo.",
        isSystemOwner: false,
        permissions: ["dashboard:read", "maintenance:read", "maintenance:write"],
      },
      {
        key: "reception",
        name: "Recepción",
        description:
          "Atención al público, carga/edición de contactos, agenda de visitas, bandeja de chat y chat interno sin acceso financiero ni equipo.",
        isSystemOwner: false,
        permissions: [
          "dashboard:read",
          "properties:read",
          "contacts:read",
          "contacts:write",
          "calendar:read",
          "calendar:write",
          "chat:read",
          "chat:write",
          "ai:use",
        ],
      },
      {
        key: "readonly",
        name: "Solo Lectura",
        description: "Consulta de dashboard, propiedades, contactos, embudo y calendario sin escritura.",
        isSystemOwner: false,
        permissions: [
          "dashboard:read",
          "properties:read",
          "contacts:read",
          "deals:read",
          "calendar:read",
        ],
      },
    ]),
    createRolesBatch(admin, orgB.id, [
      {
        key: "ownerB",
        name: "Propietario",
        description: "Control total del tenant Norte Real Estate — RLS.",
        isSystemOwner: true,
        permissions: ALL_PERMISSIONS,
      },
    ]),
  ]);

  // 8 Miembros Org A (incluyendo Julián Paz is_active = false)
  const membersA = await insertInChunks(admin, "organization_members", [
    {
      organization_id: orgA.id,
      user_id: brokerUid,
      role_id: rolesA.get("owner")!,
      member_type: "broker",
      specialty: "Dirección General y Grandes Operaciones",
      is_active: true,
      rating_avg: null,
      rating_count: 0,
      created_by: brokerUid,
    },
    {
      organization_id: orgA.id,
      user_id: adminUid,
      role_id: rolesA.get("admin")!,
      member_type: "admin",
      specialty: "Administración de Alquileres y Liquidaciones",
      is_active: true,
      rating_avg: null,
      rating_count: 0,
      created_by: brokerUid,
    },
    {
      organization_id: orgA.id,
      user_id: ventas1Uid,
      role_id: rolesA.get("sales")!,
      member_type: "sales",
      specialty: "Güemes, Playa Grande y Palermo",
      is_active: true,
      rating_avg: null,
      rating_count: 0,
      created_by: brokerUid,
    },
    {
      organization_id: orgA.id,
      user_id: ventas2Uid,
      role_id: rolesA.get("sales")!,
      member_type: "sales",
      specialty: "Belgrano, Recoleta y Nordelta",
      is_active: true,
      rating_avg: null,
      rating_count: 0,
      created_by: brokerUid,
    },
    {
      organization_id: orgA.id,
      user_id: tecnico1Uid,
      role_id: rolesA.get("maintenance")!,
      member_type: "maintenance",
      specialty: "Plomería y Gas",
      is_active: true,
      rating_avg: null,
      rating_count: 0,
      created_by: brokerUid,
    },
    {
      organization_id: orgA.id,
      user_id: tecnico2Uid,
      role_id: rolesA.get("maintenance")!,
      member_type: "maintenance",
      specialty: "Electricidad y Aires Acondicionados",
      is_active: true,
      rating_avg: null,
      rating_count: 0,
      created_by: brokerUid,
    },
    {
      organization_id: orgA.id,
      user_id: recepcionUid,
      role_id: rolesA.get("reception")!,
      member_type: "other",
      specialty: "Recepción, Atención y Derivación",
      is_active: true,
      rating_avg: null,
      rating_count: 0,
      created_by: brokerUid,
    },
    {
      organization_id: orgA.id,
      user_id: lecturaUid,
      role_id: rolesA.get("readonly")!,
      member_type: "other",
      specialty: "Auditoría y Consulta — Solo Lectura",
      is_active: true,
      rating_avg: null,
      rating_count: 0,
      created_by: brokerUid,
    },
    {
      organization_id: orgA.id,
      user_id: inactivoUid,
      role_id: rolesA.get("sales")!,
      member_type: "sales",
      specialty: "Ex Asesor — Baja Administrativa",
      is_active: false,
      rating_avg: null,
      rating_count: 0,
      created_by: brokerUid,
    },
  ]);

  const tecnico1MemberId = membersA.find((m) => m.user_id === tecnico1Uid)!.id;
  const tecnico2MemberId = membersA.find((m) => m.user_id === tecnico2Uid)!.id;

  // =========================================================================
  // E. TENANT A — 75 CONTACTOS REALISTAS (multi-rol + casos borde)
  // =========================================================================
  const contactRowsA: PublicTables["contacts"]["Insert"][] = [];

  for (let i = 0; i < 75; i += 1) {
    const firstName = FIRST_NAMES_AR[i % FIRST_NAMES_AR.length];
    const lastName = LAST_NAMES_AR[(i * 7 + 3) % LAST_NAMES_AR.length];
    let fullName = `${firstName} ${lastName}`;
    const isAreaCodeMdp = i % 2 === 0;
    const phoneDigits = isAreaCodeMdp
      ? `5492235${String(100000 + i * 137).slice(0, 6)}`
      : `549116${String(200000 + i * 193).slice(0, 7)}`;
    const phoneFormatted = isAreaCodeMdp
      ? `+54 9 223 5${phoneDigits.slice(7, 9)}-${phoneDigits.slice(9)}`
      : `+54 9 11 6${phoneDigits.slice(6, 9)}-${phoneDigits.slice(9)}`;

    let email: string | null = `${firstName.toLowerCase().replace(/\s+/g, ".")}.${lastName
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")}${i + 1}@clientes.ejemplo.ar`;
    let nationalId: string | null = `${22 + (i % 20)}.${String(100 + ((i * 37) % 899))}.${String(100 + ((i * 53) % 899))}`;
    let birthDate: string | null = `${1968 + (i % 32)}-${String((i % 12) + 1).padStart(2, "0")}-${String(((i * 3) % 27) + 1).padStart(2, "0")}`;
    let avatarPath: string | null =
      i < 24 ? orgAAvatarPaths[i % orgAAvatarPaths.length] : null;
    let notes: string | null = null;
    let roles: string[];
    let categoryTag: "purchased" | "for_sale" | "rented" | "for_rent" | "none";
    let sourceChannel:
      | "whatsapp"
      | "instagram"
      | "messenger"
      | "manual"
      | "portal"
      | "referral" = "whatsapp";
    let assignedTo: string | null = brokerUid;
    let budgetMin: number | null = null;
    let budgetMax: number | null = null;
    let currency: "ARS" | "USD" = "ARS";
    const tags: string[] = [
      CONTACT_TAG_POOL[i % CONTACT_TAG_POOL.length],
      CONTACT_TAG_POOL[(i + 3) % CONTACT_TAG_POOL.length],
    ];

    if (i < 18) {
      // 18 Propietarios (4 combinados owner+buyer / owner+lead)
      if (i < 2) {
        roles = ["owner", "buyer"];
        categoryTag = "for_sale";
        currency = "USD";
        budgetMin = 180000;
        budgetMax = 340000;
      } else if (i < 4) {
        roles = ["owner", "lead"];
        categoryTag = "for_rent";
        currency = "ARS";
        budgetMin = 800000;
        budgetMax = 1200000;
      } else {
        roles = ["owner"];
        categoryTag = i < 12 ? "rented" : "for_sale";
        currency = i % 3 === 0 ? "USD" : "ARS";
      }
      sourceChannel = i % 2 === 0 ? "referral" : "manual";
      assignedTo = i % 3 === 0 ? brokerUid : i % 3 === 1 ? adminUid : ventas1Uid;
      notes = "Propietario con cartera administrada por Costa Sur Propiedades.";
    } else if (i < 38) {
      // 20 Inquilinos (3 combinados tenant+buyer)
      const tenantIdx = i - 18;
      roles = tenantIdx < 3 ? ["tenant", "buyer"] : ["tenant"];
      categoryTag = "rented";
      currency = tenantIdx % 4 === 0 ? "USD" : "ARS";
      if (tenantIdx < 3) {
        budgetMin = 110000;
        budgetMax = 190000;
        currency = "USD";
      }
      sourceChannel = tenantIdx % 3 === 0 ? "portal" : "whatsapp";
      assignedTo = tenantIdx % 2 === 0 ? adminUid : ventas1Uid;
      notes = "Inquilino con contrato registrado y seguimiento de cobranza mensual.";
    } else if (i < 66) {
      // 28 Leads (ARS 550k-1.8M y USD 75k-420k, asignados y sin asignar)
      const leadIdx = i - 38;
      roles = leadIdx % 4 === 0 ? ["lead", "buyer"] : ["lead"];
      const isUsd = leadIdx % 2 === 0;
      currency = isUsd ? "USD" : "ARS";
      categoryTag = isUsd ? "for_sale" : "for_rent";
      if (isUsd) {
        budgetMin = 75000 + (leadIdx % 8) * 30000;
        budgetMax = budgetMin + 75000;
      } else {
        budgetMin = 550000 + (leadIdx % 7) * 140000;
        budgetMax = Math.min(1800000, budgetMin + 280000);
      }
      sourceChannel =
        leadIdx % 5 === 0
          ? "instagram"
          : leadIdx % 7 === 0
            ? "messenger"
            : leadIdx % 4 === 0
              ? "portal"
              : "whatsapp";
      assignedTo =
        leadIdx % 4 === 0
          ? null
          : leadIdx % 2 === 0
            ? ventas1Uid
            : ventas2Uid;
      notes = isUsd
        ? "Busca inmueble en USD con escritura inmediata o apto crédito."
        : "Interesado en alquiler tradicional 24 meses con ajuste ICL/IPC.";
    } else if (i < 72) {
      // 6 Compradores cerrados / Inversores
      roles = ["buyer"];
      categoryTag = "purchased";
      currency = "USD";
      budgetMin = 150000 + (i - 66) * 45000;
      budgetMax = budgetMin + 120000;
      sourceChannel = "referral";
      assignedTo = i % 2 === 0 ? brokerUid : ventas2Uid;
      notes = "Comprador inversor recurrente con operaciones cerradas.";
    } else {
      // 3 Proveedores externos / Otros
      roles = i === 74 ? ["provider", "other"] : ["provider"];
      categoryTag = "none";
      currency = "ARS";
      sourceChannel = "manual";
      assignedTo = adminUid;
      fullName =
        i === 72
          ? "ClimaSur Servicios SRL (Ing. Marcos Rossi)"
          : i === 73
            ? "Sanitarios Costa Atlántica (Pablo Ferretti)"
            : "Estudio Jurídico & Escribanía Ledesma";
      notes = "Proveedor externo verificado para mantenimiento o gestoría.";
    }

    // 5+ contactos borde con campos opcionales en null (leads índices 58..63)
    if (i >= 58 && i <= 63) {
      email = null;
      nationalId = null;
      birthDate = null;
      avatarPath = null;
      notes = null;
    }

    // 2 contactos con textos muy largos para probar truncado (indices 45 y 46)
    if (i === 45) {
      fullName =
        "María Guadalupe de la Santísima Trinidad Echeverría Montalvo y Villalobos";
      email =
        "maria.guadalupe.echeverria.montalvo.inversiones.inmobiliarias@corporacion-patagonica.ejemplo.ar";
      notes =
        "Cliente inversora con cartera diversificada en Capital Federal, Mar del Plata y Zona Norte; requiere reportes detallados en PDF con rendimiento neto anual, análisis comparativo de expensas y proyecciones de ajuste ICL/IPC.";
    } else if (i === 46) {
      fullName =
        "Juan Sebastián Maximiliano Domínguez Aristizábal — Representante Grupo Inversor";
      email =
        "j.s.m.dominguez.aristizabal.desarrollos.inmobiliarios.premium@holding-del-sur.ejemplo.ar";
      notes =
        "Contacto corporativo para compra de múltiples unidades de pozo o renta inmediata en USD con escrituración simultánea y administración integral a cargo de la inmobiliaria.";
    }

    contactRowsA.push({
      organization_id: orgA.id,
      assigned_to: assignedTo,
      full_name: fullName,
      email,
      phone: phoneFormatted,
      whatsapp_id: sourceChannel === "whatsapp" || i < 40 ? phoneDigits : null,
      instagram_handle:
        sourceChannel === "instagram" ? `@${firstName.toLowerCase()}.${lastName.toLowerCase()}` : null,
      messenger_psid:
        sourceChannel === "messenger" ? `qa_psid_cs_${i + 1}` : null,
      national_id: nationalId,
      birth_date: birthDate,
      avatar_storage_path: avatarPath,
      contact_roles: roles,
      category_tag: categoryTag,
      status: "active",
      source_channel: sourceChannel,
      budget_min: budgetMin,
      budget_max: budgetMax,
      currency,
      tags,
      notes,
    });
  }

  const contactsA = await insertInChunks(admin, "contacts", contactRowsA, 50);
  const ownersA = contactsA.slice(0, 18);
  const tenantsA = contactsA.slice(18, 38);
  const leadsA = contactsA.slice(38, 66);
  const buyersA = contactsA.slice(66, 72);

  // =========================================================================
  // F. TENANT A — 45 PROPIEDADES + FOTOS EN property_media
  // =========================================================================
  const propertyRowsA: PublicTables["properties"]["Insert"][] = [];

  const propertyTypesRent = ["apartment", "ph", "house", "apartment", "office"] as const;
  const propertyTypesSale = [
    "apartment",
    "house",
    "ph",
    "commercial",
    "office",
    "land",
  ] as const;

  for (let i = 0; i < 45; i += 1) {
    const loc = NEIGHBORHOODS[i % NEIGHBORHOODS.length];
    // Al menos 5 propietarios (ownersA[0..4]) acumulan múltiples inmuebles
    const owner = i < 15 ? ownersA[i % 5] : ownersA[i % ownersA.length];
    const isSqft = i === 19 || i === 29 || i === 38;
    const areaUnit: "m2" | "sqft" = isSqft ? "sqft" : "m2";

    let code: string;
    let title: string;
    let addressLine = `${loc.street} ${450 + i * 115}${i % 3 === 0 ? `, Piso ${(i % 9) + 1}` : ""}`;
    let operationType: "rent" | "sale";
    let status: "available" | "reserved" | "rented" | "sold" | "purchased";
    let propertyType:
      | "apartment"
      | "house"
      | "ph"
      | "commercial"
      | "office"
      | "land";
    let price: number;
    let expensesAmount: number;
    let currency: "ARS" | "USD";

    if (i < 18) {
      // 18 Alquiladas (13 ARS + 5 USD)
      operationType = "rent";
      status = "rented";
      propertyType = propertyTypesRent[i % propertyTypesRent.length];
      code = `CS-RNT-${String(i + 1).padStart(2, "0")}`;
      if (i === 10) {
        // Caso Test Mantenimiento A: ARS $1.000.000
        currency = "ARS";
        price = 1000000;
        expensesAmount = 195000;
      } else if (i === 11) {
        // Caso Test Mantenimiento B: USD $1.200
        currency = "USD";
        price = 1200;
        expensesAmount = 180000;
      } else if (i < 13) {
        currency = "ARS";
        const arsRents = [
          620000, 740000, 880000, 950000, 1120000, 540000, 690000, 810000,
          1250000, 1450000, 1000000, 480000, 920000,
        ];
        price = arsRents[i];
        expensesAmount = 85000 + (i % 6) * 28000;
      } else {
        currency = "USD";
        const usdRents = [850, 1100, 1450, 1850, 2400];
        price = usdRents[(i - 13) % usdRents.length];
        expensesAmount = 150000 + (i % 4) * 35000;
      }
      title = `${propertyType === "house" ? "Casa" : propertyType === "ph" ? "PH" : propertyType === "office" ? "Oficina" : "Depto"} ${2 + (i % 4)} amb en ${loc.neighborhood}`;
    } else if (i < 28) {
      // 10 En alquiler (7 ARS incl. exacto 900.000 + 175.500 expensas; 3 USD)
      const idx = i - 18;
      operationType = "rent";
      status = idx >= 8 ? "reserved" : "available";
      propertyType = propertyTypesRent[idx % propertyTypesRent.length];
      code = `CS-ALQ-${String(idx + 1).padStart(2, "0")}`;
      if (idx === 0) {
        currency = "ARS";
        price = 900000;
        expensesAmount = 175500;
        title = "Depto 3 ambientes luminoso con balcón corrido en Palermo";
      } else if (idx < 7) {
        currency = "ARS";
        price = 520000 + idx * 115000;
        expensesAmount = 95000 + idx * 18000;
        title = `${propertyType === "ph" ? "PH reciclado" : "Depto a estrenar"} ${2 + (idx % 3)} amb en ${loc.neighborhood}`;
      } else {
        currency = "USD";
        price = 950 + (idx - 7) * 350;
        expensesAmount = 160000;
        title = `Semipiso amoblado ${2 + (idx % 2)} amb en ${loc.neighborhood}`;
      }
    } else if (i < 41) {
      // 13 En venta (todas USD 85k-580k)
      const idx = i - 28;
      operationType = "sale";
      status = idx >= 11 ? "reserved" : "available";
      propertyType = propertyTypesSale[idx % propertyTypesSale.length];
      code = `CS-VTA-${String(idx + 1).padStart(2, "0")}`;
      currency = "USD";
      const salePrices = [
        85000, 128000, 165000, 195000, 230000, 275000, 310000, 365000, 420000,
        485000, 580000, 149000, 255000,
      ];
      price = salePrices[idx];
      expensesAmount = propertyType === "house" || propertyType === "land" ? 0 : 120000 + idx * 12000;
      const typeLabel =
        propertyType === "house"
          ? "Casa con jardín y pileta"
          : propertyType === "ph"
            ? "PH sin expensas con terraza"
            : propertyType === "commercial"
              ? "Local comercial esquina"
              : propertyType === "office"
                ? "Piso de oficinas AAA"
                : propertyType === "land"
                  ? "Lote residencial central"
                  : "Depto semipiso con amenities";
      title = `${typeLabel} en ${loc.neighborhood}`;
    } else {
      // 4 Compradas (operaciones cerradas)
      const idx = i - 41;
      operationType = "sale";
      status = idx < 2 ? "purchased" : "sold";
      propertyType = propertyTypesSale[idx % propertyTypesSale.length];
      code = `CS-CMP-${String(idx + 1).padStart(2, "0")}`;
      currency = "USD";
      price = 175000 + idx * 65000;
      expensesAmount = 110000;
      title = `Operación cerrada — ${propertyType === "commercial" ? "Local comercial" : "Propiedad"} en ${loc.neighborhood}`;
    }

    // 2 propiedades con títulos y direcciones muy extensos para probar truncado
    if (i === 21) {
      title =
        "Espectacular Semipiso Panorámico 4 Ambientes con Dependencia, Balcón Aterrazado con Parrilla Propia, Doble Cochera Cubierta y Baulera en Torre Premium";
      addressLine =
        "Av. Libertador General José de San Martín 4890, Torre Norte, Piso 18, Unidad Funcional 18-B (frente a los Bosques)";
    } else if (i === 33) {
      title =
        "Residencia Racionalista de Categoría Internacional sobre Lote Interno al Lago Central con Muelle Propio, Piscina Climatizada y Quincho Cerrado";
      addressLine =
        "Boulevard de los Lagos y Camino de los Remeros Km 4,5 — Barrio Cerrado Los Castores, Parcela 214-Bis";
    }

    // 8 propiedades sin agente asignado (índices seleccionados)
    const unassignedIndices = new Set([19, 22, 25, 29, 31, 35, 39, 43]);
    const assignedAgentId = unassignedIndices.has(i)
      ? null
      : i % 3 === 0
        ? ventas1Uid
        : i % 3 === 1
          ? ventas2Uid
          : brokerUid;

    const totalArea = isSqft ? 980 + (i % 5) * 260 : 52 + (i % 9) * 24;
    const coveredArea = Math.round(totalArea * 0.86);

    propertyRowsA.push({
      organization_id: orgA.id,
      owner_contact_id: owner.id,
      assigned_agent_id: assignedAgentId,
      code,
      title,
      description: `Inmueble administrado por Costa Sur Propiedades en ${loc.neighborhood}, ${loc.city}. Excelente luminosidad, estado impecable y documentación al día.`,
      property_type: propertyType,
      operation_type: operationType,
      status,
      address_line: addressLine,
      neighborhood: loc.neighborhood,
      city: loc.city,
      state_province: loc.province,
      country: "AR",
      price,
      expenses_amount: expensesAmount,
      currency,
      rooms: propertyType === "land" ? 0 : 2 + (i % 4),
      bedrooms: propertyType === "land" || propertyType === "office" || propertyType === "commercial" ? 0 : 1 + (i % 3),
      bathrooms: propertyType === "land" ? 0 : 1 + (i % 3),
      total_area: totalArea,
      covered_area: coveredArea,
      area_unit: areaUnit,
      features: {
        balcony: i % 2 === 0,
        garage: i % 3 === 0,
        pool: i % 4 === 0,
        credit_eligible: operationType === "sale" && i % 2 === 0,
      },
    });
  }

  const propertiesA = await insertInChunks(admin, "properties", propertyRowsA, 50);

  // 35 propiedades con 2–4 fotos reales en property_media; 10 propiedades SIN fotos (i = 35..44? No, mezclemos: 10 índices repartidos)
  const noPhotoPropertyIndices = new Set([4, 9, 14, 17, 20, 24, 28, 34, 40, 44]);
  const mediaRowsA: PublicTables["property_media"]["Insert"][] = [];

  for (let i = 0; i < propertiesA.length; i += 1) {
    if (noPhotoPropertyIndices.has(i)) continue;
    const photoCount = 2 + (i % 3); // 2, 3 o 4 fotos
    for (let p = 0; p < photoCount; p += 1) {
      const storagePath = orgAPropPaths[(i + p) % orgAPropPaths.length];
      const pngBytes = propertyPngBuffers[(i + p) % propertyPngBuffers.length].bytes;
      mediaRowsA.push({
        organization_id: orgA.id,
        property_id: propertiesA[i].id,
        storage_path: storagePath,
        media_type: "image",
        mime_type: "image/png",
        file_size_bytes: pngBytes.byteLength,
        is_cover: p === 0,
        sort_order: p,
        uploaded_by: brokerUid,
      });
    }
  }

  const propertyMediaA = await insertInChunks(
    admin,
    "property_media",
    mediaRowsA,
    80
  );

  // =========================================================================
  // G. TENANT A — 22 CONTRATOS (18 activos/expiring + 4 históricos) + 24 ENCUESTAS
  // =========================================================================
  const contractRowsA: PublicTables["contracts"]["Insert"][] = [];
  const adjustmentIndices: Array<"ICL" | "IPC" | "FIXED"> = [
    "ICL",
    "IPC",
    "FIXED",
  ];

  // 18 Contratos activos / por vencer vinculados a propertiesA[0..17]
  for (let i = 0; i < 18; i += 1) {
    const prop = propertiesA[i];
    const tenant = tenantsA[i];
    const ownerId = prop.owner_contact_id ?? ownersA[i % ownersA.length].id;
    const isCaseA = i === 10; // ARS $1.000.000, 5%
    const isCaseB = i === 11; // USD $1.200, 6%
    const isExpiringSoon = i === 16 || i === 17; // fin en próximos 15-25 días
    const hasUpcomingAdjustment = i === 13 || i === 14 || i === 15; // ajuste en próximos 2-10 días

    const startDate = addMonthsIso(todayIso, -12 - (i % 6));
    const endDate = isExpiringSoon
      ? shiftIsoDays(todayIso, i === 16 ? 16 : 24)
      : addMonthsIso(todayIso, 10 + (i % 12));
    const nextAdjustmentDate = hasUpcomingAdjustment
      ? shiftIsoDays(todayIso, 2 + (i - 13) * 4)
      : addMonthsIso(todayIso, 2 + (i % 3));
    const commissionPct = isCaseA
      ? 5
      : isCaseB
        ? 6
        : 4 + (i % 4); // 4%, 5%, 6%, 7%

    contractRowsA.push({
      organization_id: orgA.id,
      property_id: prop.id,
      tenant_contact_id: tenant.id,
      owner_contact_id: ownerId,
      assigned_to: i % 2 === 0 ? adminUid : brokerUid,
      status: isExpiringSoon ? "expiring" : "active",
      start_date: startDate,
      end_date: endDate,
      monthly_rent: Number(prop.price ?? 850000),
      currency: prop.currency === "USD" ? "USD" : "ARS",
      security_deposit: Number(prop.price ?? 850000),
      owner_commission_pct: commissionPct,
      payment_due_day: 10,
      adjustment_index: adjustmentIndices[i % adjustmentIndices.length],
      adjustment_frequency_months: 3,
      next_adjustment_date: nextAdjustmentDate,
      last_adjustment_pct: i % 3 === 0 ? 11.4 : null,
      last_adjustment_at:
        i % 3 === 0 ? artLocalToUtcIso(addMonthsIso(todayIso, -3), "10:00") : null,
      notes: isCaseA
        ? "CASO TEST A: ARS $1.000.000 (5%) cobrado sin liquidar + 2 órdenes de mantenimiento ARS ($40k + $25k) listas para descontar."
        : isCaseB
          ? "CASO TEST B: USD $1.200 (6%) cobrado sin liquidar + 1 orden USD ($120) y 1 orden ARS ($35k) para verificar no mezcla de monedas."
          : `Contrato vigente ${prop.code} con actualización trimestral.`,
    });
  }

  // 4 Contratos históricos finalizados (`expired` / `terminated`)
  for (let h = 0; h < 4; h += 1) {
    const prop = propertiesA[18 + h];
    const tenant = tenantsA[16 + h];
    const ownerId = prop.owner_contact_id ?? ownersA[h].id;
    contractRowsA.push({
      organization_id: orgA.id,
      property_id: prop.id,
      tenant_contact_id: tenant.id,
      owner_contact_id: ownerId,
      assigned_to: adminUid,
      status: h < 2 ? "expired" : "terminated",
      start_date: addMonthsIso(todayIso, -26 - h * 2),
      end_date: addMonthsIso(todayIso, -2 - h),
      monthly_rent: 640000 + h * 90000,
      currency: "ARS",
      security_deposit: 640000,
      owner_commission_pct: 5,
      payment_due_day: 10,
      adjustment_index: "ICL",
      adjustment_frequency_months: 6,
      next_adjustment_date: null,
      last_adjustment_pct: null,
      last_adjustment_at: null,
      notes:
        h < 2
          ? "Contrato finalizado por cumplimiento de plazo y entrega conforme."
          : "Rescisión anticipada acordada sin deuda pendiente.",
    });
  }

  const contractsA = await insertInChunks(admin, "contracts", contractRowsA, 50);
  const activeContractsA = contractsA.slice(0, 18);

  // 24 Encuestas trimestrales (18 completed + 6 scheduled/sent)
  const surveyComments = [
    "Excelente atención de Lucía en administración y respuesta rápida.",
    "Muy buena coordinación en los arreglos del departamento.",
    "Todo en orden con los comprobantes y avisos de vencimiento.",
    "Conforme con la gestión, aunque la reparación demoró un día extra.",
    "Trato muy cordial y transparente de todo el equipo de Costa Sur.",
    "Liquidaciones y recibos siempre claros y puntuales.",
  ];
  const surveyRowsA: PublicTables["tenant_surveys"]["Insert"][] = [];

  for (let i = 0; i < 24; i += 1) {
    const c = activeContractsA[i % activeContractsA.length];
    const isCompleted = i < 18;
    const score = 6 + (i % 5); // 6..10
    const scheduledDate = isCompleted
      ? shiftIsoDays(todayIso, -(12 + i * 11))
      : shiftIsoDays(todayIso, 3 + (i - 18) * 5);

    surveyRowsA.push({
      organization_id: orgA.id,
      contract_id: c.id,
      tenant_contact_id: c.tenant_contact_id,
      period_label: `Trimestre ${(i % 4) + 1} (${scheduledDate.slice(0, 7)})`,
      scheduled_send_at: artLocalToUtcIso(scheduledDate, "11:00"),
      sent_at: isCompleted || i === 18 || i === 19 ? artLocalToUtcIso(scheduledDate, "11:05") : null,
      responded_at: isCompleted ? artLocalToUtcIso(shiftIsoDays(scheduledDate, 1), "14:30") : null,
      status: isCompleted ? "completed" : i < 20 ? "sent" : "scheduled",
      score: isCompleted ? score : null,
      feedback: isCompleted ? surveyComments[i % surveyComments.length] : null,
    });
  }

  const tenantSurveysA = await insertInChunks(
    admin,
    "tenant_surveys",
    surveyRowsA,
    50
  );

  // =========================================================================
  // H. TENANT A — 360+ ASIENTOS HISTÓRICOS (12 MESES) + 36 ÓRDENES + 24 RESEÑAS
  // =========================================================================
  const settlementArsPath = uploadedPaths.get("orgA_settlement_ars")!;
  const settlementUsdPath = uploadedPaths.get("orgA_settlement_usd")!;
  const receiptPdfPath = uploadedPaths.get("orgA_receipt_pdf")!;

  // 1) Crear las 36 órdenes de mantenimiento primero (para poder vincular work_order_id en maintenance_expense)
  const woTemplates: Array<{
    title: string;
    category:
      | "plumbing"
      | "electrical"
      | "hvac"
      | "painting"
      | "locksmith"
      | "appliance"
      | "general";
    desc: string;
  }> = [
    { title: "Pérdida en termotanque y válvula de alivio", category: "plumbing", desc: "Reemplazo de válvula de seguridad y control de presión." },
    { title: "Cortocircuito en tablero seccional", category: "electrical", desc: "Cambio de térmica bipolar y disyuntor diferencial." },
    { title: "Filtración en desagüe de balcón", category: "general", desc: "Sellado impermeabilizante con membrana líquida." },
    { title: "Cambio de cerradura multipunto puerta principal", category: "locksmith", desc: "Cilindro nuevo y entrega de 3 juegos de llaves." },
    { title: "Service y carga de gas aire acondicionado split", category: "hvac", desc: "Limpieza de filtros, control de fuga y carga R410A." },
    { title: "Pintura de entrega y reparación de humedad", category: "painting", desc: "Enduido y dos manos de látex lavable interior." },
    { title: "Reparación de horno eléctrico empotrable", category: "appliance", desc: "Cambio de resistencia inferior y termostato." },
  ];

  const workOrderRowsA: PublicTables["work_orders"]["Insert"][] = [];

  // 0..10 (11 órdenes): completed históricas owner (luego se linkean a owner_settlements pasados)
  for (let i = 0; i < 11; i += 1) {
    const contract = activeContractsA[i % 10];
    const tpl = woTemplates[i % woTemplates.length];
    const doneDate = getMonthDayIso(todayIso, -(1 + (i % 9)), 14);
    const cost = contract.currency === "USD" ? 110 + i * 15 : 32000 + i * 6500;
    workOrderRowsA.push({
      organization_id: orgA.id,
      property_id: contract.property_id,
      contract_id: contract.id,
      reported_by_contact_id: contract.tenant_contact_id,
      assigned_member_id: i % 2 === 0 ? tecnico1MemberId : tecnico2MemberId,
      title: tpl.title,
      description: tpl.desc,
      category: tpl.category,
      priority: i % 3 === 0 ? "high" : "medium",
      status: "completed",
      scheduled_for: artLocalToUtcIso(shiftIsoDays(doneDate, -1), "10:00"),
      completed_at: artLocalToUtcIso(doneDate, "15:30"),
      estimated_cost: cost,
      actual_cost: cost,
      currency: contract.currency === "USD" ? "USD" : "ARS",
      charged_to: "owner",
      evidence_storage_paths: [],
      settled_in_entry_id: null, // Se actualizará abajo al crear los owner_settlements históricos
      created_by: adminUid,
    });
  }

  // 11..12 (2 órdenes): CASO TEST MANTENIMIENTO A (Contract #10 ARS $1.000.000 -> $40k + $25k sin liquidar)
  const contractCaseA = activeContractsA[10];
  workOrderRowsA.push(
    {
      organization_id: orgA.id,
      property_id: contractCaseA.property_id,
      contract_id: contractCaseA.id,
      reported_by_contact_id: contractCaseA.tenant_contact_id,
      assigned_member_id: tecnico1MemberId,
      title: "Reparación pérdida bajo mesada cocina (Caso Test A #1)",
      description: "Reemplazo de sifón y flexibles mallados a cargo propietario.",
      category: "plumbing",
      priority: "high",
      status: "completed",
      scheduled_for: artLocalToUtcIso(shiftIsoDays(todayIso, -5), "10:00"),
      completed_at: artLocalToUtcIso(shiftIsoDays(todayIso, -4), "13:00"),
      estimated_cost: 40000,
      actual_cost: 40000,
      currency: "ARS",
      charged_to: "owner",
      evidence_storage_paths: [],
      settled_in_entry_id: null,
      created_by: adminUid,
    },
    {
      organization_id: orgA.id,
      property_id: contractCaseA.property_id,
      contract_id: contractCaseA.id,
      reported_by_contact_id: contractCaseA.tenant_contact_id,
      assigned_member_id: tecnico2MemberId,
      title: "Cambio de disyuntor diferencial tablero (Caso Test A #2)",
      description: "Disyuntor 40A certificado instalado en unidad.",
      category: "electrical",
      priority: "high",
      status: "completed",
      scheduled_for: artLocalToUtcIso(shiftIsoDays(todayIso, -3), "15:00"),
      completed_at: artLocalToUtcIso(shiftIsoDays(todayIso, -2), "17:00"),
      estimated_cost: 25000,
      actual_cost: 25000,
      currency: "ARS",
      charged_to: "owner",
      evidence_storage_paths: [],
      settled_in_entry_id: null,
      created_by: adminUid,
    }
  );

  // 13..14 (2 órdenes): CASO TEST MANTENIMIENTO B (Contract #11 USD $1.200 -> 1 USD $120 + 1 ARS $35.000)
  const contractCaseB = activeContractsA[11];
  workOrderRowsA.push(
    {
      organization_id: orgA.id,
      property_id: contractCaseB.property_id,
      contract_id: contractCaseB.id,
      reported_by_contact_id: contractCaseB.tenant_contact_id,
      assigned_member_id: tecnico2MemberId,
      title: "Reemplazo placa electrónica aire inverter (Caso Test B — USD)",
      description: "Repuesto importado cotizado en USD a descontar del propietario.",
      category: "hvac",
      priority: "urgent",
      status: "completed",
      scheduled_for: artLocalToUtcIso(shiftIsoDays(todayIso, -4), "11:00"),
      completed_at: artLocalToUtcIso(shiftIsoDays(todayIso, -3), "16:00"),
      estimated_cost: 120,
      actual_cost: 120,
      currency: "USD",
      charged_to: "owner",
      evidence_storage_paths: [],
      settled_in_entry_id: null,
      created_by: adminUid,
    },
    {
      organization_id: orgA.id,
      property_id: contractCaseB.property_id,
      contract_id: contractCaseB.id,
      reported_by_contact_id: contractCaseB.tenant_contact_id,
      assigned_member_id: tecnico1MemberId,
      title: "Destapación pluvial balcón en pesos (Caso Test B — ARS no mezclable)",
      description: "Orden en ARS sobre contrato USD: NO debe sumarse a liquidación USD.",
      category: "plumbing",
      priority: "medium",
      status: "completed",
      scheduled_for: artLocalToUtcIso(shiftIsoDays(todayIso, -2), "09:30"),
      completed_at: artLocalToUtcIso(shiftIsoDays(todayIso, -1), "12:00"),
      estimated_cost: 35000,
      actual_cost: 35000,
      currency: "ARS",
      charged_to: "owner",
      evidence_storage_paths: [],
      settled_in_entry_id: null,
      created_by: adminUid,
    }
  );

  // 15..17 (3 órdenes): completed a cargo de tenant o agency
  for (let i = 0; i < 3; i += 1) {
    const contract = activeContractsA[2 + i];
    const tpl = woTemplates[(i + 3) % woTemplates.length];
    workOrderRowsA.push({
      organization_id: orgA.id,
      property_id: contract.property_id,
      contract_id: contract.id,
      reported_by_contact_id: contract.tenant_contact_id,
      assigned_member_id: i % 2 === 0 ? tecnico1MemberId : tecnico2MemberId,
      title: `${tpl.title} (${i === 0 ? "cargo inquilino" : "cargo agencia"})`,
      description: tpl.desc,
      category: tpl.category,
      priority: "medium",
      status: "completed",
      scheduled_for: artLocalToUtcIso(shiftIsoDays(todayIso, -(10 + i * 3)), "10:00"),
      completed_at: artLocalToUtcIso(shiftIsoDays(todayIso, -(9 + i * 3)), "14:00"),
      estimated_cost: 28000 + i * 9000,
      actual_cost: 28000 + i * 9000,
      currency: "ARS",
      charged_to: i === 0 ? "tenant" : "agency",
      evidence_storage_paths: [],
      settled_in_entry_id: null,
      created_by: adminUid,
    });
  }

  // 6 open + 5 scheduled + 5 in_progress + 2 canceled = 18 órdenes más (total = 36)
  const extraStatuses: Array<"open" | "scheduled" | "in_progress" | "canceled"> = [
    "open", "open", "open", "open", "open", "open",
    "scheduled", "scheduled", "scheduled", "scheduled", "scheduled",
    "in_progress", "in_progress", "in_progress", "in_progress", "in_progress",
    "canceled", "canceled",
  ];

  for (let i = 0; i < extraStatuses.length; i += 1) {
    const st = extraStatuses[i];
    const contract = activeContractsA[i % activeContractsA.length];
    const tpl = woTemplates[(i + 2) % woTemplates.length];
    workOrderRowsA.push({
      organization_id: orgA.id,
      property_id: contract.property_id,
      contract_id: contract.id,
      reported_by_contact_id: contract.tenant_contact_id,
      assigned_member_id: i % 2 === 0 ? tecnico1MemberId : tecnico2MemberId,
      title: tpl.title,
      description: tpl.desc,
      category: tpl.category,
      priority: i % 4 === 0 ? "urgent" : i % 3 === 0 ? "high" : i % 2 === 0 ? "medium" : "low",
      status: st,
      scheduled_for:
        st === "scheduled" || st === "in_progress"
          ? artLocalToUtcIso(shiftIsoDays(todayIso, st === "scheduled" ? 2 + (i % 4) : 0), "11:00")
          : null,
      completed_at: null,
      estimated_cost: 30000 + (i % 6) * 15000,
      actual_cost: null,
      currency: "ARS",
      charged_to: i % 5 === 0 ? "tenant" : "owner",
      evidence_storage_paths: [],
      settled_in_entry_id: null,
      created_by: adminUid,
    });
  }

  const workOrdersA = await insertInChunks(admin, "work_orders", workOrderRowsA, 50);
  const historicalOwnerWos = workOrdersA.slice(0, 11);
  const completedWos = workOrdersA.slice(0, 18);

  // 2) Generar 12 meses de `financial_entries` (~470 asientos reales, sin doble conteo!)
  const financialRowsA: PublicTables["financial_entries"]["Insert"][] = [];

  // Mapear costo de las 11 órdenes históricas por (contract_id, period_month) para deducirlo exacto en su liquidación histórica
  const histWoByContractMonth = new Map<
    string,
    { woId: string; cost: number; currency: string }
  >();
  for (const wo of historicalOwnerWos) {
    if (!wo.contract_id || !wo.completed_at) continue;
    const period = `${wo.completed_at.slice(0, 7)}-01`;
    const key = `${wo.contract_id}|${period}`;
    if (!histWoByContractMonth.has(key)) {
      histWoByContractMonth.set(key, {
        woId: wo.id,
        cost: Number(wo.actual_cost ?? wo.estimated_cost ?? 0),
        currency: wo.currency,
      });
    }
  }

  // 11 meses pasados (monthOffset = -11 .. -1) para los 18 contratos activos:
  // 18 * 11 * 2 = 396 filas (rent_income + owner_settlement)
  for (let mOffset = -11; mOffset <= -1; mOffset += 1) {
    const periodDate = getMonthPeriodDate(todayIso, mOffset);
    const periodLabel = periodDate.slice(0, 7);
    const payDateIso = getMonthDayIso(todayIso, mOffset, 7);
    const settleDateIso = getMonthDayIso(todayIso, mOffset, 12);

    for (let cIdx = 0; cIdx < activeContractsA.length; cIdx += 1) {
      const c = activeContractsA[cIdx];
      const rent = Number(c.monthly_rent);
      const commPct = Number(c.owner_commission_pct);
      const commAmt = roundMoney((rent * commPct) / 100);
      const histWo = histWoByContractMonth.get(`${c.id}|${periodDate}`);
      const deductions =
        histWo && histWo.currency === c.currency ? histWo.cost : 0;
      const netOwner = roundMoney(rent - commAmt - deductions);
      const cur: "ARS" | "USD" = c.currency === "USD" ? "USD" : "ARS";

      financialRowsA.push({
        organization_id: orgA.id,
        contract_id: c.id,
        property_id: c.property_id,
        contact_id: c.tenant_contact_id,
        work_order_id: null,
        entry_type: "rent_income",
        direction: "inflow",
        status: "paid",
        period_month: periodDate,
        due_date: getMonthDayIso(todayIso, mOffset, 10),
        paid_at: artLocalToUtcIso(payDateIso, "10:30"),
        amount: rent,
        currency: cur,
        commission_amount: null,
        deductions_amount: null,
        net_amount: rent,
        payment_method: cIdx % 3 === 0 ? "Efectivo" : "Transferencia",
        description: `Alquiler período ${periodLabel} — Contrato #${cIdx + 1}`,
        receipt_storage_path:
          (cIdx + Math.abs(mOffset)) % 5 === 0 ? receiptPdfPath : null,
        settlement_pdf_storage_path: null,
        settlement_sent_via_whatsapp_at: null,
        created_by: adminUid,
      });

      financialRowsA.push({
        organization_id: orgA.id,
        contract_id: c.id,
        property_id: c.property_id,
        contact_id: c.owner_contact_id,
        work_order_id: null,
        entry_type: "owner_settlement",
        direction: "outflow",
        status: "paid",
        period_month: periodDate,
        due_date: null,
        paid_at: artLocalToUtcIso(settleDateIso, "14:00"),
        amount: rent,
        currency: cur,
        commission_amount: commAmt,
        deductions_amount: deductions,
        net_amount: netOwner,
        payment_method: "Transferencia",
        description: `Liquidación propietario ${periodLabel} — Contrato #${cIdx + 1}`,
        receipt_storage_path: null,
        settlement_pdf_storage_path:
          cur === "USD" ? settlementUsdPath : settlementArsPath,
        settlement_sent_via_whatsapp_at: artLocalToUtcIso(settleDateIso, "14:05"),
        created_by: adminUid,
      });
    }
  }

  // Mes ACTUAL (mOffset = 0):
  // - 0..9 (10 contratos): YA COBRADO (paid) + YA LIQUIDADO (owner_settlement con PDF)
  // - 10..13 (4 contratos, incl. Caso A y Caso B): YA COBRADO (paid) SIN LIQUIDAR
  // - 14..17 (4 contratos): PENDIENTE / VENCIDO (2 pending + 2 overdue)
  for (let cIdx = 0; cIdx < activeContractsA.length; cIdx += 1) {
    const c = activeContractsA[cIdx];
    const rent = Number(c.monthly_rent);
    const commPct = Number(c.owner_commission_pct);
    const commAmt = roundMoney((rent * commPct) / 100);
    const netOwner = roundMoney(rent - commAmt);
    const cur: "ARS" | "USD" = c.currency === "USD" ? "USD" : "ARS";

    if (cIdx < 10) {
      financialRowsA.push(
        {
          organization_id: orgA.id,
          contract_id: c.id,
          property_id: c.property_id,
          contact_id: c.tenant_contact_id,
          work_order_id: null,
          entry_type: "rent_income",
          direction: "inflow",
          status: "paid",
          period_month: currentPeriodDate,
          due_date: getMonthDayIso(todayIso, 0, 10),
          paid_at: artLocalToUtcIso(shiftIsoDays(todayIso, -2), "10:00"),
          amount: rent,
          currency: cur,
          commission_amount: null,
          deductions_amount: null,
          net_amount: rent,
          payment_method: "Transferencia",
          description: `Alquiler período ${currentMonthIso} — Contrato #${cIdx + 1}`,
          receipt_storage_path: cIdx % 2 === 0 ? receiptPdfPath : null,
          settlement_pdf_storage_path: null,
          settlement_sent_via_whatsapp_at: null,
          created_by: adminUid,
        },
        {
          organization_id: orgA.id,
          contract_id: c.id,
          property_id: c.property_id,
          contact_id: c.owner_contact_id,
          work_order_id: null,
          entry_type: "owner_settlement",
          direction: "outflow",
          status: "paid",
          period_month: currentPeriodDate,
          due_date: null,
          paid_at: artLocalToUtcIso(shiftIsoDays(todayIso, -1), "15:00"),
          amount: rent,
          currency: cur,
          commission_amount: commAmt,
          deductions_amount: 0,
          net_amount: netOwner,
          payment_method: "Transferencia",
          description: `Liquidación propietario ${currentMonthIso} — Contrato #${cIdx + 1}`,
          receipt_storage_path: null,
          settlement_pdf_storage_path:
            cur === "USD" ? settlementUsdPath : settlementArsPath,
          settlement_sent_via_whatsapp_at: artLocalToUtcIso(
            shiftIsoDays(todayIso, -1),
            "15:05"
          ),
          created_by: adminUid,
        }
      );
    } else if (cIdx < 14) {
      financialRowsA.push({
        organization_id: orgA.id,
        contract_id: c.id,
        property_id: c.property_id,
        contact_id: c.tenant_contact_id,
        work_order_id: null,
        entry_type: "rent_income",
        direction: "inflow",
        status: "paid",
        period_month: currentPeriodDate,
        due_date: getMonthDayIso(todayIso, 0, 10),
        paid_at: artLocalToUtcIso(shiftIsoDays(todayIso, -1), "11:15"),
        amount: rent,
        currency: cur,
        commission_amount: null,
        deductions_amount: null,
        net_amount: rent,
        payment_method: "Transferencia",
        description: `Alquiler período ${currentMonthIso} (cobrado sin liquidar) — Contrato #${cIdx + 1}`,
        receipt_storage_path: receiptPdfPath,
        settlement_pdf_storage_path: null,
        settlement_sent_via_whatsapp_at: null,
        created_by: adminUid,
      });
    } else {
      const isOverdue = cIdx >= 16;
      financialRowsA.push({
        organization_id: orgA.id,
        contract_id: c.id,
        property_id: c.property_id,
        contact_id: c.tenant_contact_id,
        work_order_id: null,
        entry_type: "rent_income",
        direction: "inflow",
        status: isOverdue ? "overdue" : "pending",
        period_month: currentPeriodDate,
        due_date: isOverdue
          ? shiftIsoDays(todayIso, -3)
          : shiftIsoDays(todayIso, 4),
        paid_at: null,
        amount: rent,
        currency: cur,
        commission_amount: null,
        deductions_amount: null,
        net_amount: rent,
        payment_method: null,
        description: `Alquiler período ${currentMonthIso} (${isOverdue ? "vencido" : "pendiente"}) — Contrato #${cIdx + 1}`,
        receipt_storage_path: null,
        settlement_pdf_storage_path: null,
        settlement_sent_via_whatsapp_at: null,
        created_by: adminUid,
      });
    }
  }

  // Gastos de mantenimiento vinculados a las 18 órdenes completadas
  for (const wo of completedWos) {
    const cost = Number(wo.actual_cost ?? wo.estimated_cost ?? 0);
    if (cost <= 0) continue;
    const period = wo.completed_at
      ? `${wo.completed_at.slice(0, 7)}-01`
      : currentPeriodDate;
    financialRowsA.push({
      organization_id: orgA.id,
      contract_id: wo.contract_id,
      property_id: wo.property_id,
      contact_id: wo.reported_by_contact_id,
      work_order_id: wo.id,
      entry_type: "maintenance_expense",
      direction: "outflow",
      status: "paid",
      period_month: period,
      due_date: null,
      paid_at: wo.completed_at ?? artLocalToUtcIso(todayIso, "12:00"),
      amount: cost,
      currency: wo.currency === "USD" ? "USD" : "ARS",
      commission_amount: null,
      deductions_amount: null,
      net_amount: cost,
      payment_method: "Transferencia",
      description: `Mantenimiento (${wo.charged_to}): ${wo.title}`,
      receipt_storage_path: null,
      settlement_pdf_storage_path: null,
      settlement_sent_via_whatsapp_at: null,
      created_by: adminUid,
    });
  }

  // 6 Comisiones independientes de venta en USD (3.500 - 14.000 USD)
  const salesCommAmounts = [3500, 5400, 7200, 9600, 11800, 14000];
  for (let s = 0; s < 6; s += 1) {
    const period = getMonthPeriodDate(todayIso, -(s * 2));
    const paidDay = getMonthDayIso(todayIso, -(s * 2), 18);
    const prop = propertiesA[28 + s];
    const buyer = buyersA[s % buyersA.length];
    financialRowsA.push({
      organization_id: orgA.id,
      contract_id: null, // Independiente de alquileres -> suma como ingreso propio
      property_id: prop.id,
      contact_id: buyer.id,
      work_order_id: null,
      entry_type: "commission_income",
      direction: "inflow",
      status: "paid",
      period_month: period,
      due_date: null,
      paid_at: artLocalToUtcIso(paidDay, "16:00"),
      amount: salesCommAmounts[s],
      currency: "USD",
      commission_amount: null,
      deductions_amount: null,
      net_amount: salesCommAmounts[s],
      payment_method: "Transferencia bancaria",
      description: `Honorarios cierre compraventa ${prop.code} (3% escritura)`,
      receipt_storage_path: receiptPdfPath,
      settlement_pdf_storage_path: null,
      settlement_sent_via_whatsapp_at: null,
      created_by: brokerUid,
    });
  }

  // 18 Gastos fijos/operativos de inmobiliaria (12 ARS + 6 USD)
  const opExpenseLabels = [
    "Publicación destacada en portales inmobiliarios",
    "Alquiler oficina comercial y expensas",
    "Servicios internet fibra, telefonía y luz",
    "Honorarios estudio contable y legal",
    "Pauta publicitaria Meta Ads & Google",
    "Licencias de software y herramientas cloud",
  ];
  for (let o = 0; o < 18; o += 1) {
    const mOffset = -(o % 12);
    const period = getMonthPeriodDate(todayIso, mOffset);
    const isUsd = o >= 12;
    const amount = isUsd ? 280 + (o - 12) * 90 : 145000 + (o % 6) * 65000;
    financialRowsA.push({
      organization_id: orgA.id,
      contract_id: null,
      property_id: null,
      contact_id: null,
      work_order_id: null,
      entry_type: "operating_expense",
      direction: "outflow",
      status: "paid",
      period_month: period,
      due_date: null,
      paid_at: artLocalToUtcIso(getMonthDayIso(todayIso, mOffset, 15), "11:00"),
      amount,
      currency: isUsd ? "USD" : "ARS",
      commission_amount: null,
      deductions_amount: null,
      net_amount: amount,
      payment_method: "Débito automático",
      description: `${opExpenseLabels[o % opExpenseLabels.length]} (${period.slice(0, 7)})`,
      receipt_storage_path: o % 3 === 0 ? receiptPdfPath : null,
      settlement_pdf_storage_path: null,
      settlement_sent_via_whatsapp_at: null,
      created_by: adminUid,
    });
  }

  // 5 Asientos anulados (`canceled`) para validar que jamás contaminan KPIs
  for (let k = 0; k < 5; k += 1) {
    financialRowsA.push({
      organization_id: orgA.id,
      contract_id: null,
      property_id: propertiesA[k].id,
      contact_id: ownersA[k].id,
      work_order_id: null,
      entry_type: k % 2 === 0 ? "other_income" : "other_expense",
      direction: k % 2 === 0 ? "inflow" : "outflow",
      status: "canceled",
      period_month: currentPeriodDate,
      due_date: null,
      paid_at: null,
      amount: k % 2 === 0 ? 999999 : 5500,
      currency: k % 2 === 0 ? "ARS" : "USD",
      commission_amount: null,
      deductions_amount: null,
      net_amount: k % 2 === 0 ? 999999 : 5500,
      payment_method: "Transferencia",
      description: `Asiento duplicado anulado QA #${k + 1} (excluido de KPIs)`,
      receipt_storage_path: null,
      settlement_pdf_storage_path: null,
      settlement_sent_via_whatsapp_at: null,
      created_by: adminUid,
    });
  }

  const financialEntriesA = await insertInChunks(
    admin,
    "financial_entries",
    financialRowsA,
    80
  );

  // Vincular las 11 órdenes históricas completadas a su owner_settlement real en `work_orders.settled_in_entry_id`
  const settlementByContractMonth = new Map<string, string>();
  for (const fe of financialEntriesA) {
    if (
      fe.entry_type === "owner_settlement" &&
      fe.contract_id &&
      fe.period_month &&
      fe.status !== "canceled"
    ) {
      settlementByContractMonth.set(
        `${fe.contract_id}|${fe.period_month}`,
        fe.id
      );
    }
  }

  await runWithConcurrency(historicalOwnerWos, 6, async (wo) => {
    if (!wo.contract_id || !wo.completed_at) return;
    const period = `${wo.completed_at.slice(0, 7)}-01`;
    const settlementId = settlementByContractMonth.get(
      `${wo.contract_id}|${period}`
    );
    if (!settlementId) return;
    const { error } = await admin
      .from("work_orders")
      .update({ settled_in_entry_id: settlementId })
      .eq("id", wo.id)
      .eq("organization_id", orgA.id);
    if (error) {
      throw new Error(
        `Error vinculando settled_in_entry_id en WO ${wo.id}: ${error.message}`
      );
    }
  });

  // 3) 24 Calificaciones reales en `service_reviews` (Carlos ~9.1 y Diego ~8.4)
  const carlosScores = [10, 9, 9, 10, 8, 9, 10, 9, 9, 10, 8, 9]; // sum=110, avg=9.17
  const diegoScores = [9, 8, 8, 9, 7, 9, 8, 10, 8, 9, 8, 8]; // sum=101, avg=8.42
  const reviewComments = [
    "Excelente trabajo, prolijo y puntual.",
    "Solucionó el inconveniente en la primera visita.",
    "Muy buena atención técnica y explicación clara.",
    "Llegó en horario pactado y dejó todo limpio.",
    "Buen trabajo general, cumplió con el presupuesto.",
    "Recomendable, rápida respuesta ante la urgencia.",
  ];

  const reviewRowsA: PublicTables["service_reviews"]["Insert"][] = [];
  for (let i = 0; i < 12; i += 1) {
    const woC = workOrdersA[i % completedWos.length];
    const woD = workOrdersA[(i + 5) % completedWos.length];
    const dayC = shiftIsoDays(todayIso, -(3 + i * 7));
    const dayD = shiftIsoDays(todayIso, -(4 + i * 7));

    reviewRowsA.push(
      {
        organization_id: orgA.id,
        member_id: tecnico1MemberId,
        contact_id: woC.reported_by_contact_id,
        work_order_id: woC.id,
        calendar_event_id: null,
        score: carlosScores[i],
        comment: reviewComments[i % reviewComments.length],
        source_channel: i % 3 === 0 ? "manual" : "whatsapp",
        sent_at: artLocalToUtcIso(dayC, "17:00"),
        responded_at: artLocalToUtcIso(dayC, "18:10"),
      },
      {
        organization_id: orgA.id,
        member_id: tecnico2MemberId,
        contact_id: woD.reported_by_contact_id,
        work_order_id: woD.id,
        calendar_event_id: null,
        score: diegoScores[i],
        comment: reviewComments[(i + 2) % reviewComments.length],
        source_channel: i % 4 === 0 ? "manual" : "whatsapp",
        sent_at: artLocalToUtcIso(dayD, "16:30"),
        responded_at: artLocalToUtcIso(dayD, "17:45"),
      }
    );
  }

  const serviceReviewsA = await insertInChunks(
    admin,
    "service_reviews",
    reviewRowsA,
    50
  );

  const carlosAvg = roundMoney(
    carlosScores.reduce((a, b) => a + b, 0) / carlosScores.length
  );
  const diegoAvg = roundMoney(
    diegoScores.reduce((a, b) => a + b, 0) / diegoScores.length
  );

  await Promise.all([
    admin
      .from("organization_members")
      .update({ rating_avg: carlosAvg, rating_count: carlosScores.length })
      .eq("id", tecnico1MemberId)
      .eq("organization_id", orgA.id),
    admin
      .from("organization_members")
      .update({ rating_avg: diegoAvg, rating_count: diegoScores.length })
      .eq("id", tecnico2MemberId)
      .eq("organization_id", orgA.id),
  ]);

  // =========================================================================
  // I. TENANT A — 40 DEALS EN 5 COLUMNAS (8 hoy, 12 7d, 12 30d, 8 previos)
  // =========================================================================
  const dealStageDistribution: Array<
    "ai_qualified" | "visit_pending" | "negotiation" | "reserved" | "closed"
  > = [
    ...Array(10).fill("ai_qualified"),
    ...Array(9).fill("visit_pending"),
    ...Array(8).fill("negotiation"),
    ...Array(6).fill("reserved"),
    ...Array(7).fill("closed"),
  ];

  // Distribución exacta de antigüedad en días: 8 hoy (0), 12 últimos 7d (1..6), 12 últimos 30d (8..28), 8 meses previos (35..120)
  const dealDaysAgoSchedule = [
    0, 0, 0, 0, 0, 0, 0, 0,
    1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6,
    8, 10, 12, 14, 16, 18, 20, 22, 24, 25, 27, 28,
    36, 45, 55, 68, 80, 92, 105, 118,
  ];

  const dealRowsA: PublicTables["deals"]["Insert"][] = [];

  for (let i = 0; i < 40; i += 1) {
    const stage = dealStageDistribution[i];
    // Mezclar fechas entre columnas para que el filtro "Día" muestre varias columnas
    const daysAgo = dealDaysAgoSchedule[(i * 7) % 40];
    const lead = leadsA[i % leadsA.length];
    const prop = propertiesA[18 + (i % 27)]; // disponibles, venta o cerradas
    const isUnassigned = i < 8; // 8 deals sin asignar
    const assignedTo = isUnassigned
      ? null
      : i % 3 === 0
        ? ventas1Uid
        : i % 3 === 1
          ? ventas2Uid
          : brokerUid;
    const timestampIso = artLocalToUtcIso(
      shiftIsoDays(todayIso, -daysAgo),
      `${String(9 + (i % 9)).padStart(2, "0")}:${String((i * 7) % 55).padStart(2, "0")}`
    );
    const dealStatus: "open" | "won" | "lost" =
      stage === "closed" ? (i % 3 === 0 ? "lost" : "won") : "open";

    dealRowsA.push({
      organization_id: orgA.id,
      contact_id: lead.id,
      property_id: prop.id,
      assigned_to: assignedTo,
      title: `${prop.operation_type === "rent" ? "Alquiler" : "Compra"} ${prop.neighborhood} — ${lead.full_name.slice(0, 36)}`,
      stage,
      status: dealStatus,
      estimated_value: Number(prop.price ?? 150000),
      currency: prop.currency === "USD" ? "USD" : "ARS",
      next_step:
        stage === "ai_qualified"
          ? "Confirmar requisitos y coordinar primera visita"
          : stage === "visit_pending"
            ? "Realizar visita programada y recoger feedback"
            : stage === "negotiation"
              ? "Presentar contraoferta formal al propietario"
              : stage === "reserved"
                ? "Solicitar informes de dominio y redactar contrato"
                : dealStatus === "won"
                  ? "Seguimiento post-cierre"
                  : "Reactivar con propiedades alternativas",
      last_status_note: `Actualizado hace ${daysAgo === 0 ? "hoy" : `${daysAgo} días`} (${prop.code}).`,
      ai_summary:
        i % 2 === 0
          ? `Gest AI detectó intención real de ${prop.operation_type === "rent" ? "alquiler" : "compra"} con presupuesto compatible en ${prop.currency}.`
          : null,
      ai_analyzed_at: i % 2 === 0 ? timestampIso : null,
      stage_changed_at: timestampIso,
      expected_close_date: shiftIsoDays(todayIso, 10 + (i % 35)),
      position: (i % 10) + 1,
      created_at: timestampIso,
    });
  }

  const dealsA = await insertInChunks(admin, "deals", dealRowsA, 50);

  // =========================================================================
  // J. TENANT A — 65 EVENTOS DE CALENDARIO EN 3 MESES (15 prev, 30 actual, 20 sig)
  // =========================================================================
  const eventTypes: Array<
    "showing" | "deadline" | "meeting" | "maintenance" | "other"
  > = ["showing", "deadline", "meeting", "maintenance", "other"];

  const calendarRowsA: PublicTables["calendar_events"]["Insert"][] = [];

  // 15 eventos mes anterior
  for (let i = 0; i < 15; i += 1) {
    const dayIso = getMonthDayIso(todayIso, -1, 2 + ((i * 2) % 26));
    const hour = 9 + (i % 8);
    const deal = dealsA[i % dealsA.length];
    calendarRowsA.push({
      organization_id: orgA.id,
      assigned_to: i % 2 === 0 ? ventas1Uid : ventas2Uid,
      property_id: deal.property_id,
      contact_id: deal.contact_id,
      deal_id: deal.id,
      work_order_id: null,
      title: `Actividad mes anterior #${i + 1} — ${eventTypes[i % 5]}`,
      description: "Evento histórico para validar navegación al mes anterior.",
      event_type: eventTypes[i % 5],
      start_at: artLocalToUtcIso(dayIso, `${String(hour).padStart(2, "0")}:00`),
      end_at: artLocalToUtcIso(dayIso, `${String(hour + 1).padStart(2, "0")}:00`),
      status: i % 5 === 0 ? "canceled" : "completed",
      reminder_24h_enabled: false,
      reminder_24h_sent_at: null,
      lead_confirmed_at: null,
    });
  }

  // 30 eventos mes actual:
  // - 5 eventos para HOY (incl. 11:00-12:00 y 16:00-17:00 fijos para probar choque horario)
  const todayEventSpecs = [
    { hhStart: "09:30", hhEnd: "10:15", type: "meeting" as const, title: "Reunión semanal de cartera y tasaciones", uid: brokerUid },
    { hhStart: "11:00", hhEnd: "12:00", type: "showing" as const, title: "Visita Depto 3 amb Palermo — Choque horario 11:00", uid: brokerUid },
    { hhStart: "13:00", hhEnd: "14:00", type: "maintenance" as const, title: "Inspección técnica caldera — Belgrano", uid: tecnico1Uid },
    { hhStart: "16:00", hhEnd: "17:00", type: "showing" as const, title: "Visita Semipiso Recoleta — Choque horario 16:00", uid: ventas1Uid },
    { hhStart: "17:30", hhEnd: "18:15", type: "deadline" as const, title: "Cierre de oferta formal — Casa Nordelta", uid: ventas2Uid },
  ];
  for (let i = 0; i < todayEventSpecs.length; i += 1) {
    const sp = todayEventSpecs[i];
    const deal = dealsA[i];
    calendarRowsA.push({
      organization_id: orgA.id,
      assigned_to: sp.uid,
      property_id: deal.property_id,
      contact_id: deal.contact_id,
      deal_id: deal.id,
      work_order_id: sp.type === "maintenance" ? workOrdersA[18].id : null,
      title: sp.title,
      description: "Evento de HOY para pruebas de agenda y detección de superposición.",
      event_type: sp.type,
      start_at: artLocalToUtcIso(todayIso, sp.hhStart),
      end_at: artLocalToUtcIso(todayIso, sp.hhEnd),
      status: i === 0 || i === 1 ? "confirmed" : "scheduled",
      reminder_24h_enabled: sp.type === "showing",
      reminder_24h_sent_at: null,
      lead_confirmed_at: i === 1 ? artLocalToUtcIso(shiftIsoDays(todayIso, -1), "14:00") : null,
    });
  }

  // - 4 visitas para MAÑANA con reminder_24h_enabled = true y reminder_24h_sent_at = null
  const tomorrowSlots = [
    { hhStart: "10:00", hhEnd: "11:00", uid: ventas1Uid },
    { hhStart: "11:30", hhEnd: "12:30", uid: ventas2Uid },
    { hhStart: "15:00", hhEnd: "16:00", uid: ventas1Uid },
    { hhStart: "17:00", hhEnd: "18:00", uid: brokerUid },
  ];
  for (let i = 0; i < tomorrowSlots.length; i += 1) {
    const sl = tomorrowSlots[i];
    const deal = dealsA[5 + i];
    calendarRowsA.push({
      organization_id: orgA.id,
      assigned_to: sl.uid,
      property_id: deal.property_id,
      contact_id: deal.contact_id,
      deal_id: deal.id,
      work_order_id: null,
      title: `Visita programada mañana #${i + 1} — ${deal.title.slice(0, 40)}`,
      description: "Lista para probar cron /api/cron/reminders-24h.",
      event_type: "showing",
      start_at: artLocalToUtcIso(tomorrowIso, sl.hhStart),
      end_at: artLocalToUtcIso(tomorrowIso, sl.hhEnd),
      status: "scheduled",
      reminder_24h_enabled: true,
      reminder_24h_sent_at: null,
      lead_confirmed_at: null,
    });
  }

  // - 21 eventos restantes distribuidos en el mes actual
  for (let i = 0; i < 21; i += 1) {
    const dayIso = getMonthDayIso(todayIso, 0, 1 + ((i * 3) % 27));
    const hour = 9 + (i % 9);
    const deal = dealsA[(10 + i) % dealsA.length];
    const evType = eventTypes[i % eventTypes.length];
    calendarRowsA.push({
      organization_id: orgA.id,
      assigned_to: i % 3 === 0 ? ventas1Uid : i % 3 === 1 ? ventas2Uid : adminUid,
      property_id: deal.property_id,
      contact_id: deal.contact_id,
      deal_id: deal.id,
      work_order_id: null,
      title: `${evType === "showing" ? "Visita" : evType === "deadline" ? "Vencimiento" : evType === "meeting" ? "Reunión" : evType === "maintenance" ? "Revisión técnica" : "Gestión"} — ${deal.title.slice(0, 34)}`,
      description: "Evento de mes actual vinculado al embudo / cartera.",
      event_type: evType,
      start_at: artLocalToUtcIso(dayIso, `${String(hour).padStart(2, "0")}:00`),
      end_at: artLocalToUtcIso(dayIso, `${String(hour + 1).padStart(2, "0")}:00`),
      status: dayIso < todayIso ? "completed" : "scheduled",
      reminder_24h_enabled: evType === "showing",
      reminder_24h_sent_at: null,
      lead_confirmed_at: null,
    });
  }

  // 20 eventos en el mes siguiente (valida carga dinámica por ventana mensual)
  for (let i = 0; i < 20; i += 1) {
    const dayIso = getMonthDayIso(todayIso, 1, 2 + ((i * 2) % 26));
    const hour = 10 + (i % 7);
    const deal = dealsA[(15 + i) % dealsA.length];
    const evType = eventTypes[i % eventTypes.length];
    calendarRowsA.push({
      organization_id: orgA.id,
      assigned_to: i % 3 === 0 ? brokerUid : i % 3 === 1 ? ventas1Uid : ventas2Uid,
      property_id: deal.property_id,
      contact_id: deal.contact_id,
      deal_id: deal.id,
      work_order_id: null,
      title: `Agenda mes próximo #${i + 1} — ${deal.title.slice(0, 34)}`,
      description: "Evento en mes siguiente para probar carga dinámica sin techo global.",
      event_type: evType,
      start_at: artLocalToUtcIso(dayIso, `${String(hour).padStart(2, "0")}:00`),
      end_at: artLocalToUtcIso(dayIso, `${String(hour + 1).padStart(2, "0")}:00`),
      status: "scheduled",
      reminder_24h_enabled: evType === "showing",
      reminder_24h_sent_at: null,
      lead_confirmed_at: null,
    });
  }

  const calendarEventsA = await insertInChunks(
    admin,
    "calendar_events",
    calendarRowsA,
    50
  );

  // =========================================================================
  // K. TENANT A — DASHBOARD (25 TAREAS + 10 ÍTEMS CRONOGRAMA DE HOY)
  // =========================================================================
  const taskAssignees = [brokerUid, adminUid, ventas1Uid, ventas2Uid];
  const taskRowsA: PublicTables["tasks"]["Insert"][] = [];

  for (let i = 0; i < 25; i += 1) {
    const isPending = i < 18;
    const priority: "urgent" | "high" | "medium" | "low" = isPending
      ? i < 6
        ? "urgent"
        : i < 12
          ? "high"
          : "medium"
      : i % 2 === 0
        ? "medium"
        : "low";
    const prop = propertiesA[i % propertiesA.length];
    const deal = dealsA[i % dealsA.length];
    const contact = contactsA[i % contactsA.length];

    taskRowsA.push({
      organization_id: orgA.id,
      assigned_to: taskAssignees[i % taskAssignees.length],
      property_id: prop.id,
      contact_id: contact.id,
      deal_id: deal.id,
      contract_id: i < 10 ? activeContractsA[i].id : null,
      title:
        i === 0
          ? "Liquidar Caso Test A (ARS $1.000.000) descontando $65.000 de mantenimiento"
          : i === 1
            ? "Liquidar Caso Test B (USD $1.200) verificando no mezcla de orden ARS"
            : i === 2
              ? "Reclamar 4 alquileres vencidos/pendientes del mes actual"
              : `Seguimiento operativo #${i + 1} — ${prop.code} (${prop.neighborhood})`,
      description: `Tarea vinculada a ${prop.title.slice(0, 60)}.`,
      priority,
      status: isPending ? "pending" : "completed",
      due_at: artLocalToUtcIso(shiftIsoDays(todayIso, isPending ? i % 5 : -(i - 15)), "18:00"),
      created_by: brokerUid,
      completed_at: isPending ? null : artLocalToUtcIso(shiftIsoDays(todayIso, -(i - 16)), "15:00"),
    });
  }

  const tasksA = await insertInChunks(admin, "tasks", taskRowsA, 50);

  const scheduleSpecs = [
    { time: "09:00:00", title: "Revisar cobranzas bancarias del día", status: "completed" as const, source: "broker" as const, relType: "contract", relId: activeContractsA[0].id },
    { time: "09:30:00", title: "Llamar a propietario por renovación contrato expiring", status: "pending" as const, source: "broker" as const, relType: "contract", relId: activeContractsA[16].id },
    { time: "10:15:00", title: "Enviar ficha de Palermo $900.000 a leads calificados", status: "completed" as const, source: "ai" as const, relType: "property", relId: propertiesA[18].id },
    { time: "11:00:00", title: "Visita Depto 3 amb Palermo — Choque horario 11:00", status: "pending" as const, source: "broker" as const, relType: "deal", relId: dealsA[1].id },
    { time: "12:15:00", title: "Aprobar propuestas pendientes en Gest AI", status: "pending" as const, source: "ai" as const, relType: null, relId: null },
    { time: "14:30:00", title: "Revisar liquidaciones pendientes con descuentos de mantenimiento", status: "pending" as const, source: "broker" as const, relType: "contract", relId: contractCaseA.id },
    { time: "15:15:00", title: "Confirmar recepción de comprobante PDF en Facturación", status: "completed" as const, source: "broker" as const, relType: "property", relId: propertiesA[10].id },
    { time: "16:00:00", title: "Visita Semipiso Recoleta — Choque horario 16:00", status: "pending" as const, source: "broker" as const, relType: "deal", relId: dealsA[3].id },
    { time: "17:15:00", title: "Seguimiento leads sin asignar en Embudo e Inbox", status: "pending" as const, source: "ai" as const, relType: "deal", relId: dealsA[0].id },
    { time: "18:30:00", title: "Cierre de caja diaria ARS/USD con Lucía Ferreyra", status: "pending" as const, source: "broker" as const, relType: null, relId: null },
  ];

  const dailyScheduleA = await insertInChunks(
    admin,
    "daily_schedule_items",
    scheduleSpecs.map((item, idx) => ({
      organization_id: orgA.id,
      assigned_to: idx % 2 === 0 ? brokerUid : ventas1Uid,
      title: item.title,
      source: item.source,
      scheduled_date: todayIso,
      scheduled_time: item.time,
      sort_order: idx + 1,
      status: item.status,
      related_entity_type: item.relType,
      related_entity_id: item.relId,
      completed_at:
        item.status === "completed" ? artLocalToUtcIso(todayIso, "09:45") : null,
    })),
    50
  );

  // =========================================================================
  // L. TENANT A — INBOX (28 CONVERSACIONES + ~320 MENSAJES) + 120 TEAM MESSAGES
  // =========================================================================
  const channelConnsA = await insertInChunks(admin, "channel_connections", [
    {
      organization_id: orgA.id,
      provider: "zernio",
      channel: "whatsapp",
      external_account_id: "qa-costa-sur-wa-main",
      display_name: "WhatsApp Costa Sur Propiedades (+54 9 223 540-1000)",
      status: "active",
      metadata: { demo_qa: true },
    },
    {
      organization_id: orgA.id,
      provider: "zernio",
      channel: "instagram",
      external_account_id: "qa-costa-sur-ig-main",
      display_name: "@costasur.propiedades",
      status: "active",
      metadata: { demo_qa: true },
    },
  ]);

  const waConnId = channelConnsA[0].id;
  const igConnId = channelConnsA[1].id;

  const convRowsA: PublicTables["conversations"]["Insert"][] = [];

  const urgencySpecs: Array<{
    urgency: "urgent" | "high" | "normal";
    reason: string | null;
    inboundEndingText?: string;
  }> = [
    {
      urgency: "urgent",
      reason: "Cliente espera respuesta urgente tras seguimiento extenso en WhatsApp",
    },
    {
      urgency: "urgent",
      reason: "Comprobante de transferencia pendiente de confirmación hoy",
      inboundEndingText: "Urgente: recién transferí el alquiler y necesito confirmar recepción hoy.",
    },
    {
      urgency: "urgent",
      reason: "Reserva inmediata con recibo de sueldo adjunto para señar hoy",
      inboundEndingText: "Hola! Ya subí mi recibo, quiero señar hoy mismo antes de que se ocupe.",
    },
    {
      urgency: "urgent",
      reason: "Pérdida de agua reportada en cocina que requiere coordinación rápida",
      inboundEndingText: "Necesito técnico urgente, sigue goteando el caño bajo mesada en la cocina.",
    },
    {
      urgency: "urgent",
      reason: "Cliente listo para visitar en las próximas horas",
      inboundEndingText: "Estoy cerca de la zona hoy a la tarde, ¿podemos pasar a ver el depto?",
    },
    {
      urgency: "high",
      reason: "Lead calificado con presupuesto aprobado buscando visita esta semana",
      inboundEndingText: "Tenemos el presupuesto aprobado en USD y queremos coordinar visita esta semana.",
    },
    {
      urgency: "high",
      reason: "Consulta de portal inmobiliario por unidad disponible",
      inboundEndingText: "Vi la publicación en el portal, ¿sigue disponible para ingresar el mes próximo?",
    },
    {
      urgency: "high",
      reason: "Interesado solicita condiciones de garantía y expensas actualizadas",
      inboundEndingText: "¿Aceptan seguro de caución? Queremos definir esta semana.",
    },
  ];

  for (let i = 0; i < 28; i += 1) {
    const channel: "whatsapp" | "instagram" | "messenger" | "portal" =
      i < 16 ? "whatsapp" : i < 21 ? "instagram" : i < 25 ? "messenger" : "portal";
    const contact = leadsA[i % leadsA.length];
    const prop = propertiesA[18 + (i % 20)];
    const deal = dealsA[i % dealsA.length];
    const isUnassigned = i >= 22; // 6 conversaciones sin asignar
    const aiMode: "ai_active" | "human_takeover" =
      i === 0 ? "human_takeover" : i < 12 || i >= 23 ? "ai_active" : "human_takeover";
    const assignedTo = isUnassigned
      ? null
      : i % 3 === 0
        ? ventas1Uid
        : i % 3 === 1
          ? ventas2Uid
          : brokerUid;
    const isAwaitingReply = i <= 10; // Hilos 0..10 terminan en inbound para demostrar cola FIFO real
    const unreadCount = isAwaitingReply ? 1 + (i % 4) : 0;

    // Tiempos escalonados para que los hilos esperando respuesta muestren FIFO claro (más antiguo arriba)
    const lastAt = isAwaitingReply
      ? artLocalToUtcIso(
          shiftIsoDays(todayIso, i === 0 ? 0 : i <= 4 ? -1 : 0),
          `${String(9 + (i % 8)).padStart(2, "0")}:${String((i * 7) % 55).padStart(2, "0")}`
        )
      : artLocalToUtcIso(
          shiftIsoDays(todayIso, -(i % 6)),
          `${String(10 + (i % 8)).padStart(2, "0")}:${String((i * 11) % 58).padStart(2, "0")}`
        );

    const spec =
      i < urgencySpecs.length
        ? urgencySpecs[i]
        : i >= 25
          ? {
              urgency: "high" as const,
              reason: "Consulta recibida desde portal inmobiliario",
            }
          : {
              urgency: "normal" as const,
              reason: null,
            };

    convRowsA.push({
      organization_id: orgA.id,
      channel_connection_id:
        channel === "whatsapp" ? waConnId : channel === "instagram" ? igConnId : null,
      contact_id: contact.id,
      property_id: prop.id,
      deal_id: deal.id,
      assigned_to: assignedTo,
      channel,
      provider: channel === "portal" ? "generic" : "zernio",
      external_thread_id: `qa-cs-${channel}-thread-${i + 1}`,
      ai_mode: aiMode,
      ai_urgency: spec.urgency,
      ai_urgency_reason: spec.reason,
      takeover_by: aiMode === "human_takeover" ? (assignedTo ?? brokerUid) : null,
      takeover_at: aiMode === "human_takeover" ? lastAt : null,
      status: "open",
      unread_count: unreadCount,
      last_message_preview:
        i === 0
          ? "[MENSAJE MÁS RECIENTE #165 — OK DESC]"
          : spec.inboundEndingText
            ? spec.inboundEndingText
            : `Consulta por ${prop.code} (${prop.neighborhood}) — hilo #${i + 1}`,
      last_message_at: lastAt,
      ai_suggested_reply: `¡Hola ${contact.full_name.split(" ")[0]}! La unidad ${prop.code} en ${prop.neighborhood} sigue disponible (${prop.currency} ${prop.price}). ¿Te sirve coordinar una visita mañana?`,
    });
  }

  const conversationsA = await insertInChunks(
    admin,
    "conversations",
    convRowsA,
    50
  );

  // Construir ~325 mensajes:
  // - Hilo 0 (estrés): 165 mensajes reales terminando en "[MENSAJE MÁS RECIENTE #165 — OK DESC]"
  // - Hilos 1..27: 5-6 mensajes c/u + 4 adjuntos multimedia reales (2 image PNG, 2 document PDF)
  const messageRowsA: PublicTables["messages"]["Insert"][] = [];
  const stressConv = conversationsA[0];
  const stressContact = leadsA[0];
  const stressStartMs = Date.parse(artLocalToUtcIso(shiftIsoDays(todayIso, -12), "09:00"));

  for (let m = 1; m <= 165; m += 1) {
    const isInbound = m % 2 === 1;
    const isLast = m === 165;
    const createdAt = new Date(stressStartMs + m * 1000 * 60 * 90).toISOString();
    messageRowsA.push({
      organization_id: orgA.id,
      conversation_id: stressConv.id,
      direction: isInbound ? "inbound" : "outbound",
      sender_type: isInbound ? "contact" : m % 4 === 0 ? "ai_agent" : "user",
      sender_user_id: isInbound || m % 4 === 0 ? null : ventas1Uid,
      sender_display_name: isInbound
        ? stressContact.full_name
        : m % 4 === 0
          ? "Gest AI"
          : "Santiago Pereyra",
      content_type: "text",
      body: isLast
        ? "[MENSAJE MÁS RECIENTE #165 — OK DESC]"
        : isInbound
          ? `Mensaje de seguimiento del cliente #${m}: consulto detalles de garantía, expensas y horario de visita.`
          : `Respuesta de Costa Sur #${m}: confirmamos disponibilidad y condiciones actualizadas.`,
      media_storage_path: null,
      external_message_id: `qa-stress-msg-${m}`,
      delivery_status: isLast ? "delivered" : "read",
      metadata: { provider: "zernio", channel: "whatsapp", seq: m },
      created_at: createdAt,
    });
  }

  const chatMediaAssets: Array<{
    convIdx: number;
    contentType: "image" | "document";
    pathKey: string;
    mime: string;
    fileName: string;
    body: string;
  }> = [
    {
      convIdx: 1,
      contentType: "image",
      pathKey: "orgA_chat_img_1",
      mime: "image/png",
      fileName: "comprobante-transferencia-wa.png",
      body: "Te mando la captura del comprobante de transferencia del mes.",
    },
    {
      convIdx: 2,
      contentType: "document",
      pathKey: "orgA_chat_pdf",
      mime: "application/pdf",
      fileName: "recibo-sueldo-garantia.pdf",
      body: "Adjunto mi último recibo de sueldo en PDF para la reserva.",
    },
    {
      convIdx: 3,
      contentType: "document",
      pathKey: "orgA_chat_pdf_2",
      mime: "application/pdf",
      fileName: "ficha-reserva-propiedad.pdf",
      body: "Adjunto la ficha de reserva firmada en PDF para avanzar con la operación.",
    },
    {
      convIdx: 4,
      contentType: "image",
      pathKey: "orgA_chat_img_2",
      mime: "image/png",
      fileName: "foto-rotura-cocina-wa.png",
      body: "Te paso foto del caño bajo mesada que pierde un poco de agua.",
    },
  ];
  const chatMediaByConvIdx = new Map(chatMediaAssets.map((a) => [a.convIdx, a]));

  for (let cIdx = 1; cIdx < conversationsA.length; cIdx += 1) {
    const conv = conversationsA[cIdx];
    const contact = leadsA[cIdx % leadsA.length];
    const isAwaitingReply = cIdx <= 10;
    const lastMs = Date.parse(conv.last_message_at ?? artLocalToUtcIso(todayIso, "10:00"));
    const mediaSpec = chatMediaByConvIdx.get(cIdx);
    // Impar (5) -> último mensaje es inbound (esperando respuesta FIFO); par (6) -> respondido
    const count = isAwaitingReply ? 5 : 6;
    const baseMs = lastMs - (count - 1) * 1000 * 60 * 14;
    const urgencyEnding =
      cIdx < urgencySpecs.length ? urgencySpecs[cIdx]?.inboundEndingText : undefined;

    for (let m = 0; m < count; m += 1) {
      const isInbound = m % 2 === 0;
      const isLastMsg = m === count - 1;
      const isMediaMsg = Boolean(mediaSpec && m === (isAwaitingReply ? count - 3 : count - 2));
      const createdAt = new Date(baseMs + m * 1000 * 60 * 14).toISOString();

      messageRowsA.push({
        organization_id: orgA.id,
        conversation_id: conv.id,
        direction: isInbound ? "inbound" : "outbound",
        sender_type: isInbound ? "contact" : m === 1 ? "ai_agent" : "user",
        sender_user_id: isInbound || m === 1 ? null : ventas1Uid,
        sender_display_name: isInbound
          ? contact.full_name
          : m === 1
            ? "Gest AI"
            : "Santiago Pereyra",
        content_type: isMediaMsg && mediaSpec ? mediaSpec.contentType : "text",
        body:
          isMediaMsg && mediaSpec
            ? mediaSpec.body
            : isLastMsg && isInbound && urgencyEnding
              ? urgencyEnding
              : isInbound
                ? `Hola, te escribo por la propiedad publicada (#${cIdx + 1}.${m + 1}). ¿Podemos coordinar visita?`
                : `¡Hola ${contact.full_name.split(" ")[0]}! Claro, tengo disponibilidad mañana por la mañana o tarde.`,
        media_storage_path:
          isMediaMsg && mediaSpec ? uploadedPaths.get(mediaSpec.pathKey)! : null,
        external_message_id: `qa-conv-${cIdx}-msg-${m}`,
        delivery_status: isInbound ? "delivered" : "read",
        metadata:
          isMediaMsg && mediaSpec
            ? {
                provider: conv.provider,
                channel: conv.channel,
                content_type: mediaSpec.contentType,
                media_mime_type: mediaSpec.mime,
                media_file_name: mediaSpec.fileName,
              }
            : { provider: conv.provider, channel: conv.channel },
        created_at: createdAt,
      });
    }
  }

  const messagesA = await insertInChunks(admin, "messages", messageRowsA, 80);

  // 120 Mensajes internos en `team_messages`: 95 General + 25 Directos
  const teamMsgRowsA: PublicTables["team_messages"]["Insert"][] = [];
  const teamSenders = [brokerUid, adminUid, ventas1Uid, ventas2Uid, tecnico1Uid, tecnico2Uid];
  const teamStartMs = Date.parse(artLocalToUtcIso(shiftIsoDays(todayIso, -20), "09:00"));

  for (let i = 1; i <= 95; i += 1) {
    const isLast = i === 95;
    teamMsgRowsA.push({
      organization_id: orgA.id,
      channel_scope: "general",
      sender_user_id: teamSenders[i % teamSenders.length],
      recipient_user_id: null,
      work_order_id: null,
      body: isLast
        ? "[GENERAL #95 — ÚLTIMO MENSAJE VISIBLE]"
        : `Actualización operativa del canal general #${i}: estado de visitas, cobranzas y mantenimiento al día.`,
      attachment_storage_path: null,
      created_at: new Date(teamStartMs + i * 1000 * 60 * 180).toISOString(),
    });
  }

  const directPairs: Array<[string, string]> = [
    [brokerUid, ventas1Uid],
    [ventas1Uid, brokerUid],
    [brokerUid, adminUid],
    [adminUid, brokerUid],
    [adminUid, tecnico1Uid],
    [tecnico1Uid, adminUid],
    [brokerUid, tecnico1Uid],
    [ventas1Uid, ventas2Uid],
  ];
  for (let i = 1; i <= 25; i += 1) {
    const [sender, recipient] = directPairs[i % directPairs.length];
    teamMsgRowsA.push({
      organization_id: orgA.id,
      channel_scope: "direct",
      sender_user_id: sender,
      recipient_user_id: recipient,
      work_order_id: null,
      body: `Mensaje directo #${i}: coordinamos detalles de la propiedad y confirmación del cliente.`,
      attachment_storage_path: null,
      created_at: new Date(teamStartMs + (95 + i) * 1000 * 60 * 150).toISOString(),
    });
  }

  const teamMessagesA = await insertInChunks(
    admin,
    "team_messages",
    teamMsgRowsA,
    80
  );

  // =========================================================================
  // M. TENANT A — 10 PROPUESTAS GEST AI + 60 AUDIT LOGS
  // =========================================================================
  const aiProposalsA = await insertInChunks(admin, "ai_action_proposals", [
    // 4 Pending (100% ejecutables desde /ai y el Drawer)
    {
      organization_id: orgA.id,
      requested_by_user_id: brokerUid,
      conversation_id: null,
      action_type: "create_task",
      title: "Notificar ajuste trimestral IPC a contratos que ajustan en 2–10 días",
      reasoning:
        "Detecté 3 contratos activos con fecha de ajuste dentro de los próximos 10 días. Propongo crear esta tarea prioritaria para Lucía.",
      payload: {
        kind: "create_task",
        title: "Notificar ajuste trimestral IPC a contratos próximos",
        description:
          "Calcular nuevo canon oficial y avisar por WhatsApp a propietarios e inquilinos.",
        priority: "high",
        context_pathname: "/leases",
      } satisfies Json,
      status: "pending",
      reviewed_by: null,
      reviewed_at: null,
      execution_error: null,
    },
    {
      organization_id: orgA.id,
      requested_by_user_id: ventas1Uid,
      conversation_id: conversationsA[1].id,
      action_type: "create_calendar_event",
      title: "Visita Depto Palermo — Propuesta Gest AI (pasado mañana 11:00)",
      reasoning:
        "Sin choques horarios detectados para pasado mañana de 11:00 a 12:00. Incluye recordatorio automático 24h.",
      payload: {
        kind: "create_calendar_event",
        title: "Visita Depto Palermo — Propuesta Gest AI",
        description: "Visita sugerida automáticamente tras calificación por WhatsApp.",
        event_type: "showing",
        start_at: artLocalToUtcIso(shiftIsoDays(todayIso, 2), "11:00"),
        end_at: artLocalToUtcIso(shiftIsoDays(todayIso, 2), "12:00"),
        reminder_24h_enabled: true,
        deal_id: dealsA[0].id,
        property_id: propertiesA[18].id,
        contact_id: leadsA[0].id,
        context_pathname: "/chat",
        conflicts: [],
      } satisfies Json,
      status: "pending",
      reviewed_by: null,
      reviewed_at: null,
      execution_error: null,
    },
    {
      organization_id: orgA.id,
      requested_by_user_id: ventas2Uid,
      conversation_id: null,
      action_type: "create_property",
      title: "Alta de propiedad: Semipiso 3 ambientes en Playa Grande (USD 215.000)",
      reasoning:
        "Propongo dar de alta la propiedad dictada por WhatsApp para su revisión antes de publicarla en Mis propiedades.",
      payload: {
        kind: "create_property",
        title: "Semipiso 3 ambientes vista al mar en Playa Grande",
        operation_type: "sale",
        status: "available",
        price: 215000,
        currency: "USD",
        neighborhood: "Playa Grande",
        description: "Alta guiada desde Gest AI con cochera y balcón al frente.",
        context_pathname: "/properties",
      } satisfies Json,
      status: "pending",
      reviewed_by: null,
      reviewed_at: null,
      execution_error: null,
    },
    {
      organization_id: orgA.id,
      requested_by_user_id: ventas1Uid,
      conversation_id: conversationsA[2].id,
      action_type: "enable_human_takeover",
      title: "Activar Human Takeover — Consulta con oferta firme",
      reasoning:
        "El cliente solicitó negociar condiciones de reserva y honorarios directamente con un asesor humano.",
      payload: {
        kind: "enable_human_takeover",
        conversation_id: conversationsA[2].id,
        reason: "Negociación de precio y condiciones de escritura.",
        context_pathname: "/chat",
      } satisfies Json,
      status: "pending",
      reviewed_by: null,
      reviewed_at: null,
      execution_error: null,
    },
    // 4 Approved
    ...Array.from({ length: 4 }, (_, idx) => ({
      organization_id: orgA.id,
      requested_by_user_id: idx % 2 === 0 ? brokerUid : ventas1Uid,
      conversation_id: null,
      action_type: idx % 2 === 0 ? "create_task" : "add_daily_schedule_item",
      title: `Propuesta aprobada #${idx + 1} — Seguimiento de cartera`,
      reasoning: "Acción propuesta por Gest AI y confirmada por dirección.",
      payload: {
        kind: idx % 2 === 0 ? "create_task" : "add_daily_schedule_item",
        title: `Seguimiento confirmado #${idx + 1}`,
        description: "Aprobada durante operación mensual.",
        priority: "medium",
        context_pathname: "/",
      } satisfies Json,
      status: "approved",
      reviewed_by: brokerUid,
      reviewed_at: artLocalToUtcIso(shiftIsoDays(todayIso, -(idx + 2)), "14:00"),
      execution_error: null,
    })),
    // 2 Rejected
    ...Array.from({ length: 2 }, (_, idx) => ({
      organization_id: orgA.id,
      requested_by_user_id: ventas2Uid,
      conversation_id: null,
      action_type: "create_calendar_event",
      title: `Propuesta rechazada #${idx + 1} — Horario no disponible`,
      reasoning: "Descartada manualmente porque el propietario reprogramó llaves.",
      payload: {
        kind: "create_calendar_event",
        title: `Visita reprogramada #${idx + 1}`,
        description: "Rechazada por conflicto de llaves.",
        event_type: "showing",
        start_at: artLocalToUtcIso(shiftIsoDays(todayIso, -(idx + 4)), "16:00"),
        end_at: artLocalToUtcIso(shiftIsoDays(todayIso, -(idx + 4)), "17:00"),
        reminder_24h_enabled: true,
        context_pathname: "/calendar",
        conflicts: [],
      } satisfies Json,
      status: "rejected",
      reviewed_by: brokerUid,
      reviewed_at: artLocalToUtcIso(shiftIsoDays(todayIso, -(idx + 4)), "12:00"),
      execution_error: null,
    })),
  ]);

  // 60 Audit Logs realistas en los últimos 30 días
  const auditActions = [
    { action: "property.created", entityType: "property", actorType: "user" as const },
    { action: "contact.created", entityType: "contact", actorType: "user" as const },
    { action: "deal.stage_changed", entityType: "deal", actorType: "user" as const },
    { action: "contract.rent_payment_recorded", entityType: "financial_entry", actorType: "user" as const },
    { action: "contract.owner_settlement_generated", entityType: "financial_entry", actorType: "user" as const },
    { action: "work_order.status_updated", entityType: "work_order", actorType: "user" as const },
    { action: "role.permissions_updated", entityType: "role", actorType: "user" as const },
    { action: "ai_proposal.created", entityType: "ai_action_proposal", actorType: "ai_agent" as const },
    { action: "message.inbound_received", entityType: "conversation", actorType: "system" as const },
    { action: "calendar_event.created", entityType: "calendar_event", actorType: "user" as const },
  ];

  const auditRowsA: PublicTables["audit_logs"]["Insert"][] = Array.from(
    { length: 60 },
    (_, i) => {
      const tpl = auditActions[i % auditActions.length];
      const dayIso = shiftIsoDays(todayIso, -(i % 30));
      return {
        organization_id: orgA.id,
        actor_type: tpl.actorType,
        actor_id:
          tpl.actorType === "system"
            ? null
            : teamSenders[i % teamSenders.length],
        action: tpl.action,
        entity_type: tpl.entityType,
        entity_id:
          tpl.entityType === "property"
            ? propertiesA[i % propertiesA.length].id
            : tpl.entityType === "deal"
              ? dealsA[i % dealsA.length].id
              : tpl.entityType === "conversation"
                ? conversationsA[i % conversationsA.length].id
                : null,
        metadata: {
          seq: i + 1,
          source: "qa_seed",
          summary: `Evento de auditoría #${i + 1} (${tpl.action})`,
        },
        created_at: artLocalToUtcIso(
          dayIso,
          `${String(9 + (i % 10)).padStart(2, "0")}:${String((i * 9) % 59).padStart(2, "0")}`
        ),
      };
    }
  );

  const auditLogsA = await insertInChunks(admin, "audit_logs", auditRowsA, 80);

  // =========================================================================
  // N. TENANT B — [QA] Norte Real Estate — RLS (Aislamiento Cross-Tenant)
  // =========================================================================
  const membersB = await insertInChunks(admin, "organization_members", [
    {
      organization_id: orgB.id,
      user_id: brokerBUid,
      role_id: rolesB.get("ownerB")!,
      member_type: "broker",
      specialty: "Barrios Cerrados y Zona Norte",
      is_active: true,
      rating_avg: null,
      rating_count: 0,
      created_by: brokerBUid,
    },
  ]);

  const orgBPropPath = uploadedPaths.get("orgB_prop_0")!;
  const orgBAvatarPath = uploadedPaths.get("orgB_avatar_0")!;
  const orgBSettlementPath = uploadedPaths.get("orgB_settlement_pdf")!;

  const contactsB = await insertInChunks(
    admin,
    "contacts",
    Array.from({ length: 6 }, (_, i) => ({
      organization_id: orgB.id,
      assigned_to: brokerBUid,
      full_name: `[NORTE] ${FIRST_NAMES_AR[60 + i]} ${LAST_NAMES_AR[60 + i]}`,
      email: `norte.cliente${i + 1}@norte-rls.ejemplo.ar`,
      phone: `+54 9 11 5900-210${i}`,
      whatsapp_id: `549115900210${i}`,
      instagram_handle: null,
      messenger_psid: null,
      national_id: `30.555.00${i}`,
      birth_date: "1984-04-12",
      avatar_storage_path: i < 2 ? orgBAvatarPath : null,
      contact_roles: i < 2 ? ["owner"] : i < 4 ? ["tenant"] : ["lead"],
      category_tag: i < 2 ? "for_sale" : i < 4 ? "rented" : "for_rent",
      status: "active",
      source_channel: "whatsapp",
      budget_min: i >= 4 ? 250000 : null,
      budget_max: i >= 4 ? 500000 : null,
      currency: "USD",
      tags: ["NORTE-RLS"],
      notes: "[NORTE] Registro confidencial del Tenant B.",
    }))
  );

  const propertiesB = await insertInChunks(
    admin,
    "properties",
    Array.from({ length: 5 }, (_, i) => ({
      organization_id: orgB.id,
      owner_contact_id: contactsB[i % 2].id,
      assigned_agent_id: brokerBUid,
      code: `NR-${String(i + 1).padStart(2, "0")}`,
      title: `[NORTE] ${i < 2 ? "Residencia alquilada" : "Casa en venta"} en Nordelta Lote ${10 + i}`,
      description: "[NORTE] Propiedad exclusiva del Tenant B para validar RLS.",
      property_type: "house",
      operation_type: i < 2 ? "rent" : "sale",
      status: i < 2 ? "rented" : "available",
      address_line: `[NORTE] Barrio Los Lagos, Lote ${10 + i}`,
      neighborhood: "Nordelta",
      city: "Tigre",
      state_province: "Buenos Aires",
      country: "AR",
      price: i < 2 ? 2200 + i * 300 : 420000 + i * 55000,
      expenses_amount: 310000,
      currency: "USD",
      rooms: 5,
      bedrooms: 4,
      bathrooms: 4,
      total_area: 360,
      covered_area: 270,
      area_unit: "m2",
      features: { pool: true, garage: true },
    }))
  );

  const propertyMediaB = await insertInChunks(
    admin,
    "property_media",
    propertiesB.map((prop) => ({
      organization_id: orgB.id,
      property_id: prop.id,
      storage_path: orgBPropPath,
      media_type: "image",
      mime_type: "image/png",
      file_size_bytes: propertyPngBuffers[5].bytes.byteLength,
      is_cover: true,
      sort_order: 0,
      uploaded_by: brokerBUid,
    }))
  );

  const contractsB = await insertInChunks(admin, "contracts", [
    {
      organization_id: orgB.id,
      property_id: propertiesB[0].id,
      tenant_contact_id: contactsB[2].id,
      owner_contact_id: contactsB[0].id,
      assigned_to: brokerBUid,
      status: "active",
      start_date: addMonthsIso(todayIso, -5),
      end_date: addMonthsIso(todayIso, 19),
      monthly_rent: 2200,
      currency: "USD",
      security_deposit: 4400,
      owner_commission_pct: 5,
      payment_due_day: 10,
      adjustment_index: "FIXED",
      adjustment_frequency_months: 12,
      next_adjustment_date: addMonthsIso(todayIso, 7),
      last_adjustment_pct: null,
      last_adjustment_at: null,
      notes: "[NORTE] Contrato confidencial #1 Tenant B.",
    },
    {
      organization_id: orgB.id,
      property_id: propertiesB[1].id,
      tenant_contact_id: contactsB[3].id,
      owner_contact_id: contactsB[1].id,
      assigned_to: brokerBUid,
      status: "active",
      start_date: addMonthsIso(todayIso, -3),
      end_date: addMonthsIso(todayIso, 21),
      monthly_rent: 2500,
      currency: "USD",
      security_deposit: 5000,
      owner_commission_pct: 5,
      payment_due_day: 10,
      adjustment_index: "IPC",
      adjustment_frequency_months: 6,
      next_adjustment_date: addMonthsIso(todayIso, 3),
      last_adjustment_pct: null,
      last_adjustment_at: null,
      notes: "[NORTE] Contrato confidencial #2 Tenant B.",
    },
  ]);

  const financialRowsB: PublicTables["financial_entries"]["Insert"][] = [];
  for (let m = -2; m <= 0; m += 1) {
    const period = getMonthPeriodDate(todayIso, m);
    for (let cIdx = 0; cIdx < 2; cIdx += 1) {
      const c = contractsB[cIdx];
      const rent = Number(c.monthly_rent);
      const comm = roundMoney(rent * 0.05);
      financialRowsB.push({
        organization_id: orgB.id,
        contract_id: c.id,
        property_id: c.property_id,
        contact_id: c.tenant_contact_id,
        work_order_id: null,
        entry_type: "rent_income",
        direction: "inflow",
        status: "paid",
        period_month: period,
        due_date: getMonthDayIso(todayIso, m, 10),
        paid_at: artLocalToUtcIso(getMonthDayIso(todayIso, m, 6), "11:00"),
        amount: rent,
        currency: "USD",
        commission_amount: null,
        deductions_amount: null,
        net_amount: rent,
        payment_method: "Transferencia",
        description: `[NORTE] Alquiler ${period.slice(0, 7)} — Contrato #${cIdx + 1}`,
        receipt_storage_path: null,
        settlement_pdf_storage_path: null,
        settlement_sent_via_whatsapp_at: null,
        created_by: brokerBUid,
      });
      if (m < 0) {
        financialRowsB.push({
          organization_id: orgB.id,
          contract_id: c.id,
          property_id: c.property_id,
          contact_id: c.owner_contact_id,
          work_order_id: null,
          entry_type: "owner_settlement",
          direction: "outflow",
          status: "paid",
          period_month: period,
          due_date: null,
          paid_at: artLocalToUtcIso(getMonthDayIso(todayIso, m, 11), "14:00"),
          amount: rent,
          currency: "USD",
          commission_amount: comm,
          deductions_amount: 0,
          net_amount: roundMoney(rent - comm),
          payment_method: "Transferencia",
          description: `[NORTE] Liquidación ${period.slice(0, 7)} — Contrato #${cIdx + 1}`,
          receipt_storage_path: null,
          settlement_pdf_storage_path: orgBSettlementPath,
          settlement_sent_via_whatsapp_at: null,
          created_by: brokerBUid,
        });
      }
    }
  }
  // 6 rent_income + 4 owner_settlement = 10 movimientos exactos en Tenant B
  const financialEntriesB = await insertInChunks(
    admin,
    "financial_entries",
    financialRowsB,
    50
  );

  const dealsB = await insertInChunks(
    admin,
    "deals",
    Array.from({ length: 4 }, (_, i) => ({
      organization_id: orgB.id,
      contact_id: contactsB[4 + (i % 2)].id,
      property_id: propertiesB[2 + (i % 3)].id,
      assigned_to: brokerBUid,
      title: `[NORTE] Operación Nordelta #${i + 1}`,
      stage: (["ai_qualified", "visit_pending", "negotiation", "reserved"] as const)[i],
      status: "open",
      estimated_value: 450000 + i * 35000,
      currency: "USD",
      next_step: "[NORTE] Coordinar visita privada en barrio cerrado",
      last_status_note: "[NORTE] Deal exclusivo Tenant B.",
      ai_summary: null,
      ai_analyzed_at: null,
      stage_changed_at: artLocalToUtcIso(todayIso, "10:00"),
      expected_close_date: shiftIsoDays(todayIso, 20),
      position: i + 1,
    }))
  );

  const conversationsB = await insertInChunks(
    admin,
    "conversations",
    Array.from({ length: 3 }, (_, i) => ({
      organization_id: orgB.id,
      channel_connection_id: null,
      contact_id: contactsB[3 + i].id,
      property_id: propertiesB[i].id,
      deal_id: dealsB[i].id,
      assigned_to: brokerBUid,
      channel: "whatsapp",
      provider: "zernio",
      external_thread_id: `qa-norte-wa-${i + 1}`,
      ai_mode: "ai_active",
      takeover_by: null,
      takeover_at: null,
      status: "open",
      unread_count: 1,
      last_message_preview: `[NORTE] Consulta confidencial #${i + 1} por Nordelta.`,
      last_message_at: artLocalToUtcIso(todayIso, "10:30"),
      ai_suggested_reply: null,
    }))
  );

  const messagesB = await insertInChunks(
    admin,
    "messages",
    conversationsB.map((conv, i) => ({
      organization_id: orgB.id,
      conversation_id: conv.id,
      direction: "inbound",
      sender_type: "contact",
      sender_user_id: null,
      sender_display_name: contactsB[3 + i].full_name,
      content_type: "text",
      body: `[NORTE] Mensaje confidencial #${i + 1} del Tenant B (invisible para Costa Sur).`,
      media_storage_path: null,
      external_message_id: `qa-norte-msg-${i + 1}`,
      delivery_status: "delivered",
      metadata: { provider: "zernio", channel: "whatsapp" },
    }))
  );

  const calendarEventsB = await insertInChunks(
    admin,
    "calendar_events",
    Array.from({ length: 3 }, (_, i) => ({
      organization_id: orgB.id,
      assigned_to: brokerBUid,
      property_id: propertiesB[i].id,
      contact_id: contactsB[4 + (i % 2)].id,
      deal_id: dealsB[i].id,
      work_order_id: null,
      title: `[NORTE] Visita Nordelta #${i + 1}`,
      description: "[NORTE] Evento exclusivo de Tenant B.",
      event_type: "showing",
      start_at: artLocalToUtcIso(shiftIsoDays(todayIso, i), "11:00"),
      end_at: artLocalToUtcIso(shiftIsoDays(todayIso, i), "12:00"),
      status: "scheduled",
      reminder_24h_enabled: true,
      reminder_24h_sent_at: null,
      lead_confirmed_at: null,
    }))
  );

  const tasksB = await insertInChunks(
    admin,
    "tasks",
    Array.from({ length: 3 }, (_, i) => ({
      organization_id: orgB.id,
      assigned_to: brokerBUid,
      property_id: propertiesB[i].id,
      contact_id: contactsB[i].id,
      deal_id: dealsB[i].id,
      contract_id: null,
      title: `[NORTE] Tarea confidencial #${i + 1} — Nordelta`,
      description: "[NORTE] Exclusiva de Tenant B para comprobar aislamiento RLS.",
      priority: i === 0 ? "urgent" : "high",
      status: "pending",
      due_at: artLocalToUtcIso(shiftIsoDays(todayIso, 2), "18:00"),
      created_by: brokerBUid,
      completed_at: null,
    }))
  );

  const summaryA: SeedSummaryCounts = {
    organizations: 1,
    users: 9,
    roles: rolesA.size,
    members: membersA.length,
    contacts: contactsA.length,
    properties: propertiesA.length,
    propertyMedia: propertyMediaA.length,
    contracts: contractsA.length,
    tenantSurveys: tenantSurveysA.length,
    workOrders: workOrdersA.length,
    serviceReviews: serviceReviewsA.length,
    financialEntries: financialEntriesA.length,
    deals: dealsA.length,
    calendarEvents: calendarEventsA.length,
    tasks: tasksA.length,
    dailyScheduleItems: dailyScheduleA.length,
    channelConnections: channelConnsA.length,
    conversations: conversationsA.length,
    messages: messagesA.length,
    teamMessages: teamMessagesA.length,
    aiActionProposals: aiProposalsA.length,
    auditLogs: auditLogsA.length,
    storageAssets: uploadJobs.filter((j) => j.organizationId === orgA.id).length,
  };

  const summaryB: SeedSummaryCounts = {
    organizations: 1,
    users: 1,
    roles: rolesB.size,
    members: membersB.length,
    contacts: contactsB.length,
    properties: propertiesB.length,
    propertyMedia: propertyMediaB.length,
    contracts: contractsB.length,
    tenantSurveys: 0,
    workOrders: 0,
    serviceReviews: 0,
    financialEntries: financialEntriesB.length,
    deals: dealsB.length,
    calendarEvents: calendarEventsB.length,
    tasks: tasksB.length,
    dailyScheduleItems: 0,
    channelConnections: 0,
    conversations: conversationsB.length,
    messages: messagesB.length,
    teamMessages: 0,
    aiActionProposals: 0,
    auditLogs: 0,
    storageAssets: uploadJobs.filter((j) => j.organizationId === orgB.id).length,
  };

  return {
    todayIso,
    currentMonthIso,
    orgAId: orgA.id,
    orgBId: orgB.id,
    carlosAvg,
    diegoAvg,
    summaryA,
    summaryB,
  };
}

// ---------------------------------------------------------------------------
// 7. Entrypoint CLI
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const startedAt = Date.now();
  loadEnvLocal();

  const supabaseUrl = getRequiredEnv("NEXT_PUBLIC_SUPABASE_URL");
  const serviceRoleKey = getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  const bucket = process.env.GESTAI_STORAGE_BUCKET?.trim() || "gestai-assets";
  const isResetOnly = process.argv.includes("--reset");

  const admin = createClient<Database>(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log("\n=== Gest QA Seeding Masivo (12 Meses de Operación Real) ===");
  console.log(`Modo: ${isResetOnly ? "RESET (--reset)" : "SEED IDEMPOTENTE"}`);
  console.log(`Bucket Storage: ${bucket}`);

  const cleaned = await resetQaData(admin, bucket);
  console.log(
    `Limpieza previa [QA]: ${cleaned.deletedOrgs} org(s), ${cleaned.deletedStorageFiles} archivo(s) Storage, ${cleaned.deletedAuthUsers} usuario(s) @gest.test.`
  );

  if (isResetOnly) {
    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`Reset QA completado en ${elapsedSec}s sin afectar organizaciones reales.\n`);
    return;
  }

  const res = await seedAllQaData(admin, bucket);
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);

  console.log(
    `\nSeeding completado en ${elapsedSec}s (fecha base ART: ${res.todayIso}, mes ${res.currentMonthIso})`
  );
  console.log(`Tenant A: [QA] Costa Sur Propiedades (${res.orgAId})`);
  console.log(`Tenant B: [QA] Norte Real Estate — RLS (${res.orgBId})`);
  console.log(
    `Ratings técnicos recalculados: Carlos Gómez ${res.carlosAvg.toFixed(2)}/10 (12) · Diego Benítez ${res.diegoAvg.toFixed(2)}/10 (12)`
  );

  console.table([
    { tabla: "organizations", tenant_A: res.summaryA.organizations, tenant_B: res.summaryB.organizations },
    { tabla: "users (@gest.test)", tenant_A: res.summaryA.users, tenant_B: res.summaryB.users },
    { tabla: "roles", tenant_A: res.summaryA.roles, tenant_B: res.summaryB.roles },
    { tabla: "organization_members", tenant_A: res.summaryA.members, tenant_B: res.summaryB.members },
    { tabla: "contacts", tenant_A: res.summaryA.contacts, tenant_B: res.summaryB.contacts },
    { tabla: "properties", tenant_A: res.summaryA.properties, tenant_B: res.summaryB.properties },
    { tabla: "property_media", tenant_A: res.summaryA.propertyMedia, tenant_B: res.summaryB.propertyMedia },
    { tabla: "contracts", tenant_A: res.summaryA.contracts, tenant_B: res.summaryB.contracts },
    { tabla: "tenant_surveys", tenant_A: res.summaryA.tenantSurveys, tenant_B: res.summaryB.tenantSurveys },
    { tabla: "work_orders", tenant_A: res.summaryA.workOrders, tenant_B: res.summaryB.workOrders },
    { tabla: "service_reviews", tenant_A: res.summaryA.serviceReviews, tenant_B: res.summaryB.serviceReviews },
    { tabla: "financial_entries", tenant_A: res.summaryA.financialEntries, tenant_B: res.summaryB.financialEntries },
    { tabla: "deals", tenant_A: res.summaryA.deals, tenant_B: res.summaryB.deals },
    { tabla: "calendar_events", tenant_A: res.summaryA.calendarEvents, tenant_B: res.summaryB.calendarEvents },
    { tabla: "tasks", tenant_A: res.summaryA.tasks, tenant_B: res.summaryB.tasks },
    { tabla: "daily_schedule_items", tenant_A: res.summaryA.dailyScheduleItems, tenant_B: res.summaryB.dailyScheduleItems },
    { tabla: "channel_connections", tenant_A: res.summaryA.channelConnections, tenant_B: res.summaryB.channelConnections },
    { tabla: "conversations", tenant_A: res.summaryA.conversations, tenant_B: res.summaryB.conversations },
    { tabla: "messages", tenant_A: res.summaryA.messages, tenant_B: res.summaryB.messages },
    { tabla: "team_messages", tenant_A: res.summaryA.teamMessages, tenant_B: res.summaryB.teamMessages },
    { tabla: "ai_action_proposals", tenant_A: res.summaryA.aiActionProposals, tenant_B: res.summaryB.aiActionProposals },
    { tabla: "audit_logs", tenant_A: res.summaryA.auditLogs, tenant_B: res.summaryB.auditLogs },
    { tabla: "storage_assets (bucket)", tenant_A: res.summaryA.storageAssets, tenant_B: res.summaryB.storageAssets },
  ]);

  console.log("\nCredenciales QA (contraseña única para los 10 usuarios: GestQA2026!):");
  console.log("  1.  broker.qa@gest.test     -> Martín Echeverría  | Propietario (Owner) [Org A]");
  console.log("  2.  admin.qa@gest.test      -> Lucía Ferreyra     | Administración y Alquileres (sin team:manage) [Org A]");
  console.log("  3.  ventas1.qa@gest.test    -> Santiago Pereyra   | Asesor Comercial (sin Alquileres/Facturación/team:manage) [Org A]");
  console.log("  4.  ventas2.qa@gest.test    -> Valentina Morales  | Asesor Comercial (filtro por agente) [Org A]");
  console.log("  5.  tecnico1.qa@gest.test   -> Carlos Gómez       | Mantenimiento — Plomería y Gas [Org A]");
  console.log("  6.  tecnico2.qa@gest.test   -> Diego Benítez      | Mantenimiento — Electricidad y Aires [Org A]");
  console.log("  7.  recepcion.qa@gest.test  -> Camila Duarte      | Recepción (contactos, agenda, chat + chat interno) [Org A]");
  console.log("  8.  lectura.qa@gest.test    -> Matías Quiroga     | Solo Lectura (must_change_password = true -> /change-password) [Org A]");
  console.log("  9.  inactivo.qa@gest.test   -> Julián Paz         | Asesor Comercial (is_active = false -> baja en /team) [Org A]");
  console.log("  10. broker.b@gest.test      -> Esteban Alvear     | Propietario [Org B — Aislamiento RLS Cross-Tenant]\n");
}

main().catch((err) => {
  console.error("\n[ERROR seed-qa]", err instanceof Error ? err.message : err);
  process.exit(1);
});
