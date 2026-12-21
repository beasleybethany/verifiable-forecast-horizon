import { fmtUsd } from "@/lib/desk/format";

export function ResultReadout({ settled, waiting, skipped, net }: { settled:number; waiting:number; skipped:number; net:number|null }) {
  return <>
    <dl className="decision-result-stats">
      <div><dt>Settled</dt><dd>{settled}</dd></div>
      <div><dt>Waiting</dt><dd>{waiting}</dd></div>
      <div><dt>Skipped</dt><dd>{skipped}</dd></div>
    </dl>
    <p className="decision-pnl">Net after estimated costs: <strong>{net === null ? "Not scored yet" : `${net < 0 ? "−" : net > 0 ? "+" : ""}${fmtUsd(Math.abs(net))}`}</strong></p>
  </>;
}

