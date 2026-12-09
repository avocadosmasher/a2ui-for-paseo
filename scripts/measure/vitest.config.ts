/** Runs the measurement script (`npm run measure`); kept out of `npm test`. */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["scripts/measure/*.run.ts"],
    disableConsoleIntercept: true,
  },
});
