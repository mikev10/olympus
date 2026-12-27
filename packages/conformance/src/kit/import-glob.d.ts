/**
 * Vite's `import.meta.glob`, which vitest compiles into one import per file
 * the pattern matches. Declared here for the one form the registry uses: an
 * eager glob over a literal pattern (R121). Vite's own declaration is in a
 * package this one does not depend on.
 */
interface ImportMeta {
  glob(pattern: string, options: { readonly eager: true }): Record<string, unknown>;
}
