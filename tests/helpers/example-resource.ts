import type { Db } from "mongodb";
import { ScopedRepository, type OrgOwned } from "@/infrastructure/scoped-repository";

/**
 * Recurso de ejemplo para probar el aislamiento por organización. Solo existe en los
 * tests; las issues con entidades reales (P1…) lo sustituyen siguiendo este patrón.
 */
export interface ExampleDoc extends OrgOwned {
  title: string;
}

export function exampleRepository(db: Db, orgId: string) {
  return new ScopedRepository<ExampleDoc>(db.collection<ExampleDoc>("examples"), orgId);
}
