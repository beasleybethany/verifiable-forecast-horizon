import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function pngDimensions(path:string) {
  const bytes=readFileSync(`public${path}`);
  expect(bytes.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(bytes.subarray(12,16).toString()).toBe("IHDR");
  return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
}
describe("Horizon install and share assets",()=>{
  it("publishes real 192 and 512 PNG icons in its manifest",()=>{
    const manifest=JSON.parse(readFileSync("public/manifest.webmanifest","utf8"));
    expect(manifest.name).toBe("Horizon Observatory");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.icons).toEqual([192,512].map(size=>({src:`/icons/horizon-${size}.png`,sizes:`${size}x${size}`,type:"image/png",purpose:"any"})));
    for(const size of [192,512])expect(pngDimensions(`/icons/horizon-${size}.png`)).toEqual([size,size]);
  });
  it("links the branded scalable and 180px iPhone icons",()=>{
    const root=readFileSync("src/routes/__root.tsx","utf8");
    expect(root).toContain('rel: "icon", href: "/icons/horizon.svg"');
    expect(root).toContain('rel: "apple-touch-icon", href: "/icons/horizon-180.png", sizes: "180x180"');
    expect(pngDimensions("/icons/horizon-180.png")).toEqual([180,180]);
    expect(readFileSync("public/icons/horizon.svg","utf8")).toContain("Horizon Observatory");
  });
  it("publishes an accurate homepage-only 1200×630 preview",()=>{
    expect(pngDimensions("/og-card.png")).toEqual([1200,630]);
    expect(readFileSync("public/og-card.svg","utf8")).toContain("<title id=\"title\">Horizon Observatory</title>");
    const home=readFileSync("src/routes/index.tsx","utf8");
    expect(home).toContain('property: "og:image", content: "https://horizon-observatory.onrender.com/og-card.png"');
    expect(home).toContain('paper research only');
    expect(readFileSync("src/routes/__root.tsx","utf8")).not.toContain('property: "og:image"');
  });
});
