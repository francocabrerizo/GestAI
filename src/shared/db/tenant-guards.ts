import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.generated";

export interface OrganizationReferenceChecks {
  propertyId?: string | null;
  contactIds?: ReadonlyArray<string | null | undefined>;
  contractId?: string | null;
  dealId?: string | null;
  workOrderId?: string | null;
  conversationId?: string | null;
  calendarEventId?: string | null;
  /** `users.id` de un miembro activo de la organización */
  assignedUserId?: string | null;
  /** `organization_members.id` perteneciente a la organización */
  assignedMemberId?: string | null;
}

/**
 * Escapa los caracteres comodín de PostgreSQL `LIKE`/`ILIKE` (`\`, `%`, `_`)
 * para impedir coincidencias por patrón inyectadas por entrada externa.
 */
export function escapeSqlLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Valida que una fecha `YYYY-MM-DD` corresponda a un día real del calendario
 * (rechaza p. ej. `2026-02-31` o `2026-13-01` antes de enviar a PostgreSQL `DATE`).
 */
export function isValidIsoCalendarDate(isoDate: string): boolean {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Valida que un período `YYYY-MM` tenga mes válido (`01..12`).
 */
export function isValidIsoYearMonth(ym: string): boolean {
  const match = ym.trim().match(/^(\d{4})-(\d{2})$/);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

/**
 * Valida en paralelo que todas las referencias foráneas no nulas pertenezcan
 * estrictamente a `organizationId` (prevención de vinculación cross-tenant / IDOR).
 */
export async function assertOrganizationReferences(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  refs: OrganizationReferenceChecks
): Promise<void> {
  const tasks: Array<Promise<void>> = [];

  if (refs.propertyId) {
    const id = refs.propertyId;
    tasks.push(
      (async () => {
        const { data, error } = await supabase
          .from("properties")
          .select("id")
          .eq("id", id)
          .eq("organization_id", organizationId)
          .is("deleted_at", null)
          .maybeSingle();
        if (error || !data) {
          throw new Error(
            "La propiedad seleccionada no pertenece a tu organización."
          );
        }
      })()
    );
  }

  const uniqueContactIds = Array.from(
    new Set(
      (refs.contactIds ?? []).filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    )
  );
  if (uniqueContactIds.length > 0) {
    tasks.push(
      (async () => {
        const { data, error } = await supabase
          .from("contacts")
          .select("id")
          .eq("organization_id", organizationId)
          .in("id", uniqueContactIds)
          .is("deleted_at", null);
        if (error || (data ?? []).length !== uniqueContactIds.length) {
          throw new Error(
            "El contacto seleccionado no pertenece a tu organización."
          );
        }
      })()
    );
  }

  if (refs.contractId) {
    const id = refs.contractId;
    tasks.push(
      (async () => {
        const { data, error } = await supabase
          .from("contracts")
          .select("id")
          .eq("id", id)
          .eq("organization_id", organizationId)
          .is("deleted_at", null)
          .maybeSingle();
        if (error || !data) {
          throw new Error(
            "El contrato seleccionado no pertenece a tu organización."
          );
        }
      })()
    );
  }

  if (refs.dealId) {
    const id = refs.dealId;
    tasks.push(
      (async () => {
        const { data, error } = await supabase
          .from("deals")
          .select("id")
          .eq("id", id)
          .eq("organization_id", organizationId)
          .is("deleted_at", null)
          .maybeSingle();
        if (error || !data) {
          throw new Error(
            "La oportunidad seleccionada no pertenece a tu organización."
          );
        }
      })()
    );
  }

  if (refs.workOrderId) {
    const id = refs.workOrderId;
    tasks.push(
      (async () => {
        const { data, error } = await supabase
          .from("work_orders")
          .select("id")
          .eq("id", id)
          .eq("organization_id", organizationId)
          .maybeSingle();
        if (error || !data) {
          throw new Error(
            "La orden de mantenimiento seleccionada no pertenece a tu organización."
          );
        }
      })()
    );
  }

  if (refs.conversationId) {
    const id = refs.conversationId;
    tasks.push(
      (async () => {
        const { data, error } = await supabase
          .from("conversations")
          .select("id")
          .eq("id", id)
          .eq("organization_id", organizationId)
          .maybeSingle();
        if (error || !data) {
          throw new Error(
            "La conversación seleccionada no pertenece a tu organización."
          );
        }
      })()
    );
  }

  if (refs.calendarEventId) {
    const id = refs.calendarEventId;
    tasks.push(
      (async () => {
        const { data, error } = await supabase
          .from("calendar_events")
          .select("id")
          .eq("id", id)
          .eq("organization_id", organizationId)
          .maybeSingle();
        if (error || !data) {
          throw new Error(
            "El evento de calendario seleccionado no pertenece a tu organización."
          );
        }
      })()
    );
  }

  if (refs.assignedUserId) {
    const userId = refs.assignedUserId;
    tasks.push(
      (async () => {
        const { data, error } = await supabase
          .from("organization_members")
          .select("user_id")
          .eq("organization_id", organizationId)
          .eq("user_id", userId)
          .eq("is_active", true)
          .maybeSingle();
        if (error || !data) {
          throw new Error(
            "El responsable seleccionado no es un miembro activo de tu organización."
          );
        }
      })()
    );
  }

  if (refs.assignedMemberId) {
    const memberId = refs.assignedMemberId;
    tasks.push(
      (async () => {
        const { data, error } = await supabase
          .from("organization_members")
          .select("id")
          .eq("id", memberId)
          .eq("organization_id", organizationId)
          .maybeSingle();
        if (error || !data) {
          throw new Error(
            "El técnico o miembro seleccionado no pertenece a tu organización."
          );
        }
      })()
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}
