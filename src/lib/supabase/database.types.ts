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
      platform_admins: {
        Row: {
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          user_id: string;
        };
        Update: {
          user_id?: string;
        };
        Relationships: [];
      };
      restaurants: {
        Row: {
          confirm_first_order: boolean;
          created_at: string;
          currency: string;
          default_wait_minutes: number;
          id: string;
          logo_path: string | null;
          name: string;
          ordering_paused: boolean;
          slug: string;
          status: Database["public"]["Enums"]["restaurant_status"];
        };
        ComputedFields: never;
        Insert: {
          confirm_first_order?: boolean;
          created_at?: string;
          currency?: string;
          default_wait_minutes?: number;
          id?: string;
          logo_path?: string | null;
          name: string;
          ordering_paused?: boolean;
          slug: string;
          status?: Database["public"]["Enums"]["restaurant_status"];
        };
        Update: {
          confirm_first_order?: boolean;
          created_at?: string;
          currency?: string;
          default_wait_minutes?: number;
          id?: string;
          logo_path?: string | null;
          name?: string;
          ordering_paused?: boolean;
          slug?: string;
          status?: Database["public"]["Enums"]["restaurant_status"];
        };
        Relationships: [];
      };
      staff: {
        Row: {
          active: boolean;
          created_at: string;
          id: string;
          is_owner: boolean;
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
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      clear_must_change_password: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      create_restaurant_with_manager: {
        Args: {
          p_manager_name: string;
          p_restaurant_name: string;
          p_slug: string;
        };
        Returns: string;
      };
      get_menu_by_qr: { Args: { p_code: string }; Returns: Json };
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
      is_manager_of: { Args: { r: string }; Returns: boolean };
      is_staff_of: { Args: { r: string }; Returns: boolean };
      manages_storage_folder: { Args: { p_name: string }; Returns: boolean };
    };
    Enums: {
      restaurant_status: "active" | "suspended";
      staff_role: "manager" | "kitchen" | "waiter";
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
      restaurant_status: ["active", "suspended"],
      staff_role: ["manager", "kitchen", "waiter"],
    },
  },
} as const;
