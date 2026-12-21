import {expect,it} from "vitest";
import {backendSnapshotLabel} from "./connection-copy";
it("does not treat connecting, partial inputs, or stale data as worker status",()=>{
  expect(backendSnapshotLabel("connecting",false,0)).toBe("Connecting to the dashboard data…");
  expect(backendSnapshotLabel("healthy",true,2)).toBe("Dashboard connected; some inputs are unavailable");
  expect(backendSnapshotLabel("healthy",true,0)).toBe("Dashboard connected");
  expect(backendSnapshotLabel("stale",true,0)).toBe("Dashboard snapshot is stale");
  expect(backendSnapshotLabel("stale",false,0)).toBe("Dashboard snapshot unavailable");
});
