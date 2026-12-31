import { recordGapCoverage, type GapRecord } from "@/lib/desk/record-gap-coverage";
import { fmtCentralTimestamp } from "@/lib/desk/format";

export function RecordGapCoverage({rows, asOf, asset = null}: {rows: readonly GapRecord[]; asOf: number; asset?: string | null}) {
  const {summaries, commonKnown, globalGap} = recordGapCoverage(rows,asOf,asset);
  return <section className="desk-card space-y-2 text-sm" aria-label="Saved prediction window gaps">
    <h3 className="desk-label">Saved prediction window gaps</h3>
    <p className="text-xs text-muted-foreground">Counts calendar 15-minute slots between each coin’s first and last saved closed prediction window in this loaded view. Missing windows are not marked misses, and a saved window does not prove all checks ran.</p>
    <ul className="grid gap-2">
      {summaries.map(s=><li key={s.asset} className="rounded border border-border p-2">
        <strong>{s.asset}</strong>{s.calendarSlots === null ? <p>Coverage denominator unavailable: no saved closed prediction windows.</p> : <>
          <p>{s.recorded}/{s.calendarSlots} calendar windows with saved records · {s.missedOnly} with only marked misses</p>
          <p className={s.absent ? "text-wa" : ""}>{s.absent} whole calendar windows without records · cause unknown</p>
          <p className="text-xs text-muted-foreground">{fmtCentralTimestamp(s.first!)} to {fmtCentralTimestamp(s.last!)}</p>
        </>}
      </li>)}
    </ul>
    {commonKnown && <p>{globalGap ? <>Longest shared gap: {globalGap.slots} calendar windows, {fmtCentralTimestamp(globalGap.first)} to {fmtCentralTimestamp(globalGap.last)}.</> : "No shared whole-window gap within the common observed interval."}</p>}
    <p className="text-xs text-muted-foreground">Exchange availability, maintenance, and worker status during absent windows are not established by this record history. No inference about periods before the first or after the last saved window.</p>
  </section>;
}
