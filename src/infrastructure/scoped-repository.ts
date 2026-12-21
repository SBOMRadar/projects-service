import { randomUUID } from "node:crypto";
import type { Collection, Filter, OptionalUnlessRequiredId, Sort, UpdateFilter } from "mongodb";

/** Todo documento pertenece a una organización y tiene un id de texto (UUID). */
export interface OrgOwned {
  _id: string;
  orgId: string;
}

export const MAX_PAGE_SIZE = 100;

export interface PageRequest {
  limit: number;
  offset: number;
}

export interface Page<T> {
  items: T[];
  /** Total de documentos de la organización que cumplen el filtro. */
  total: number;
  /** Tamaño y desplazamiento realmente aplicados (el tamaño se limita a MAX_PAGE_SIZE). */
  limit: number;
  offset: number;
}

type Data<T extends OrgOwned> = Omit<T, "_id" | "orgId">;

/**
 * Acceso a una colección acotado a una organización (RNF-02). Se crea con el `orgId` del
 * token y lo añade a toda consulta, actualización, borrado e inserción: el código de
 * negocio no accede directamente a la colección. Un recurso de otra organización no se
 * encuentra, igual que uno que no existe, y el handler responde 404.
 *
 * Los métodos devuelven `null` o `false` cuando no encuentran el recurso; decidir que eso
 * es un 404 es cosa del handler.
 */
export class ScopedRepository<T extends OrgOwned> {
  constructor(
    private readonly collection: Collection<T>,
    private readonly orgId: string,
  ) {}

  /** Combina el filtro recibido con la organización; este último no se puede evitar. */
  private scoped(filter: Filter<T> = {}): Filter<T> {
    return { $and: [filter, { orgId: this.orgId }] } as Filter<T>;
  }

  async findById(id: string): Promise<T | null> {
    return (await this.collection.findOne(this.scoped({ _id: id } as Filter<T>))) as T | null;
  }

  /**
   * Listado siempre paginado. Por defecto se ordena por `_id` para que las páginas sean
   * estables. Quien pase otro `sort` debe incluir `_id` como último criterio, para
   * desempatar documentos con el mismo valor y que las páginas no repitan ni salten ninguno.
   */
  async list(page: PageRequest, filter?: Filter<T>, sort: Sort = { _id: 1 }): Promise<Page<T>> {
    const limit = Math.min(Math.max(Math.trunc(page.limit) || 1, 1), MAX_PAGE_SIZE);
    const offset = Math.max(Math.trunc(page.offset) || 0, 0);
    const query = this.scoped(filter);

    const [items, total] = await Promise.all([
      this.collection.find(query).sort(sort).skip(offset).limit(limit).toArray(),
      this.collection.countDocuments(query),
    ]);
    return { items: items as T[], total, limit, offset };
  }

  /** `orgId` va el último para que unos datos recibidos de fuera no puedan cambiarlo. */
  async insert(data: Data<T>): Promise<T> {
    const doc = { ...data, _id: randomUUID(), orgId: this.orgId } as unknown as T;
    await this.collection.insertOne(doc as OptionalUnlessRequiredId<T>);
    return doc;
  }

  /** Actualiza campos del recurso. `_id` y `orgId` no se pueden modificar. */
  async update(id: string, changes: Partial<Data<T>>): Promise<T | null> {
    const { _id, orgId, ...fields } = changes as Partial<T>;
    void _id;
    void orgId;
    if (Object.keys(fields).length === 0) return this.findById(id);

    return (await this.collection.findOneAndUpdate(
      this.scoped({ _id: id } as Filter<T>),
      { $set: fields } as UpdateFilter<T>,
      { returnDocument: "after" },
    )) as T | null;
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.collection.deleteOne(this.scoped({ _id: id } as Filter<T>));
    return result.deletedCount === 1;
  }
}
