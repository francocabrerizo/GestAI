import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import type { AuditActorType, Database, Json } from "@/shared/db/types";

export interface RecordAuditLogInput {
  organizationId: string;
  actorType: AuditActorType;
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Json;
}

export async function recordAuditLog(
  input: RecordAuditLogInput,
  client?: SupabaseClient<Database>
): Promise<void> {
  const supabase = client ?? (await createServerSupabaseClient());

  const { error } = await supabase.from("audit_logs").insert({
    organization_id: input.organizationId,
    actor_type: input.actorType,
    actor_id: input.actorId ?? null,
    action: input.action,
    entity_type: input.entityType,
    entity_id: input.entityId ?? null,
    metadata: input.metadata ?? {},
  });

  if (error) {
    console.error("[GestAI][audit_logs] Error al registrar evento:", error);
  }
}
