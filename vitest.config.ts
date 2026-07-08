import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "src/vscripts/lib/__tests__/**/*.test.ts",
      "src/vscripts/bots/__tests__/**/*.test.ts",
      "src/vscripts/systems/__tests__/**/*.test.ts",
      "src/vscripts/systems/*/__tests__/**/*.test.ts",
      "tests/**/*.test.ts",
    ],
  },
});
