-- ============================================================================
-- GestAI — Slice 0 (Walking Skeleton Real)
-- Migración SQL Inicial Multi-Tenant + RBAC Dinámico + Operación Diaria + IA
-- Script idempotente listo para ejecutar en el SQL Editor de Supabase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 0. Utilidad para timestamps automáticos (updated_at)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. Organizaciones (Tenants)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  default_region TEXT NOT NULL DEFAULT 'AR' CHECK (default_region IN ('AR', 'US')),
  default_currency TEXT NOT NULL DEFAULT 'USD' CHECK (default_currency IN ('USD', 'ARS')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_organizations_updated_at ON public.organizations;
CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Usuarios de negocio (desacoplados de auth.users)
--    Toda tabla de negocio referencia a public.users(id), nunca a auth.users.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. RBAC Dinámico por Organización
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  is_system_owner BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL,
  UNIQUE (role_id, permission_key)
);

CREATE TABLE IF NOT EXISTS public.organization_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_roles_org_id
  ON public.roles(organization_id);

CREATE INDEX IF NOT EXISTS idx_role_permissions_role_id
  ON public.role_permissions(role_id);

CREATE INDEX IF NOT EXISTS idx_org_members_org_user_active
  ON public.organization_members(organization_id, user_id, is_active);

CREATE INDEX IF NOT EXISTS idx_org_members_user_active
  ON public.organization_members(user_id, is_active);

-- ----------------------------------------------------------------------------
-- 4. Entidades Separadas de Operación Diaria y Agenda
-- ----------------------------------------------------------------------------

-- 4.1 Tareas Pendientes (backlog operativo priorizado)
CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('urgent', 'high', 'medium', 'low')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_tasks_org_status_priority
  ON public.tasks(organization_id, status, priority, created_at DESC);

-- 4.2 Cronograma Diario Reactivo (separado de tasks y calendar_events)
CREATE TABLE IF NOT EXISTS public.daily_schedule_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'broker' CHECK (source IN ('broker', 'ai')),
  scheduled_date DATE NOT NULL DEFAULT CURRENT_DATE,
  scheduled_time TIME,
  sort_order INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_daily_schedule_org_date_status
  ON public.daily_schedule_items(organization_id, scheduled_date, status, scheduled_time, sort_order);

-- 4.3 Eventos de Calendario (Mes a Mes)
CREATE TABLE IF NOT EXISTS public.calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  event_type TEXT NOT NULL DEFAULT 'showing' CHECK (event_type IN ('showing', 'deadline', 'meeting', 'other')),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'confirmed', 'completed', 'canceled')),
  reminder_24h_enabled BOOLEAN NOT NULL DEFAULT true,
  reminder_24h_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT calendar_events_valid_time_range CHECK (end_at > start_at)
);

DROP TRIGGER IF EXISTS trg_calendar_events_updated_at ON public.calendar_events;
CREATE TRIGGER trg_calendar_events_updated_at
  BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_calendar_events_org_range
  ON public.calendar_events(organization_id, start_at, end_at)
  WHERE status IN ('scheduled', 'confirmed');

-- ----------------------------------------------------------------------------
-- 5. Trazabilidad y Preparación de IA con Confirmación Humana
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_action_proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  requested_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  action_type TEXT NOT NULL,
  title TEXT NOT NULL,
  reasoning TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'failed')),
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_proposals_org_status_created
  ON public.ai_action_proposals(organization_id, status, created_at DESC);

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

-- ----------------------------------------------------------------------------
-- 6. Seguridad Multi-Tenant (RLS estricto en el 100% de las tablas)
-- ----------------------------------------------------------------------------

-- Función principal de pertenencia a organización.
-- SECURITY DEFINER + search_path fijo evita recursión en RLS sobre organization_members.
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

-- Función auxiliar para visibilidad segura de miembros dentro de la misma organización.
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
    JOIN public.organization_members other
      ON other.organization_id = me.organization_id
    WHERE me.user_id = auth.uid()
      AND me.is_active = true
      AND other.user_id = target_user_id
      AND other.is_active = true
  );
$$;

REVOKE ALL ON FUNCTION public.user_belongs_to_org(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_belongs_to_org(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.user_shares_org_with(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_shares_org_with(UUID) TO authenticated;

-- Activar RLS en TODAS las tablas del Slice 0
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_schedule_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_action_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Policies: organizations
DROP POLICY IF EXISTS "organizations_select_member" ON public.organizations;
CREATE POLICY "organizations_select_member"
  ON public.organizations FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(id));

DROP POLICY IF EXISTS "organizations_update_member" ON public.organizations;
CREATE POLICY "organizations_update_member"
  ON public.organizations FOR UPDATE
  TO authenticated
  USING (public.user_belongs_to_org(id))
  WITH CHECK (public.user_belongs_to_org(id));

-- Policies: users
DROP POLICY IF EXISTS "users_select_self_or_org" ON public.users;
CREATE POLICY "users_select_self_or_org"
  ON public.users FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.user_shares_org_with(id));

DROP POLICY IF EXISTS "users_update_self" ON public.users;
CREATE POLICY "users_update_self"
  ON public.users FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Policies: roles
DROP POLICY IF EXISTS "roles_select_org" ON public.roles;
CREATE POLICY "roles_select_org"
  ON public.roles FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "roles_insert_org" ON public.roles;
CREATE POLICY "roles_insert_org"
  ON public.roles FOR INSERT
  TO authenticated
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "roles_update_org" ON public.roles;
CREATE POLICY "roles_update_org"
  ON public.roles FOR UPDATE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id))
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "roles_delete_org" ON public.roles;
CREATE POLICY "roles_delete_org"
  ON public.roles FOR DELETE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id) AND is_system_owner = false);

-- Policies: role_permissions
DROP POLICY IF EXISTS "role_permissions_select_org" ON public.role_permissions;
CREATE POLICY "role_permissions_select_org"
  ON public.role_permissions FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND public.user_belongs_to_org(r.organization_id)
    )
  );

DROP POLICY IF EXISTS "role_permissions_insert_org" ON public.role_permissions;
CREATE POLICY "role_permissions_insert_org"
  ON public.role_permissions FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND public.user_belongs_to_org(r.organization_id)
    )
  );

DROP POLICY IF EXISTS "role_permissions_delete_org" ON public.role_permissions;
CREATE POLICY "role_permissions_delete_org"
  ON public.role_permissions FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND public.user_belongs_to_org(r.organization_id)
    )
  );

-- Policies: organization_members
DROP POLICY IF EXISTS "org_members_select_org" ON public.organization_members;
CREATE POLICY "org_members_select_org"
  ON public.organization_members FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "org_members_insert_org" ON public.organization_members;
CREATE POLICY "org_members_insert_org"
  ON public.organization_members FOR INSERT
  TO authenticated
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "org_members_update_org" ON public.organization_members;
CREATE POLICY "org_members_update_org"
  ON public.organization_members FOR UPDATE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id))
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "org_members_delete_org" ON public.organization_members;
CREATE POLICY "org_members_delete_org"
  ON public.organization_members FOR DELETE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

-- Policies: tasks
DROP POLICY IF EXISTS "tasks_select_org" ON public.tasks;
CREATE POLICY "tasks_select_org"
  ON public.tasks FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "tasks_insert_org" ON public.tasks;
CREATE POLICY "tasks_insert_org"
  ON public.tasks FOR INSERT
  TO authenticated
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "tasks_update_org" ON public.tasks;
CREATE POLICY "tasks_update_org"
  ON public.tasks FOR UPDATE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id))
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "tasks_delete_org" ON public.tasks;
CREATE POLICY "tasks_delete_org"
  ON public.tasks FOR DELETE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

-- Policies: daily_schedule_items
DROP POLICY IF EXISTS "daily_schedule_select_org" ON public.daily_schedule_items;
CREATE POLICY "daily_schedule_select_org"
  ON public.daily_schedule_items FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "daily_schedule_insert_org" ON public.daily_schedule_items;
CREATE POLICY "daily_schedule_insert_org"
  ON public.daily_schedule_items FOR INSERT
  TO authenticated
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "daily_schedule_update_org" ON public.daily_schedule_items;
CREATE POLICY "daily_schedule_update_org"
  ON public.daily_schedule_items FOR UPDATE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id))
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "daily_schedule_delete_org" ON public.daily_schedule_items;
CREATE POLICY "daily_schedule_delete_org"
  ON public.daily_schedule_items FOR DELETE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

-- Policies: calendar_events
DROP POLICY IF EXISTS "calendar_events_select_org" ON public.calendar_events;
CREATE POLICY "calendar_events_select_org"
  ON public.calendar_events FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "calendar_events_insert_org" ON public.calendar_events;
CREATE POLICY "calendar_events_insert_org"
  ON public.calendar_events FOR INSERT
  TO authenticated
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "calendar_events_update_org" ON public.calendar_events;
CREATE POLICY "calendar_events_update_org"
  ON public.calendar_events FOR UPDATE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id))
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "calendar_events_delete_org" ON public.calendar_events;
CREATE POLICY "calendar_events_delete_org"
  ON public.calendar_events FOR DELETE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

-- Policies: ai_action_proposals
DROP POLICY IF EXISTS "ai_proposals_select_org" ON public.ai_action_proposals;
CREATE POLICY "ai_proposals_select_org"
  ON public.ai_action_proposals FOR SELECT
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "ai_proposals_insert_org" ON public.ai_action_proposals;
CREATE POLICY "ai_proposals_insert_org"
  ON public.ai_action_proposals FOR INSERT
  TO authenticated
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "ai_proposals_update_org" ON public.ai_action_proposals;
CREATE POLICY "ai_proposals_update_org"
  ON public.ai_action_proposals FOR UPDATE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id))
  WITH CHECK (public.user_belongs_to_org(organization_id));

DROP POLICY IF EXISTS "ai_proposals_delete_org" ON public.ai_action_proposals;
CREATE POLICY "ai_proposals_delete_org"
  ON public.ai_action_proposals FOR DELETE
  TO authenticated
  USING (public.user_belongs_to_org(organization_id));

-- Policies: audit_logs (append-only bajo RLS)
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
