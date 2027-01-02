import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Manifest = {
  assets: { family: string; subset: string; file: string; bytes: number; sha256: string }[];
  licenses: { file: string; bytes: number; sha256: string }[];
};
const manifest = JSON.parse(readFileSync("docs/fonts-provenance.json", "utf8")) as Manifest;
const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");

describe("self-hosted font assets", () => {
  it("makes no Google Fonts links or preconnections in the app head", () => {
    const root = readFileSync("src/routes/__root.tsx", "utf8");
    expect(root).not.toMatch(/fonts\.(?:googleapis|gstatic)\.com/);
    const styles = readFileSync("src/styles.css", "utf8");
    expect(styles).toContain('@import "./fonts/local-fonts.css";');
    expect(styles).toContain('--font-sans: "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif;');
    expect(styles).toContain('--font-mono: "JetBrains Mono", ui-monospace, Menlo, monospace;');
  });
  it("retains both families and all original subsets with a local hashed-asset import", () => {
    const css = readFileSync("src/fonts/local-fonts.css", "utf8");
    expect(css).not.toMatch(/https?:|\/\//);
    const faces = css.match(/@font-face\s*\{[^}]+\}/g) ?? [];
    expect(faces).toHaveLength(12);
    expect(readdirSync("src/fonts").filter(name => name.endsWith(".woff2")).sort()).toEqual(manifest.assets.map(a => a.file).sort());
    for (const asset of manifest.assets) {
      const matching = faces.filter(face => face.includes(`url(./${asset.file}?no-inline)`));
      expect(matching).toHaveLength(1);
      expect(matching[0]).toContain(`font-family: '${asset.family}';`);
      expect(matching[0]).toContain("font-style: normal;");
      expect(matching[0]).toContain("font-weight: 400 700;");
      expect(matching[0]).toContain("font-display: swap;");
      expect(matching[0]).toContain("unicode-range:");
    }
  });
  it("ships unchanged original WOFF2 bytes and full OFL notices", () => {
    expect(manifest.assets).toHaveLength(12);
    expect(manifest.licenses).toHaveLength(2);
    for (const asset of manifest.assets) {
      const data = readFileSync(`src/fonts/${asset.file}`);
      expect(data.subarray(0, 4).toString()).toBe("wOF2");
      expect(data.readUInt32BE(8)).toBe(data.length);
      expect(data.length).toBe(asset.bytes);
      expect(digest(data)).toBe(asset.sha256);
    }
    for (const license of manifest.licenses) {
      const data = readFileSync(`public/fonts-licenses/${license.file}`);
      expect(data.toString()).toContain("SIL Open Font License, Version 1.1");
      expect(data.length).toBe(license.bytes);
      expect(digest(data)).toBe(license.sha256);
    }
  });
});
