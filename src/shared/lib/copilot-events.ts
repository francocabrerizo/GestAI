export const OPEN_COPILOT_EVENT = "gestai:open-copilot";

export interface OpenCopilotEventDetail {
  prompt?: string;
}

export function openGestAiCopilot(prompt?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<OpenCopilotEventDetail>(OPEN_COPILOT_EVENT, {
      detail: { prompt },
    })
  );
}
