// Versioned schema. Migrations are append-only and frozen once released:
// to change the schema, add a new function and bump DB_VERSION. A migration must
// never drop user data (only a store that is provably empty may be removed).
import { DbError } from "./errors.ts";
import { UPGRADE_STEPS, type RawData } from "./upgrade.ts";

export const DB_NAME = "jamat";

type Migration = (db: IDBDatabase, tx: IDBTransaction) => void;

const v1: Migration = (db) => {
  const stores: Record<string, readonly string[]> = {
    jamaats: [],
    members: ["jamaatId"],
    appointments: ["jamaatId", "memberId"],
    expenses: ["jamaatId", "date"],
    allocations: ["expenseId"],
    activities: ["jamaatId"],
    places: [],
    mulaqaat: ["jamaatId", "placeId"],
  };
  for (const [name, indexes] of Object.entries(stores)) {
    const s = db.createObjectStore(name, { keyPath: "id" });
    for (const ix of indexes) s.createIndex(ix, ix);
  }
};

/** v2: append-only audit trail for financial records. */
const v2: Migration = (db) => {
  db.createObjectStore("audit", { keyPath: "id" }).createIndex("entityId", "entityId");
};

/** Reads whole stores inside the upgrade transaction, transforms them and writes back only the changed records. */
function rewrite(tx: IDBTransaction, names: readonly string[], step: (data: RawData) => RawData): void {
  const data: RawData = {};
  let pending = names.length;
  for (const name of names) {
    const req = tx.objectStore(name).getAll();
    req.onsuccess = () => {
      data[name] = req.result as unknown[];
      if (--pending > 0) return;
      const next = step(data);
      for (const n of names) {
        next[n]?.forEach((row, i) => { if (row !== data[n]![i]) tx.objectStore(n).put(row); });
      }
    };
  }
}

/** v3: a timetable per day, and reusable day templates. */
const v3: Migration = (db, tx) => {
  db.createObjectStore("templates", { keyPath: "id" }).createIndex("jamaatId", "jamaatId");
  tx.objectStore("activities").createIndex("jamaatId+date", ["jamaatId", "date"]);
  rewrite(tx, ["jamaats", "activities"], UPGRADE_STEPS.v3);
};

/**
 * v4: absences, appointment reasons, visit planning, stored participants, expenses by category.
 * The `allocations` store was reserved but never written (splits are derived), so it is removed - only when empty.
 */
const v4: Migration = (db, tx) => {
  tx.objectStore("expenses").createIndex("category", "category");
  const count = tx.objectStore("allocations").count();
  count.onsuccess = () => { if (count.result === 0) db.deleteObjectStore("allocations"); };
  rewrite(tx, ["members", "appointments", "mulaqaat", "expenses"], UPGRADE_STEPS.v4);
};

const MIGRATIONS: readonly Migration[] = [v1, v2, v3, v4];
export const DB_VERSION = MIGRATIONS.length;

export function runMigrations(db: IDBDatabase, tx: IDBTransaction, from: number, to: number): void {
  for (let v = from + 1; v <= to; v++) {
    const m = MIGRATIONS[v - 1];
    if (!m) throw new DbError("upgradeFailed");
    m(db, tx);
  }
}
