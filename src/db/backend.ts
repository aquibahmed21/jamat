import type { Result } from "../model/validate.ts";

/** Raw record storage. Records are keyed by their `id` field. */
export type IndexKey = string | number | string[];

export interface Backend {
  get(store: string, id: string): Promise<unknown | undefined>;
  getAll(store: string): Promise<unknown[]>;
  /** A compound index is named "a+b" and takes its key values in that order. */
  getByIndex(store: string, index: string, key: IndexKey): Promise<unknown[]>;
  /** Fails with DbError("exists") if the id is already stored; never overwrites. */
  add(store: string, value: { id: string }): Promise<void>;
  /** Applies all operations in one transaction: either every one succeeds or none is applied. */
  batch(ops: readonly BatchOp[]): Promise<void>;
  /** Returns whether a record was removed. */
  remove(store: string, id: string): Promise<boolean>;
  close(): void;
}

export type BatchOp =
  | { op: "add"; store: string; value: { id: string } }
  /**
   * Replaces an existing record: DbError "notFound" if absent. With `expected`, the stored record must still carry that
   * `updatedAt` (else "conflict"); the check runs in the same transaction as the write.
   */
  | { op: "replace"; store: string; value: { id: string }; expected?: number }
  | { op: "remove"; store: string; id: string }
  /** Removes every record of the store (used by restore). */
  | { op: "clear"; store: string };

export interface StoreDef<T extends { id: string }> {
  name: string;
  /** Indexed field names (must exist in the schema in migrations.ts). */
  indexes: readonly string[];
  validate(input: unknown): Result<T>;
}
