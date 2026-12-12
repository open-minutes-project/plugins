/**
 * Source plugin interface. Placeholder from the walking skeleton; the real
 * interface and conformance kit land with issue #17.
 */
export interface SourcePlugin {
  /** Stable plugin ID, e.g. `"boarddocs"`. */
  readonly id: string;
  /** Plugin version, recorded on each import run. */
  readonly version: string;
}
