-- Micro-migración aditiva: Urgencia categorizada por IA en conversaciones (/chat)
-- No modifica ni reemplaza migraciones previas.

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS ai_urgency TEXT NOT NULL DEFAULT 'normal'
    CHECK (ai_urgency IN ('urgent', 'high', 'normal')),
  ADD COLUMN IF NOT EXISTS ai_urgency_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_conversations_org_urgency
  ON public.conversations(organization_id, ai_urgency, last_message_at ASC NULLS LAST)
  WHERE status = 'open';
