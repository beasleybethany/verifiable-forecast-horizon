// Normalizes raw exchange websocket messages into taker-side trade ticks.
export type FeedSource = "coinbase" | "kraken" | "bitstamp";

export interface Tick {
  id: string;
  source: FeedSource;
  symbol: string; // normalized asset id, e.g. "BTC"
  price: number;
  qty: number;
  side: "buy" | "sell" | null; // TAKER side
  eventAt: number;
}

type Json = Record<string, unknown>;
function tradeId(raw: unknown): string | null {
  if (typeof raw === "number") return Number.isSafeInteger(raw) && raw >= 0 ? String(raw) : null;
  return typeof raw === "string" && raw.trim() && raw !== "undefined" && raw !== "null" ? raw : null;
}

/** Maps exchange-specific product symbols back to asset ids. */
export function normalize(source: FeedSource, m: Json, symbolMap: Record<string, string>): Tick[] {
  if (source === "coinbase" && m["type"] === "match") {
    const sym = symbolMap[String(m["product_id"])];
    const id = tradeId(m["trade_id"]);
    if (!sym || id === null) return [];
    // Coinbase match.side is the MAKER side: invert to get the taker side.
    const side = m["side"] === "sell" ? "buy" : m["side"] === "buy" ? "sell" : null;
    return [{ id, source, symbol: sym, price: Number(m["price"]), qty: Number(m["size"]), side, eventAt: Date.parse(String(m["time"])) }];
  }
  if (source === "kraken" && m["channel"] === "trade" && m["type"] === "update") {
    // Kraken side is the TAKER side. Subscription snapshots are ignored (historical trades).
    const data = Array.isArray(m["data"]) ? m["data"] : [];
    return data.flatMap((t) => {
      if (!t || typeof t !== "object" || Array.isArray(t)) return [];
      const sym = symbolMap[String(t["symbol"])];
      const id = tradeId(t["trade_id"]);
      if (!sym || id === null) return [];
      const side = t["side"] === "buy" || t["side"] === "sell" ? (t["side"] as "buy" | "sell") : null;
      return [{ id, source, symbol: sym, price: Number(t["price"]), qty: Number(t["qty"]), side, eventAt: Date.parse(String(t["timestamp"])) }];
    });
  }
  if (source === "bitstamp" && m["event"] === "trade") {
    const ch = String(m["channel"] ?? "");
    const sym = symbolMap[ch.replace("live_trades_", "")];
    const t = m["data"] as Json | undefined;
    const id = tradeId(t?.["id"]);
    if (!sym || !t || id === null) return [];
    // Bitstamp trade-side semantics are not independently verified: side stays null.
    const at = t["microtimestamp"] ? Number(t["microtimestamp"]) / 1000 : Number(t["timestamp"]) * 1000;
    return [{ id, source, symbol: sym, price: Number(t["price"]), qty: Number(t["amount"]), side: null, eventAt: at }];
  }
  return [];
}
