export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      ai_action_proposals: {
        Row: {
          action_type: string
          conversation_id: string | null
          created_at: string
          execution_error: string | null
          id: string
          organization_id: string
          payload: NonNullable<Json>
          reasoning: string | null
          requested_by_user_id: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          conversation_id?: string | null
          created_at?: string
          execution_error?: string | null
          id?: string
          organization_id: string
          payload?: NonNullable<Json>
          reasoning?: string | null
          requested_by_user_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          title: string
        }
        Update: {
          action_type?: string
          conversation_id?: string | null
          created_at?: string
          execution_error?: string | null
          id?: string
          organization_id?: string
          payload?: NonNullable<Json>
          reasoning?: string | null
          requested_by_user_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_action_proposals_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_action_proposals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_action_proposals_requested_by_user_id_fkey"
            columns: ["requested_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_action_proposals_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_type: string
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
          metadata: NonNullable<Json>
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_type: string
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
          metadata?: NonNullable<Json>
          organization_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_type?: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
          metadata?: NonNullable<Json>
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_events: {
        Row: {
          assigned_to: string | null
          contact_id: string | null
          created_at: string
          deal_id: string | null
          description: string | null
          end_at: string
          event_type: string
          id: string
          lead_confirmed_at: string | null
          organization_id: string
          property_id: string | null
          reminder_24h_enabled: boolean
          reminder_24h_sent_at: string | null
          start_at: string
          status: string
          title: string
          updated_at: string
          work_order_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          contact_id?: string | null
          created_at?: string
          deal_id?: string | null
          description?: string | null
          end_at: string
          event_type?: string
          id?: string
          lead_confirmed_at?: string | null
          organization_id: string
          property_id?: string | null
          reminder_24h_enabled?: boolean
          reminder_24h_sent_at?: string | null
          start_at: string
          status?: string
          title: string
          updated_at?: string
          work_order_id?: string | null
        }
        Update: {
          assigned_to?: string | null
          contact_id?: string | null
          created_at?: string
          deal_id?: string | null
          description?: string | null
          end_at?: string
          event_type?: string
          id?: string
          lead_confirmed_at?: string | null
          organization_id?: string
          property_id?: string | null
          reminder_24h_enabled?: boolean
          reminder_24h_sent_at?: string | null
          start_at?: string
          status?: string
          title?: string
          updated_at?: string
          work_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "calendar_events_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_connections: {
        Row: {
          channel: string
          created_at: string
          display_name: string | null
          external_account_id: string
          id: string
          metadata: NonNullable<Json>
          organization_id: string
          provider: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          created_at?: string
          display_name?: string | null
          external_account_id: string
          id?: string
          metadata?: NonNullable<Json>
          organization_id: string
          provider: string
          status?: string
          updated_at?: string
        }
        Update: {
          channel?: string
          created_at?: string
          display_name?: string | null
          external_account_id?: string
          id?: string
          metadata?: NonNullable<Json>
          organization_id?: string
          provider?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_connections_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          assigned_to: string | null
          avatar_storage_path: string | null
          birth_date: string | null
          budget_max: number | null
          budget_min: number | null
          category_tag: string
          contact_roles: string[]
          created_at: string
          currency: string
          deleted_at: string | null
          email: string | null
          full_name: string
          id: string
          instagram_handle: string | null
          messenger_psid: string | null
          national_id: string | null
          notes: string | null
          organization_id: string
          phone: string | null
          source_channel: string
          status: string
          tags: string[]
          updated_at: string
          whatsapp_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          avatar_storage_path?: string | null
          birth_date?: string | null
          budget_max?: number | null
          budget_min?: number | null
          category_tag?: string
          contact_roles?: string[]
          created_at?: string
          currency?: string
          deleted_at?: string | null
          email?: string | null
          full_name: string
          id?: string
          instagram_handle?: string | null
          messenger_psid?: string | null
          national_id?: string | null
          notes?: string | null
          organization_id: string
          phone?: string | null
          source_channel?: string
          status?: string
          tags?: string[]
          updated_at?: string
          whatsapp_id?: string | null
        }
        Update: {
          assigned_to?: string | null
          avatar_storage_path?: string | null
          birth_date?: string | null
          budget_max?: number | null
          budget_min?: number | null
          category_tag?: string
          contact_roles?: string[]
          created_at?: string
          currency?: string
          deleted_at?: string | null
          email?: string | null
          full_name?: string
          id?: string
          instagram_handle?: string | null
          messenger_psid?: string | null
          national_id?: string | null
          notes?: string | null
          organization_id?: string
          phone?: string | null
          source_channel?: string
          status?: string
          tags?: string[]
          updated_at?: string
          whatsapp_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contacts_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      contracts: {
        Row: {
          adjustment_frequency_months: number | null
          adjustment_index: string
          assigned_to: string | null
          created_at: string
          currency: string
          deleted_at: string | null
          document_storage_path: string | null
          end_date: string
          id: string
          last_adjustment_at: string | null
          last_adjustment_pct: number | null
          monthly_rent: number
          next_adjustment_date: string | null
          notes: string | null
          organization_id: string
          owner_commission_pct: number
          owner_contact_id: string | null
          payment_due_day: number
          property_id: string
          security_deposit: number | null
          start_date: string
          status: string
          tenant_contact_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          adjustment_frequency_months?: number | null
          adjustment_index?: string
          assigned_to?: string | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          document_storage_path?: string | null
          end_date: string
          id?: string
          last_adjustment_at?: string | null
          last_adjustment_pct?: number | null
          monthly_rent: number
          next_adjustment_date?: string | null
          notes?: string | null
          organization_id: string
          owner_commission_pct?: number
          owner_contact_id?: string | null
          payment_due_day?: number
          property_id: string
          security_deposit?: number | null
          start_date: string
          status?: string
          tenant_contact_id: string
          updated_at?: string
        }
        Update: {
          adjustment_frequency_months?: number | null
          adjustment_index?: string
          assigned_to?: string | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          document_storage_path?: string | null
          end_date?: string
          id?: string
          last_adjustment_at?: string | null
          last_adjustment_pct?: number | null
          monthly_rent?: number
          next_adjustment_date?: string | null
          notes?: string | null
          organization_id?: string
          owner_commission_pct?: number
          owner_contact_id?: string | null
          payment_due_day?: number
          property_id?: string
          security_deposit?: number | null
          start_date?: string
          status?: string
          tenant_contact_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contracts_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_owner_contact_id_fkey"
            columns: ["owner_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_tenant_contact_id_fkey"
            columns: ["tenant_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          ai_mode: string
          ai_suggested_reply: string | null
          ai_urgency: string
          ai_urgency_reason: string | null
          assigned_to: string | null
          channel: string
          channel_connection_id: string | null
          contact_id: string
          created_at: string
          deal_id: string | null
          external_thread_id: string
          id: string
          last_message_at: string | null
          last_message_preview: string | null
          organization_id: string
          property_id: string | null
          provider: string
          status: string
          takeover_at: string | null
          takeover_by: string | null
          unread_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_mode?: string
          ai_suggested_reply?: string | null
          ai_urgency?: string
          ai_urgency_reason?: string | null
          assigned_to?: string | null
          channel: string
          channel_connection_id?: string | null
          contact_id: string
          created_at?: string
          deal_id?: string | null
          external_thread_id: string
          id?: string
          last_message_at?: string | null
          last_message_preview?: string | null
          organization_id: string
          property_id?: string | null
          provider?: string
          status?: string
          takeover_at?: string | null
          takeover_by?: string | null
          unread_count?: number
          updated_at?: string
        }
        Update: {
          ai_mode?: string
          ai_suggested_reply?: string | null
          ai_urgency?: string
          ai_urgency_reason?: string | null
          assigned_to?: string | null
          channel?: string
          channel_connection_id?: string | null
          contact_id?: string
          created_at?: string
          deal_id?: string | null
          external_thread_id?: string
          id?: string
          last_message_at?: string | null
          last_message_preview?: string | null
          organization_id?: string
          property_id?: string | null
          provider?: string
          status?: string
          takeover_at?: string | null
          takeover_by?: string | null
          unread_count?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_channel_connection_id_fkey"
            columns: ["channel_connection_id"]
            isOneToOne: false
            referencedRelation: "channel_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_takeover_by_fkey"
            columns: ["takeover_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_schedule_items: {
        Row: {
          assigned_to: string | null
          completed_at: string | null
          created_at: string
          id: string
          organization_id: string
          related_entity_id: string | null
          related_entity_type: string | null
          scheduled_date: string
          scheduled_time: string | null
          sort_order: number
          source: string
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          completed_at?: string | null
          created_at?: string
          id?: string
          organization_id: string
          related_entity_id?: string | null
          related_entity_type?: string | null
          scheduled_date?: string
          scheduled_time?: string | null
          sort_order?: number
          source?: string
          status?: string
          title: string
        }
        Update: {
          assigned_to?: string | null
          completed_at?: string | null
          created_at?: string
          id?: string
          organization_id?: string
          related_entity_id?: string | null
          related_entity_type?: string | null
          scheduled_date?: string
          scheduled_time?: string | null
          sort_order?: number
          source?: string
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_schedule_items_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_schedule_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      deals: {
        Row: {
          ai_analyzed_at: string | null
          ai_summary: string | null
          assigned_to: string | null
          contact_id: string | null
          created_at: string
          currency: string
          deleted_at: string | null
          estimated_value: number | null
          expected_close_date: string | null
          id: string
          last_status_note: string | null
          next_step: string | null
          organization_id: string
          position: number
          property_id: string | null
          stage: string
          stage_changed_at: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_analyzed_at?: string | null
          ai_summary?: string | null
          assigned_to?: string | null
          contact_id?: string | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          estimated_value?: number | null
          expected_close_date?: string | null
          id?: string
          last_status_note?: string | null
          next_step?: string | null
          organization_id: string
          position?: number
          property_id?: string | null
          stage?: string
          stage_changed_at?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          ai_analyzed_at?: string | null
          ai_summary?: string | null
          assigned_to?: string | null
          contact_id?: string | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          estimated_value?: number | null
          expected_close_date?: string | null
          id?: string
          last_status_note?: string | null
          next_step?: string | null
          organization_id?: string
          position?: number
          property_id?: string | null
          stage?: string
          stage_changed_at?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "deals_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_entries: {
        Row: {
          amount: number
          commission_amount: number | null
          contact_id: string | null
          contract_id: string | null
          created_at: string
          created_by: string | null
          currency: string
          deductions_amount: number | null
          description: string | null
          direction: string
          due_date: string | null
          entry_type: string
          id: string
          net_amount: number | null
          organization_id: string
          paid_at: string | null
          payment_method: string | null
          period_month: string | null
          property_id: string | null
          receipt_storage_path: string | null
          settlement_pdf_storage_path: string | null
          settlement_sent_via_whatsapp_at: string | null
          status: string
          updated_at: string
          work_order_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          commission_amount?: number | null
          contact_id?: string | null
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          deductions_amount?: number | null
          description?: string | null
          direction: string
          due_date?: string | null
          entry_type: string
          id?: string
          net_amount?: number | null
          organization_id: string
          paid_at?: string | null
          payment_method?: string | null
          period_month?: string | null
          property_id?: string | null
          receipt_storage_path?: string | null
          settlement_pdf_storage_path?: string | null
          settlement_sent_via_whatsapp_at?: string | null
          status?: string
          updated_at?: string
          work_order_id?: string | null
        }
        Update: {
          amount?: number
          commission_amount?: number | null
          contact_id?: string | null
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          deductions_amount?: number | null
          description?: string | null
          direction?: string
          due_date?: string | null
          entry_type?: string
          id?: string
          net_amount?: number | null
          organization_id?: string
          paid_at?: string | null
          payment_method?: string | null
          period_month?: string | null
          property_id?: string | null
          receipt_storage_path?: string | null
          settlement_pdf_storage_path?: string | null
          settlement_sent_via_whatsapp_at?: string | null
          status?: string
          updated_at?: string
          work_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "financial_entries_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string | null
          content_type: string
          conversation_id: string
          created_at: string
          delivery_status: string
          direction: string
          external_message_id: string | null
          id: string
          media_storage_path: string | null
          metadata: NonNullable<Json>
          organization_id: string
          sender_display_name: string | null
          sender_type: string
          sender_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          content_type?: string
          conversation_id: string
          created_at?: string
          delivery_status?: string
          direction: string
          external_message_id?: string | null
          id?: string
          media_storage_path?: string | null
          metadata?: NonNullable<Json>
          organization_id: string
          sender_display_name?: string | null
          sender_type: string
          sender_user_id?: string | null
        }
        Update: {
          body?: string | null
          content_type?: string
          conversation_id?: string
          created_at?: string
          delivery_status?: string
          direction?: string
          external_message_id?: string | null
          id?: string
          media_storage_path?: string | null
          metadata?: NonNullable<Json>
          organization_id?: string
          sender_display_name?: string | null
          sender_type?: string
          sender_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_user_id_fkey"
            columns: ["sender_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          member_type: string
          organization_id: string
          rating_avg: number | null
          rating_count: number
          role_id: string
          specialty: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          member_type?: string
          organization_id: string
          rating_avg?: number | null
          rating_count?: number
          role_id: string
          specialty?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          member_type?: string
          organization_id?: string
          rating_avg?: number | null
          rating_count?: number
          role_id?: string
          specialty?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          ai_auto_reply_enabled: boolean
          business_hours: NonNullable<Json>
          created_at: string
          default_currency: string
          default_region: string
          id: string
          lead_assignment_mode: string
          name: string
          slug: string
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_auto_reply_enabled?: boolean
          business_hours?: NonNullable<Json>
          created_at?: string
          default_currency?: string
          default_region?: string
          id?: string
          lead_assignment_mode?: string
          name: string
          slug: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          ai_auto_reply_enabled?: boolean
          business_hours?: NonNullable<Json>
          created_at?: string
          default_currency?: string
          default_region?: string
          id?: string
          lead_assignment_mode?: string
          name?: string
          slug?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      properties: {
        Row: {
          address_line: string | null
          area_unit: string
          assigned_agent_id: string | null
          bathrooms: number | null
          bedrooms: number | null
          category: string | null
          city: string | null
          code: string | null
          country: string
          covered_area: number | null
          created_at: string
          currency: string
          deleted_at: string | null
          description: string | null
          expenses_amount: number | null
          features: NonNullable<Json>
          id: string
          neighborhood: string | null
          operation_type: string
          organization_id: string
          owner_contact_id: string | null
          price: number | null
          property_type: string
          rooms: number | null
          state_province: string | null
          status: string
          title: string
          total_area: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_line?: string | null
          area_unit?: string
          assigned_agent_id?: string | null
          bathrooms?: number | null
          bedrooms?: number | null
          category?: never
          city?: string | null
          code?: string | null
          country?: string
          covered_area?: number | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          description?: string | null
          expenses_amount?: number | null
          features?: NonNullable<Json>
          id?: string
          neighborhood?: string | null
          operation_type: string
          organization_id: string
          owner_contact_id?: string | null
          price?: number | null
          property_type?: string
          rooms?: number | null
          state_province?: string | null
          status?: string
          title: string
          total_area?: number | null
          updated_at?: string
        }
        Update: {
          address_line?: string | null
          area_unit?: string
          assigned_agent_id?: string | null
          bathrooms?: number | null
          bedrooms?: number | null
          category?: never
          city?: string | null
          code?: string | null
          country?: string
          covered_area?: number | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          description?: string | null
          expenses_amount?: number | null
          features?: NonNullable<Json>
          id?: string
          neighborhood?: string | null
          operation_type?: string
          organization_id?: string
          owner_contact_id?: string | null
          price?: number | null
          property_type?: string
          rooms?: number | null
          state_province?: string | null
          status?: string
          title?: string
          total_area?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "properties_assigned_agent_id_fkey"
            columns: ["assigned_agent_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_owner_contact_id_fkey"
            columns: ["owner_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      property_media: {
        Row: {
          created_at: string
          file_size_bytes: number | null
          id: string
          is_cover: boolean
          media_type: string
          mime_type: string
          organization_id: string
          property_id: string
          sort_order: number
          storage_path: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          file_size_bytes?: number | null
          id?: string
          is_cover?: boolean
          media_type?: string
          mime_type: string
          organization_id: string
          property_id: string
          sort_order?: number
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          file_size_bytes?: number | null
          id?: string
          is_cover?: boolean
          media_type?: string
          mime_type?: string
          organization_id?: string
          property_id?: string
          sort_order?: number
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_media_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_media_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_media_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth_key: string
          created_at: string
          endpoint: string
          id: string
          is_active: boolean
          organization_id: string
          p256dh: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_key: string
          created_at?: string
          endpoint: string
          id?: string
          is_active?: boolean
          organization_id: string
          p256dh: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth_key?: string
          created_at?: string
          endpoint?: string
          id?: string
          is_active?: boolean
          organization_id?: string
          p256dh?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          created_at: string
          id: string
          organization_id: string
          permission_key: string
          role_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          organization_id: string
          permission_key: string
          role_id: string
        }
        Update: {
          created_at?: string
          id?: string
          organization_id?: string
          permission_key?: string
          role_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_permissions_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      roles: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_system_owner: boolean
          name: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_system_owner?: boolean
          name: string
          organization_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_system_owner?: boolean
          name?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "roles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      service_reviews: {
        Row: {
          calendar_event_id: string | null
          comment: string | null
          contact_id: string | null
          created_at: string
          id: string
          member_id: string
          organization_id: string
          responded_at: string
          score: number
          sent_at: string | null
          source_channel: string
          work_order_id: string | null
        }
        ComputedFields: never
        Insert: {
          calendar_event_id?: string | null
          comment?: string | null
          contact_id?: string | null
          created_at?: string
          id?: string
          member_id: string
          organization_id: string
          responded_at?: string
          score: number
          sent_at?: string | null
          source_channel?: string
          work_order_id?: string | null
        }
        Update: {
          calendar_event_id?: string | null
          comment?: string | null
          contact_id?: string | null
          created_at?: string
          id?: string
          member_id?: string
          organization_id?: string
          responded_at?: string
          score?: number
          sent_at?: string | null
          source_channel?: string
          work_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_reviews_calendar_event_id_fkey"
            columns: ["calendar_event_id"]
            isOneToOne: false
            referencedRelation: "calendar_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_reviews_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_reviews_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "organization_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_reviews_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_reviews_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assigned_to: string | null
          completed_at: string | null
          contact_id: string | null
          contract_id: string | null
          created_at: string
          created_by: string | null
          deal_id: string | null
          description: string | null
          due_at: string | null
          id: string
          organization_id: string
          priority: string
          property_id: string | null
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          completed_at?: string | null
          contact_id?: string | null
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          deal_id?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          organization_id: string
          priority?: string
          property_id?: string | null
          status?: string
          title: string
        }
        Update: {
          assigned_to?: string | null
          completed_at?: string | null
          contact_id?: string | null
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          deal_id?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          organization_id?: string
          priority?: string
          property_id?: string | null
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      team_messages: {
        Row: {
          attachment_storage_path: string | null
          body: string
          channel_scope: string
          created_at: string
          id: string
          organization_id: string
          recipient_user_id: string | null
          sender_user_id: string
          work_order_id: string | null
        }
        ComputedFields: never
        Insert: {
          attachment_storage_path?: string | null
          body: string
          channel_scope?: string
          created_at?: string
          id?: string
          organization_id: string
          recipient_user_id?: string | null
          sender_user_id: string
          work_order_id?: string | null
        }
        Update: {
          attachment_storage_path?: string | null
          body?: string
          channel_scope?: string
          created_at?: string
          id?: string
          organization_id?: string
          recipient_user_id?: string | null
          sender_user_id?: string
          work_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "team_messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_messages_recipient_user_id_fkey"
            columns: ["recipient_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_messages_sender_user_id_fkey"
            columns: ["sender_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_messages_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_surveys: {
        Row: {
          contract_id: string
          created_at: string
          feedback: string | null
          id: string
          organization_id: string
          period_label: string
          responded_at: string | null
          scheduled_send_at: string
          score: number | null
          sent_at: string | null
          status: string
          tenant_contact_id: string
        }
        ComputedFields: never
        Insert: {
          contract_id: string
          created_at?: string
          feedback?: string | null
          id?: string
          organization_id: string
          period_label: string
          responded_at?: string | null
          scheduled_send_at: string
          score?: number | null
          sent_at?: string | null
          status?: string
          tenant_contact_id: string
        }
        Update: {
          contract_id?: string
          created_at?: string
          feedback?: string | null
          id?: string
          organization_id?: string
          period_label?: string
          responded_at?: string | null
          scheduled_send_at?: string
          score?: number | null
          sent_at?: string | null
          status?: string
          tenant_contact_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_surveys_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_surveys_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_surveys_tenant_contact_id_fkey"
            columns: ["tenant_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          avatar_storage_path: string | null
          created_at: string
          email: string
          full_name: string
          id: string
          must_change_password: boolean
          password_changed_at: string | null
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_storage_path?: string | null
          created_at?: string
          email: string
          full_name: string
          id: string
          must_change_password?: boolean
          password_changed_at?: string | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_storage_path?: string | null
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          must_change_password?: boolean
          password_changed_at?: string | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      webhook_events: {
        Row: {
          error_message: string | null
          event_type: string | null
          external_event_id: string
          id: string
          organization_id: string | null
          payload: NonNullable<Json>
          processed_at: string | null
          processing_status: string
          provider: string
          received_at: string
          signature_valid: boolean
        }
        ComputedFields: never
        Insert: {
          error_message?: string | null
          event_type?: string | null
          external_event_id: string
          id?: string
          organization_id?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
          processing_status?: string
          provider: string
          received_at?: string
          signature_valid?: boolean
        }
        Update: {
          error_message?: string | null
          event_type?: string | null
          external_event_id?: string
          id?: string
          organization_id?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
          processing_status?: string
          provider?: string
          received_at?: string
          signature_valid?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "webhook_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      work_orders: {
        Row: {
          actual_cost: number | null
          assigned_member_id: string | null
          category: string
          charged_to: string
          completed_at: string | null
          contract_id: string | null
          created_at: string
          created_by: string | null
          currency: string
          description: string | null
          estimated_cost: number | null
          evidence_storage_paths: string[]
          id: string
          organization_id: string
          priority: string
          property_id: string
          reported_by_contact_id: string | null
          scheduled_for: string | null
          settled_in_entry_id: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          actual_cost?: number | null
          assigned_member_id?: string | null
          category?: string
          charged_to?: string
          completed_at?: string | null
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          estimated_cost?: number | null
          evidence_storage_paths?: string[]
          id?: string
          organization_id: string
          priority?: string
          property_id: string
          reported_by_contact_id?: string | null
          scheduled_for?: string | null
          settled_in_entry_id?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          actual_cost?: number | null
          assigned_member_id?: string | null
          category?: string
          charged_to?: string
          completed_at?: string | null
          contract_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          estimated_cost?: number | null
          evidence_storage_paths?: string[]
          id?: string
          organization_id?: string
          priority?: string
          property_id?: string
          reported_by_contact_id?: string | null
          scheduled_for?: string | null
          settled_in_entry_id?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_orders_assigned_member_id_fkey"
            columns: ["assigned_member_id"]
            isOneToOne: false
            referencedRelation: "organization_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_reported_by_contact_id_fkey"
            columns: ["reported_by_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_settled_in_entry_id_fkey"
            columns: ["settled_in_entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      user_belongs_to_org: { Args: { target_org_id: string }; Returns: boolean }
      user_can_manage_team: {
        Args: { target_org_id: string }
        Returns: boolean
      }
      user_is_org_owner: { Args: { target_org_id: string }; Returns: boolean }
      user_shares_org_with: {
        Args: { target_user_id: string }
        Returns: boolean
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
