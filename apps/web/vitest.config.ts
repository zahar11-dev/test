import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["test/public/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    restoreMocks: true,
    clearMocks: true,
    setupFiles: ["./test/setup.ts"],
  },
});
