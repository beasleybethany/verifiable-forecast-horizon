import test from "node:test";
import assert from "node:assert/strict";
import { formatDomObservation } from "./browser_dom_observer.mjs";
const origin = "https://127.0.0.1:4443";
test("actual DOM unhandled rejection is actionable, with no raw message or URL query retained", () => {
  const evidence = formatDomObservation(
    {
      type: "DOM_UNHANDLED_REJECTION",
      documentUrl: `${origin}/?token=secret`,
      error: {
        name: "TypeError",
        message: `Failed to fetch ${origin}/rpc?token=secret`,
        stack: "private-body",
      },
    },
    { origin, phase: "interaction:history-forward", elapsedMs: 900, frameUrl: origin + "/" },
  );
  assert.equal(evidence.type, "DOM_UNHANDLED_REJECTION");
  assert.equal(evidence.actionable, true);
  assert.equal(evidence.error.actionable, true);
  assert.equal(evidence.error.locations[0].value, origin + "/rpc");
  assert.ok(!JSON.stringify(evidence).includes("secret"));
  assert.ok(!JSON.stringify(evidence).includes("private-body"));
});
test("page lifecycle observation records BFCache persisted but is not an error or waiver", () => {
  const row = formatDomObservation(
    { type: "PAGESHOW", persisted: true, documentUrl: origin + "/" },
    { origin, phase: "interaction:history-back", elapsedMs: 42, frameUrl: origin + "/" },
  );
  assert.equal(row.persisted, true);
  assert.equal(row.type, "PAGESHOW");
  assert.equal(row.actionable, undefined);
});
