import { renderToStaticMarkup } from "react-dom/server";
import { expect,it } from "vitest";
import { RecordGapCoverage } from "./RecordGapCoverage";
it("labels calendar gaps as unknown, not recorded misses or verified maintenance",()=>{
 const row={asset:"BTC",kind:"prediction",minute:3,window_start:"2026-12-25T09:00:00Z",window_end:"2026-12-25T09:15:00Z",missed:false};
 const html=renderToStaticMarkup(<RecordGapCoverage asset="BTC" asOf={Date.parse("2026-12-25T10:00:00Z")} rows={[row,{...row,window_start:"2026-12-25T09:30:00Z",window_end:"2026-12-25T09:45:00Z",missed:true}]}/>);
 expect(html).toContain("cause unknown");
 expect(html).toContain("maintenance");
 expect(html).toContain("with only marked misses");
 expect(html).toContain("2/3");
});
