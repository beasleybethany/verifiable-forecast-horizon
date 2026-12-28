// Independent build entry point; existing Lovable build remains untouched during migration.
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

export default defineConfig({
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
