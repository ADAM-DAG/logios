import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "logios-notices",
      generateBundle() {
        for (const [fileName, path] of Object.entries({
          "license.txt": "LICENSE",
          "notice.txt": "NOTICE",
          "provider-icons.txt": "THIRD_PARTY_NOTICES.md",
        })) {
          this.emitFile({
            type: "asset",
            fileName,
            source: readFileSync(path),
          });
        }
      },
    },
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "motion/react",
      "zustand",
      "zustand/middleware",
      "lucide-react",
      "radix-ui",
      "cmdk",
      "clsx",
    ],
  },
  build: {
    license: { fileName: "dependencies.txt" },
    target: "es2022",
    chunkSizeWarningLimit: 700,
  },
});
