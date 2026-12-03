export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Region = "AR" | "US";
export type Currency = "USD" | "ARS";
export type TaskPriority = "urgent" | "high" | "medium" | "low";
export type TaskStatus = "pending" | "completed";
export type DailyScheduleSource = "broker" | "ai";
export type DailyScheduleStatus = "pending" | "completed";
export type CalendarEventType = "showing" | "deadline" | "meeting" | "other";
export type CalendarEventStatus =
  | "scheduled"
  | "confirmed"
  | "completed"
  | "canceled";
export type AiProposalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "executed"
  | "failed";
export type AuditActorType = "user" | "ai_agent" | "system";

export interface Database {
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string;
          name: string;
          slug: string;
          default_region: Region;
          default_currency: Currency;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          default_region?: Region;
          default_currency?: Currency;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          slug?: string;
          default_region?: Region;
          default_currency?: Currency;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      users: {
        Row: {
          id: string;
          email: string;
          full_name: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      roles: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          description: string | null;
          is_system_owner: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          description?: string | null;
          is_system_owner?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          description?: string | null;
          is_system_owner?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "roles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      role_permissions: {
        Row: {
          id: string;
          role_id: string;
          permission_key: string;
        };
        Insert: {
          id?: string;
          role_id: string;
          permission_key: string;
        };
        Update: {
          id?: string;
          role_id?: string;
          permission_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "role_permissions_role_id_fkey";
            columns: ["role_id"];
            isOneToOne: false;
            referencedRelation: "roles";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_members: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          role_id: string;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          role_id: string;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          role_id?: string;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_members_role_id_fkey";
            columns: ["role_id"];
            isOneToOne: false;
            referencedRelation: "roles";
            referencedColumns: ["id"];
          },
        ];
      };
      tasks: {
        Row: {
          id: string;
          organization_id: string;
          assigned_to: string | null;
          title: string;
          description: string | null;
          priority: TaskPriority;
          status: TaskStatus;
          created_at: string;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          assigned_to?: string | null;
          title: string;
          description?: string | null;
          priority?: TaskPriority;
          status?: TaskStatus;
          created_at?: string;
          completed_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          assigned_to?: string | null;
          title?: string;
          description?: string | null;
          priority?: TaskPriority;
          status?: TaskStatus;
          created_at?: string;
          completed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_assigned_to_fkey";
            columns: ["assigned_to"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      daily_schedule_items: {
        Row: {
          id: string;
          organization_id: string;
          assigned_to: string | null;
          title: string;
          source: DailyScheduleSource;
          scheduled_date: string;
          scheduled_time: string | null;
          sort_order: number;
          status: DailyScheduleStatus;
          completed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          assigned_to?: string | null;
          title: string;
          source?: DailyScheduleSource;
          scheduled_date?: string;
          scheduled_time?: string | null;
          sort_order?: number;
          status?: DailyScheduleStatus;
          completed_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          assigned_to?: string | null;
          title?: string;
          source?: DailyScheduleSource;
          scheduled_date?: string;
          scheduled_time?: string | null;
          sort_order?: number;
          status?: DailyScheduleStatus;
          completed_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "daily_schedule_items_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_schedule_items_assigned_to_fkey";
            columns: ["assigned_to"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      calendar_events: {
        Row: {
          id: string;
          organization_id: string;
          assigned_to: string | null;
          title: string;
          description: string | null;
          event_type: CalendarEventType;
          start_at: string;
          end_at: string;
          status: CalendarEventStatus;
          reminder_24h_enabled: boolean;
          reminder_24h_sent_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          assigned_to?: string | null;
          title: string;
          description?: string | null;
          event_type?: CalendarEventType;
          start_at: string;
          end_at: string;
          status?: CalendarEventStatus;
          reminder_24h_enabled?: boolean;
          reminder_24h_sent_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          assigned_to?: string | null;
          title?: string;
          description?: string | null;
          event_type?: CalendarEventType;
          start_at?: string;
          end_at?: string;
          status?: CalendarEventStatus;
          reminder_24h_enabled?: boolean;
          reminder_24h_sent_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "calendar_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "calendar_events_assigned_to_fkey";
            columns: ["assigned_to"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_action_proposals: {
        Row: {
          id: string;
          organization_id: string;
          requested_by_user_id: string | null;
          action_type: string;
          title: string;
          reasoning: string | null;
          payload: Json;
          status: AiProposalStatus;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          requested_by_user_id?: string | null;
          action_type: string;
          title: string;
          reasoning?: string | null;
          payload: Json;
          status?: AiProposalStatus;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          requested_by_user_id?: string | null;
          action_type?: string;
          title?: string;
          reasoning?: string | null;
          payload?: Json;
          status?: AiProposalStatus;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_action_proposals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_action_proposals_requested_by_user_id_fkey";
            columns: ["requested_by_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_action_proposals_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          id: string;
          organization_id: string;
          actor_type: AuditActorType;
          actor_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          actor_type: AuditActorType;
          actor_id?: string | null;
          action: string;
          entity_type: string;
          entity_id?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          actor_type?: AuditActorType;
          actor_id?: string | null;
          action?: string;
          entity_type?: string;
          entity_id?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      user_belongs_to_org: {
        Args: { target_org_id: string };
        Returns: boolean;
      };
      user_shares_org_with: {
        Args: { target_user_id: string };
        Returns: boolean;
      };
    };
  };
}

export type OrganizationRow = Database["public"]["Tables"]["organizations"]["Row"];
export type UserRow = Database["public"]["Tables"]["users"]["Row"];
export type RoleRow = Database["public"]["Tables"]["roles"]["Row"];
export type RolePermissionRow =
  Database["public"]["Tables"]["role_permissions"]["Row"];
export type OrganizationMemberRow =
  Database["public"]["Tables"]["organization_members"]["Row"];
export type TaskRow = Database["public"]["Tables"]["tasks"]["Row"];
export type DailyScheduleItemRow =
  Database["public"]["Tables"]["daily_schedule_items"]["Row"];
export type CalendarEventRow =
  Database["public"]["Tables"]["calendar_events"]["Row"];
export type AiActionProposalRow =
  Database["public"]["Tables"]["ai_action_proposals"]["Row"];
export type AuditLogRow = Database["public"]["Tables"]["audit_logs"]["Row"];
