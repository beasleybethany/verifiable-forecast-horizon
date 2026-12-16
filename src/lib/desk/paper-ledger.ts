// Pure research accounting only. No payment, network, broker or order interfaces.
export type PaperEntry = { id: string; at: number } & (
  | { kind: "paper_credit" | "paper_debit"; cents: number }
  | { kind: "simulated_fill"; position: string; ticker: string; side: "YES" | "NO"; quantity: number; priceCents: number; feeCents: number; slippageCents?: number }
  | { kind: "official_settlement"; position: string; outcome: "YES" | "NO"; evidence: string }
);
type Position = { ticker: string; side: "YES" | "NO"; quantity: number; cost: number };
export type PaperBalance = {
  availableCents: number; exposureCents: number; realizedPnlCents: number; feesCents: number;
  creditedCents: number; debitedCents: number; settledTrades: number; wins: number;
  slippageCents: number; openPositions: number;
};
function whole(n: number, min = 0): number {
  if (!Number.isSafeInteger(n) || n < min) throw Error("Invalid paper ledger integer");
  return n;
}
function signed(n: number): number {
  if (!Number.isSafeInteger(n)) throw Error("Paper ledger arithmetic overflow");
  return n;
}
function key(s: string): void {
  if (typeof s !== "string" || !s.trim() || s.length > 200) throw Error("Invalid paper ledger identifier");
}
function signature(e: PaperEntry): string {
  switch(e.kind) {
    case "paper_credit":
    case "paper_debit": return JSON.stringify([e.kind,e.at,e.cents]);
    case "simulated_fill": return JSON.stringify([e.kind,e.at,e.position,e.ticker,e.side,e.quantity,e.priceCents,e.feeCents,e.slippageCents ?? 0]);
    case "official_settlement": return JSON.stringify([e.kind,e.at,e.position,e.outcome,e.evidence]);
    default: throw Error("Unknown paper entry");
  }
}
/** Replay a single isolated paper account. Entries must be in committed order.
 * A repeated ID with identical content is a no-op; conflicting IDs fail closed.
 * A settled position can never settle twice. No simulated credit is redeemable.
 * A persistent authenticated transaction boundary is required before connecting to UI or workers.
 */
export function replayPaperLedger(entries: readonly PaperEntry[]): PaperBalance {
  const seen = new Map<string,string>();
  const positions = new Map<string,Position>();
  const used = new Set<string>();
  const s: PaperBalance = {availableCents:0,exposureCents:0,realizedPnlCents:0,feesCents:0,creditedCents:0,debitedCents:0,settledTrades:0,wins:0,slippageCents:0,openPositions:0};
  let last = -1;
  for (const e of entries) {
    key(e.id); whole(e.at);
    const sig = signature(e);
    const prev = seen.get(e.id);
    if (prev !== undefined) {
      if (prev !== sig) throw Error("Conflicting paper ledger entry ID");
      continue;
    }
    if (e.at < last) throw Error("Paper ledger chronology reversed");
    last=e.at;
    seen.set(e.id,sig);
    switch(e.kind) {
      case "paper_credit":
        s.creditedCents=whole(s.creditedCents+whole(e.cents,1));
        s.availableCents=whole(s.availableCents+e.cents);
        break;
      case "paper_debit":
        s.availableCents=whole(s.availableCents-whole(e.cents,1));
        s.debitedCents=whole(s.debitedCents+e.cents);
        break;
      case "simulated_fill": {
        key(e.position);key(e.ticker);
        if (used.has(e.position)) throw Error("Duplicate paper position");
        if (e.side!=="YES"&&e.side!=="NO") throw Error("Invalid position side");
        const price=whole(e.priceCents,1);
        if(price>=100)throw Error("Invalid binary fill price");
        const quantity=whole(e.quantity,1);
        whole(quantity*100);
        const slippage=whole(e.slippageCents ?? 0);
        const cost=whole(whole(quantity*whole(price+slippage))+whole(e.feeCents));
        s.availableCents=whole(s.availableCents-cost);
        s.exposureCents=whole(s.exposureCents+cost);
        s.feesCents=whole(s.feesCents+e.feeCents);
        s.slippageCents=whole(s.slippageCents+quantity*slippage);
        positions.set(e.position,{ticker:e.ticker,side:e.side,quantity,cost});
        used.add(e.position);
        break;
      }
      case "official_settlement": {
        key(e.position);key(e.evidence);
        if (e.outcome!=="YES"&&e.outcome!=="NO") throw Error("Invalid official outcome");
        const p=positions.get(e.position);
        if(!p)throw Error("Missing or already settled paper position");
        const payout=whole(p.side===e.outcome?p.quantity*100:0);
        const pnl=signed(payout-p.cost);
        s.availableCents=whole(s.availableCents+payout);
        s.exposureCents=whole(s.exposureCents-p.cost);
        s.realizedPnlCents=signed(s.realizedPnlCents+pnl);
        s.settledTrades=whole(s.settledTrades+1);
        s.wins=whole(s.wins+(pnl>0?1:0));
        positions.delete(e.position);
        break;
      }
    }
    if (signed(s.availableCents+s.exposureCents)!==signed(signed(s.creditedCents-s.debitedCents)+s.realizedPnlCents)) throw Error("Paper ledger reconciliation failed");
  }
  return {...s,openPositions:positions.size};
}
