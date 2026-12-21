import { useMemo, useState } from "react";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import type { PublicRecord } from "@/lib/desk/public-research";
import { buildWindowAudits } from "@/lib/desk/window-audit";

export function WindowAuditCard({ rows }: { rows: readonly PublicRecord[] }) {
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const [key, setKey] = useState("");
  const [notice, setNotice] = useState("");
  const windows = useMemo(
    () => (openedAt === null ? [] : buildWindowAudits(rows, openedAt)),
    [openedAt, rows],
  );
  const audit = windows.find((row) => row.key === key) ?? windows[0];
  const copy = async () => {
    if (!audit) return;
    try {
      await navigator.clipboard.writeText(audit.text);
      setNotice("Window audit copied.");
    } catch {
      setNotice("Clipboard unavailable. Select and copy the audit text below.");
    }
  };
  return (
    <details
      className="desk-card"
      onToggle={(event) => {
        setOpenedAt(event.currentTarget.open ? Date.now() : null);
        setNotice("");
      }}
    >
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">
        Copy a settled-window audit
      </summary>
      {openedAt !== null &&
        (audit ? (
          <div className="grid gap-2">
            <label className="grid gap-1 text-xs">
              Recorded settled window
              <select
                className="min-h-11 min-w-0 w-full rounded border border-border bg-background px-2 text-sm"
                value={audit.key}
                onChange={(event) => {
                  setKey(event.target.value);
                  setNotice("");
                }}
              >
                {windows.map((row) => (
                  <option key={row.key} value={row.key}>
                    {row.ticker} · {fmtCentralTimestamp(row.end)}
                  </option>
                ))}
              </select>
            </label>
            <textarea
              readOnly
              aria-label="Window audit text"
              value={audit.text}
              rows={8}
              className="w-full rounded border border-border bg-background p-2 text-xs break-words"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="min-h-11 rounded border border-border px-3 text-sm hover:bg-secondary"
                onClick={() => void copy()}
              >
                Copy audit text
              </button>
              <p role="status" className="text-xs text-muted-foreground">
                {notice}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No unambiguous official outcome with a recorded rule hash in this view.
          </p>
        ))}
    </details>
  );
}
