import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const API = `http://127.0.0.1:${process.env.PORT || 5177}`

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  server: {
    proxy: {
      "/api": {
        target: API,
        changeOrigin: true,
        // The API only accepts its own origin. Present the dev page as that origin,
        // and leave any other origin untouched so the API still rejects it.
        configure: (proxy) =>
          proxy.on("proxyReq", (out, req) => {
            if (req.headers.origin === `http://${req.headers.host}`) out.setHeader("origin", API)
          }),
      },
    },
  },
})
