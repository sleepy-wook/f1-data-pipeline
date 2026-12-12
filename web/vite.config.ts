/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development /api goes to f1-api (on the home server through an ssh tunnel, or local).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://127.0.0.1:8200" } },
  test: { environment: "jsdom", globals: true },
});
