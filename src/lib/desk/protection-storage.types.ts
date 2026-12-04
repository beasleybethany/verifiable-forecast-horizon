import type { Database } from "@/integrations/supabase/types";

// Local schema extension for the owner-only protection table. The generated Supabase
// types intentionally remain untouched; runtime reads still verify storage before
// any protected entry is submitted.
export type ProtectionPlanRow = {
  id: string;
  mode: string;
  ticker: string;
  side: string;
  entry_order_id: string;
  entry_client_order_id: string;
  entry_count: number;
  remaining_count: number;
  entry_price_cents: number;
  stop_loss_cents: number | null;
  take_profit_cents: number | null;
  status: string;
  last_price_cents: number | null;
  trigger_reason: string | null;
  triggered_at: string | null;
  last_attempt_at: string | null;
  exit_order_id: string | null;
  exit_client_order_id: string | null;
  exit_fill_count: number | null;
  exit_price_cents: number | null;
  last_error: string | null;
  opened_at: string;
  updated_at: string;
  closed_at: string | null;
  hard_stop_cents: number | null;
  high_water_cents: number | null;
  trailing_stop_bps: number | null;
  breach_count: number;
  last_quote_at: string | null;
  last_quote_latency_ms: number | null;
  realized_pnl_cents: number;
};

type RequiredInsertKeys = "mode" | "ticker" | "side" | "entry_order_id" |
  "entry_client_order_id" | "entry_count" | "remaining_count" | "entry_price_cents";

export type ProtectionStorageDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Database["public"]["Tables"] & {
      trading_protection_plans: {
        Row: ProtectionPlanRow;
        Insert: Pick<ProtectionPlanRow, RequiredInsertKeys> & Partial<Omit<ProtectionPlanRow, RequiredInsertKeys>>;
        Update: Partial<ProtectionPlanRow>;
        Relationships: [];
      };
    };
  };
};