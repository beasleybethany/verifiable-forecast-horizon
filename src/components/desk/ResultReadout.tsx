import { fmtUsd } from "@/lib/desk/format";

export function NetPaperResult({net, precision=2}:{net:number|null;precision?:2|4}) {
  const scored=net!==null && Number.isFinite(net);
  const outcome=!scored ? null : net<0 ? "Simulated loss" : net>0 ? "Simulated gain" : "Break-even";
  return <p className="decision-pnl">Net after estimated costs: <strong className="desk-num" data-net={scored ? net < 0 ? "loss" : net > 0 ? "gain" : "even" : "unscored"}>{!scored ? "Not scored yet" : <>
    {`${net < 0 ? "−" : net > 0 ? "+" : ""}${fmtUsd(Math.abs(net),precision)}`}
  </>}</strong>{outcome && <span> · {outcome}</span>}</p>;
}

export function ResultReadout({ settled, waiting, skipped, net, precision }: { settled:number; waiting:number; skipped:number; net:number|null; precision?:2|4 }) {
  return <>
    <dl className="decision-result-stats">
      <div><dt>Settled</dt><dd>{settled}</dd></div>
      <div><dt>Waiting</dt><dd>{waiting}</dd></div>
      <div><dt>Skipped</dt><dd>{skipped}</dd></div>
    </dl>
    <NetPaperResult net={net} {...(precision ? {precision} : {})} />
  </>;
}

