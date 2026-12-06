import { describe, expect, it, vi } from "vitest";
import { PERMISSIONS, type PermissionSubject } from "@/shared/auth/permissions";
import type { AiActionProposalRow } from "@/shared/db/types";
import {
  buildGestAiTools,
  canAccessAiAction,
  canAccessAiChatRead,
  canAccessAiQueryEntity,
} from "./tools";

type ToolExecOpts = Parameters<
  NonNullable<ReturnType<typeof buildGestAiTools>["queryCrmData"]["execute"]>
>[1];

const MOCK_TOOL_CTX: ToolExecOpts = {
  toolCallId: "test-call-1",
  messages: [],
  abortSignal: new AbortController().signal,
  context: {} as ToolExecOpts["context"],
};

function createFakeSupabase(rows: unknown[] = []) {
  const fromSpy = vi.fn(() => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      in: () => chain,
      lt: () => chain,
      gt: () => chain,
      order: () => chain,
      limit: async () => ({ data: rows, error: null }),
      then: (
        resolve: (value: { data: unknown[]; error: null }) => unknown
      ) => Promise.resolve({ data: rows, error: null }).then(resolve),
    };
    return chain;
  });

  return {
    client: { from: fromSpy } as unknown as Awaited<
      ReturnType<
        typeof import("@/shared/db/supabase-server").createServerSupabaseClient
      >
    >,
    fromSpy,
  };
}

function createFakeProposal(actionType: string): AiActionProposalRow {
  return {
    id: "00000000-0000-0000-0000-000000000099",
    organization_id: "00000000-0000-0000-0000-000000000001",
    requested_by_user_id: "00000000-0000-0000-0000-000000000002",
    conversation_id: null,
    action_type: actionType,
    title: "Propuesta test",
    reasoning: "Motivo test",
    payload: {},
    status: "pending",
    reviewed_by: null,
    reviewed_at: null,
    execution_error: null,
    created_at: "2026-12-05T12:00:00.000Z",
  };
}

describe("Gest AI Tools — cierre de fuga RBAC por módulo", () => {
  const salesSubject: PermissionSubject = {
    permissions: [
      PERMISSIONS.AI_USE,
      PERMISSIONS.DASHBOARD_READ,
      PERMISSIONS.PROPERTIES_READ,
      PERMISSIONS.CONTACTS_READ,
      PERMISSIONS.DEALS_READ,
      PERMISSIONS.CHAT_READ,
    ],
    role: { isSystemOwner: false },
  };

  const maintenanceSubject: PermissionSubject = {
    permissions: [
      PERMISSIONS.AI_USE,
      PERMISSIONS.DASHBOARD_READ,
      PERMISSIONS.MAINTENANCE_READ,
      PERMISSIONS.MAINTENANCE_WRITE,
    ],
    role: { isSystemOwner: false },
  };

  const ownerSubject: PermissionSubject = {
    permissions: [],
    role: { isSystemOwner: true },
  };

  it("deniega Facturación, Alquileres y Equipo a un agente de Ventas sin ejecutar ninguna consulta a DB", async () => {
    const fake = createFakeSupabase([{ id: "secret-row", amount: 500000 }]);
    const insertSpy = vi.fn(async () => createFakeProposal("create_property"));
    const createdProposals: AiActionProposalRow[] = [];

    const tools = buildGestAiTools({
      organizationId: "org-1",
      userId: "user-sales",
      permissionSubject: salesSubject,
      pathname: "/pipeline",
      timezone: "America/Argentina/Buenos_Aires",
      createdProposals,
      getSupabaseClient: async () => fake.client,
      insertProposalFn: insertSpy,
    });

    const billingRes = (await tools.queryCrmData.execute!(
      { entity: "financial_entries", limit: 10 },
      MOCK_TOOL_CTX
    )) as { allowed: boolean; count: number; items: unknown[] };
    const leasesRes = (await tools.queryCrmData.execute!(
      { entity: "contracts", limit: 10 },
      MOCK_TOOL_CTX
    )) as { allowed: boolean; count: number; items: unknown[] };
    const teamRes = (await tools.queryCrmData.execute!(
      { entity: "team", limit: 10 },
      MOCK_TOOL_CTX
    )) as { allowed: boolean; count: number; items: unknown[] };

    expect(billingRes.allowed).toBe(false);
    expect(billingRes.items).toEqual([]);
    expect(leasesRes.allowed).toBe(false);
    expect(leasesRes.items).toEqual([]);
    expect(teamRes.allowed).toBe(false);
    expect(teamRes.items).toEqual([]);
    // Cero consultas a Supabase para módulos prohibidos
    expect(fake.fromSpy).not.toHaveBeenCalled();

    // Sí puede consultar Propiedades porque tiene properties:read
    const propsRes = (await tools.queryCrmData.execute!(
      { entity: "properties", limit: 5 },
      MOCK_TOOL_CTX
    )) as { allowed: boolean; count: number };
    expect(propsRes.allowed).toBe(true);
    expect(fake.fromSpy).toHaveBeenCalledWith("properties");
  });

  it("deniega summarizeLeadContext y propuestas de escritura sin permiso explícito", async () => {
    const fake = createFakeSupabase([{ id: "conv-1" }]);
    const insertSpy = vi.fn(async () => createFakeProposal("create_contact"));
    const createdProposals: AiActionProposalRow[] = [];

    const tools = buildGestAiTools({
      organizationId: "org-1",
      userId: "user-maint",
      permissionSubject: maintenanceSubject,
      pathname: "/maintenance",
      timezone: "America/Argentina/Buenos_Aires",
      createdProposals,
      getSupabaseClient: async () => fake.client,
      insertProposalFn: insertSpy,
    });

    const chatRes = (await tools.summarizeLeadContext.execute!(
      { query: "Juan" },
      MOCK_TOOL_CTX
    )) as { allowed: boolean; found: boolean };
    expect(chatRes.allowed).toBe(false);
    expect(chatRes.found).toBe(false);

    const propProposalRes = (await tools.proposeCrmRecord.execute!(
      {
        recordType: "property",
        titleOrName: "Depto Palermo",
        operationType: "sale",
        currency: "USD",
        contactRoles: ["lead"],
      },
      MOCK_TOOL_CTX
    )) as { allowed: boolean; status: string };
    expect(propProposalRes.allowed).toBe(false);
    expect(propProposalRes.status).toBe("denied");

    const calProposalRes = (await tools.proposeCalendarEvent.execute!(
      {
        title: "Visita",
        description: "",
        eventType: "showing",
        startAtIso: "2026-12-06T14:00:00.000Z",
        endAtIso: "2026-12-06T15:00:00.000Z",
      },
      MOCK_TOOL_CTX
    )) as { allowed: boolean; status: string };
    expect(calProposalRes.allowed).toBe(false);
    expect(calProposalRes.status).toBe("denied");

    const takeoverRes = (await tools.proposeHumanTakeover.execute!(
      {
        conversationId: "00000000-0000-0000-0000-000000000011",
        reason: "Requiere asesor humano",
      },
      MOCK_TOOL_CTX
    )) as { allowed: boolean; status: string };
    expect(takeoverRes.allowed).toBe(false);
    expect(takeoverRes.status).toBe("denied");

    expect(fake.fromSpy).not.toHaveBeenCalled();
    expect(insertSpy).not.toHaveBeenCalled();
    expect(createdProposals).toHaveLength(0);
  });

  it("permite acceso completo al Broker Owner (isSystemOwner) y a roles con permisos explícitos", async () => {
    const fake = createFakeSupabase([{ id: "row-1", title: "Test" }]);
    const insertSpy = vi.fn(async () => createFakeProposal("create_property"));
    const createdProposals: AiActionProposalRow[] = [];

    expect(canAccessAiQueryEntity(ownerSubject, "financial_entries")).toBe(true);
    expect(canAccessAiQueryEntity(ownerSubject, "contracts")).toBe(true);
    expect(canAccessAiQueryEntity(ownerSubject, "team")).toBe(true);
    expect(canAccessAiChatRead(ownerSubject)).toBe(true);
    expect(canAccessAiAction(ownerSubject, "propose_human_takeover")).toBe(true);

    const tools = buildGestAiTools({
      organizationId: "org-1",
      userId: "user-owner",
      permissionSubject: ownerSubject,
      pathname: "/billing",
      timezone: "America/Argentina/Buenos_Aires",
      createdProposals,
      getSupabaseClient: async () => fake.client,
      insertProposalFn: insertSpy,
    });

    const billingRes = (await tools.queryCrmData.execute!(
      { entity: "financial_entries", limit: 5 },
      MOCK_TOOL_CTX
    )) as { allowed: boolean; count: number };
    expect(billingRes.allowed).toBe(true);
    expect(billingRes.count).toBe(1);

    const proposalRes = (await tools.proposeCrmRecord.execute!(
      {
        recordType: "property",
        titleOrName: "Casa Nordelta",
        operationType: "sale",
        currency: "USD",
        contactRoles: ["lead"],
      },
      MOCK_TOOL_CTX
    )) as { allowed: boolean; status: string };
    expect(proposalRes.allowed).toBe(true);
    expect(proposalRes.status).toBe("pending_human_approval");
    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(createdProposals).toHaveLength(1);
  });
});
