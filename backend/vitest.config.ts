import { defineConfig } from "vitest/config";

// Scope vitest to the backend's own tests; without this, vitest walks up and
// loads the repo-root config (whose deps live in the root node_modules).
export default defineConfig({
    test: {
        include: ["convex/**/*.test.ts"],
    },
});
