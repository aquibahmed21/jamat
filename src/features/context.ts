/** What every screen receives from the router. */
export interface ViewContext {
  /** Path parts after the module name, e.g. ["edit", "<id>"]. */
  rest: string[];
  refresh(): void;
  go(hash: string): void;
}
