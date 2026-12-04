-- Trading risk-control columns applied to Lovable Cloud on 2026-12-04.
-- This is an operational record only; do not add a Drizzle migration.
-- The project's architecture applies schema changes through the backend SQL tool.

alter table public.trading_protection_plans
  add column if not exists hard_stop_cents smallint,
  add column if not exists high_water_cents smallint,
  add column if not exists trailing_stop_bps integer,
  add column if not exists breach_count smallint not null default 0,
  add column if not exists last_quote_at timestamptz,
  add column if not exists last_quote_latency_ms integer,
  add column if not exists realized_pnl_cents integer not null default 0;
