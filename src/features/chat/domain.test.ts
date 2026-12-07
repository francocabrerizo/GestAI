import { describe, expect, it } from "vitest";
import {
  classifyChatUrgencyFromMessage,
  computeAwaitingReplySince,
  mergeEscalatedUrgency,
  normalizeChatUrgency,
  sortConversationsFifo,
} from "./domain";

describe("Chat FIFO & AI Urgency domain", () => {
  it("orders open conversations awaiting reply in strict FIFO (oldest waiting first), followed by answered threads (newest first)", () => {
    const sorted = sortConversationsFifo([
      {
        id: "answered-old",
        awaitingReplySince: null,
        lastMessageAt: "2026-12-07T09:00:00.000Z",
      },
      {
        id: "waiting-newer",
        awaitingReplySince: "2026-12-07T11:30:00.000Z",
        lastMessageAt: "2026-12-07T11:30:00.000Z",
      },
      {
        id: "answered-recent",
        awaitingReplySince: null,
        lastMessageAt: "2026-12-07T14:00:00.000Z",
      },
      {
        id: "waiting-oldest",
        awaitingReplySince: "2026-12-07T08:15:00.000Z",
        lastMessageAt: "2026-12-07T10:00:00.000Z",
      },
    ]);

    expect(sorted.map((c) => c.id)).toEqual([
      "waiting-oldest",
      "waiting-newer",
      "answered-recent",
      "answered-old",
    ]);
  });

  it("computes awaitingReplySince from the earliest message in the unanswered inbound burst", () => {
    const waitingSince = computeAwaitingReplySince({
      status: "open",
      unreadCount: 2,
      lastMessageAt: "2026-12-07T10:15:00.000Z",
      messages: [
        { direction: "inbound", createdAt: "2026-12-07T09:00:00.000Z" },
        { direction: "outbound", createdAt: "2026-12-07T09:10:00.000Z" },
        { direction: "inbound", createdAt: "2026-12-07T10:05:00.000Z" },
        { direction: "inbound", createdAt: "2026-12-07T10:15:00.000Z" },
      ],
    });

    expect(waitingSince).toBe("2026-12-07T10:05:00.000Z");

    const answered = computeAwaitingReplySince({
      status: "open",
      unreadCount: 0,
      lastMessageAt: "2026-12-07T10:20:00.000Z",
      messages: [
        { direction: "inbound", createdAt: "2026-12-07T10:05:00.000Z" },
        { direction: "outbound", createdAt: "2026-12-07T10:20:00.000Z" },
      ],
    });
    expect(answered).toBeNull();
  });

  it("classifies urgent, high, and normal messages tolerantly across accents/casing", () => {
    expect(
      classifyChatUrgencyFromMessage("¡URGENTE! Hay pérdida de gas en la cocina").urgency
    ).toBe("urgent");
    expect(
      classifyChatUrgencyFromMessage("Hola, quiero señar y reservar el depto hoy").urgency
    ).toBe("high");
    expect(
      classifyChatUrgencyFromMessage("Buenas tardes, gracias por la info").urgency
    ).toBe("normal");
    expect(normalizeChatUrgency("invalid")).toBe("normal");
    expect(mergeEscalatedUrgency("urgent", "normal")).toBe("urgent");
    expect(mergeEscalatedUrgency("normal", "high")).toBe("high");
  });
});
