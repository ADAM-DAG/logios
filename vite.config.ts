import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
  build: { target: "es2022", chunkSizeWarningLimit: 700 },
});
