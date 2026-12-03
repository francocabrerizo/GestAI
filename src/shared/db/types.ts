import type { Database, Json, Tables, TablesInsert, TablesUpdate } from "./database.generated";

export type { Database, Json, Tables, TablesInsert, TablesUpdate };
export type NonNullJson = NonNullable<Json>;

export type Region = "AR" | "US";
export type Currency = "USD" | "ARS";
export type LeadAssignmentMode =
  | "by_property_then_manual"
  | "manual"
  | "round_robin";
export type MemberType =
  | "broker"
  | "admin"
  | "sales"
  | "maintenance"
  | "marketing"
  | "other";
export type ContactRole =
  | "lead"
  | "tenant"
  | "owner"
  | "buyer"
  | "provider"
  | "other";
export type PropertyOperationType = "sale" | "rent";
export type PropertyStatus =
  | "available"
  | "reserved"
  | "rented"
  | "sold"
  | "purchased"
  | "maintenance"
  | "inactive";
export type PropertyCategory = "purchased" | "for_sale" | "rented" | "for_rent";
export type AreaUnit = "m2" | "sqft";
export type DealStage =
  | "ai_qualified"
  | "visit_pending"
  | "negotiation"
  | "reserved"
  | "closed";
export type TaskPriority = "urgent" | "high" | "medium" | "low";
export type TaskStatus = "pending" | "completed";
export type DailyScheduleSource = "broker" | "ai";
export type DailyScheduleStatus = "pending" | "completed";
export type CalendarEventType =
  | "showing"
  | "deadline"
  | "meeting"
  | "maintenance"
  | "other";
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

export type OrganizationRow = Tables<"organizations">;
export type UserRow = Tables<"users">;
export type RoleRow = Tables<"roles">;
export type RolePermissionRow = Tables<"role_permissions">;
export type OrganizationMemberRow = Tables<"organization_members">;
export type ChannelConnectionRow = Tables<"channel_connections">;
export type ContactRow = Tables<"contacts">;
export type PropertyRow = Tables<"properties">;
export type PropertyMediaRow = Tables<"property_media">;
export type DealRow = Tables<"deals">;
export type ContractRow = Tables<"contracts">;
export type WorkOrderRow = Tables<"work_orders">;
export type FinancialEntryRow = Tables<"financial_entries">;
export type TaskRow = Tables<"tasks">;
export type DailyScheduleItemRow = Tables<"daily_schedule_items">;
export type CalendarEventRow = Tables<"calendar_events">;
export type ServiceReviewRow = Tables<"service_reviews">;
export type TenantSurveyRow = Tables<"tenant_surveys">;
export type ConversationRow = Tables<"conversations">;
export type MessageRow = Tables<"messages">;
export type TeamMessageRow = Tables<"team_messages">;
export type AiActionProposalRow = Tables<"ai_action_proposals">;
export type AuditLogRow = Tables<"audit_logs">;
export type WebhookEventRow = Tables<"webhook_events">;
export type PushSubscriptionRow = Tables<"push_subscriptions">;

export function normalizeCurrency(value: string | null | undefined): Currency {
  return value?.trim().toUpperCase() === "ARS" ? "ARS" : "USD";
}

export function normalizeRegion(value: string | null | undefined): Region {
  return value?.trim().toUpperCase() === "US" ? "US" : "AR";
}

export function normalizeTaskPriority(value: string): TaskPriority {
  if (value === "urgent" || value === "high" || value === "medium" || value === "low") {
    return value;
  }
  return "medium";
}
