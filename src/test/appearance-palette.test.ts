import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/styles.css", "utf8");
const tokens = [
  "background",
  "card",
  "foreground",
  "muted-foreground",
  "secondary",
  "border",
  "input",
  "primary",
  "primary-foreground",
  "ring",
];

describe("workspace appearance palette", () => {
  it.each([
    [
      "paper",
      /@media screen\s*\{\s*\.horizon-workspace\[data-theme="paper"\] \.horizon-desk\s*\{([^}]+)\}/,
    ],
    [
      "system light",
      /@media screen and \(prefers-color-scheme: light\)\s*\{\s*\.horizon-workspace\[data-theme="system"\] \.horizon-desk\s*\{([^}]+)\}/,
    ],
  ])(
    "inherits the existing workspace tokens for %s instead of the hardcoded desk night colors",
    (_name, pattern) => {
      const block = css.match(pattern)?.[1];
      expect(block).toBeDefined();
      for (const token of tokens) expect(block).toContain(`--${token}: inherit;`);
      expect(block).toContain("--color-muted-foreground: var(--muted-foreground);");
    },
  );
});
