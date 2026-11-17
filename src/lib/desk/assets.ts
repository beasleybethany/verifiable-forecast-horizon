// Browser-safe asset registry shared by the server snapshot and the live feeds.
export type AssetId = "BTC" | "ETH" | "SOL" | "XRP" | "DOGE" | "GOLD" | "SILVER" | "OIL";

export interface AssetConfig {
  id: AssetId;
  label: string;
  series: string; // Kalshi 15-minute series ticker
  kind: "crypto" | "commodity";
  /** Settlement index named in the official Kalshi rules. */
  settlementIndex: string;
  /** Seconds averaged at settlement (60 for CF Benchmarks RTI averages, 0 for a 1-minute close). */
  settlementAvgSec: number;
  coinbase?: string;
  kraken?: string; // Kraken v2 websocket symbol
  krakenRest?: string; // Kraken REST pair
  bitstamp?: string;
  decimals: number;
}

export const ASSETS: AssetConfig[] = [
  { id: "BTC", label: "BTC", series: "KXBTC15M", kind: "crypto", settlementIndex: "CF Benchmarks BRTI", settlementAvgSec: 60, coinbase: "BTC-USD", kraken: "BTC/USD", krakenRest: "XBTUSD", bitstamp: "btcusd", decimals: 2 },
  { id: "ETH", label: "ETH", series: "KXETH15M", kind: "crypto", settlementIndex: "CF Benchmarks ETHUSD_RTI", settlementAvgSec: 60, coinbase: "ETH-USD", kraken: "ETH/USD", krakenRest: "ETHUSD", bitstamp: "ethusd", decimals: 2 },
  { id: "SOL", label: "SOL", series: "KXSOL15M", kind: "crypto", settlementIndex: "CF Benchmarks SOLUSD_RTI", settlementAvgSec: 60, coinbase: "SOL-USD", kraken: "SOL/USD", krakenRest: "SOLUSD", bitstamp: "solusd", decimals: 3 },
  { id: "XRP", label: "XRP", series: "KXXRP15M", kind: "crypto", settlementIndex: "CF Benchmarks XRPUSD_RTI", settlementAvgSec: 60, coinbase: "XRP-USD", kraken: "XRP/USD", krakenRest: "XRPUSD", bitstamp: "xrpusd", decimals: 4 },
  { id: "DOGE", label: "DOGE", series: "KXDOGE15M", kind: "crypto", settlementIndex: "CF Benchmarks DOGEUSD_RTI", settlementAvgSec: 60, coinbase: "DOGE-USD", kraken: "DOGE/USD", krakenRest: "XDGUSD", bitstamp: "dogeusd", decimals: 5 },
  { id: "GOLD", label: "GOLD", series: "KXGOLD15M", kind: "commodity", settlementIndex: "Pyth GOLD 1-min close", settlementAvgSec: 0, decimals: 2 },
  { id: "SILVER", label: "SILVER", series: "KXSILVER15M", kind: "commodity", settlementIndex: "Pyth SILVER 1-min close", settlementAvgSec: 0, decimals: 3 },
  { id: "OIL", label: "OIL", series: "KXWTI15M", kind: "commodity", settlementIndex: "WTI 1-min close", settlementAvgSec: 0, decimals: 2 },
];

export const ASSET_IDS = ASSETS.map((a) => a.id);

export function getAsset(id: string): AssetConfig {
  const a = ASSETS.find((x) => x.id === id);
  if (!a) throw new Error(`Unknown asset ${id}`);
  return a;
}
