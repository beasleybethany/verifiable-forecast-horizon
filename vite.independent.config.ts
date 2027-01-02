// Independent build entry point; existing Lovable build remains untouched during migration.
import { defineConfig } from "vite";
import { execFileSync } from "node:child_process";
import { readBuildRevision } from "./src/lib/build-revision";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

const revision = readBuildRevision(args => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));

export default defineConfig({
  define: { __FORECAST_BUILD_REVISION__: JSON.stringify(revision) },
  plugins: [
    tsconfigPaths(),
    tailwindcss(),
    tanstackStart({ server: { entry: "server" } }),
    // Vercel preset produces the correct serverless output for production hosting.
    // Override with NITRO_PRESET=node-server for local/CI smoke tests.
    nitro({ preset: process.env.NITRO_PRESET || "vercel",
      ...(process.env.NITRO_PRESET === "node-server" ? { plugins: ["./src/lib/desk/server/worker-drain.node.ts"] } : {}),
    }),
    react(),
  ],
  resolve: { dedupe: ["react", "react-dom", "@tanstack/react-router", "@tanstack/react-query"] },
});
