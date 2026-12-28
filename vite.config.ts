import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { lstatSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export default defineConfig({
  // The dashboard only uses the build mode. Never load local .env files
  // or include arbitrary files someone drops in public/ in a release.
  envDir: false,
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "logios-license-check",
      apply: "build",
      generateBundle: {
        order: "post",
        handler(_, bundle) {
          // Vite still emits the package name and SPDX identifier if npm
          // omitted the actual license file. Stop before packaging that build.
          const asset = bundle["dependencies.txt"];
          if (asset?.type !== "asset" || typeof asset.source !== "string")
            throw new Error("Missing browser dependency notices");
          const entries = asset.source.split(/^## (?=.+ - \d)/m).slice(1);
          if (!entries.length) throw new Error("Empty browser dependency notices");
          for (const entry of entries) {
            const [heading, ...body] = entry.split("\n");
            if (!body.join("").trim()) throw new Error("Missing license text for " + heading);
          }
        },
      },
    },
    {
      name: "logios-notices",
      generateBundle() {
        if (!lstatSync("public").isDirectory()) throw new Error("Unexpected public directory");
        for (const [fileName, path] of Object.entries({
          "license.txt": "LICENSE",
          "notice.txt": "NOTICE",
          "third-party.txt": "THIRD_PARTY_NOTICES.md",
          "icon.svg": "public/icon.svg",
          "logios-180.png": "public/logios-180.png",
          "logios-192.png": "public/logios-192.png",
          "logios-512.png": "public/logios-512.png",
          "manifest.webmanifest": "public/manifest.webmanifest",
          "push-worker.js": "public/push-worker.js",
        })) {
          if (!lstatSync(path).isFile()) throw new Error("Unexpected asset " + path);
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
    copyPublicDir: false,
    license: { fileName: "dependencies.txt" },
    target: "es2022",
    chunkSizeWarningLimit: 700,
  },
});
