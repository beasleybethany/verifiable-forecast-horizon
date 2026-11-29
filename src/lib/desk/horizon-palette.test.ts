import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
const expected = { navy:"#080D16",panel:"#111827",border:"#243247",text:"#F1F5F9","secondary-text":"#94A3B8",cyan:"#22D3EE",blue:"#3B82F6",purple:"#A78BFA",success:"#34D399",failure:"#F87171",warning:"#FBBF24",inactive:"#64748B" } as const;
function color(name: keyof typeof expected) {
  const match = new RegExp("--horizon-" + name + ":\\s*(#[0-9A-Fa-f]{6});").exec(css);
  if (!match) throw new Error("Missing theme color " + name);
  return match[1]!.toUpperCase();
}
function luminance(hex: string) {
  const values = [1,3,5].map(i => {
    const value = Number.parseInt(hex.slice(i,i+2),16)/255;
    return value <= .04045 ? value/12.92 : ((value+.055)/1.055)**2.4;
  });
  return values[0]!*0.2126+values[1]!*0.7152+values[2]!*0.0722;
}
function contrast(a: string,b: string) {
  const values = [luminance(a),luminance(b)].sort((x,y)=>y-x);
  return (values[0]!+.05)/(values[1]!+.05);
}
describe("Horizon visual palette", () => {
  it("matches every requested palette token in the shipped stylesheet", () => {
    for(const key of Object.keys(expected) as (keyof typeof expected)[]) expect(color(key)).toBe(expected[key]);
  });
  it("meets 4.5:1 for normal text on the main and panel surfaces", () => {
    for(const surface of ["navy","panel"] as const) for(const text of ["text","secondary-text","cyan","blue","purple","success","failure","warning"] as const) expect(contrast(color(surface),color(text))).toBeGreaterThanOrEqual(4.5);
  });
  it("reserves inactive gray for nontext boundaries and gives focus and input outlines 3:1", () => {
    for(const surface of ["navy","panel"] as const) {
      expect(contrast(color(surface),color("cyan"))).toBeGreaterThanOrEqual(3);
      expect(contrast(color(surface),color("inactive"))).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(color("panel"),color("inactive"))).toBeLessThan(4.5);
    expect(css).toContain("--input: var(--horizon-inactive)");
  });
});
