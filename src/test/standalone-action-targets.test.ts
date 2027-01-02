import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "vitest";

// Source-level regression for standalone actions identified by the live visitor audit.
// A rendered browser must still check actual bounding boxes; jsdom has no layout.
const targets = [
  { file: "src/components/desk/ResearchDesk.tsx", label: "How Horizon works", count: 1 },
  { file: "src/components/desk/TelegramDelivery.tsx", label: "Owner sign-in required to send a test.", count: 1 },
  { file: "src/routes/methodology.tsx", label: "← Back to research desk", count: 1 },
  { file: "src/routes/methodology.tsx", label: "View Results and the market-favorite benchmark", count: 1 },
  { file: "src/routes/methodology.tsx", label: "Review model validation evidence", count: 1 },
  { file: "src/routes/__root.tsx", label: "Go home", count: 2 },
  { file: "src/routes/__root.tsx", label: "Try again", count: 1 },
] as const;

describe("standalone action target sizing", () => {
  for (const { file, label, count } of targets) {
    it(`${label} keeps its declared touch target`, () => {
      const source = readFileSync(file, "utf8");
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const controls = [...source.matchAll(new RegExp(`className="([^"]+)"\\s*>\\s*${escaped}\\s*</(?:a|Link|button)>`, "g"))];
      assert.equal(controls.length, count, `Expected standalone control(s) in ${file}`);
      for (const control of controls) {
        const className = control[1];
        assert.ok(className, `${label}: a class attribute must be present`);
        const classes = className.split(/\s+/);
        assert.ok(classes.includes("min-h-11"), `${label}: must declare 44px minimum height`);
        assert.ok(classes.includes("min-w-11"), `${label}: must declare 44px minimum width`);
        assert.ok(classes.includes("inline-flex") || classes.includes("flex"), `${label}: min-size must apply to a flex box`);
        assert.ok(classes.includes("items-center"), `${label}: keep label vertically aligned`);
      }
    });
  }
});
