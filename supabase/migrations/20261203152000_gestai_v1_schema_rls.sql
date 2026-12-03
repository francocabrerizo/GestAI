-- ============================================================================
-- GestAI v1 — Migración Oficial Inicial (Fase 1 — Supabase CLI)
-- Esquema completo (25 tablas) + Storage bucket privado + RLS endurecido
--
-- Convenciones obligatorias (BRIEF.md & AGENTS.md):
-- - Tablas y columnas en inglés snake_case
-- - Dinero siempre en NUMERIC(14,2) + currency CHAR(3) ('USD' | 'ARS')
-- - Desacople de Auth: cero FK a auth.users (todas apuntan a public.users)
-- - Desacople de Storage: solo *_storage_path relativo (sin URLs completas)
-- - Soft delete (deleted_at) en properties, contacts, deals y contracts
-- - Multi-tenant estricto: organization_id + RLS activo en 100% de las tablas
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- Limpieza controlada de las 10 tablas previas del Slice 0 en public
-- (sin tocar auth ni storage) para garantizar esquema v1 y RLS 100% limpios.
-- ----------------------------------------------------------------------------
DROP TABLE IF EXISTS
  public.audit_logs,
  public.ai_action_proposals,
  public.calendar_events,
  public.daily_schedule_items,
  public.tasks,
  public.organization_members,
  public.role_permissions,
  public.roles,
  public.users,
  public.organizations
CASCADE;

-- ----------------------------------------------------------------------------
-- 0. Utilidad de triggers (updated_at con search_path fijo)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- A. MULTI-TENANCY, IDENTIDAD Y RBAC DINÁMICO (Tablas 1 a 6)
-- ============================================================================

-- 1. organizations
CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  default_region TEXT NOT NULL DEFAULT 'AR'
    CHECK (default_region IN ('AR', 'US')),
  default_currency CHAR(3) NOT NULL DEFAULT 'USD'
    CHECK (default_currency IN ('USD', 'ARS')),
  timezone TEXT NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  business_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
  lead_assignment_mode TEXT NOT NULL DEFAULT 'by_property_then_manual'
    CHECK (lead_assignment_mode IN ('by_property_then_manual', 'manual', 'round_robin')),
  ai_auto_reply_enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_organizations_updated_at ON public.organizations;
CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. users (public.users — desacoplada de auth.users)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  avatar_storage_path TEXT
    CHECK (
      avatar_storage_path IS NULL
      OR (avatar_storage_path !~* '^https?://' AND avatar_storage_path NOT LIKE '/%' AND avatar_storage_path NOT LIKE '%..%')
    ),
  must_change_password BOOLEAN NOT NULL DEFAULT false,
  password_changed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. roles
CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  is_system_owner BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

CREATE INDEX IF NOT EXISTS idx_roles_org_id
  ON public.roles(organization_id);

-- 4. role_permissions
CREATE TABLE IF NOT EXISTS public.role_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (role_id, permission_key)
);

CREATE INDEX IF NOT EXISTS idx_role_permissions_org_role
  ON public.role_permissions(organization_id, role_id);

CREATE INDEX IF NOT EXISTS idx_role_permissions_role_key
  ON public.role_permissions(role_id, permission_key);

-- 5. organization_members
CREATE TABLE IF NOT EXISTS public.organization_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  member_type TEXT NOT NULL DEFAULT 'broker'
    CHECK (member_type IN ('broker', 'admin', 'sales', 'maintenance', 'marketing', 'other')),
  specialty TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  rating_avg NUMERIC(3,2)
    CHECK (rating_avg IS NULL OR (rating_avg >= 1.00 AND rating_avg <= 10.00)),
  rating_count INT NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

DROP TRIGGER IF EXISTS trg_organization_members_updated_at ON public.organization_members;
CREATE TRIGGER trg_organization_members_updated_at
  BEFORE UPDATE ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_org_members_org_user_active
  ON public.organization_members(organization_id, user_id, is_active);

CREATE INDEX IF NOT EXISTS idx_org_members_user_active
  ON public.organization_members(user_id, is_active);

-- 6. channel_connections (Tabla #25 — mapeo multi-tenant Zernio / webhook genérico)
CREATE TABLE IF NOT EXISTS public.channel_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('zernio', 'generic')),
  channel TEXT NOT NULL
    CHECK (channel IN ('whatsapp', 'instagram', 'messenger', 'portal', 'telegram', 'sms')),
  external_account_id TEXT NOT NULL,
  display_name TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paused', 'disconnected')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, external_account_id)
);

DROP TRIGGER IF EXISTS trg_channel_connections_updated_at ON public.channel_connections;
CREATE TRIGGER trg_channel_connections_updated_at
  BEFORE UPDATE ON public.channel_connections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_channel_connections_org_channel
  ON public.channel_connections(organization_id, channel, status);

-- ============================================================================
-- B. CONTACTOS 360° E INVENTARIO DE PROPIEDADES (Tablas 7 a 9)
-- ============================================================================

-- 7. contacts (roles múltiples con contact_roles TEXT[] + índice GIN)
CREATE TABLE IF NOT EXISTS public.contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  whatsapp_id TEXT,
  instagram_handle TEXT,
  messenger_psid TEXT,
  national_id TEXT,
  birth_date DATE,
  avatar_storage_path TEXT
    CHECK (
      avatar_storage_path IS NULL
      OR (avatar_storage_path !~* '^https?://' AND avatar_storage_path NOT LIKE '/%' AND avatar_storage_path NOT LIKE '%..%')
    ),
  contact_roles TEXT[] NOT NULL DEFAULT ARRAY['lead']::TEXT[]
    CONSTRAINT contacts_valid_roles CHECK (
      cardinality(contact_roles) >= 1
      AND contact_roles <@ ARRAY['lead', 'tenant', 'owner', 'buyer', 'provider', 'other']::TEXT[]
    ),
  category_tag TEXT NOT NULL DEFAULT 'none'
    CHECK (category_tag IN ('purchased', 'for_sale', 'rented', 'for_rent', 'none')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'archived')),
  source_channel TEXT NOT NULL DEFAULT 'manual'
    CHECK (source_channel IN ('whatsapp', 'instagram', 'messenger', 'manual', 'portal', 'referral', 'telegram', 'sms')),
  budget_min NUMERIC(14,2) CHECK (budget_min IS NULL OR budget_min >= 0),
  budget_max NUMERIC(14,2) CHECK (budget_max IS NULL OR budget_max >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD'
    CHECK (currency IN ('USD', 'ARS')),
  tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  notes TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT contacts_valid_budget_range CHECK (
    budget_min IS NULL OR budget_max IS NULL OR budget_max >= budget_min
  )
);

DROP TRIGGER IF EXISTS trg_contacts_updated_at ON public.contacts;
CREATE TRIGGER trg_contacts_updated_at
  BEFORE UPDATE ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_contacts_org_active
  ON public.contacts(organization_id, status, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_org_assigned
  ON public.contacts(organization_id, assigned_to)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_roles_gin
  ON public.contacts USING GIN (contact_roles);

CREATE INDEX IF NOT EXISTS idx_contacts_org_whatsapp
  ON public.contacts(organization_id, whatsapp_id)
  WHERE whatsapp_id IS NOT NULL AND deleted_at IS NULL;

-- 8. properties (fuente única de verdad: operation_type + status -> category generada + area_unit)
CREATE TABLE IF NOT EXISTS public.properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  owner_contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  assigned_agent_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  code TEXT,
  title TEXT NOT NULL,
  description TEXT,
  property_type TEXT NOT NULL DEFAULT 'apartment'
    CHECK (property_type IN ('apartment', 'house', 'ph', 'commercial', 'office', 'land', 'other')),
  operation_type TEXT NOT NULL
    CHECK (operation_type IN ('sale', 'rent')),
  status TEXT NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'reserved', 'rented', 'sold', 'purchased', 'maintenance', 'inactive')),
  category TEXT GENERATED ALWAYS AS (
    CASE
      WHEN status = 'rented' THEN 'rented'
      WHEN status IN ('sold', 'purchased') THEN 'purchased'
      WHEN operation_type = 'rent' THEN 'for_rent'
      ELSE 'for_sale'
    END
  ) STORED,
  address_line TEXT,
  neighborhood TEXT,
  city TEXT,
  state_province TEXT,
  country TEXT NOT NULL DEFAULT 'AR'
    CHECK (country IN ('AR', 'US')),
  price NUMERIC(14,2) CHECK (price IS NULL OR price >= 0),
  expenses_amount NUMERIC(14,2) CHECK (expenses_amount IS NULL OR expenses_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD'
    CHECK (currency IN ('USD', 'ARS')),
  rooms SMALLINT CHECK (rooms IS NULL OR rooms >= 0),
  bedrooms SMALLINT CHECK (bedrooms IS NULL OR bedrooms >= 0),
  bathrooms SMALLINT CHECK (bathrooms IS NULL OR bathrooms >= 0),
  total_area NUMERIC(10,2) CHECK (total_area IS NULL OR total_area >= 0),
  covered_area NUMERIC(10,2) CHECK (covered_area IS NULL OR covered_area >= 0),
  area_unit TEXT NOT NULL DEFAULT 'm2'
    CHECK (area_unit IN ('m2', 'sqft')),
  features JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT properties_operation_status_coherence CHECK (
    NOT (operation_type = 'sale' AND status = 'rented')
    AND NOT (operation_type = 'rent' AND status IN ('sold', 'purchased'))
  )
);

DROP TRIGGER IF EXISTS trg_properties_updated_at ON public.properties;
CREATE TRIGGER trg_properties_updated_at
  BEFORE UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_properties_org_category
  ON public.properties(organization_id, category, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_properties_org_agent
  ON public.properties(organization_id, assigned_agent_id)
  WHERE deleted_at IS NULL;

-- 9. property_media (solo storage_path relativo)
CREATE TABLE IF NOT EXISTS public.property_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL
    CHECK (storage_path !~* '^https?://' AND storage_path NOT LIKE '/%' AND storage_path NOT LIKE '%..%'),
  media_type TEXT NOT NULL DEFAULT 'image'
    CHECK (media_type IN ('image', 'document', 'floorplan')),
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  is_cover BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_property_media_org_property
  ON public.property_media(organization_id, property_id, sort_order);

-- ============================================================================
-- C. EMBUDO, ALQUILERES, MANTENIMIENTO Y FACTURACIÓN (Tablas 10 a 13)
-- ============================================================================

-- 10. deals (Pipeline Kanban de 5 columnas)
CREATE TABLE IF NOT EXISTS public.deals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'ai_qualified'
    CHECK (stage IN ('ai_qualified', 'visit_pending', 'negotiation', 'reserved', 'closed')),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'won', 'lost')),
  estimated_value NUMERIC(14,2) CHECK (estimated_value IS NULL OR estimated_value >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD'
    CHECK (currency IN ('USD', 'ARS')),
  next_step TEXT,
  last_status_note TEXT,
  ai_summary TEXT,
  ai_analyzed_at TIMESTAMPTZ,
  stage_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expected_close_date DATE,
  position INT NOT NULL DEFAULT 0,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_deals_updated_at ON public.deals;
CREATE TRIGGER trg_deals_updated_at
  BEFORE UPDATE ON public.deals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_deals_org_stage
  ON public.deals(organization_id, stage, position)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_deals_org_unassigned
  ON public.deals(organization_id, created_at DESC)
  WHERE assigned_to IS NULL AND deleted_at IS NULL;

-- 11. contracts (Alquileres con ajustes ICL/IPC manuales)
CREATE TABLE IF NOT EXISTS public.contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  tenant_contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE RESTRICT,
  owner_contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('draft', 'active', 'expiring', 'terminated', 'expired')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  monthly_rent NUMERIC(14,2) NOT NULL CHECK (monthly_rent >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'ARS'
    CHECK (currency IN ('USD', 'ARS')),
  security_deposit NUMERIC(14,2) CHECK (security_deposit IS NULL OR security_deposit >= 0),
  owner_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 0
    CHECK (owner_commission_pct >= 0 AND owner_commission_pct <= 100),
  payment_due_day SMALLINT NOT NULL DEFAULT 10
    CHECK (payment_due_day BETWEEN 1 AND 28),
  adjustment_index TEXT NOT NULL DEFAULT 'NONE'
    CHECK (adjustment_index IN ('ICL', 'IPC', 'FIXED', 'NONE')),
  adjustment_frequency_months SMALLINT
    CHECK (adjustment_frequency_months IS NULL OR adjustment_frequency_months > 0),
  next_adjustment_date DATE,
  last_adjustment_pct NUMERIC(6,2),
  last_adjustment_at TIMESTAMPTZ,
  document_storage_path TEXT
    CHECK (
      document_storage_path IS NULL
      OR (document_storage_path !~* '^https?://' AND document_storage_path NOT LIKE '/%' AND document_storage_path NOT LIKE '%..%')
    ),
  notes TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT contracts_valid_dates CHECK (end_date > start_date)
);

DROP TRIGGER IF EXISTS trg_contracts_updated_at ON public.contracts;
CREATE TRIGGER trg_contracts_updated_at
  BEFORE UPDATE ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_contracts_org_status_dates
  ON public.contracts(organization_id, status, end_date)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contracts_org_adjustment
  ON public.contracts(organization_id, next_adjustment_date)
  WHERE status = 'active' AND next_adjustment_date IS NOT NULL AND deleted_at IS NULL;

-- 12. work_orders (Mantenimiento)
CREATE TABLE IF NOT EXISTS public.work_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  contract_id UUID REFERENCES public.contracts(id) ON DELETE SET NULL,
  reported_by_contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  assigned_member_id UUID REFERENCES public.organization_members(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'general'
    CHECK (category IN ('plumbing', 'electrical', 'hvac', 'painting', 'locksmith', 'appliance', 'general')),
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('urgent', 'high', 'medium', 'low')),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'scheduled', 'in_progress', 'completed', 'canceled')),
  scheduled_for TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  estimated_cost NUMERIC(14,2) CHECK (estimated_cost IS NULL OR estimated_cost >= 0),
  actual_cost NUMERIC(14,2) CHECK (actual_cost IS NULL OR actual_cost >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'ARS'
    CHECK (currency IN ('USD', 'ARS')),
  charged_to TEXT NOT NULL DEFAULT 'owner'
    CHECK (charged_to IN ('owner', 'tenant', 'agency')),
  evidence_storage_paths TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_work_orders_updated_at ON public.work_orders;
CREATE TRIGGER trg_work_orders_updated_at
  BEFORE UPDATE ON public.work_orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_work_orders_org_status
  ON public.work_orders(organization_id, status, priority, created_at DESC);

-- 13. financial_entries (Facturación, cobranzas, liquidaciones y costos)
CREATE TABLE IF NOT EXISTS public.financial_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  contract_id UUID REFERENCES public.contracts(id) ON DELETE SET NULL,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  work_order_id UUID REFERENCES public.work_orders(id) ON DELETE SET NULL,
  entry_type TEXT NOT NULL
    CHECK (entry_type IN (
      'rent_income',
      'commission_income',
      'owner_settlement',
      'maintenance_expense',
      'operating_expense',
      'other_income',
      'other_expense'
    )),
  direction TEXT NOT NULL CHECK (direction IN ('inflow', 'outflow')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'overdue', 'canceled')),
  period_month DATE,
  due_date DATE,
  paid_at TIMESTAMPTZ,
  amount NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'ARS'
    CHECK (currency IN ('USD', 'ARS')),
  commission_amount NUMERIC(14,2) CHECK (commission_amount IS NULL OR commission_amount >= 0),
  deductions_amount NUMERIC(14,2) CHECK (deductions_amount IS NULL OR deductions_amount >= 0),
  net_amount NUMERIC(14,2),
  payment_method TEXT,
  description TEXT,
  receipt_storage_path TEXT
    CHECK (
      receipt_storage_path IS NULL
      OR (receipt_storage_path !~* '^https?://' AND receipt_storage_path NOT LIKE '/%' AND receipt_storage_path NOT LIKE '%..%')
    ),
  settlement_pdf_storage_path TEXT
    CHECK (
      settlement_pdf_storage_path IS NULL
      OR (settlement_pdf_storage_path !~* '^https?://' AND settlement_pdf_storage_path NOT LIKE '/%' AND settlement_pdf_storage_path NOT LIKE '%..%')
    ),
  settlement_sent_via_whatsapp_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_financial_entries_updated_at ON public.financial_entries;
CREATE TRIGGER trg_financial_entries_updated_at
  BEFORE UPDATE ON public.financial_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_financial_entries_org_period_status
  ON public.financial_entries(organization_id, period_month DESC, entry_type, status);

CREATE INDEX IF NOT EXISTS idx_financial_entries_contract_period
  ON public.financial_entries(contract_id, period_month DESC)
  WHERE contract_id IS NOT NULL;

-- ============================================================================
-- D. OPERACIÓN DIARIA, AGENDA Y CALIDAD DE SERVICIO (Tablas 14 a 18)
-- ============================================================================

-- 14. tasks (Tareas pendientes priorizadas)
CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  contract_id UUID REFERENCES public.contracts(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('urgent', 'high', 'medium', 'low')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed')),
  due_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_tasks_org_status_priority
  ON public.tasks(organization_id, status, priority, created_at DESC);

-- 15. daily_schedule_items (Cronograma diario reactivo)
CREATE TABLE IF NOT EXISTS public.daily_schedule_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'broker'
    CHECK (source IN ('broker', 'ai')),
  scheduled_date DATE NOT NULL DEFAULT CURRENT_DATE,
  scheduled_time TIME,
  sort_order INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed')),
  related_entity_type TEXT,
  related_entity_id UUID,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_daily_schedule_org_date_status
  ON public.daily_schedule_items(organization_id, scheduled_date, status, scheduled_time, sort_order);

-- 16. calendar_events (Calendario mes a mes con aviso 24h)
CREATE TABLE IF NOT EXISTS public.calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  work_order_id UUID REFERENCES public.work_orders(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  event_type TEXT NOT NULL DEFAULT 'showing'
    CHECK (event_type IN ('showing', 'deadline', 'meeting', 'maintenance', 'other')),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'confirmed', 'completed', 'canceled')),
  reminder_24h_enabled BOOLEAN NOT NULL DEFAULT true,
  reminder_24h_sent_at TIMESTAMPTZ,
  lead_confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT calendar_events_valid_time_range CHECK (end_at > start_at)
);

DROP TRIGGER IF EXISTS trg_calendar_events_updated_at ON public.calendar_events;
CREATE TRIGGER trg_calendar_events_updated_at
  BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_calendar_events_org_range
  ON public.calendar_events(organization_id, start_at, end_at)
  WHERE status IN ('scheduled', 'confirmed');

CREATE INDEX IF NOT EXISTS idx_calendar_events_pending_reminder
  ON public.calendar_events(start_at)
  WHERE reminder_24h_enabled = true
    AND reminder_24h_sent_at IS NULL
    AND status IN ('scheduled', 'confirmed');

-- 17. service_reviews (Calificación 1 al 10 post-visita para Mi equipo / Mantenimiento)
CREATE TABLE IF NOT EXISTS public.service_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.organization_members(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  work_order_id UUID REFERENCES public.work_orders(id) ON DELETE SET NULL,
  calendar_event_id UUID REFERENCES public.calendar_events(id) ON DELETE SET NULL,
  score SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 10),
  comment TEXT,
  source_channel TEXT NOT NULL DEFAULT 'whatsapp'
    CHECK (source_channel IN ('whatsapp', 'manual')),
  sent_at TIMESTAMPTZ,
  responded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_service_reviews_org_member
  ON public.service_reviews(organization_id, member_id, created_at DESC);

-- 18. tenant_surveys (Encuestas trimestrales cada 3 meses al inquilino)
CREATE TABLE IF NOT EXISTS public.tenant_surveys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
  tenant_contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE RESTRICT,
  period_label TEXT NOT NULL,
  scheduled_send_at TIMESTAMPTZ NOT NULL,
  sent_at TIMESTAMPTZ,
  responded_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'sent', 'completed', 'expired')),
  score SMALLINT CHECK (score IS NULL OR score BETWEEN 1 AND 10),
  feedback TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenant_surveys_org_schedule
  ON public.tenant_surveys(organization_id, status, scheduled_send_at);

-- ============================================================================
-- E. INBOX MULTICANAL, CHAT DE EQUIPO, IA, AUDITORÍA Y SOPORTE (Tablas 19 a 25)
-- ============================================================================

-- 19. conversations (Inbox Multicanal vía Zernio + genérico)
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_connection_id UUID REFERENCES public.channel_connections(id) ON DELETE SET NULL,
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  channel TEXT NOT NULL
    CHECK (channel IN ('whatsapp', 'instagram', 'messenger', 'portal', 'telegram', 'sms')),
  provider TEXT NOT NULL DEFAULT 'zernio'
    CHECK (provider IN ('zernio', 'generic')),
  external_thread_id TEXT NOT NULL,
  ai_mode TEXT NOT NULL DEFAULT 'ai_active'
    CHECK (ai_mode IN ('ai_active', 'human_takeover')),
  takeover_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  takeover_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'snoozed', 'closed')),
  unread_count INT NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_message_preview TEXT,
  last_message_at TIMESTAMPTZ,
  ai_suggested_reply TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, provider, external_thread_id)
);

DROP TRIGGER IF EXISTS trg_conversations_updated_at ON public.conversations;
CREATE TRIGGER trg_conversations_updated_at
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_conversations_org_inbox
  ON public.conversations(organization_id, status, last_message_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_conversations_org_unassigned
  ON public.conversations(organization_id, last_message_at DESC NULLS LAST)
  WHERE assigned_to IS NULL AND status = 'open';

-- 20. messages
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  sender_type TEXT NOT NULL
    CHECK (sender_type IN ('contact', 'user', 'ai_agent', 'system')),
  sender_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  sender_display_name TEXT,
  content_type TEXT NOT NULL DEFAULT 'text'
    CHECK (content_type IN ('text', 'image', 'document', 'audio', 'template')),
  body TEXT,
  media_storage_path TEXT
    CHECK (
      media_storage_path IS NULL
      OR (media_storage_path !~* '^https?://' AND media_storage_path NOT LIKE '/%' AND media_storage_path NOT LIKE '%..%')
    ),
  external_message_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'sent'
    CHECK (delivery_status IN ('queued', 'sent', 'delivered', 'read', 'failed')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON public.messages(conversation_id, created_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_org_external_id_uniq
  ON public.messages(organization_id, external_message_id)
  WHERE external_message_id IS NOT NULL;

-- 21. team_messages (Chat interno de Mi equipo)
CREATE TABLE IF NOT EXISTS public.team_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_scope TEXT NOT NULL DEFAULT 'general'
    CHECK (channel_scope IN ('general', 'direct', 'work_order')),
  recipient_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  work_order_id UUID REFERENCES public.work_orders(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  attachment_storage_path TEXT
    CHECK (
      attachment_storage_path IS NULL
      OR (attachment_storage_path !~* '^https?://' AND attachment_storage_path NOT LIKE '/%' AND attachment_storage_path NOT LIKE '%..%')
    ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_messages_org_scope_created
  ON public.team_messages(organization_id, channel_scope, created_at DESC);

-- 22. ai_action_proposals (Confirmación humana obligatoria para escrituras de IA)
CREATE TABLE IF NOT EXISTS public.ai_action_proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  requested_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  action_type TEXT NOT NULL,
  title TEXT NOT NULL,
  reasoning TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'failed')),
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  execution_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_proposals_org_status_created
  ON public.ai_action_proposals(organization_id, status, created_at DESC);

-- 23. audit_logs (Estrictamente append-only bajo RLS)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'ai_agent', 'system')),
  actor_id UUID,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created
  ON public.audit_logs(organization_id, created_at DESC);

-- 24. webhook_events (Idempotencia de Zernio y webhook genérico — solo service_role)
CREATE TABLE IF NOT EXISTS public.webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  provider TEXT NOT NULL CHECK (provider IN ('zernio', 'generic')),
  external_event_id TEXT NOT NULL,
  event_type TEXT,
  signature_valid BOOLEAN NOT NULL DEFAULT false,
  processing_status TEXT NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  UNIQUE (provider, external_event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_org_status
  ON public.webhook_events(organization_id, processing_status, received_at DESC);

-- 25. push_subscriptions (Web Push API para PWA)
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  user_agent TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, endpoint)
);

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_org_active
  ON public.push_subscriptions(organization_id, user_id)
  WHERE is_active = true;

-- ============================================================================
-- F. STORAGE PRIVADO (Bucket gestai-assets)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'gestai-assets',
  'gestai-assets',
  false,
  20971520, -- 20 MB
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/avif',
    'application/pdf'
  ]
)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- G. SEGURIDAD MULTI-TENANT: FUNCIONES HELPER Y RLS ENDURECIDO (100% TABLAS)
-- ============================================================================

-- Helper 1: Verifica si auth.uid() es miembro activo de la organización
CREATE OR REPLACE FUNCTION public.user_belongs_to_org(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    WHERE om.organization_id = target_org_id
      AND om.user_id = auth.uid()
      AND om.is_active = true
  );
$$;

-- Helper 2: Verifica si auth.uid() comparte al menos una organización activa con target_user_id
CREATE OR REPLACE FUNCTION public.user_shares_org_with(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members me
    JOIN public.organization_members teammate
      ON teammate.organization_id = me.organization_id
    WHERE me.user_id = auth.uid()
      AND me.is_active = true
      AND teammate.user_id = target_user_id
      AND teammate.is_active = true
  );
$$;

-- Helper 3: Verifica si auth.uid() es propietario del sistema en la organización
CREATE OR REPLACE FUNCTION public.user_is_org_owner(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    JOIN public.roles r
      ON r.id = om.role_id
      AND r.organization_id = om.organization_id
    WHERE om.organization_id = target_org_id
      AND om.user_id = auth.uid()
      AND om.is_active = true
      AND r.is_system_owner = true
  );
$$;

-- Helper 4: Verifica si auth.uid() es owner del tenant o posee permiso explícito team:manage
CREATE OR REPLACE FUNCTION public.user_can_manage_team(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    JOIN public.roles r
      ON r.id = om.role_id
      AND r.organization_id = om.organization_id
    WHERE om.organization_id = target_org_id
      AND om.user_id = auth.uid()
      AND om.is_active = true
      AND (
        r.is_system_owner = true
        OR EXISTS (
          SELECT 1
          FROM public.role_permissions rp
          WHERE rp.role_id = r.id
            AND rp.organization_id = target_org_id
            AND rp.permission_key = 'team:manage'
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.user_belongs_to_org(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_belongs_to_org(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.user_shares_org_with(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_shares_org_with(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.user_is_org_owner(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_is_org_owner(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.user_can_manage_team(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_can_manage_team(UUID) TO authenticated;

-- Activar RLS en el 100% de las 25 tablas del esquema public
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_schedule_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_surveys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_action_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 1. Policies: organizations
--    Lectura por miembro activo; edición restringida exclusivamente al owner.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "organizations_select_member" ON public.organizations;
CREATE POLICY "organizations_select_member"
  ON public.organizations FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(id));

DROP POLICY IF EXISTS "organizations_update_owner" ON public.organizations;
CREATE POLICY "organizations_update_owner"
  ON public.organizations FOR UPDATE
  TO authenticated
  USING (public.user_is_org_owner(id))
  WITH CHECK (public.user_is_org_owner(id));

-- ----------------------------------------------------------------------------
-- 2. Policies: users (public.users)
--    Cada usuario lee/edita solo campos de perfil propios (full_name, phone,
--    avatar_storage_path) y lee compañeros de su misma organización activa.
--    must_change_password, password_changed_at y email solo vía service_role.
-- ----------------------------------------------------------------------------
REVOKE UPDATE ON public.users FROM authenticated, anon;
GRANT UPDATE (full_name, phone, avatar_storage_path) ON public.users TO authenticated;

DROP POLICY IF EXISTS "users_select_self_or_teammate" ON public.users;
CREATE POLICY "users_select_self_or_teammate"
  ON public.users FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.user_shares_org_with(id));

DROP POLICY IF EXISTS "users_update_self" ON public.users;
CREATE POLICY "users_update_self"
  ON public.users FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- ----------------------------------------------------------------------------
-- 3. Policies: roles
--    Lectura por tenant; escrituras restringidas a owner / team:manage.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "roles_select_org" ON public.roles;
CREATE POLICY "roles_select_org"
  ON public.roles FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "roles_insert_team_manager" ON public.roles;
CREATE POLICY "roles_insert_team_manager"
  ON public.roles FOR INSERT
  TO authenticated
  WITH CHECK (
    public.user_can_manage_team(organization_id)
    AND is_system_owner = false
  );

DROP POLICY IF EXISTS "roles_update_team_manager" ON public.roles;
CREATE POLICY "roles_update_team_manager"
  ON public.roles FOR UPDATE
  TO authenticated
  USING (
    public.user_can_manage_team(organization_id)
    AND is_system_owner = false
  )
  WITH CHECK (
    public.user_can_manage_team(organization_id)
    AND is_system_owner = false
  );

DROP POLICY IF EXISTS "roles_delete_team_manager" ON public.roles;
CREATE POLICY "roles_delete_team_manager"
  ON public.roles FOR DELETE
  TO authenticated
  USING (
    public.user_can_manage_team(organization_id)
    AND is_system_owner = false
  );

-- ----------------------------------------------------------------------------
-- 4. Policies: role_permissions
--    Lectura por tenant; escrituras restringidas a owner / team:manage y
--    coherencia de role_id dentro de la misma organización.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "role_permissions_select_org" ON public.role_permissions;
CREATE POLICY "role_permissions_select_org"
  ON public.role_permissions FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "role_permissions_insert_team_manager" ON public.role_permissions;
CREATE POLICY "role_permissions_insert_team_manager"
  ON public.role_permissions FOR INSERT
  TO authenticated
  WITH CHECK (
    public.user_can_manage_team(organization_id)
    AND EXISTS (
      SELECT 1
      FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND r.organization_id = role_permissions.organization_id
        AND r.is_system_owner = false
    )
  );

DROP POLICY IF EXISTS "role_permissions_update_team_manager" ON public.role_permissions;
CREATE POLICY "role_permissions_update_team_manager"
  ON public.role_permissions FOR UPDATE
  TO authenticated
  USING (
    public.user_can_manage_team(organization_id)
    AND EXISTS (
      SELECT 1
      FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND r.organization_id = role_permissions.organization_id
        AND r.is_system_owner = false
    )
  )
  WITH CHECK (
    public.user_can_manage_team(organization_id)
    AND EXISTS (
      SELECT 1
      FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND r.organization_id = role_permissions.organization_id
        AND r.is_system_owner = false
    )
  );

DROP POLICY IF EXISTS "role_permissions_delete_team_manager" ON public.role_permissions;
CREATE POLICY "role_permissions_delete_team_manager"
  ON public.role_permissions FOR DELETE
  TO authenticated
  USING (
    public.user_can_manage_team(organization_id)
    AND EXISTS (
      SELECT 1
      FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND r.organization_id = role_permissions.organization_id
        AND r.is_system_owner = false
    )
  );

-- ----------------------------------------------------------------------------
-- 5. Policies: organization_members
--    Lectura propia o por tenant; escrituras restringidas a owner / team:manage,
--    impidiendo escalada de privilegios al rol is_system_owner por no-owners.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "org_members_select_org" ON public.organization_members;
CREATE POLICY "org_members_select_org"
  ON public.organization_members FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "org_members_insert_team_manager" ON public.organization_members;
CREATE POLICY "org_members_insert_team_manager"
  ON public.organization_members FOR INSERT
  TO authenticated
  WITH CHECK (
    public.user_can_manage_team(organization_id)
    AND EXISTS (
      SELECT 1
      FROM public.roles r
      WHERE r.id = organization_members.role_id
        AND r.organization_id = organization_members.organization_id
        AND (r.is_system_owner = false OR public.user_is_org_owner(organization_id))
    )
  );

DROP POLICY IF EXISTS "org_members_update_team_manager" ON public.organization_members;
CREATE POLICY "org_members_update_team_manager"
  ON public.organization_members FOR UPDATE
  TO authenticated
  USING (
    public.user_can_manage_team(organization_id)
    AND (
      public.user_is_org_owner(organization_id)
      OR NOT EXISTS (
        SELECT 1
        FROM public.roles r
        WHERE r.id = organization_members.role_id
          AND r.is_system_owner = true
      )
    )
  )
  WITH CHECK (
    public.user_can_manage_team(organization_id)
    AND EXISTS (
      SELECT 1
      FROM public.roles r
      WHERE r.id = organization_members.role_id
        AND r.organization_id = organization_members.organization_id
        AND (r.is_system_owner = false OR public.user_is_org_owner(organization_id))
    )
  );

DROP POLICY IF EXISTS "org_members_delete_team_manager" ON public.organization_members;
CREATE POLICY "org_members_delete_team_manager"
  ON public.organization_members FOR DELETE
  TO authenticated
  USING (
    public.user_can_manage_team(organization_id)
    AND NOT EXISTS (
      SELECT 1
      FROM public.roles r
      WHERE r.id = organization_members.role_id
        AND r.is_system_owner = true
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Policies: channel_connections
--    Lectura por tenant; gestión restringida a owner / team:manage.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "channel_connections_select_org" ON public.channel_connections;
CREATE POLICY "channel_connections_select_org"
  ON public.channel_connections FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "channel_connections_insert_manager" ON public.channel_connections;
CREATE POLICY "channel_connections_insert_manager"
  ON public.channel_connections FOR INSERT
  TO authenticated
  WITH CHECK (public.user_can_manage_team(organization_id));

DROP POLICY IF EXISTS "channel_connections_update_manager" ON public.channel_connections;
CREATE POLICY "channel_connections_update_manager"
  ON public.channel_connections FOR UPDATE
  TO authenticated
  USING (public.user_can_manage_team(organization_id))
  WITH CHECK (public.user_can_manage_team(organization_id));

DROP POLICY IF EXISTS "channel_connections_delete_manager" ON public.channel_connections;
CREATE POLICY "channel_connections_delete_manager"
  ON public.channel_connections FOR DELETE
  TO authenticated
  USING (public.user_can_manage_team(organization_id));

-- ----------------------------------------------------------------------------
-- 7 a 20 y 22. Policies estándar multi-tenant por organización
-- ----------------------------------------------------------------------------

-- contacts
DROP POLICY IF EXISTS "contacts_select_org" ON public.contacts;
CREATE POLICY "contacts_select_org" ON public.contacts FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "contacts_insert_org" ON public.contacts;
CREATE POLICY "contacts_insert_org" ON public.contacts FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "contacts_update_org" ON public.contacts;
CREATE POLICY "contacts_update_org" ON public.contacts FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "contacts_delete_org" ON public.contacts;
CREATE POLICY "contacts_delete_org" ON public.contacts FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- properties
DROP POLICY IF EXISTS "properties_select_org" ON public.properties;
CREATE POLICY "properties_select_org" ON public.properties FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "properties_insert_org" ON public.properties;
CREATE POLICY "properties_insert_org" ON public.properties FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "properties_update_org" ON public.properties;
CREATE POLICY "properties_update_org" ON public.properties FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "properties_delete_org" ON public.properties;
CREATE POLICY "properties_delete_org" ON public.properties FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- property_media
DROP POLICY IF EXISTS "property_media_select_org" ON public.property_media;
CREATE POLICY "property_media_select_org" ON public.property_media FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "property_media_insert_org" ON public.property_media;
CREATE POLICY "property_media_insert_org" ON public.property_media FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "property_media_update_org" ON public.property_media;
CREATE POLICY "property_media_update_org" ON public.property_media FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "property_media_delete_org" ON public.property_media;
CREATE POLICY "property_media_delete_org" ON public.property_media FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- deals
DROP POLICY IF EXISTS "deals_select_org" ON public.deals;
CREATE POLICY "deals_select_org" ON public.deals FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "deals_insert_org" ON public.deals;
CREATE POLICY "deals_insert_org" ON public.deals FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "deals_update_org" ON public.deals;
CREATE POLICY "deals_update_org" ON public.deals FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "deals_delete_org" ON public.deals;
CREATE POLICY "deals_delete_org" ON public.deals FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- contracts
DROP POLICY IF EXISTS "contracts_select_org" ON public.contracts;
CREATE POLICY "contracts_select_org" ON public.contracts FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "contracts_insert_org" ON public.contracts;
CREATE POLICY "contracts_insert_org" ON public.contracts FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "contracts_update_org" ON public.contracts;
CREATE POLICY "contracts_update_org" ON public.contracts FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "contracts_delete_org" ON public.contracts;
CREATE POLICY "contracts_delete_org" ON public.contracts FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- work_orders
DROP POLICY IF EXISTS "work_orders_select_org" ON public.work_orders;
CREATE POLICY "work_orders_select_org" ON public.work_orders FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "work_orders_insert_org" ON public.work_orders;
CREATE POLICY "work_orders_insert_org" ON public.work_orders FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "work_orders_update_org" ON public.work_orders;
CREATE POLICY "work_orders_update_org" ON public.work_orders FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "work_orders_delete_org" ON public.work_orders;
CREATE POLICY "work_orders_delete_org" ON public.work_orders FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- financial_entries
DROP POLICY IF EXISTS "financial_entries_select_org" ON public.financial_entries;
CREATE POLICY "financial_entries_select_org" ON public.financial_entries FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "financial_entries_insert_org" ON public.financial_entries;
CREATE POLICY "financial_entries_insert_org" ON public.financial_entries FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "financial_entries_update_org" ON public.financial_entries;
CREATE POLICY "financial_entries_update_org" ON public.financial_entries FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "financial_entries_delete_org" ON public.financial_entries;
CREATE POLICY "financial_entries_delete_org" ON public.financial_entries FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- tasks
DROP POLICY IF EXISTS "tasks_select_org" ON public.tasks;
CREATE POLICY "tasks_select_org" ON public.tasks FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "tasks_insert_org" ON public.tasks;
CREATE POLICY "tasks_insert_org" ON public.tasks FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "tasks_update_org" ON public.tasks;
CREATE POLICY "tasks_update_org" ON public.tasks FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "tasks_delete_org" ON public.tasks;
CREATE POLICY "tasks_delete_org" ON public.tasks FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- daily_schedule_items
DROP POLICY IF EXISTS "daily_schedule_select_org" ON public.daily_schedule_items;
CREATE POLICY "daily_schedule_select_org" ON public.daily_schedule_items FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "daily_schedule_insert_org" ON public.daily_schedule_items;
CREATE POLICY "daily_schedule_insert_org" ON public.daily_schedule_items FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "daily_schedule_update_org" ON public.daily_schedule_items;
CREATE POLICY "daily_schedule_update_org" ON public.daily_schedule_items FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "daily_schedule_delete_org" ON public.daily_schedule_items;
CREATE POLICY "daily_schedule_delete_org" ON public.daily_schedule_items FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- calendar_events
DROP POLICY IF EXISTS "calendar_events_select_org" ON public.calendar_events;
CREATE POLICY "calendar_events_select_org" ON public.calendar_events FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "calendar_events_insert_org" ON public.calendar_events;
CREATE POLICY "calendar_events_insert_org" ON public.calendar_events FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "calendar_events_update_org" ON public.calendar_events;
CREATE POLICY "calendar_events_update_org" ON public.calendar_events FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "calendar_events_delete_org" ON public.calendar_events;
CREATE POLICY "calendar_events_delete_org" ON public.calendar_events FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- service_reviews
DROP POLICY IF EXISTS "service_reviews_select_org" ON public.service_reviews;
CREATE POLICY "service_reviews_select_org" ON public.service_reviews FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "service_reviews_insert_org" ON public.service_reviews;
CREATE POLICY "service_reviews_insert_org" ON public.service_reviews FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "service_reviews_update_org" ON public.service_reviews;
CREATE POLICY "service_reviews_update_org" ON public.service_reviews FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "service_reviews_delete_org" ON public.service_reviews;
CREATE POLICY "service_reviews_delete_org" ON public.service_reviews FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- tenant_surveys
DROP POLICY IF EXISTS "tenant_surveys_select_org" ON public.tenant_surveys;
CREATE POLICY "tenant_surveys_select_org" ON public.tenant_surveys FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "tenant_surveys_insert_org" ON public.tenant_surveys;
CREATE POLICY "tenant_surveys_insert_org" ON public.tenant_surveys FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "tenant_surveys_update_org" ON public.tenant_surveys;
CREATE POLICY "tenant_surveys_update_org" ON public.tenant_surveys FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "tenant_surveys_delete_org" ON public.tenant_surveys;
CREATE POLICY "tenant_surveys_delete_org" ON public.tenant_surveys FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- conversations
DROP POLICY IF EXISTS "conversations_select_org" ON public.conversations;
CREATE POLICY "conversations_select_org" ON public.conversations FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "conversations_insert_org" ON public.conversations;
CREATE POLICY "conversations_insert_org" ON public.conversations FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "conversations_update_org" ON public.conversations;
CREATE POLICY "conversations_update_org" ON public.conversations FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "conversations_delete_org" ON public.conversations;
CREATE POLICY "conversations_delete_org" ON public.conversations FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- messages
DROP POLICY IF EXISTS "messages_select_org" ON public.messages;
CREATE POLICY "messages_select_org" ON public.messages FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "messages_insert_org" ON public.messages;
CREATE POLICY "messages_insert_org" ON public.messages FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "messages_update_org" ON public.messages;
CREATE POLICY "messages_update_org" ON public.messages FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));

-- ai_action_proposals
DROP POLICY IF EXISTS "ai_proposals_select_org" ON public.ai_action_proposals;
CREATE POLICY "ai_proposals_select_org" ON public.ai_action_proposals FOR SELECT TO authenticated USING (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "ai_proposals_insert_org" ON public.ai_action_proposals;
CREATE POLICY "ai_proposals_insert_org" ON public.ai_action_proposals FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "ai_proposals_update_org" ON public.ai_action_proposals;
CREATE POLICY "ai_proposals_update_org" ON public.ai_action_proposals FOR UPDATE TO authenticated USING (public.user_belongs_to_org(organization_id)) WITH CHECK (public.user_belongs_to_org(organization_id));
DROP POLICY IF EXISTS "ai_proposals_delete_org" ON public.ai_action_proposals;
CREATE POLICY "ai_proposals_delete_org" ON public.ai_action_proposals FOR DELETE TO authenticated USING (public.user_belongs_to_org(organization_id));

-- ----------------------------------------------------------------------------
-- 21. Policies: team_messages
--     Canales general/work_order visibles en la org; mensajes directos solo
--     visibles para remitente o destinatario.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "team_messages_select_org" ON public.team_messages;
CREATE POLICY "team_messages_select_org"
  ON public.team_messages FOR SELECT
  TO authenticated
  USING (
    public.user_belongs_to_org(organization_id)
    AND (
      channel_scope <> 'direct'
      OR sender_user_id = auth.uid()
      OR recipient_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "team_messages_insert_self" ON public.team_messages;
CREATE POLICY "team_messages_insert_self"
  ON public.team_messages FOR INSERT
  TO authenticated
  WITH CHECK (
    public.user_belongs_to_org(organization_id)
    AND sender_user_id = auth.uid()
  );

-- ----------------------------------------------------------------------------
-- 23. Policies: audit_logs (ESTRICTAMENTE APPEND-ONLY)
--     Sin políticas de UPDATE ni DELETE + revocación explícita de privilegios.
-- ----------------------------------------------------------------------------
REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated, anon;

DROP POLICY IF EXISTS "audit_logs_select_org" ON public.audit_logs;
CREATE POLICY "audit_logs_select_org"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "audit_logs_insert_org" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_org"
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (public.user_belongs_to_org(organization_id));

-- ----------------------------------------------------------------------------
-- 24. Policies: webhook_events (BLOQUEADA A CLIENTES — SOLO service_role)
--     RLS habilitado sin ninguna política para authenticated ni anon.
-- ----------------------------------------------------------------------------
REVOKE ALL ON public.webhook_events FROM authenticated, anon;

-- ----------------------------------------------------------------------------
-- 25. Policies: push_subscriptions (Aisladas al propio usuario dentro de su org)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "push_subscriptions_select_self" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_select_self"
  ON public.push_subscriptions FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() AND public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "push_subscriptions_insert_self" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_insert_self"
  ON public.push_subscriptions FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "push_subscriptions_update_self" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_update_self"
  ON public.push_subscriptions FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() AND public.user_belongs_to_org(organization_id))
  WITH CHECK (user_id = auth.uid() AND public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "push_subscriptions_delete_self" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_delete_self"
  ON public.push_subscriptions FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() AND public.user_belongs_to_org(organization_id));

-- ============================================================================
-- H. POLÍTICAS RLS EN storage.objects PARA BUCKET PRIVADO 'gestai-assets'
--    Aislamiento estricto por prefijo {organization_id}/... usando
--    (storage.foldername(name))[1] con validación segura de UUID.
-- ============================================================================
DROP POLICY IF EXISTS "gestai_assets_select_org" ON storage.objects;
CREATE POLICY "gestai_assets_select_org"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'gestai-assets'
    AND CASE
      WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.user_belongs_to_org(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  );

DROP POLICY IF EXISTS "gestai_assets_insert_org" ON storage.objects;
CREATE POLICY "gestai_assets_insert_org"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'gestai-assets'
    AND CASE
      WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.user_belongs_to_org(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  );

DROP POLICY IF EXISTS "gestai_assets_update_org" ON storage.objects;
CREATE POLICY "gestai_assets_update_org"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'gestai-assets'
    AND CASE
      WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.user_belongs_to_org(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  )
  WITH CHECK (
    bucket_id = 'gestai-assets'
    AND CASE
      WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.user_belongs_to_org(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  );

DROP POLICY IF EXISTS "gestai_assets_delete_org" ON storage.objects;
CREATE POLICY "gestai_assets_delete_org"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'gestai-assets'
    AND CASE
      WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.user_belongs_to_org(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  );
