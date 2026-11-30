export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      activity_log: {
        Row: {
          action: string;
          actor: string;
          at: string;
          details: NonNullable<Json>;
          device: string | null;
          id: number;
          restaurant_id: string | null;
          staff_id: string | null;
          staff_name: string | null;
          staff_role: string | null;
          target_id: string | null;
          target_label: string | null;
          target_type: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor: string;
          at?: string;
          details?: NonNullable<Json>;
          device?: string | null;
          id?: number;
          restaurant_id?: string | null;
          staff_id?: string | null;
          staff_name?: string | null;
          staff_role?: string | null;
          target_id?: string | null;
          target_label?: string | null;
          target_type: string;
        };
        Update: {
          action?: string;
          actor?: string;
          at?: string;
          details?: NonNullable<Json>;
          device?: string | null;
          id?: number;
          restaurant_id?: string | null;
          staff_id?: string | null;
          staff_name?: string | null;
          staff_role?: string | null;
          target_id?: string | null;
          target_label?: string | null;
          target_type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "activity_log_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_audit_log: {
        Row: {
          action: string;
          admin_email: string | null;
          admin_role: Database["public"]["Enums"]["platform_admin_role"] | null;
          admin_user_id: string | null;
          after: Json | null;
          before: Json | null;
          created_at: string;
          id: number;
          ip: unknown;
          reason: string | null;
          restaurant_id: string | null;
          restaurant_name: string | null;
          target_label: string | null;
          target_user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          admin_email?: string | null;
          admin_role?:
            Database["public"]["Enums"]["platform_admin_role"] | null;
          admin_user_id?: string | null;
          after?: Json | null;
          before?: Json | null;
          created_at?: string;
          id?: never;
          ip?: unknown;
          reason?: string | null;
          restaurant_id?: string | null;
          restaurant_name?: string | null;
          target_label?: string | null;
          target_user_id?: string | null;
        };
        Update: {
          action?: string;
          admin_email?: string | null;
          admin_role?:
            Database["public"]["Enums"]["platform_admin_role"] | null;
          admin_user_id?: string | null;
          after?: Json | null;
          before?: Json | null;
          created_at?: string;
          id?: never;
          ip?: unknown;
          reason?: string | null;
          restaurant_id?: string | null;
          restaurant_name?: string | null;
          target_label?: string | null;
          target_user_id?: string | null;
        };
        Relationships: [];
      };
      admin_login_attempts: {
        Row: {
          created_at: string;
          email: string | null;
          id: number;
          ip: unknown;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email?: string | null;
          id?: never;
          ip?: unknown;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          email?: string | null;
          id?: never;
          ip?: unknown;
          user_id?: string | null;
        };
        Relationships: [];
      };
      admin_notes: {
        Row: {
          admin_email: string;
          admin_user_id: string | null;
          body: string;
          created_at: string;
          id: string;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          admin_email: string;
          admin_user_id?: string | null;
          body: string;
          created_at?: string;
          id?: string;
          restaurant_id: string;
        };
        Update: {
          admin_email?: string;
          admin_user_id?: string | null;
          body?: string;
          created_at?: string;
          id?: string;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "admin_notes_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_settings: {
        Row: {
          base_url: string | null;
          enabled: boolean;
          id: boolean;
          key_host: string | null;
          key_last4: string | null;
          key_provider: string | null;
          key_secret_id: string | null;
          model: string | null;
          provider: string;
          updated_at: string;
          updated_by: string | null;
          ai_key_mismatch: boolean | null;
        };
        ComputedFields: "ai_key_mismatch";
        Insert: {
          base_url?: string | null;
          enabled?: boolean;
          id?: boolean;
          key_host?: string | null;
          key_last4?: string | null;
          key_provider?: string | null;
          key_secret_id?: string | null;
          model?: string | null;
          provider?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          base_url?: string | null;
          enabled?: boolean;
          id?: boolean;
          key_host?: string | null;
          key_last4?: string | null;
          key_provider?: string | null;
          key_secret_id?: string | null;
          model?: string | null;
          provider?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      bill_counters: {
        Row: {
          last_no: number;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          last_no?: number;
          restaurant_id: string;
        };
        Update: {
          last_no?: number;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bill_counters_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: true;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      bill_payments: {
        Row: {
          amount: number;
          bill_id: string;
          change: number | null;
          created_at: string;
          id: string;
          method: Database["public"]["Enums"]["payment_method"];
          position: number;
          received: number | null;
          recorded_by: string | null;
          restaurant_id: string;
          trx_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          bill_id: string;
          change?: number | null;
          created_at?: string;
          id?: string;
          method: Database["public"]["Enums"]["payment_method"];
          position?: number;
          received?: number | null;
          recorded_by?: string | null;
          restaurant_id: string;
          trx_id?: string | null;
        };
        Update: {
          amount?: number;
          bill_id?: string;
          change?: number | null;
          created_at?: string;
          id?: string;
          method?: Database["public"]["Enums"]["payment_method"];
          position?: number;
          received?: number | null;
          recorded_by?: string | null;
          restaurant_id?: string;
          trx_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bill_payments_bill_id_restaurant_id_fkey";
            columns: ["bill_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "bills";
            referencedColumns: ["id", "restaurant_id"];
          },
          {
            foreignKeyName: "bill_payments_recorded_by_fkey";
            columns: ["recorded_by"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id"];
          },
        ];
      };
      bills: {
        Row: {
          bill_no: number;
          closed_by: string | null;
          discount_amount: number;
          discount_by: string | null;
          discount_kind: string | null;
          discount_reason: string | null;
          discount_value: number | null;
          id: string;
          paid_at: string;
          request_id: string;
          restaurant_id: string;
          service_amount: number;
          service_rate_bp: number;
          session_id: string;
          subtotal: number;
          total: number;
          vat_amount: number;
          vat_inclusive: boolean;
          vat_rate_bp: number;
        };
        ComputedFields: never;
        Insert: {
          bill_no: number;
          closed_by?: string | null;
          discount_amount?: number;
          discount_by?: string | null;
          discount_kind?: string | null;
          discount_reason?: string | null;
          discount_value?: number | null;
          id?: string;
          paid_at?: string;
          request_id: string;
          restaurant_id: string;
          service_amount?: number;
          service_rate_bp?: number;
          session_id: string;
          subtotal: number;
          total: number;
          vat_amount?: number;
          vat_inclusive?: boolean;
          vat_rate_bp?: number;
        };
        Update: {
          bill_no?: number;
          closed_by?: string | null;
          discount_amount?: number;
          discount_by?: string | null;
          discount_kind?: string | null;
          discount_reason?: string | null;
          discount_value?: number | null;
          id?: string;
          paid_at?: string;
          request_id?: string;
          restaurant_id?: string;
          service_amount?: number;
          service_rate_bp?: number;
          session_id?: string;
          subtotal?: number;
          total?: number;
          vat_amount?: number;
          vat_inclusive?: boolean;
          vat_rate_bp?: number;
        };
        Relationships: [
          {
            foreignKeyName: "bills_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bills_discount_by_fkey";
            columns: ["discount_by"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bills_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bills_session_id_restaurant_id_fkey";
            columns: ["session_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "table_sessions";
            referencedColumns: ["id", "restaurant_id"];
          },
        ];
      };
      help_calls: {
        Row: {
          claimed_at: string | null;
          claimed_by: string | null;
          created_at: string;
          done_at: string | null;
          escalated_at: string | null;
          escalation_count: number;
          escalation_pushed_at: string | null;
          id: string;
          restaurant_id: string;
          session_id: string;
          status: Database["public"]["Enums"]["help_call_status"];
          table_id: string;
          type: Database["public"]["Enums"]["help_call_type"];
        };
        ComputedFields: never;
        Insert: {
          claimed_at?: string | null;
          claimed_by?: string | null;
          created_at?: string;
          done_at?: string | null;
          escalated_at?: string | null;
          escalation_count?: number;
          escalation_pushed_at?: string | null;
          id?: string;
          restaurant_id: string;
          session_id: string;
          status?: Database["public"]["Enums"]["help_call_status"];
          table_id: string;
          type: Database["public"]["Enums"]["help_call_type"];
        };
        Update: {
          claimed_at?: string | null;
          claimed_by?: string | null;
          created_at?: string;
          done_at?: string | null;
          escalated_at?: string | null;
          escalation_count?: number;
          escalation_pushed_at?: string | null;
          id?: string;
          restaurant_id?: string;
          session_id?: string;
          status?: Database["public"]["Enums"]["help_call_status"];
          table_id?: string;
          type?: Database["public"]["Enums"]["help_call_type"];
        };
        Relationships: [
          {
            foreignKeyName: "help_calls_claimed_by_fkey";
            columns: ["claimed_by"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "help_calls_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "help_calls_session_id_restaurant_id_fkey";
            columns: ["session_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "table_sessions";
            referencedColumns: ["id", "restaurant_id"];
          },
          {
            foreignKeyName: "help_calls_table_id_restaurant_id_fkey";
            columns: ["table_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "tables";
            referencedColumns: ["id", "restaurant_id"];
          },
        ];
      };
      menu_categories: {
        Row: {
          created_at: string;
          id: string;
          name_bn: string;
          name_en: string;
          restaurant_id: string;
          sort: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name_bn?: string;
          name_en: string;
          restaurant_id: string;
          sort?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          name_bn?: string;
          name_en?: string;
          restaurant_id?: string;
          sort?: number;
        };
        Relationships: [
          {
            foreignKeyName: "menu_categories_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_imports: {
        Row: {
          applied_at: string | null;
          applied_by: string | null;
          cache_read_tokens: number | null;
          cache_write_tokens: number | null;
          created_at: string;
          created_by: string | null;
          created_by_name: string;
          dishes_added: number | null;
          error: string | null;
          finished_at: string | null;
          id: string;
          image_paths: string[];
          input_tokens: number | null;
          model: string | null;
          output_tokens: number | null;
          provider: string | null;
          restaurant_id: string;
          result: Json | null;
          started_at: string | null;
          status: Database["public"]["Enums"]["menu_import_status"];
        };
        ComputedFields: never;
        Insert: {
          applied_at?: string | null;
          applied_by?: string | null;
          cache_read_tokens?: number | null;
          cache_write_tokens?: number | null;
          created_at?: string;
          created_by?: string | null;
          created_by_name: string;
          dishes_added?: number | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          image_paths: string[];
          input_tokens?: number | null;
          model?: string | null;
          output_tokens?: number | null;
          provider?: string | null;
          restaurant_id: string;
          result?: Json | null;
          started_at?: string | null;
          status?: Database["public"]["Enums"]["menu_import_status"];
        };
        Update: {
          applied_at?: string | null;
          applied_by?: string | null;
          cache_read_tokens?: number | null;
          cache_write_tokens?: number | null;
          created_at?: string;
          created_by?: string | null;
          created_by_name?: string;
          dishes_added?: number | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          image_paths?: string[];
          input_tokens?: number | null;
          model?: string | null;
          output_tokens?: number | null;
          provider?: string | null;
          restaurant_id?: string;
          result?: Json | null;
          started_at?: string | null;
          status?: Database["public"]["Enums"]["menu_import_status"];
        };
        Relationships: [
          {
            foreignKeyName: "menu_imports_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_imports_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_imports_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_items: {
        Row: {
          available: boolean;
          category_id: string;
          created_at: string;
          description_bn: string;
          description_en: string;
          id: string;
          name_bn: string;
          name_en: string;
          photo_path: string | null;
          price: number;
          restaurant_id: string;
          sort: number;
        };
        ComputedFields: never;
        Insert: {
          available?: boolean;
          category_id: string;
          created_at?: string;
          description_bn?: string;
          description_en?: string;
          id?: string;
          name_bn?: string;
          name_en: string;
          photo_path?: string | null;
          price: number;
          restaurant_id: string;
          sort?: number;
        };
        Update: {
          available?: boolean;
          category_id?: string;
          created_at?: string;
          description_bn?: string;
          description_en?: string;
          id?: string;
          name_bn?: string;
          name_en?: string;
          photo_path?: string | null;
          price?: number;
          restaurant_id?: string;
          sort?: number;
        };
        Relationships: [
          {
            foreignKeyName: "menu_items_category_id_restaurant_id_fkey";
            columns: ["category_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "menu_categories";
            referencedColumns: ["id", "restaurant_id"];
          },
          {
            foreignKeyName: "menu_items_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      option_groups: {
        Row: {
          created_at: string;
          id: string;
          item_id: string;
          max_select: number;
          min_select: number;
          name_bn: string;
          name_en: string;
          restaurant_id: string;
          sort: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          item_id: string;
          max_select?: number;
          min_select?: number;
          name_bn?: string;
          name_en: string;
          restaurant_id: string;
          sort?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          item_id?: string;
          max_select?: number;
          min_select?: number;
          name_bn?: string;
          name_en?: string;
          restaurant_id?: string;
          sort?: number;
        };
        Relationships: [
          {
            foreignKeyName: "option_groups_item_id_restaurant_id_fkey";
            columns: ["item_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id", "restaurant_id"];
          },
          {
            foreignKeyName: "option_groups_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      options: {
        Row: {
          created_at: string;
          group_id: string;
          id: string;
          name_bn: string;
          name_en: string;
          price_delta: number;
          restaurant_id: string;
          sort: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          group_id: string;
          id?: string;
          name_bn?: string;
          name_en: string;
          price_delta?: number;
          restaurant_id: string;
          sort?: number;
        };
        Update: {
          created_at?: string;
          group_id?: string;
          id?: string;
          name_bn?: string;
          name_en?: string;
          price_delta?: number;
          restaurant_id?: string;
          sort?: number;
        };
        Relationships: [
          {
            foreignKeyName: "options_group_id_restaurant_id_fkey";
            columns: ["group_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "option_groups";
            referencedColumns: ["id", "restaurant_id"];
          },
          {
            foreignKeyName: "options_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      order_counters: {
        Row: {
          last_no: number;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          last_no?: number;
          restaurant_id: string;
        };
        Update: {
          last_no?: number;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_counters_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: true;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      order_items: {
        Row: {
          id: string;
          item_id: string | null;
          line_total: number | null;
          name_snapshot_bn: string;
          name_snapshot_en: string;
          note: string;
          options_snapshot: NonNullable<Json>;
          order_id: string;
          qty: number;
          restaurant_id: string;
          sort: number;
          unit_price_snapshot: number;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          item_id?: string | null;
          line_total?: never;
          name_snapshot_bn?: string;
          name_snapshot_en: string;
          note?: string;
          options_snapshot?: NonNullable<Json>;
          order_id: string;
          qty: number;
          restaurant_id: string;
          sort?: number;
          unit_price_snapshot: number;
        };
        Update: {
          id?: string;
          item_id?: string | null;
          line_total?: never;
          name_snapshot_bn?: string;
          name_snapshot_en?: string;
          note?: string;
          options_snapshot?: NonNullable<Json>;
          order_id?: string;
          qty?: number;
          restaurant_id?: string;
          sort?: number;
          unit_price_snapshot?: number;
        };
        Relationships: [
          {
            foreignKeyName: "order_items_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_order_id_restaurant_id_fkey";
            columns: ["order_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id", "restaurant_id"];
          },
          {
            foreignKeyName: "order_items_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      orders: {
        Row: {
          accepted_at: string | null;
          eta_minutes: number | null;
          id: string;
          order_no: number;
          placed_at: string;
          placed_by: string | null;
          ready_at: string | null;
          reject_reason: string | null;
          rejected_at: string | null;
          request_id: string;
          restaurant_id: string;
          round_no: number;
          served_at: string | null;
          session_id: string;
          status: Database["public"]["Enums"]["order_status"];
          ticket_printed_at: string | null;
          ticket_printed_by: string | null;
          total: number;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          eta_minutes?: number | null;
          id?: string;
          order_no: number;
          placed_at?: string;
          placed_by?: string | null;
          ready_at?: string | null;
          reject_reason?: string | null;
          rejected_at?: string | null;
          request_id: string;
          restaurant_id: string;
          round_no: number;
          served_at?: string | null;
          session_id: string;
          status: Database["public"]["Enums"]["order_status"];
          ticket_printed_at?: string | null;
          ticket_printed_by?: string | null;
          total?: number;
        };
        Update: {
          accepted_at?: string | null;
          eta_minutes?: number | null;
          id?: string;
          order_no?: number;
          placed_at?: string;
          placed_by?: string | null;
          ready_at?: string | null;
          reject_reason?: string | null;
          rejected_at?: string | null;
          request_id?: string;
          restaurant_id?: string;
          round_no?: number;
          served_at?: string | null;
          session_id?: string;
          status?: Database["public"]["Enums"]["order_status"];
          ticket_printed_at?: string | null;
          ticket_printed_by?: string | null;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "orders_placed_by_fkey";
            columns: ["placed_by"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_session_id_restaurant_id_fkey";
            columns: ["session_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "table_sessions";
            referencedColumns: ["id", "restaurant_id"];
          },
        ];
      };
      parcel_counters: {
        Row: {
          day: string;
          last_no: number;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          day: string;
          last_no?: number;
          restaurant_id: string;
        };
        Update: {
          day?: string;
          last_no?: number;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "parcel_counters_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      plan_presets: {
        Row: {
          ai_imports_per_month: number;
          max_dishes: number;
          max_staff: number;
          max_tables: number;
          monthly_price: number | null;
          plan: Database["public"]["Enums"]["restaurant_plan"];
          qr_branding_removable: boolean;
          storage_mb: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          ai_imports_per_month: number;
          max_dishes: number;
          max_staff: number;
          max_tables: number;
          monthly_price?: number | null;
          plan: Database["public"]["Enums"]["restaurant_plan"];
          qr_branding_removable?: boolean;
          storage_mb: number;
          updated_at?: string;
        };
        Update: {
          ai_imports_per_month?: number;
          max_dishes?: number;
          max_staff?: number;
          max_tables?: number;
          monthly_price?: number | null;
          plan?: Database["public"]["Enums"]["restaurant_plan"];
          qr_branding_removable?: boolean;
          storage_mb?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      platform_admins: {
        Row: {
          created_at: string;
          last_login_at: string | null;
          role: Database["public"]["Enums"]["platform_admin_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          last_login_at?: string | null;
          role?: Database["public"]["Enums"]["platform_admin_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          last_login_at?: string | null;
          role?: Database["public"]["Enums"]["platform_admin_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      platform_settings: {
        Row: {
          banner_enabled: boolean;
          banner_text_en: string;
          id: boolean;
          renew_bkash: string;
          renew_phone: string;
          renew_whatsapp: string;
          signups_open: boolean;
          trial_days: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          banner_enabled?: boolean;
          banner_text_en?: string;
          id?: boolean;
          renew_bkash?: string;
          renew_phone?: string;
          renew_whatsapp?: string;
          signups_open?: boolean;
          trial_days?: number;
          updated_at?: string;
        };
        Update: {
          banner_enabled?: boolean;
          banner_text_en?: string;
          id?: boolean;
          renew_bkash?: string;
          renew_phone?: string;
          renew_whatsapp?: string;
          signups_open?: boolean;
          trial_days?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          id: string;
          last_success_at: string | null;
          p256dh: string;
          restaurant_id: string;
          staff_id: string;
        };
        ComputedFields: never;
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          id?: string;
          last_success_at?: string | null;
          p256dh: string;
          restaurant_id: string;
          staff_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          id?: string;
          last_success_at?: string | null;
          p256dh?: string;
          restaurant_id?: string;
          staff_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "push_subscriptions_staff_id_restaurant_id_fkey";
            columns: ["staff_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id", "restaurant_id"];
          },
        ];
      };
      restaurant_payment_methods: {
        Row: {
          account_number: string;
          account_type: string | null;
          enabled: boolean;
          method: Database["public"]["Enums"]["payment_method"];
          qr_path: string | null;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_number?: string;
          account_type?: string | null;
          enabled?: boolean;
          method: Database["public"]["Enums"]["payment_method"];
          qr_path?: string | null;
          restaurant_id: string;
        };
        Update: {
          account_number?: string;
          account_type?: string | null;
          enabled?: boolean;
          method?: Database["public"]["Enums"]["payment_method"];
          qr_path?: string | null;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "restaurant_payment_methods_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      restaurants: {
        Row: {
          ai_import_enabled: boolean;
          ai_imports_per_month: number;
          bill_address: string;
          bill_bin: string;
          bill_footer: string;
          bill_phone: string;
          confirm_first_order: boolean;
          created_at: string;
          currency: string;
          default_wait_minutes: number;
          id: string;
          logo_path: string | null;
          max_dishes: number;
          max_staff: number;
          max_tables: number;
          name: string;
          ordering_locked: boolean;
          ordering_paused: boolean;
          plan: Database["public"]["Enums"]["restaurant_plan"];
          qr_branding_removable: boolean;
          qr_style: Json | null;
          service_enabled: boolean;
          service_rate_bp: number;
          slug: string;
          staff_lang: string;
          status: Database["public"]["Enums"]["restaurant_status"];
          status_changed_at: string | null;
          status_reason: string | null;
          storage_mb: number;
          subscription_ends_on: string | null;
          subscription_kind:
            Database["public"]["Enums"]["subscription_kind"] | null;
          takeaway_qr_code: string;
          vat_enabled: boolean;
          vat_inclusive: boolean;
          vat_rate_bp: number;
        };
        ComputedFields: never;
        Insert: {
          ai_import_enabled?: boolean;
          ai_imports_per_month?: number;
          bill_address?: string;
          bill_bin?: string;
          bill_footer?: string;
          bill_phone?: string;
          confirm_first_order?: boolean;
          created_at?: string;
          currency?: string;
          default_wait_minutes?: number;
          id?: string;
          logo_path?: string | null;
          max_dishes?: number;
          max_staff?: number;
          max_tables?: number;
          name: string;
          ordering_locked?: boolean;
          ordering_paused?: boolean;
          plan?: Database["public"]["Enums"]["restaurant_plan"];
          qr_branding_removable?: boolean;
          qr_style?: Json | null;
          service_enabled?: boolean;
          service_rate_bp?: number;
          slug: string;
          staff_lang?: string;
          status?: Database["public"]["Enums"]["restaurant_status"];
          status_changed_at?: string | null;
          status_reason?: string | null;
          storage_mb?: number;
          subscription_ends_on?: string | null;
          subscription_kind?:
            Database["public"]["Enums"]["subscription_kind"] | null;
          takeaway_qr_code?: string;
          vat_enabled?: boolean;
          vat_inclusive?: boolean;
          vat_rate_bp?: number;
        };
        Update: {
          ai_import_enabled?: boolean;
          ai_imports_per_month?: number;
          bill_address?: string;
          bill_bin?: string;
          bill_footer?: string;
          bill_phone?: string;
          confirm_first_order?: boolean;
          created_at?: string;
          currency?: string;
          default_wait_minutes?: number;
          id?: string;
          logo_path?: string | null;
          max_dishes?: number;
          max_staff?: number;
          max_tables?: number;
          name?: string;
          ordering_locked?: boolean;
          ordering_paused?: boolean;
          plan?: Database["public"]["Enums"]["restaurant_plan"];
          qr_branding_removable?: boolean;
          qr_style?: Json | null;
          service_enabled?: boolean;
          service_rate_bp?: number;
          slug?: string;
          staff_lang?: string;
          status?: Database["public"]["Enums"]["restaurant_status"];
          status_changed_at?: string | null;
          status_reason?: string | null;
          storage_mb?: number;
          subscription_ends_on?: string | null;
          subscription_kind?:
            Database["public"]["Enums"]["subscription_kind"] | null;
          takeaway_qr_code?: string;
          vat_enabled?: boolean;
          vat_inclusive?: boolean;
          vat_rate_bp?: number;
        };
        Relationships: [];
      };
      staff: {
        Row: {
          active: boolean;
          created_at: string;
          id: string;
          is_owner: boolean;
          lang: string | null;
          must_change_password: boolean;
          name: string;
          on_shift: boolean;
          phone: string | null;
          restaurant_id: string;
          role: Database["public"]["Enums"]["staff_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          id?: string;
          is_owner?: boolean;
          lang?: string | null;
          must_change_password?: boolean;
          name: string;
          on_shift?: boolean;
          phone?: string | null;
          restaurant_id: string;
          role: Database["public"]["Enums"]["staff_role"];
          user_id: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          id?: string;
          is_owner?: boolean;
          lang?: string | null;
          must_change_password?: boolean;
          name?: string;
          on_shift?: boolean;
          phone?: string | null;
          restaurant_id?: string;
          role?: Database["public"]["Enums"]["staff_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      subscription_payments: {
        Row: {
          amount: number;
          created_at: string;
          id: string;
          method: Database["public"]["Enums"]["subscription_payment_method"];
          note: string | null;
          paid_on: string;
          period_id: string;
          recorded_by: string | null;
          reference: string | null;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          id?: string;
          method: Database["public"]["Enums"]["subscription_payment_method"];
          note?: string | null;
          paid_on: string;
          period_id: string;
          recorded_by?: string | null;
          reference?: string | null;
          restaurant_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          id?: string;
          method?: Database["public"]["Enums"]["subscription_payment_method"];
          note?: string | null;
          paid_on?: string;
          period_id?: string;
          recorded_by?: string | null;
          reference?: string | null;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subscription_payments_period_id_restaurant_id_fkey";
            columns: ["period_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "subscription_periods";
            referencedColumns: ["id", "restaurant_id"];
          },
          {
            foreignKeyName: "subscription_payments_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      subscription_periods: {
        Row: {
          created_at: string;
          created_by: string | null;
          ends_on: string;
          id: string;
          kind: Database["public"]["Enums"]["subscription_kind"];
          monthly_price: number | null;
          note: string | null;
          plan: Database["public"]["Enums"]["restaurant_plan"];
          restaurant_id: string;
          starts_on: string;
          subscription_period_json: Json | null;
        };
        ComputedFields: "subscription_period_json";
        Insert: {
          created_at?: string;
          created_by?: string | null;
          ends_on: string;
          id?: string;
          kind: Database["public"]["Enums"]["subscription_kind"];
          monthly_price?: number | null;
          note?: string | null;
          plan: Database["public"]["Enums"]["restaurant_plan"];
          restaurant_id: string;
          starts_on: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          ends_on?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["subscription_kind"];
          monthly_price?: number | null;
          note?: string | null;
          plan?: Database["public"]["Enums"]["restaurant_plan"];
          restaurant_id?: string;
          starts_on?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subscription_periods_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      table_sessions: {
        Row: {
          closed_at: string | null;
          closed_by: string | null;
          confirmed_at: string | null;
          customer_name: string | null;
          customer_phone: string | null;
          discount_by: string | null;
          discount_kind: string | null;
          discount_reason: string | null;
          discount_value: number | null;
          guest_device: string | null;
          guest_token: string | null;
          handed_over_at: string | null;
          id: string;
          kind: Database["public"]["Enums"]["tab_kind"];
          opened_at: string;
          paid: boolean;
          parcel_day: string | null;
          parcel_no: number | null;
          pickup_at: string | null;
          restaurant_id: string;
          status: Database["public"]["Enums"]["session_status"];
          table_id: string | null;
          unpaid_reason: string | null;
        };
        ComputedFields: never;
        Insert: {
          closed_at?: string | null;
          closed_by?: string | null;
          confirmed_at?: string | null;
          customer_name?: string | null;
          customer_phone?: string | null;
          discount_by?: string | null;
          discount_kind?: string | null;
          discount_reason?: string | null;
          discount_value?: number | null;
          guest_device?: string | null;
          guest_token?: string | null;
          handed_over_at?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["tab_kind"];
          opened_at?: string;
          paid?: boolean;
          parcel_day?: string | null;
          parcel_no?: number | null;
          pickup_at?: string | null;
          restaurant_id: string;
          status?: Database["public"]["Enums"]["session_status"];
          table_id?: string | null;
          unpaid_reason?: string | null;
        };
        Update: {
          closed_at?: string | null;
          closed_by?: string | null;
          confirmed_at?: string | null;
          customer_name?: string | null;
          customer_phone?: string | null;
          discount_by?: string | null;
          discount_kind?: string | null;
          discount_reason?: string | null;
          discount_value?: number | null;
          guest_device?: string | null;
          guest_token?: string | null;
          handed_over_at?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["tab_kind"];
          opened_at?: string;
          paid?: boolean;
          parcel_day?: string | null;
          parcel_no?: number | null;
          pickup_at?: string | null;
          restaurant_id?: string;
          status?: Database["public"]["Enums"]["session_status"];
          table_id?: string | null;
          unpaid_reason?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "table_sessions_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "table_sessions_discount_by_fkey";
            columns: ["discount_by"];
            isOneToOne: false;
            referencedRelation: "staff";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "table_sessions_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "table_sessions_table_id_restaurant_id_fkey";
            columns: ["table_id", "restaurant_id"];
            isOneToOne: false;
            referencedRelation: "tables";
            referencedColumns: ["id", "restaurant_id"];
          },
        ];
      };
      tables: {
        Row: {
          active: boolean;
          created_at: string;
          id: string;
          label: string;
          qr_code: string;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          id?: string;
          label: string;
          qr_code?: string;
          restaurant_id: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          id?: string;
          label?: string;
          qr_code?: string;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tables_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      upload_log: {
        Row: {
          created_at: string;
          id: number;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: never;
          restaurant_id: string;
        };
        Update: {
          created_at?: string;
          id?: never;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "upload_log_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      usage_daily: {
        Row: {
          actor_key: string;
          day: string;
          events: number;
          kind: string;
          name: string;
          restaurant_id: string;
          staff_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_key: string;
          day: string;
          events?: number;
          kind: string;
          name: string;
          restaurant_id: string;
          staff_id?: string | null;
        };
        Update: {
          actor_key?: string;
          day?: string;
          events?: number;
          kind?: string;
          name?: string;
          restaurant_id?: string;
          staff_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "usage_daily_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      usage_events: {
        Row: {
          actor: string;
          at: string;
          device: string | null;
          guest_session_id: string | null;
          id: number;
          kind: string;
          name: string;
          path: string;
          props: NonNullable<Json>;
          restaurant_id: string | null;
          rolled_up: boolean;
          staff_id: string | null;
          staff_role: string | null;
          visit_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor: string;
          at?: string;
          device?: string | null;
          guest_session_id?: string | null;
          id?: number;
          kind: string;
          name: string;
          path: string;
          props?: NonNullable<Json>;
          restaurant_id?: string | null;
          rolled_up?: boolean;
          staff_id?: string | null;
          staff_role?: string | null;
          visit_id: string;
        };
        Update: {
          actor?: string;
          at?: string;
          device?: string | null;
          guest_session_id?: string | null;
          id?: number;
          kind?: string;
          name?: string;
          path?: string;
          props?: NonNullable<Json>;
          restaurant_id?: string | null;
          rolled_up?: boolean;
          staff_id?: string | null;
          staff_role?: string | null;
          visit_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "usage_events_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_order: {
        Args: { p_eta_minutes?: number; p_order_id: string };
        Returns: undefined;
      };
      acting_staff_id: {
        Args: {
          p_restaurant_id: string;
          p_roles: Database["public"]["Enums"]["staff_role"][];
        };
        Returns: string;
      };
      activity_resolve_actor: {
        Args: {
          p_default_actor?: string;
          p_fallback_staff_id?: string;
          p_restaurant_id: string;
        };
        Returns: {
          actor: string;
          staff_id: string;
          staff_name: string;
          staff_role: string;
        }[];
      };
      activity_tab_label: { Args: { p_session_id: string }; Returns: string };
      admin_action_role: { Args: { p_action: string }; Returns: string };
      admin_activity_feed: {
        Args: {
          p_action?: string;
          p_from?: string;
          p_page?: number;
          p_page_size?: number;
          p_restaurant_id?: string;
          p_search?: string;
          p_staff_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      admin_actor: {
        Args: { p_admin_id: string; p_owner_only: boolean };
        Returns: {
          created_at: string;
          last_login_at: string | null;
          role: Database["public"]["Enums"]["platform_admin_role"];
          user_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "platform_admins";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      admin_add_note: {
        Args: {
          p_admin_id: string;
          p_body: string;
          p_ip?: unknown;
          p_restaurant_id: string;
        };
        Returns: undefined;
      };
      admin_assign_plan: {
        Args: {
          p_admin_id: string;
          p_ends_on?: string;
          p_ip?: unknown;
          p_kind: string;
          p_monthly_price?: number;
          p_months?: number;
          p_note?: string;
          p_payment?: Json;
          p_plan: string;
          p_restaurant_id: string;
          p_starts_on: string;
        };
        Returns: string;
      };
      admin_attention: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          limit_kind: string;
          max: number;
          name: string;
          rank: number;
          reason: string;
          restaurant_id: string;
          used: number;
        }[];
      };
      admin_audit_entries: {
        Args: {
          p_action?: string;
          p_admin_user_id?: string;
          p_from?: string;
          p_page?: number;
          p_page_size?: number;
          p_restaurant_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      admin_begin_restaurant_delete: {
        Args: {
          p_admin_id: string;
          p_confirm_name: string;
          p_ip?: unknown;
          p_reason: string;
          p_restaurant_id: string;
        };
        Returns: Json;
      };
      admin_check_reason: { Args: { p_reason: string }; Returns: string };
      admin_clear_ai_key: {
        Args: { p_admin_id: string; p_ip?: unknown; p_reason: string };
        Returns: undefined;
      };
      admin_compare_restaurants: {
        Args: { p_from: string; p_to: string };
        Returns: Json;
      };
      admin_correct_subscription_payment: {
        Args: {
          p_admin_id: string;
          p_amount: number;
          p_ip?: unknown;
          p_method: string;
          p_payment_id: string;
          p_reason: string;
          p_reference?: string;
        };
        Returns: undefined;
      };
      admin_end_subscription: {
        Args: {
          p_admin_id: string;
          p_ip?: unknown;
          p_reason: string;
          p_restaurant_id: string;
        };
        Returns: undefined;
      };
      admin_extend_subscription: {
        Args: {
          p_admin_id: string;
          p_days?: number;
          p_ends_on?: string;
          p_ip?: unknown;
          p_months?: number;
          p_reason: string;
          p_restaurant_id: string;
        };
        Returns: string;
      };
      admin_finish_restaurant_delete: {
        Args: {
          p_admin_id: string;
          p_ip?: unknown;
          p_reason: string;
          p_restaurant_id: string;
        };
        Returns: undefined;
      };
      admin_flag_staff_password_reset: {
        Args: {
          p_admin_id: string;
          p_ip?: unknown;
          p_reason: string;
          p_staff_id: string;
        };
        Returns: undefined;
      };
      admin_get_plans: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_get_settings: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_list_admins: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_list_restaurants: {
        Args: {
          p_page?: number;
          p_page_size?: number;
          p_phone?: string;
          p_plan?: string;
          p_search?: string;
          p_sort?: string;
          p_status?: string;
          p_subscription?: string;
        };
        Returns: Json;
      };
      admin_login_blocked: {
        Args: { p_email: string; p_ip?: string };
        Returns: boolean;
      };
      admin_orphan_objects: {
        Args: { p_admin_id: string; p_limit?: number };
        Returns: Json;
      };
      admin_overview: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_overview_base: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_person_activity: {
        Args: { p_restaurant_id: string; p_staff_id: string };
        Returns: Json;
      };
      admin_record: {
        Args: {
          p_action: string;
          p_admin_id: string;
          p_after?: Json;
          p_before?: Json;
          p_ip?: unknown;
          p_reason?: string;
          p_restaurant_id?: string;
          p_target_label?: string;
          p_target_user_id?: string;
        };
        Returns: undefined;
      };
      admin_record_cli: {
        Args: {
          p_action: string;
          p_after?: Json;
          p_target_label: string;
          p_target_user_id: string;
        };
        Returns: undefined;
      };
      admin_record_failed_login: {
        Args: { p_email: string; p_ip?: unknown; p_stage: string };
        Returns: boolean;
      };
      admin_record_history: {
        Args: {
          p_restaurant_id: string;
          p_target_id: string;
          p_target_type: string;
        };
        Returns: Json;
      };
      admin_record_login: {
        Args: { p_admin_id: string; p_ip?: unknown };
        Returns: undefined;
      };
      admin_record_subscription_payment: {
        Args: {
          p_admin_id: string;
          p_amount: number;
          p_ip?: unknown;
          p_method: string;
          p_note?: string;
          p_paid_on?: string;
          p_period_id: string;
          p_reference?: string;
        };
        Returns: string;
      };
      admin_restaurant_detail: {
        Args: { p_restaurant_id: string };
        Returns: Json;
      };
      admin_restaurant_detail_base: {
        Args: { p_restaurant_id: string };
        Returns: Json;
      };
      admin_restaurant_people: {
        Args: { p_restaurant_id: string };
        Returns: Json;
      };
      admin_restaurant_stats: {
        Args: { p_from: string; p_restaurant_id: string; p_to: string };
        Returns: Json;
      };
      admin_restaurant_subscription: {
        Args: { p_restaurant_id: string };
        Returns: Json;
      };
      admin_restaurant_usage: {
        Args: { p_from: string; p_restaurant_id: string; p_to: string };
        Returns: Json;
      };
      admin_revoke_user_sessions: {
        Args: {
          p_admin_id: string;
          p_ip?: unknown;
          p_reason: string;
          p_user_id: string;
        };
        Returns: number;
      };
      admin_session_alive: { Args: { p_session_id: string }; Returns: boolean };
      admin_set_ai_key: {
        Args: {
          p_admin_id: string;
          p_ip?: unknown;
          p_key: string;
          p_reason: string;
        };
        Returns: undefined;
      };
      admin_set_ai_settings: {
        Args: {
          p_admin_id: string;
          p_base_url: string;
          p_enabled: boolean;
          p_ip?: unknown;
          p_model: string;
          p_provider: string;
          p_reason: string;
        };
        Returns: undefined;
      };
      admin_set_plan_preset: {
        Args: {
          p_admin_id: string;
          p_ai_imports_per_month: number;
          p_ip?: unknown;
          p_max_dishes: number;
          p_max_staff: number;
          p_max_tables: number;
          p_monthly_price?: number;
          p_plan: string;
          p_qr_branding_removable: boolean;
          p_reason: string;
          p_storage_mb: number;
        };
        Returns: undefined;
      };
      admin_set_restaurant_features: {
        Args: {
          p_admin_id: string;
          p_ai_import_enabled: boolean;
          p_ip?: unknown;
          p_ordering_locked: boolean;
          p_reason: string;
          p_restaurant_id: string;
        };
        Returns: undefined;
      };
      admin_set_restaurant_limits: {
        Args: {
          p_admin_id: string;
          p_ai_imports_per_month: number;
          p_ip?: unknown;
          p_max_dishes: number;
          p_max_staff: number;
          p_max_tables: number;
          p_plan: string;
          p_reason: string;
          p_restaurant_id: string;
          p_storage_mb: number;
        };
        Returns: undefined;
      };
      admin_set_restaurant_status: {
        Args: {
          p_admin_id: string;
          p_ip?: unknown;
          p_reason: string;
          p_restaurant_id: string;
          p_status: string;
        };
        Returns: undefined;
      };
      admin_set_staff_active: {
        Args: {
          p_active: boolean;
          p_admin_id: string;
          p_ip?: unknown;
          p_reason: string;
          p_staff_id: string;
        };
        Returns: string;
      };
      admin_set_subscription_settings: {
        Args: {
          p_admin_id: string;
          p_ip?: unknown;
          p_reason: string;
          p_renew_bkash: string;
          p_renew_phone: string;
          p_renew_whatsapp: string;
          p_trial_days: number;
        };
        Returns: undefined;
      };
      admin_sign_out_restaurant: {
        Args: {
          p_admin_id: string;
          p_ip?: unknown;
          p_reason: string;
          p_restaurant_id: string;
        };
        Returns: number;
      };
      admin_staff_target: {
        Args: { p_admin_id: string; p_purpose: string; p_staff_id: string };
        Returns: Json;
      };
      admin_start_trial: {
        Args: {
          p_admin_id: string;
          p_days: number;
          p_ip?: unknown;
          p_note?: string;
          p_restaurant_id: string;
        };
        Returns: string;
      };
      admin_update_restaurant_profile: {
        Args: {
          p_admin_id: string;
          p_ip?: unknown;
          p_name: string;
          p_owner_name: string;
          p_reason: string;
          p_restaurant_id: string;
          p_slug: string;
        };
        Returns: undefined;
      };
      admin_update_settings: {
        Args: {
          p_admin_id: string;
          p_banner_enabled: boolean;
          p_banner_text_en: string;
          p_ip?: unknown;
          p_reason: string;
          p_signups_open: boolean;
        };
        Returns: undefined;
      };
      ai_import_allowed: {
        Args: { p_restaurant_id: string };
        Returns: boolean;
      };
      ai_import_ready: { Args: Record<PropertyKey, never>; Returns: Json };
      ai_imports_this_month: {
        Args: { p_restaurant_id: string };
        Returns: number;
      };
      ai_key_host: {
        Args: { p_base_url: string; p_provider: string };
        Returns: string;
      };
      ai_key_mismatch: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["ai_settings"]["Row"],
            Database["public"]["Tables"]["ai_settings"]["ComputedFields"]
          >;
        };
        Returns: boolean;
      };
      ai_runtime_config: { Args: Record<PropertyKey, never>; Returns: Json };
      ai_settings_audit: { Args: Record<PropertyKey, never>; Returns: Json };
      app_use_summary: {
        Args: { p_from: string; p_restaurant_id: string; p_to: string };
        Returns: Json;
      };
      apply_menu_import: {
        Args: { p_import_id: string; p_payload: Json };
        Returns: Json;
      };
      apply_plan_preset: {
        Args: {
          p_plan: Database["public"]["Enums"]["restaurant_plan"];
          p_restaurant_id: string;
        };
        Returns: undefined;
      };
      bill_figures: { Args: { p_session_id: string }; Returns: Json };
      call_help: { Args: { p_code: string; p_type: string }; Returns: Json };
      can_upload_menu_image: { Args: { p_name: string }; Returns: boolean };
      can_upload_menu_import: { Args: { p_name: string }; Returns: boolean };
      claim_help_call: { Args: { p_call_id: string }; Returns: undefined };
      claim_kitchen_ticket: {
        Args: { p_device_id: string; p_order_id: string };
        Returns: boolean;
      };
      claim_menu_import: { Args: { p_import_id: string }; Returns: Json };
      clear_must_change_password: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      close_parcel_unpaid: {
        Args: { p_reason: string; p_session_id: string };
        Returns: undefined;
      };
      close_session: { Args: { p_session_id: string }; Returns: undefined };
      close_session_unpaid: {
        Args: { p_session_id: string };
        Returns: undefined;
      };
      close_session_walkout: {
        Args: { p_reason: string; p_session_id: string };
        Returns: undefined;
      };
      close_stale_parcels: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      complete_help_call: { Args: { p_call_id: string }; Returns: undefined };
      confirm_order: { Args: { p_order_id: string }; Returns: undefined };
      create_dish_with_options: {
        Args: { p_dish: Json; p_groups: Json; p_restaurant_id: string };
        Returns: string;
      };
      create_menu_import: {
        Args: { p_image_paths: string[]; p_restaurant_id: string };
        Returns: string;
      };
      create_restaurant_with_manager: {
        Args: {
          p_manager_name: string;
          p_restaurant_name: string;
          p_slug: string;
        };
        Returns: string;
      };
      delete_push_subscription: {
        Args: { p_endpoint: string };
        Returns: undefined;
      };
      dhaka_today: { Args: Record<PropertyKey, never>; Returns: string };
      discard_menu_import: { Args: { p_import_id: string }; Returns: string[] };
      escalate_help_calls: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      finish_menu_import: {
        Args: {
          p_error?: string;
          p_import_id: string;
          p_result?: Json;
          p_usage?: Json;
        };
        Returns: boolean;
      };
      get_active_help_calls: {
        Args: { p_restaurant_id: string };
        Returns: Json;
      };
      get_bill_by_qr: { Args: { p_code: string }; Returns: Json };
      get_bill_for_print: { Args: { p_session_id: string }; Returns: Json };
      get_bill_preview: { Args: { p_session_id: string }; Returns: Json };
      get_counter_by_qr: {
        Args: { p_code: string };
        Returns: {
          restaurant_name: string;
          restaurant_status: Database["public"]["Enums"]["restaurant_status"];
        }[];
      };
      get_menu_by_counter_qr: { Args: { p_code: string }; Returns: Json };
      get_menu_by_counter_qr_base: { Args: { p_code: string }; Returns: Json };
      get_menu_by_qr: { Args: { p_code: string }; Returns: Json };
      get_menu_by_qr_base: { Args: { p_code: string }; Returns: Json };
      get_menu_import_quota: {
        Args: { p_restaurant_id: string };
        Returns: Json;
      };
      get_my_subscription: { Args: { p_restaurant_id: string }; Returns: Json };
      get_open_tabs: { Args: { p_restaurant_id: string }; Returns: Json };
      get_parcel_by_token: { Args: { p_token: string }; Returns: Json };
      get_public_settings: { Args: Record<PropertyKey, never>; Returns: Json };
      get_staff_menu: { Args: { p_restaurant_id: string }; Returns: Json };
      get_storage_usage: { Args: { p_restaurant_id: string }; Returns: Json };
      get_tab_by_qr: { Args: { p_code: string }; Returns: Json };
      get_table_by_qr: {
        Args: { p_code: string };
        Returns: {
          ordering_paused: boolean;
          restaurant_id: string;
          restaurant_name: string;
          restaurant_status: Database["public"]["Enums"]["restaurant_status"];
          table_id: string;
          table_label: string;
        }[];
      };
      get_today_overview: { Args: { p_restaurant_id: string }; Returns: Json };
      hand_over_parcel: { Args: { p_session_id: string }; Returns: Json };
      ingest_usage_events: {
        Args: {
          p_actor: string;
          p_device?: string;
          p_events: Json;
          p_guest_session_id?: string;
          p_restaurant_id: string;
          p_staff_id?: string;
          p_staff_role?: string;
          p_visit_id: string;
        };
        Returns: number;
      };
      insert_order_lines: {
        Args: { p_order_id: string; p_priced: Json; p_restaurant_id: string };
        Returns: undefined;
      };
      is_manager_of: { Args: { r: string }; Returns: boolean };
      is_member_of: { Args: { r: string }; Returns: boolean };
      is_staff_of: { Args: { r: string }; Returns: boolean };
      join_or_open_tab: {
        Args: { p_restaurant_id: string; p_table_id: string };
        Returns: string;
      };
      manages_storage_folder: { Args: { p_name: string }; Returns: boolean };
      mark_order_ready: { Args: { p_order_id: string }; Returns: undefined };
      mark_order_served: { Args: { p_order_id: string }; Returns: undefined };
      menu_categories_json: {
        Args: { p_restaurant_id: string };
        Returns: Json;
      };
      menu_import_money_ok: { Args: { p: Json }; Returns: boolean };
      menu_import_paths_ok: {
        Args: { p_paths: string[]; p_restaurant_id: string };
        Returns: boolean;
      };
      menu_import_payload_ok: { Args: { p: Json }; Returns: boolean };
      menu_import_stale_objects: {
        Args: { p_restaurant_id: string };
        Returns: string[];
      };
      menu_import_text_ok: {
        Args: { p: Json; p_max: number; p_min: number };
        Returns: boolean;
      };
      next_parcel_no: {
        Args: { p_at?: string; p_restaurant_id: string };
        Returns: number;
      };
      order_json: { Args: { p_order_id: string }; Returns: Json };
      order_push_context: { Args: { p_order_id: string }; Returns: Json };
      pay_bill: {
        Args: { p_payments: Json; p_request_id: string; p_session_id: string };
        Returns: Json;
      };
      payment_methods_of: { Args: { p_restaurant_id: string }; Returns: Json };
      place_order: {
        Args: { p_code: string; p_lines: Json; p_request_id: string };
        Returns: Json;
      };
      place_staff_order: {
        Args: {
          p_customer_name?: string;
          p_customer_phone?: string;
          p_lines: Json;
          p_pickup_time?: string;
          p_request_id: string;
          p_restaurant_id: string;
          p_session_id?: string;
          p_table_id?: string;
        };
        Returns: Json;
      };
      place_takeaway_order: {
        Args: {
          p_code: string;
          p_device: string;
          p_lines: Json;
          p_name: string;
          p_phone: string;
          p_request_id: string;
        };
        Returns: Json;
      };
      priced_order_lines: {
        Args: { p_lines: Json; p_restaurant_id: string };
        Returns: Json;
      };
      push_recipients: {
        Args: { p_audience: string; p_restaurant_id: string };
        Returns: Json;
      };
      record_activity: {
        Args: {
          p_action?: string;
          p_actor: string;
          p_details?: Json;
          p_device?: string;
          p_restaurant_id: string;
          p_staff_id?: string;
          p_staff_name?: string;
          p_staff_role?: string;
          p_target_id?: string;
          p_target_label?: string;
          p_target_type?: string;
        };
        Returns: undefined;
      };
      reject_order: {
        Args: { p_order_id: string; p_reason: string };
        Returns: undefined;
      };
      reset_shifts: { Args: Record<PropertyKey, never>; Returns: number };
      restaurant_usage: {
        Args: { p_restaurant_id: string };
        Returns: {
          dishes: number;
          restaurant_id: string;
          staff: number;
          storage_bytes: number;
          tables: number;
        }[];
      };
      revoke_staff_sessions: { Args: { p_staff_id: string }; Returns: number };
      rollup_and_prune_activity: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      round_div: { Args: { d: number; n: number }; Returns: number };
      run_help_call_escalation: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      sales_daily: {
        Args: { p_from: string; p_restaurant_id: string; p_to: string };
        Returns: Json;
      };
      sales_monthly: {
        Args: { p_months: number; p_restaurant_id: string; p_until: string };
        Returns: Json;
      };
      sales_summary: {
        Args: { p_from: string; p_restaurant_id: string; p_to: string };
        Returns: Json;
      };
      save_payment_method: {
        Args: {
          p_account_number: string;
          p_account_type: string;
          p_enabled: boolean;
          p_method: string;
          p_qr_path: string;
          p_restaurant_id: string;
        };
        Returns: undefined;
      };
      save_push_subscription: {
        Args: { p_auth: string; p_endpoint: string; p_p256dh: string };
        Returns: undefined;
      };
      save_qr_style: {
        Args: { p_restaurant_id: string; p_style: Json };
        Returns: undefined;
      };
      set_bill_discount: {
        Args: {
          p_kind: string;
          p_reason: string;
          p_session_id: string;
          p_value: number;
        };
        Returns: Json;
      };
      set_dish_available: {
        Args: { p_available: boolean; p_item_id: string };
        Returns: undefined;
      };
      set_my_language: { Args: { p_lang: string }; Returns: undefined };
      set_my_on_shift: { Args: { p_on_shift: boolean }; Returns: undefined };
      storage_used_bytes: {
        Args: { p_restaurant_id: string };
        Returns: number;
      };
      subscription_allows_orders: {
        Args: { p_restaurant_id: string };
        Returns: boolean;
      };
      subscription_payment_insert: {
        Args: {
          p_admin_id: string;
          p_payment: Json;
          p_period_id: string;
          p_restaurant_id: string;
        };
        Returns: string;
      };
      subscription_period_json: {
        Args: {
          p: Omit<
            Database["public"]["Tables"]["subscription_periods"]["Row"],
            Database["public"]["Tables"]["subscription_periods"]["ComputedFields"]
          >;
        };
        Returns: Json;
      };
      subscription_phase: {
        Args: { p_ends_on: string; p_today: string };
        Returns: string;
      };
      take_escalations: { Args: Record<PropertyKey, never>; Returns: Json };
      take_upload_slot: { Args: { p_restaurant_id: string }; Returns: boolean };
      write_activity: {
        Args: {
          p_action: string;
          p_actor: string;
          p_details?: Json;
          p_device?: string;
          p_restaurant_id: string;
          p_staff_id: string;
          p_staff_name: string;
          p_staff_role: string;
          p_target_id: string;
          p_target_label: string;
          p_target_type: string;
        };
        Returns: undefined;
      };
      write_admin_audit: {
        Args: {
          p_action: string;
          p_admin: Omit<
            Database["public"]["Tables"]["platform_admins"]["Row"],
            Database["public"]["Tables"]["platform_admins"]["ComputedFields"]
          >;
          p_after: Json;
          p_before: Json;
          p_ip: unknown;
          p_reason: string;
          p_restaurant_id: string;
          p_target_label: string;
          p_target_user_id: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      help_call_status: "open" | "claimed" | "done" | "cancelled";
      help_call_type: "waiter" | "bill" | "water";
      menu_import_status:
        "pending" | "processing" | "ready" | "failed" | "applied" | "discarded";
      order_status:
        | "pending_confirm"
        | "placed"
        | "accepted"
        | "ready"
        | "served"
        | "rejected";
      payment_method:
        "cash" | "card" | "bkash" | "nagad" | "rocket" | "upay" | "bangla_qr";
      platform_admin_role: "owner" | "support";
      restaurant_plan:
        "free" | "pro" | "custom" | "trial" | "starter" | "standard";
      restaurant_status: "active" | "suspended" | "closed";
      session_status: "open" | "closed";
      staff_role: "manager" | "kitchen" | "waiter";
      subscription_kind: "trial" | "paid" | "complimentary";
      subscription_payment_method:
        | "cash"
        | "bkash"
        | "nagad"
        | "rocket"
        | "bank_transfer"
        | "card"
        | "other";
      tab_kind: "table" | "takeaway";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      help_call_status: ["open", "claimed", "done", "cancelled"],
      help_call_type: ["waiter", "bill", "water"],
      menu_import_status: [
        "pending",
        "processing",
        "ready",
        "failed",
        "applied",
        "discarded",
      ],
      order_status: [
        "pending_confirm",
        "placed",
        "accepted",
        "ready",
        "served",
        "rejected",
      ],
      payment_method: [
        "cash",
        "card",
        "bkash",
        "nagad",
        "rocket",
        "upay",
        "bangla_qr",
      ],
      platform_admin_role: ["owner", "support"],
      restaurant_plan: [
        "free",
        "pro",
        "custom",
        "trial",
        "starter",
        "standard",
      ],
      restaurant_status: ["active", "suspended", "closed"],
      session_status: ["open", "closed"],
      staff_role: ["manager", "kitchen", "waiter"],
      subscription_kind: ["trial", "paid", "complimentary"],
      subscription_payment_method: [
        "cash",
        "bkash",
        "nagad",
        "rocket",
        "bank_transfer",
        "card",
        "other",
      ],
      tab_kind: ["table", "takeaway"],
    },
  },
} as const;
