import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Both web and mobile run React 19.2.3 under the hoisted pnpm workspace,
  // and deduping react/react-dom guarantees every dependency (such as
  // react-i18next and @xyflow/react) binds to the exact same React instance.
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
    dedupe: ["react", "react-dom"],
  },
  build: {
    chunkSizeWarningLimit: 820,
    // Vite 8 unifies dev and production bundling on Rolldown (Rust). The old
    // `build.rollupOptions.output.manualChunks` is gone: the object form was
    // removed and the function form is deprecated, so the vendor split now
    // lives in `rolldownOptions.output.codeSplitting.groups`.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // React has to be claimed by exactly one group. Rolldown pulls a
            // matched group's dependencies in recursively, so without this
            // group @xyflow and firebase both dragged react in, the catch-all
            // matched it as well, and React shipped in two chunks: every hook
            // call then failed with "Cannot read properties of null (reading
            // 'useContext')". A group with a higher priority removes its
            // modules from the other groups, so this one wins everywhere.
            {
              name: "vendor-react",
              test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/,
              priority: 30,
            },
            { name: "vendor-revenuecat", test: /node_modules[\\/](@revenuecat[\\/]|[^\\/]*[Pp]urchases)/, priority: 20 },
            { name: "vendor-firebase", test: /node_modules[\\/]firebase/, priority: 20 },
            // Catch-all last, and lowest priority so it only takes what no
            // other group claimed. Restricting it to `$initial` keeps
            // dynamic-only dependencies out of the public vendor chunk.
            { name: "vendor-core", test: /node_modules/, priority: 0, tags: ["$initial"] },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:8080", changeOrigin: true, ws: true },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // The default forks pool boots a fresh node process per file, and each boot
    // builds a jsdom environment from scratch. That made 59% of the suite's
    // wall clock jsdom construction, and under machine load the workers were
    // so slow to respond that vitest gave up with "Timeout waiting for worker
    // to respond" - entire files silently never ran (21 of 55 once, 20 of 55
    // again). vmThreads keeps per-file isolation but reuses threads, so the
    // pool starts fast enough to finish even on a busy machine.
    pool: "vmThreads",
    // Coverage instrumentation plus a loaded machine pushes the heavier render
    // tests past vitest's 5s default, and a timeout there is indistinguishable
    // from a real failure: it fails whichever test the machine happened to slow
    // down. 15s is still far below "hung" (a real hang runs until the suite
    // timeout) while leaving headroom for the slowest page-level render.
    testTimeout: 15_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.{test,spec}.{ts,tsx}",
        "src/test/**",
        "src/main.tsx",
        "src/vite-env.d.ts",
        "src/**/*.d.ts",
      ],
      // Regression floor across the full src/ tree (including auth, calls,
      // e2ee, meetings, organizations, platform, app, hooks, lib, realtime,
      // api, components, and pages). Raise as additional unit tests land.
      thresholds: { lines: 65, functions: 52, branches: 48, statements: 60 },
    },
  },
});
