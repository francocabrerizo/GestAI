"use client";

import { useState, useTransition } from "react";
import {
  Activity,
  CheckSquare,
  ClipboardList,
  KeyRound,
  MessageSquare,
  Search,
  Settings2,
  Shield,
  ShieldCheck,
  Star,
  UserPlus,
  Users,
} from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { EmptyState } from "@/shared/ui";
import { getMemberDetailAction } from "../actions";
import {
  MEMBER_TYPE_LABELS,
  type MemberDetailData,
  type RoleWithPermissions,
  type TeamMemberItem,
  type TeamMessageItem,
} from "../domain";
import { CreateMemberModal } from "./CreateMemberModal";
import {
  MemberDetailModal,
  type MemberModalTab,
} from "./MemberDetailModal";
import { RoleManagerModal } from "./RoleManagerModal";
import { TeamChatPanel } from "./TeamChatPanel";

interface TeamClientViewProps {
  organizationName: string;
  organizationTimezone: string;
  currentUserId: string;
  currentUserName: string;
  actorIsOwner: boolean;
  canManageTeam: boolean;
  roles: RoleWithPermissions[];
  members: TeamMemberItem[];
  messages: TeamMessageItem[];
  initialDirectUserId?: string;
}

export function TeamClientView({
  organizationName,
  organizationTimezone,
  currentUserId,
  currentUserName,
  actorIsOwner,
  canManageTeam,
  roles,
  members,
  messages,
  initialDirectUserId,
}: TeamClientViewProps) {
  const validInitialDm =
    initialDirectUserId &&
    initialDirectUserId !== currentUserId &&
    members.some((m) => m.isActive && m.userId === initialDirectUserId)
      ? initialDirectUserId
      : null;

  const [selectedRoleFilter, setSelectedRoleFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [createMemberOpen, setCreateMemberOpen] = useState(false);

  // Estado del chat interno de equipo (panel derecho)
  const [chatScope, setChatScope] = useState<"general" | "direct">(
    validInitialDm ? "direct" : "general"
  );
  const [directRecipientId, setDirectRecipientId] = useState<string | null>(
    validInitialDm
  );

  // Estado del modal de detalle/gestión/historial/tarea de miembro
  const [activeMemberModal, setActiveMemberModal] = useState<{
    memberId: string;
    tab: MemberModalTab;
  } | null>(null);
  const [detailData, setDetailData] = useState<MemberDetailData | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [loadingDetail, startDetailTransition] = useTransition();

  const activeMember = activeMemberModal
    ? members.find((m) => m.id === activeMemberModal.memberId) ?? null
    : null;

  const filteredMembers = members.filter((member) => {
    if (selectedRoleFilter !== "all" && member.roleId !== selectedRoleFilter) {
      return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        member.fullName.toLowerCase().includes(q) ||
        member.email.toLowerCase().includes(q) ||
        member.roleName.toLowerCase().includes(q) ||
        (member.specialty ?? "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  function loadMemberDetail(memberId: string) {
    setDetailError(null);
    startDetailTransition(async () => {
      const result = await getMemberDetailAction(memberId);
      if (!result.ok || !result.data) {
        setDetailError(result.error ?? "No se pudo cargar el detalle.");
        setDetailData(null);
        return;
      }
      setDetailData(result.data);
    });
  }

  function openMemberModal(memberId: string, tab: MemberModalTab) {
    setActiveMemberModal({ memberId, tab });
    setDetailData(null);
    loadMemberDetail(memberId);
  }

  function openDirectChatWith(member: TeamMemberItem) {
    if (member.userId === currentUserId) {
      setChatScope("general");
      return;
    }
    setDirectRecipientId(member.userId);
    setChatScope("direct");
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {canManageTeam
              ? `Equipo y permisos · ${organizationName}`
              : `Comunicación interna · ${organizationName}`}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl dark:text-zinc-50">
            Mi equipo
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {canManageTeam
              ? "Administra roles a medida, permisos granulares, miembros operativos, calificaciones y comunicación interna."
              : "Coordina con tus compañeros en el canal general o por mensajes directos internos."}
          </p>
        </div>

        {canManageTeam ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setRoleModalOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-zinc-200/80 bg-white px-4 text-xs font-medium text-zinc-700 transition-colors hover:border-emerald-500/40 hover:text-zinc-950 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200 dark:hover:border-emerald-400/40"
            >
              <Shield className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Roles y permisos ({roles.length})
            </button>

            <button
              type="button"
              onClick={() => setCreateMemberOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Nuevo miembro
            </button>
          </div>
        ) : null}
      </header>

      {/* Mobile horizontal role chips (only for managers) */}
      {canManageTeam ? (
        <div className="flex gap-2 overflow-x-auto pb-1 xl:hidden">
          <button
            type="button"
            onClick={() => setSelectedRoleFilter("all")}
            className={cn(
              "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
              selectedRoleFilter === "all"
                ? "bg-emerald-500 text-zinc-950 font-semibold"
                : "border border-zinc-200/80 bg-white text-zinc-600 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300"
            )}
          >
            Todos ({members.length})
          </button>
          {roles.map((role) => (
            <button
              key={role.id}
              type="button"
              onClick={() => setSelectedRoleFilter(role.id)}
              className={cn(
                "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
                selectedRoleFilter === role.id
                  ? "bg-emerald-500 text-zinc-950 font-semibold"
                  : "border border-zinc-200/80 bg-white text-zinc-600 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300"
              )}
            >
              {role.name} ({role.memberCount})
            </button>
          ))}
        </div>
      ) : null}

      {/* Desktop Workspace: 3 columns for managers, 2 columns (Directory + Chat) for team members */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left Sub-sidebar: Filtros por rol (solo managers) */}
        {canManageTeam ? (
          <aside className="hidden xl:col-span-3 xl:block">
            <div className="rounded-3xl border border-zinc-200/70 bg-white p-4 dark:border-white/[0.06] dark:bg-[#111313]">
              <div className="mb-3 flex items-center justify-between px-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Filtrar por rol
                </span>
                <Users className="h-3.5 w-3.5 text-zinc-400" />
              </div>

              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setSelectedRoleFilter("all")}
                  className={cn(
                    "flex w-full items-center justify-between rounded-2xl px-3 py-2 text-xs font-medium transition-colors",
                    selectedRoleFilter === "all"
                      ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300"
                      : "text-zinc-600 hover:bg-zinc-100/80 dark:text-zinc-400 dark:hover:bg-white/[0.04]"
                  )}
                >
                  <span>Todos los miembros</span>
                  <span className="font-mono text-[11px] tabular-nums">
                    {members.length}
                  </span>
                </button>

                {roles.map((role) => (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setSelectedRoleFilter(role.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2 text-xs font-medium transition-colors",
                      selectedRoleFilter === role.id
                        ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300"
                        : "text-zinc-600 hover:bg-zinc-100/80 dark:text-zinc-400 dark:hover:bg-white/[0.04]"
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {role.isSystemOwner ? (
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
                      ) : null}
                      <span className="truncate">{role.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums">
                      {role.memberCount}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </aside>
        ) : null}

        {/* Center Main Area: Search + Member Cards */}
        <section
          className={cn(
            "space-y-4",
            canManageTeam ? "xl:col-span-5" : "xl:col-span-5"
          )}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, correo, rol o especialidad..."
              className="h-10 w-full rounded-full border border-zinc-200/80 bg-white pl-10 pr-4 text-xs text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.06] dark:bg-[#111313] dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
          </div>

          {filteredMembers.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No hay miembros que coincidan con el filtro"
              description="Crea un nuevo miembro o selecciona otro rol en la barra lateral."
            />
          ) : (
            <div className="space-y-3">
              {filteredMembers.map((member) => {
                const initials = member.fullName
                  .split(" ")
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase())
                  .join("");

                return (
                  <article
                    key={member.id}
                    className={cn(
                      "rounded-3xl border bg-white p-5 transition-colors dark:bg-[#111313]",
                      member.isActive
                        ? "border-zinc-200/70 hover:border-zinc-300 dark:border-white/[0.06] dark:hover:border-white/[0.11]"
                        : "border-zinc-200/50 opacity-70 dark:border-white/[0.04]"
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/12 text-xs font-semibold text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                          {initials || "GA"}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                              {member.fullName}
                            </h3>
                            {member.userId === currentUserId ? (
                              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">
                                Tú
                              </span>
                            ) : null}
                            {!member.isActive ? (
                              <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-medium text-red-600 dark:text-red-400">
                                Inactivo
                              </span>
                            ) : null}
                          </div>
                          {member.email ? (
                            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                              {member.email}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                        {member.isRoleSystemOwner ? (
                          <ShieldCheck className="h-3 w-3" />
                        ) : null}
                        {member.roleName}
                      </span>
                    </div>

                    {/* Metadata chips */}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span className="rounded-full border border-zinc-200/70 bg-[#F7F9F8] px-2.5 py-0.5 dark:border-white/[0.06] dark:bg-[#090A0A]">
                        {MEMBER_TYPE_LABELS[member.memberType]}
                      </span>

                      {member.specialty ? (
                        <span className="rounded-full border border-zinc-200/70 bg-[#F7F9F8] px-2.5 py-0.5 dark:border-white/[0.06] dark:bg-[#090A0A]">
                          {member.specialty}
                        </span>
                      ) : null}

                      {canManageTeam ? (
                        <>
                          <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200/70 bg-[#F7F9F8] px-2.5 py-0.5 font-mono dark:border-white/[0.06] dark:bg-[#090A0A]">
                            <CheckSquare className="h-3 w-3 text-emerald-500" />
                            {member.pendingTasksCount} tareas
                          </span>

                          <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200/70 bg-[#F7F9F8] px-2.5 py-0.5 font-mono dark:border-white/[0.06] dark:bg-[#090A0A]">
                            <Star className="h-3 w-3 text-emerald-500" />
                            {member.ratingAvg !== null
                              ? `${member.ratingAvg.toFixed(1)}/10 (${member.ratingCount})`
                              : "Sin reseñas"}
                          </span>

                          {member.mustChangePassword ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-amber-700 dark:text-amber-300">
                              <KeyRound className="h-3 w-3" />
                              Clave temporal pendiente
                            </span>
                          ) : null}
                        </>
                      ) : null}
                    </div>

                    {/* Acciones: gestión completa solo con `team:manage`, chat directo para todos */}
                    <div className="mt-4 flex flex-wrap gap-2 border-t border-zinc-200/60 pt-3.5 dark:border-white/[0.06]">
                      {canManageTeam ? (
                        <button
                          type="button"
                          disabled={!member.isActive}
                          onClick={() => openMemberModal(member.id, "assign_task")}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs font-medium text-zinc-700 transition-colors hover:border-emerald-500/40 hover:text-emerald-700 disabled:opacity-45 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300 dark:hover:border-emerald-400/40 dark:hover:text-emerald-300"
                        >
                          <ClipboardList className="h-3.5 w-3.5" />
                          Asignar tarea
                        </button>
                      ) : null}

                      <button
                        type="button"
                        disabled={!member.isActive || member.userId === currentUserId}
                        onClick={() => openDirectChatWith(member)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs font-medium text-zinc-700 transition-colors hover:border-emerald-500/40 hover:text-emerald-700 disabled:opacity-45 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300 dark:hover:border-emerald-400/40 dark:hover:text-emerald-300"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        Enviar mensaje
                      </button>

                      {canManageTeam ? (
                        <>
                          <button
                            type="button"
                            onClick={() => openMemberModal(member.id, "history")}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs font-medium text-zinc-700 transition-colors hover:border-emerald-500/40 hover:text-emerald-700 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300 dark:hover:border-emerald-400/40 dark:hover:text-emerald-300"
                          >
                            <Activity className="h-3.5 w-3.5" />
                            Historial
                          </button>

                          <button
                            type="button"
                            onClick={() => openMemberModal(member.id, "manage")}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs font-medium text-zinc-700 transition-colors hover:border-emerald-500/40 hover:text-emerald-700 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300 dark:hover:border-emerald-400/40 dark:hover:text-emerald-300"
                          >
                            <Settings2 className="h-3.5 w-3.5" />
                            Gestionar
                          </button>
                        </>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Contextual Panel: Chat Interno de Equipo */}
        <div className={canManageTeam ? "xl:col-span-4" : "xl:col-span-7"}>
          <TeamChatPanel
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            organizationTimezone={organizationTimezone}
            members={members}
            initialMessages={messages}
            channelScope={chatScope}
            directRecipientUserId={directRecipientId}
            onSelectGeneral={() => setChatScope("general")}
            onSelectDirect={(userId) => {
              setDirectRecipientId(userId);
              setChatScope("direct");
            }}
          />
        </div>
      </div>

      {/* Modals (solo para roles con `team:manage`) */}
      {canManageTeam ? (
        <>
          <RoleManagerModal
            open={roleModalOpen}
            onClose={() => setRoleModalOpen(false)}
            roles={roles}
            actorIsOwner={actorIsOwner}
          />

          <CreateMemberModal
            open={createMemberOpen}
            onClose={() => setCreateMemberOpen(false)}
            roles={roles}
            actorIsOwner={actorIsOwner}
          />

          {activeMember && activeMemberModal ? (
            <MemberDetailModal
              key={`${activeMember.id}-${activeMemberModal.tab}`}
              member={activeMember}
              initialTab={activeMemberModal.tab}
              roles={roles}
              actorUserId={currentUserId}
              actorIsOwner={actorIsOwner}
              organizationTimezone={organizationTimezone}
              detailData={detailData}
              loadingDetail={loadingDetail}
              detailError={detailError}
              onClose={() => setActiveMemberModal(null)}
              onRefreshDetail={loadMemberDetail}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
