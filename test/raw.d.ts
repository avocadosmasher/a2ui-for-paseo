declare module "*?raw" {
  const content: string;
  export default content;
}

// Vite's file glob, as far as the tests use it.
interface ImportMeta {
  glob(patterns: string[], options: { query: string; import: string; eager: true }): Record<string, unknown>;
}
