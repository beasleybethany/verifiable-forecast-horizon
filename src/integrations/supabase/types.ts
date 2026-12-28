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
      market_favorite_paper: {
        Row: {
          series: string
          asset: string
          window_start: string
          window_end: string
          captured_at: string
          policy: string
          ticker: string | null
          quote_at: string | null
          rules_hash: string | null
          skip_reason: string | null
          side: string | null
          ask_units: number | null
          fee_units: number | null
          yes_ask_units: number | null
          no_ask_units: number | null
          yes_bid_units: number | null
          no_bid_units: number | null
          official_result: string | null
          last_checked_at: string | null
          settled_at: string | null
          pnl_units: number | null
        }
        Insert: {
          series: string
          asset: string
          window_start: string
          window_end: string
          captured_at: string
          policy: string
          ticker?: string | null
          quote_at?: string | null
          rules_hash?: string | null
          skip_reason?: string | null
          side?: string | null
          ask_units?: number | null
          fee_units?: number | null
          yes_ask_units?: number | null
          no_ask_units?: number | null
          yes_bid_units?: number | null
          no_bid_units?: number | null
          official_result?: string | null
          last_checked_at?: string | null
          settled_at?: string | null
        }
        Update: {
          series?: string
          asset?: string
          window_start?: string
          window_end?: string
          captured_at?: string
          policy?: string
          ticker?: string | null
          quote_at?: string | null
          rules_hash?: string | null
          skip_reason?: string | null
          side?: string | null
          ask_units?: number | null
          fee_units?: number | null
          yes_ask_units?: number | null
          no_ask_units?: number | null
          yes_bid_units?: number | null
          no_bid_units?: number | null
          official_result?: string | null
          last_checked_at?: string | null
          settled_at?: string | null
        }
        Relationships: []
      }
      candles: {
        Row: {
          asset: string
          c: number
          h: number
          l: number
          o: number
          source: string
          t: string
          v: number
        }
        ComputedFields: never
        Insert: {
          asset: string
          c: number
          h: number
          l: number
          o: number
          source?: string
          t: string
          v: number
        }
        Update: {
          asset?: string
          c?: number
          h?: number
          l?: number
          o?: number
          source?: string
          t?: string
          v?: number
        }
        Relationships: []
      }
      data_quality: {
        Row: {
          asset: string
          at: string
          disagreement_pct: number | null
          id: number
          missing_candles_60: number | null
          providers: NonNullable<Json>
          score: number | null
        }
        ComputedFields: never
        Insert: {
          asset: string
          at?: string
          disagreement_pct?: number | null
          id?: never
          missing_candles_60?: number | null
          providers: NonNullable<Json>
          score?: number | null
        }
        Update: {
          asset?: string
          at?: string
          disagreement_pct?: number | null
          id?: never
          missing_candles_60?: number | null
          providers?: NonNullable<Json>
          score?: number | null
        }
        Relationships: []
      }
      drift_alerts: {
        Row: {
          active: boolean
          asset: string
          clear_evidence: Json | null
          cleared_at: string | null
          id: string
          kind: string
          message: string
          metric: Json | null
          model_id: string | null
          raised_at: string
          severity: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          asset: string
          clear_evidence?: Json | null
          cleared_at?: string | null
          id?: string
          kind: string
          message: string
          metric?: Json | null
          model_id?: string | null
          raised_at?: string
          severity?: string
        }
        Update: {
          active?: boolean
          asset?: string
          clear_evidence?: Json | null
          cleared_at?: string | null
          id?: string
          kind?: string
          message?: string
          metric?: Json | null
          model_id?: string | null
          raised_at?: string
          severity?: string
        }
        Relationships: []
      }
      education_posts: {
        Row: {
          asset: string
          created_at: string
          details: Json | null
          id: string
          kind: string
          model_version: string | null
          outcome_class: string | null
          plain: string
          sample_note: string
          technical: string
          ticker: string
          title: string
          window_end: string
        }
        ComputedFields: never
        Insert: {
          asset: string
          created_at?: string
          details?: Json | null
          id?: string
          kind: string
          model_version?: string | null
          outcome_class?: string | null
          plain: string
          sample_note: string
          technical: string
          ticker: string
          title: string
          window_end: string
        }
        Update: {
          asset?: string
          created_at?: string
          details?: Json | null
          id?: string
          kind?: string
          model_version?: string | null
          outcome_class?: string | null
          plain?: string
          sample_note?: string
          technical?: string
          ticker?: string
          title?: string
          window_end?: string
        }
        Relationships: []
      }
      error_logs: {
        Row: {
          asset: string | null
          blocks_signals: boolean
          category: string
          evidence: Json | null
          fingerprint: string
          first_seen: string
          id: string
          last_seen: string
          message: string
          occurrences: number
          repair_action: string | null
          resolved_at: string | null
          severity: string
          status: string
          verification: Json | null
        }
        ComputedFields: never
        Insert: {
          asset?: string | null
          blocks_signals?: boolean
          category: string
          evidence?: Json | null
          fingerprint: string
          first_seen?: string
          id?: string
          last_seen?: string
          message: string
          occurrences?: number
          repair_action?: string | null
          resolved_at?: string | null
          severity: string
          status?: string
          verification?: Json | null
        }
        Update: {
          asset?: string | null
          blocks_signals?: boolean
          category?: string
          evidence?: Json | null
          fingerprint?: string
          first_seen?: string
          id?: string
          last_seen?: string
          message?: string
          occurrences?: number
          repair_action?: string | null
          resolved_at?: string | null
          severity?: string
          status?: string
          verification?: Json | null
        }
        Relationships: []
      }
      incidents: {
        Row: {
          id: number
          message: string
          occurred_at: string
          source: string
        }
        ComputedFields: never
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
      kalshi_windows: {
        Row: {
          asset: string
          close_time: string
          expiration_value: number | null
          fetched_at: string
          open_time: string
          result: string | null
          rules_sha256: string | null
          series: string
          strike: number | null
          ticker: string
          yes_direction: string | null
        }
        ComputedFields: never
        Insert: {
          asset: string
          close_time: string
          expiration_value?: number | null
          fetched_at?: string
          open_time: string
          result?: string | null
          rules_sha256?: string | null
          series: string
          strike?: number | null
          ticker: string
          yes_direction?: string | null
        }
        Update: {
          asset?: string
          close_time?: string
          expiration_value?: number | null
          fetched_at?: string
          open_time?: string
          result?: string | null
          rules_sha256?: string | null
          series?: string
          strike?: number | null
          ticker?: string
          yes_direction?: string | null
        }
        Relationships: []
      }
      model_events: {
        Row: {
          asset: string
          at: string
          event: string
          evidence: Json | null
          id: number
          model_id: string | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          asset: string
          at?: string
          event: string
          evidence?: Json | null
          id?: never
          model_id?: string | null
          reason: string
        }
        Update: {
          asset?: string
          at?: string
          event?: string
          evidence?: Json | null
          id?: never
          model_id?: string | null
          reason?: string
        }
        Relationships: []
      }
      models: {
        Row: {
          asset: string
          feature_version: string
          id: string
          metrics: NonNullable<Json>
          n_samples: number
          notes: string | null
          params: NonNullable<Json>
          promoted_at: string | null
          status: string
          status_changed_at: string
          train_end: string | null
          train_start: string | null
          trained_at: string
          validated: boolean
          version: string
        }
        ComputedFields: never
        Insert: {
          asset: string
          feature_version: string
          id?: string
          metrics: NonNullable<Json>
          n_samples?: number
          notes?: string | null
          params: NonNullable<Json>
          promoted_at?: string | null
          status: string
          status_changed_at?: string
          train_end?: string | null
          train_start?: string | null
          trained_at?: string
          validated?: boolean
          version: string
        }
        Update: {
          asset?: string
          feature_version?: string
          id?: string
          metrics?: NonNullable<Json>
          n_samples?: number
          notes?: string | null
          params?: NonNullable<Json>
          promoted_at?: string | null
          status?: string
          status_changed_at?: string
          train_end?: string | null
          train_start?: string | null
          trained_at?: string
          validated?: boolean
          version?: string
        }
        Relationships: []
      }
      oracle_audit: {
        Row: {
          id: number
          received_at: string
          response: NonNullable<Json>
          result: string | null
          rules_sha256: string | null
          source_url: string
          ticker: string
        }
        ComputedFields: never
        Insert: {
          id?: never
          received_at?: string
          response: NonNullable<Json>
          result?: string | null
          rules_sha256?: string | null
          source_url: string
          ticker: string
        }
        Update: {
          id?: never
          received_at?: string
          response?: NonNullable<Json>
          result?: string | null
          rules_sha256?: string | null
          source_url?: string
          ticker?: string
        }
        Relationships: []
      }
      public_worker_snapshot: {
        Row: {
          finished_at: string | null
          id: boolean
          minute_signals: NonNullable<Json>
          ok: boolean | null
          source_run_id: number
          started_at: string
        }
        ComputedFields: never
        Insert: {
          finished_at?: string | null
          id?: boolean
          minute_signals?: NonNullable<Json>
          ok?: boolean | null
          source_run_id: number
          started_at: string
        }
        Update: {
          finished_at?: string | null
          id?: boolean
          minute_signals?: NonNullable<Json>
          ok?: boolean | null
          source_run_id?: number
          started_at?: string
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
          features: Json | null
          fees: number | null
          gate: string | null
          id: string
          inputs: Json | null
          kind: string
          minute: number
          missed: boolean
          model_id: string | null
          model_validated: boolean
          model_version: string
          net_pnl: number | null
          no_ask: number | null
          official_direction: string | null
          official_result: string
          outcome_class: string | null
          p_up_baseline: number | null
          p_up_calibrated: number | null
          probability: number | null
          quality: string | null
          quantity: number
          reason: string | null
          reference: number | null
          regime_liq: string | null
          regime_vol: string | null
          rules_sha256: string | null
          scheduled_at: string
          settled_at: string | null
          side: string | null
          signal: string
          spot: number | null
          ticker: string
          window_end: string
          window_start: string
          would_edge: number | null
          would_side: string | null
          yes_ask: number | null
        }
        ComputedFields: never
        Insert: {
          asset: string
          captured_at?: string
          direction?: string | null
          edge?: number | null
          entry_price?: number | null
          features?: Json | null
          fees?: number | null
          gate?: string | null
          id?: string
          inputs?: Json | null
          kind?: string
          minute: number
          missed?: boolean
          model_id?: string | null
          model_validated?: boolean
          model_version: string
          net_pnl?: number | null
          no_ask?: number | null
          official_direction?: string | null
          official_result?: string
          outcome_class?: string | null
          p_up_baseline?: number | null
          p_up_calibrated?: number | null
          probability?: number | null
          quality?: string | null
          quantity?: number
          reason?: string | null
          reference?: number | null
          regime_liq?: string | null
          regime_vol?: string | null
          rules_sha256?: string | null
          scheduled_at: string
          settled_at?: string | null
          side?: string | null
          signal?: string
          spot?: number | null
          ticker: string
          window_end: string
          window_start: string
          would_edge?: number | null
          would_side?: string | null
          yes_ask?: number | null
        }
        Update: {
          asset?: string
          captured_at?: string
          direction?: string | null
          edge?: number | null
          entry_price?: number | null
          features?: Json | null
          fees?: number | null
          gate?: string | null
          id?: string
          inputs?: Json | null
          kind?: string
          minute?: number
          missed?: boolean
          model_id?: string | null
          model_validated?: boolean
          model_version?: string
          net_pnl?: number | null
          no_ask?: number | null
          official_direction?: string | null
          official_result?: string
          outcome_class?: string | null
          p_up_baseline?: number | null
          p_up_calibrated?: number | null
          probability?: number | null
          quality?: string | null
          quantity?: number
          reason?: string | null
          reference?: number | null
          regime_liq?: string | null
          regime_vol?: string | null
          rules_sha256?: string | null
          scheduled_at?: string
          settled_at?: string | null
          side?: string | null
          signal?: string
          spot?: number | null
          ticker?: string
          window_end?: string
          window_start?: string
          would_edge?: number | null
          would_side?: string | null
          yes_ask?: number | null
        }
        Relationships: []
      }
      research_reviews: {
        Row: {
          content: NonNullable<Json>
          generated_at: string
          id: string
          period: string
          period_end: string
          period_start: string
          status: string
          summary: string
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          generated_at?: string
          id?: string
          period: string
          period_end: string
          period_start: string
          status: string
          summary: string
        }
        Update: {
          content?: NonNullable<Json>
          generated_at?: string
          id?: string
          period?: string
          period_end?: string
          period_start?: string
          status?: string
          summary?: string
        }
        Relationships: []
      }
      horizon_telegram_updates: {
        Row: { update_id: number; command: string; received_at: string; status: string; finished_at: string | null }
        ComputedFields: never
        Insert: { update_id: number; command: string; received_at?: string; status: string; finished_at?: string | null }
        Update: { update_id?: number; command?: string; received_at?: string; status?: string; finished_at?: string | null }
        Relationships: []
      }
      horizon_alert_events: {
        Row: {
          event_id: string
          kind: string
          status: string
          error_code: string | null
          created_at: string
          updated_at: string
          sent_at: string | null
        }
        ComputedFields: never
        Insert: {
          event_id: string
          kind: string
          status: string
          error_code?: string | null
          created_at?: string
          updated_at?: string
          sent_at?: string | null
        }
        Update: {
          event_id?: string
          kind?: string
          status?: string
          error_code?: string | null
          created_at?: string
          updated_at?: string
          sent_at?: string | null
        }
        Relationships: []
      }
      telegram_alerts: {
        Row: {
          asset: string
          attempts: number
          created_at: string
          id: string
          last_error: string | null
          net_edge: number
          next_attempt_at: string
          sent_at: string | null
          signal: string
          status: string
          telegram_message_id: string | null
          ticker: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset: string
          attempts?: number
          created_at?: string
          id?: string
          last_error?: string | null
          net_edge: number
          next_attempt_at?: string
          sent_at?: string | null
          signal: string
          status?: string
          telegram_message_id?: string | null
          ticker: string
          updated_at?: string
        }
        Update: {
          asset?: string
          attempts?: number
          created_at?: string
          id?: string
          last_error?: string | null
          net_edge?: number
          next_attempt_at?: string
          sent_at?: string | null
          signal?: string
          status?: string
          telegram_message_id?: string | null
          ticker?: string
          updated_at?: string
        }
        Relationships: []
      }
      trading_protection_plans: {
        Row: {
          breach_count: number
          closed_at: string | null
          entry_client_order_id: string
          entry_count: number
          entry_order_id: string
          entry_price_cents: number
          exit_client_order_id: string | null
          exit_fill_count: number | null
          exit_order_id: string | null
          exit_price_cents: number | null
          hard_stop_cents: number | null
          high_water_cents: number | null
          id: string
          last_attempt_at: string | null
          last_error: string | null
          last_price_cents: number | null
          last_quote_at: string | null
          last_quote_latency_ms: number | null
          mode: string
          opened_at: string
          realized_pnl_cents: number
          remaining_count: number
          side: string
          status: string
          stop_loss_cents: number | null
          take_profit_cents: number | null
          ticker: string
          trailing_stop_bps: number | null
          trigger_reason: string | null
          triggered_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          breach_count?: number
          closed_at?: string | null
          entry_client_order_id: string
          entry_count: number
          entry_order_id: string
          entry_price_cents: number
          exit_client_order_id?: string | null
          exit_fill_count?: number | null
          exit_order_id?: string | null
          exit_price_cents?: number | null
          hard_stop_cents?: number | null
          high_water_cents?: number | null
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          last_price_cents?: number | null
          last_quote_at?: string | null
          last_quote_latency_ms?: number | null
          mode: string
          opened_at?: string
          realized_pnl_cents?: number
          remaining_count: number
          side: string
          status?: string
          stop_loss_cents?: number | null
          take_profit_cents?: number | null
          ticker: string
          trailing_stop_bps?: number | null
          trigger_reason?: string | null
          triggered_at?: string | null
          updated_at?: string
        }
        Update: {
          breach_count?: number
          closed_at?: string | null
          entry_client_order_id?: string
          entry_count?: number
          entry_order_id?: string
          entry_price_cents?: number
          exit_client_order_id?: string | null
          exit_fill_count?: number | null
          exit_order_id?: string | null
          exit_price_cents?: number | null
          hard_stop_cents?: number | null
          high_water_cents?: number | null
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          last_price_cents?: number | null
          last_quote_at?: string | null
          last_quote_latency_ms?: number | null
          mode?: string
          opened_at?: string
          realized_pnl_cents?: number
          remaining_count?: number
          side?: string
          status?: string
          stop_loss_cents?: number | null
          take_profit_cents?: number | null
          ticker?: string
          trailing_stop_bps?: number | null
          trigger_reason?: string | null
          triggered_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      validation_runs: {
        Row: {
          asset: string
          baseline_brier: number | null
          baseline_logloss: number | null
          brier_improvement: number | null
          calibration: Json | null
          false_signal_baseline: number | null
          false_signal_model: number | null
          folds: NonNullable<Json>
          gate_reasons: string[]
          id: string
          model_brier: number | null
          model_id: string
          model_logloss: number | null
          n_excluded: number
          n_samples: number
          passed: boolean
          ran_at: string
        }
        ComputedFields: never
        Insert: {
          asset: string
          baseline_brier?: number | null
          baseline_logloss?: number | null
          brier_improvement?: number | null
          calibration?: Json | null
          false_signal_baseline?: number | null
          false_signal_model?: number | null
          folds: NonNullable<Json>
          gate_reasons?: string[]
          id?: string
          model_brier?: number | null
          model_id: string
          model_logloss?: number | null
          n_excluded?: number
          n_samples: number
          passed: boolean
          ran_at?: string
        }
        Update: {
          asset?: string
          baseline_brier?: number | null
          baseline_logloss?: number | null
          brier_improvement?: number | null
          calibration?: Json | null
          false_signal_baseline?: number | null
          false_signal_model?: number | null
          folds?: NonNullable<Json>
          gate_reasons?: string[]
          id?: string
          model_brier?: number | null
          model_id?: string
          model_logloss?: number | null
          n_excluded?: number
          n_samples?: number
          passed?: boolean
          ran_at?: string
        }
        Relationships: []
      }
      worker_leases: {
        Row: {
          locked_until: string
          name: string
          owner_token: string | null
        }
        ComputedFields: never
        Insert: {
          locked_until: string
          name: string
          owner_token?: string | null
        }
        Update: {
          locked_until?: string
          name?: string
          owner_token?: string | null
        }
        Relationships: []
      }
      worker_runs: {
        Row: {
          error: string | null
          finished_at: string | null
          id: number
          ok: boolean | null
          started_at: string
          steps: Json | null
          task: string
          trigger: string
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          finished_at?: string | null
          id?: never
          ok?: boolean | null
          started_at?: string
          steps?: Json | null
          task: string
          trigger: string
        }
        Update: {
          error?: string | null
          finished_at?: string | null
          id?: never
          ok?: boolean | null
          started_at?: string
          steps?: Json | null
          task?: string
          trigger?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      reserve_horizon_telegram_update: { Args: { p_update_id: number; p_command: string }; Returns: string }
      acquire_worker_lease: {
        Args: { p_name: string; p_ttl_seconds: number }
        Returns: string
      }
      apply_settlements: { Args: { p: Json }; Returns: number }
      ingest_bounds: { Args: Record<PropertyKey, never>; Returns: Json }
      log_checks: { Args: { p: Json }; Returns: number }
      release_worker_lease: {
        Args: { p_name: string; p_owner_token: string }
        Returns: boolean
      }
      review_stats: { Args: { p_end: string; p_start: string }; Returns: Json }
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
