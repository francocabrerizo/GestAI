import { describe, expect, it } from "vitest";
import type { AiActionProposalRow } from "@/shared/db/types";
import { MAX_MONEY_AMOUNT } from "@/shared/lib/money";
import { extractProposalPayload } from "./domain";

function makeProposal(
  actionType: string,
  payload: AiActionProposalRow["payload"]
): AiActionProposalRow {
  return {
    id: "prop-1",
    organization_id: "org-1",
    requested_by_user_id: "user-1",
    conversation_id: null,
    action_type: actionType,
    title: "Propuesta de prueba",
    reasoning: "Razonamiento",
    payload,
    status: "pending",
    reviewed_by: null,
    reviewed_at: null,
    execution_error: null,
    created_at: "2026-12-07T10:00:00.000Z",
  };
}

describe("extractProposalPayload — validación estricta antes de ejecutar acciones IA", () => {
  it("rechaza eventos de calendario con fechas inválidas o invertidas (end <= start)", () => {
    const inverted = makeProposal("create_calendar_event", {
      start_at: "2026-12-10T15:00:00.000Z",
      end_at: "2026-12-10T14:00:00.000Z",
    });
    expect(extractProposalPayload(inverted)).toBeNull();

    const invalidDate = makeProposal("create_calendar_event", {
      start_at: "not-a-date",
      end_at: "2026-12-10T16:00:00.000Z",
    });
    expect(extractProposalPayload(invalidDate)).toBeNull();

    const valid = makeProposal("create_calendar_event", {
      title: "Visita Palermo",
      event_type: "showing",
      start_at: "2026-12-10T14:00:00.000Z",
      end_at: "2026-12-10T15:00:00.000Z",
    });
    const parsed = extractProposalPayload(valid);
    expect(parsed?.kind).toBe("create_calendar_event");
  });

  it("anula precios negativos, infinitos o superiores a NUMERIC(14,2) en create_property", () => {
    const negative = extractProposalPayload(
      makeProposal("create_property", {
        title: "Depto",
        operation_type: "sale",
        price: -500,
      })
    );
    expect(negative?.kind === "create_property" && negative.price).toBeNull();

    const overflow = extractProposalPayload(
      makeProposal("create_property", {
        title: "Depto",
        operation_type: "sale",
        price: MAX_MONEY_AMOUNT + 100,
      })
    );
    expect(overflow?.kind === "create_property" && overflow.price).toBeNull();

    const valid = extractProposalPayload(
      makeProposal("create_property", {
        title: "Depto",
        operation_type: "rent",
        price: 850000,
        currency: "ARS",
      })
    );
    expect(valid?.kind === "create_property" && valid.price).toBe(850000);
  });

  it("filtra contact_roles inválidos y garantiza fallback al enum permitido", () => {
    const badRoles = extractProposalPayload(
      makeProposal("create_contact", {
        full_name: "Ana Gómez",
        contact_roles: ["superadmin", "owner", "'; DROP TABLE contacts;--"],
      })
    );
    expect(badRoles?.kind).toBe("create_contact");
    if (badRoles?.kind === "create_contact") {
      expect(badRoles.contact_roles).toEqual(["owner"]);
    }

    const allBad = extractProposalPayload(
      makeProposal("create_contact", {
        full_name: "Ana Gómez",
        contact_roles: ["invalid_role"],
      })
    );
    if (allBad?.kind === "create_contact") {
      expect(allBad.contact_roles).toEqual(["lead"]);
    }
  });
});
