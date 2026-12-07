/**
 * Minimal, strictly typed Entity Component System.
 *
 * Design notes:
 * - Entities are plain numbers, allocated monotonically and never reused, so a
 *   stale handle can never alias a newer entity.
 * - Components are stored per type in a Map (sparse). This is simple and
 *   correct; dense/archetype storage can replace it later behind this API.
 * - `query` returns a snapshot array, so systems may add/remove components or
 *   destroy entities while iterating without invalidating the iteration.
 */

export type Entity = number;

export interface ComponentType<T> {
  readonly id: number;
  readonly name: string;
  /** Phantom field that carries the value type. Never set at runtime. */
  readonly __value?: T;
}

let nextComponentId = 0;

export function defineComponent<T>(name: string): ComponentType<T> {
  return Object.freeze({ id: nextComponentId++, name }) as ComponentType<T>;
}

type ValuesOf<T extends readonly ComponentType<unknown>[]> = {
  [K in keyof T]: T[K] extends ComponentType<infer V> ? V : never;
};

export class World {
  private nextEntity: Entity = 1;
  private readonly alive = new Set<Entity>();
  private readonly stores = new Map<number, Map<Entity, unknown>>();

  get entityCount(): number {
    return this.alive.size;
  }

  createEntity(): Entity {
    const entity = this.nextEntity++;
    this.alive.add(entity);
    return entity;
  }

  isAlive(entity: Entity): boolean {
    return this.alive.has(entity);
  }

  destroyEntity(entity: Entity): void {
    if (!this.alive.delete(entity)) return;
    for (const store of this.stores.values()) store.delete(entity);
  }

  add<T>(entity: Entity, type: ComponentType<T>, value: T): T {
    this.assertAlive(entity, `add ${type.name}`);
    this.storeOf(type).set(entity, value);
    return value;
  }

  has(entity: Entity, type: ComponentType<unknown>): boolean {
    return this.stores.get(type.id)?.has(entity) ?? false;
  }

  get<T>(entity: Entity, type: ComponentType<T>): T | undefined {
    return this.stores.get(type.id)?.get(entity) as T | undefined;
  }

  /** Like `get`, but throws if the component is missing. */
  require<T>(entity: Entity, type: ComponentType<T>): T {
    const store = this.stores.get(type.id);
    if (!store || !store.has(entity)) {
      throw new Error(`Entity ${entity} has no component "${type.name}"`);
    }
    return store.get(entity) as T;
  }

  remove(entity: Entity, type: ComponentType<unknown>): boolean {
    return this.stores.get(type.id)?.delete(entity) ?? false;
  }

  /** All entities that have every given component, with their values. */
  query<const T extends readonly ComponentType<unknown>[]>(
    ...types: T
  ): Array<[Entity, ...ValuesOf<T>]> {
    if (types.length === 0) return [];
    const stores: Map<Entity, unknown>[] = [];
    for (const type of types) {
      const store = this.stores.get(type.id);
      if (!store || store.size === 0) return [];
      stores.push(store);
    }
    // Iterate the smallest store, check membership in the others.
    let smallest = stores[0]!;
    for (const store of stores) if (store.size < smallest.size) smallest = store;

    const result: Array<[Entity, ...ValuesOf<T>]> = [];
    outer: for (const entity of smallest.keys()) {
      const row: unknown[] = [entity];
      for (const store of stores) {
        if (!store.has(entity)) continue outer;
        row.push(store.get(entity));
      }
      result.push(row as [Entity, ...ValuesOf<T>]);
    }
    return result;
  }

  private storeOf<T>(type: ComponentType<T>): Map<Entity, unknown> {
    let store = this.stores.get(type.id);
    if (!store) {
      store = new Map();
      this.stores.set(type.id, store);
    }
    return store;
  }

  private assertAlive(entity: Entity, action: string): void {
    if (!this.alive.has(entity)) {
      throw new Error(`Cannot ${action}: entity ${entity} does not exist`);
    }
  }
}
