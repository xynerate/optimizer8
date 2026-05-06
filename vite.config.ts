import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// https://vitejs.dev/config/
export default defineConfig(() => ({
  base: "/optim8/",
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            // Keep React + ReactDOM + router in vendor so createContext/singleton works
            if (id.includes("@radix-ui")) {
              return "radix";
            }
            if (id.includes("@tanstack/react-query")) {
              return "query";
            }
            if (id.includes("@supabase")) {
              return "supabase";
            }
            if (id.includes("recharts")) {
              return "recharts";
            }
            if (id.includes("lucide-react")) {
              return "lucide";
            }
            if (id.includes("react-hook-form") || id.includes("zod") || id.includes("@hookform")) {
              return "forms";
            }
            // React, react-dom, react-router, and rest in vendor (single chunk = one React instance)
            return "vendor";
          }
        },
      },
    },
  },
}));
