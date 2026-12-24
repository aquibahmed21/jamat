import type { Backend, BatchOp, StoreDef } from "./backend.ts";
import { Repo } from "./repo.ts";
import { openIdb } from "./idb.ts";
import type {
  AmeerAppointment, AuditEntry, Expense, Jamaat, Member, Mulaqaat, Place, ProgrammeActivity, ProgrammeTemplate,
} from "../model/types.ts";
import {
  validateActivity, validateAppointment, validateAudit, validateExpense, validateJamaat,
  validateMember, validateMulaqaat, validatePlace, validateTemplate,
} from "../model/validate.ts";

function def<T extends { id: string }>(name: string, indexes: readonly string[], validate: StoreDef<T>["validate"]): StoreDef<T> {
  return { name, indexes, validate };
}

/** Store names in dependency order (parents first). Each is also the matching property of Db. */
export const STORE_NAMES = [
  "jamaats", "members", "places", "appointments", "expenses", "activities", "templates", "mulaqaat", "audit",
] as const;
export type StoreName = (typeof STORE_NAMES)[number];

export interface Db {
  jamaats: Repo<Jamaat>;
  members: Repo<Member>;
  appointments: Repo<AmeerAppointment>;
  expenses: Repo<Expense>;
  activities: Repo<ProgrammeActivity>;
  templates: Repo<ProgrammeTemplate>;
  places: Repo<Place>;
  mulaqaat: Repo<Mulaqaat>;
  audit: Repo<AuditEntry>;
  /** Atomic multi-store write: all operations apply or none do. */
  batch(ops: readonly BatchOp[]): Promise<void>;
  close(): void;
}

export function createDb(backend: Backend): Db {
  return {
    jamaats: new Repo(backend, def("jamaats", [], validateJamaat)),
    members: new Repo(backend, def("members", ["jamaatId"], validateMember)),
    appointments: new Repo(backend, def("appointments", ["jamaatId", "memberId"], validateAppointment)),
    expenses: new Repo(backend, def("expenses", ["jamaatId", "date", "category"], validateExpense)),
    activities: new Repo(backend, def("activities", ["jamaatId", "jamaatId+date"], validateActivity)),
    templates: new Repo(backend, def("templates", ["jamaatId"], validateTemplate)),
    places: new Repo(backend, def("places", [], validatePlace)),
    mulaqaat: new Repo(backend, def("mulaqaat", ["jamaatId", "placeId"], validateMulaqaat)),
    audit: new Repo(backend, def("audit", ["entityId"], validateAudit)),
    batch: (ops) => backend.batch(ops),
    close: () => backend.close(),
  };
}

/** Opens the real IndexedDB database. Rejects with DbError (e.g. "unavailable") - never resets data. */
export async function openDb(onClose?: () => void): Promise<Db> {
  return createDb(await openIdb(undefined, onClose));
}

let shared: Promise<Db> | null = null;

/** App-wide connection, opened once. A failed open is not cached, so callers can retry. */
export function getDb(): Promise<Db> {
  if (!shared) {
    shared = openDb(() => { shared = null; }).catch((e) => {
      shared = null;
      throw e;
    });
  }
  return shared;
}
