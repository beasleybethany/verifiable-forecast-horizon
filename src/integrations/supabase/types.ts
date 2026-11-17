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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      incidents: {
        Row: {
          id: number
          message: string
          occurred_at: string
          source: string
        }
        Insert: {
          id?: never
          message: string
          occurred_at?: string
          source: string
        }
        Update: {
          id?: never
          message?: string
          occurred_at?: string
          source?: string
        }
        Relationships: []
      }
      oracle_audit: {
        Row: {
          id: number
          received_at: string
          response: Json
          result: string | null
          rules_sha256: string | null
          source_url: string
          ticker: string
        }
        Insert: {
          id?: never
          received_at?: string
          response: Json
          result?: string | null
          rules_sha256?: string | null
          source_url: string
          ticker: string
        }
        Update: {
          id?: never
          received_at?: string
          response?: Json
          result?: string | null
          rules_sha256?: string | null
          source_url?: string
          ticker?: string
        }
        Relationships: []
      }
      records: {
        Row: {
          asset: string
          captured_at: string
          direction: string | null
          edge: number | null
          entry_price: number | null
          fees: number | null
          id: string
          inputs: Json | null
          kind: string
          minute: number
          missed: boolean
          model_version: string
          net_pnl: number | null
          no_ask: number | null
          official_direction: string | null
          official_result: string
          probability: number | null
          quality: string | null
          quantity: number
          reason: string | null
          reference: number | null
          rules_sha256: string | null
          scheduled_at: string
          settled_at: string | null
          side: string | null
          signal: string
          spot: number | null
          ticker: string
          window_end: string
          window_start: string
          yes_ask: number | null
        }
        Insert: {
          asset: string
          captured_at?: string
          direction?: string | null
          edge?: number | null
          entry_price?: number | null
          fees?: number | null
          id?: string
          inputs?: Json | null
          kind?: string
          minute: number
          missed?: boolean
          model_version: string
          net_pnl?: number | null
          no_ask?: number | null
          official_direction?: string | null
          official_result?: string
          probability?: number | null
          quality?: string | null
          quantity?: number
          reason?: string | null
          reference?: number | null
          rules_sha256?: string | null
          scheduled_at: string
          settled_at?: string | null
          side?: string | null
          signal?: string
          spot?: number | null
          ticker: string
          window_end: string
          window_start: string
          yes_ask?: number | null
        }
        Update: {
          asset?: string
          captured_at?: string
          direction?: string | null
          edge?: number | null
          entry_price?: number | null
          fees?: number | null
          id?: string
          inputs?: Json | null
          kind?: string
          minute?: number
          missed?: boolean
          model_version?: string
          net_pnl?: number | null
          no_ask?: number | null
          official_direction?: string | null
          official_result?: string
          probability?: number | null
          quality?: string | null
          quantity?: number
          reason?: string | null
          reference?: number | null
          rules_sha256?: string | null
          scheduled_at?: string
          settled_at?: string | null
          side?: string | null
          signal?: string
          spot?: number | null
          ticker?: string
          window_end?: string
          window_start?: string
          yes_ask?: number | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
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
  public: {
    Enums: {},
  },
} as const
