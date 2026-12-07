import { describe, expect, it } from 'vitest';
import { World, defineComponent } from '../src/index.js';

const Position = defineComponent<{ x: number }>('Position');
const Velocity = defineComponent<{ vx: number }>('Velocity');
const Tag = defineComponent<true>('Tag');

describe('World', () => {
  it('creates unique, never-reused entities', () => {
    const world = new World();
    const a = world.createEntity();
    world.destroyEntity(a);
    const b = world.createEntity();
    expect(b).not.toBe(a);
    expect(world.isAlive(a)).toBe(false);
    expect(world.isAlive(b)).toBe(true);
    expect(world.entityCount).toBe(1);
  });

  it('adds, reads and removes components', () => {
    const world = new World();
    const e = world.createEntity();
    world.add(e, Position, { x: 3 });
    expect(world.has(e, Position)).toBe(true);
    expect(world.get(e, Position)).toEqual({ x: 3 });
    expect(world.get(e, Velocity)).toBeUndefined();
    expect(() => world.require(e, Velocity)).toThrow(/Velocity/);
    expect(world.remove(e, Position)).toBe(true);
    expect(world.has(e, Position)).toBe(false);
  });

  it('refuses components on dead entities', () => {
    const world = new World();
    const e = world.createEntity();
    world.destroyEntity(e);
    expect(() => world.add(e, Position, { x: 1 })).toThrow(/does not exist/);
  });

  it('queries only entities having all requested components', () => {
    const world = new World();
    const moving = world.createEntity();
    world.add(moving, Position, { x: 0 });
    world.add(moving, Velocity, { vx: 2 });
    const still = world.createEntity();
    world.add(still, Position, { x: 5 });
    const tagged = world.createEntity();
    world.add(tagged, Tag, true);

    const rows = world.query(Position, Velocity);
    expect(rows).toEqual([[moving, { x: 0 }, { vx: 2 }]]);
    expect(world.query(Position).map(([e]) => e).sort()).toEqual([moving, still].sort());
    expect(world.query(Velocity, Tag)).toEqual([]);
    expect(world.query()).toEqual([]);
  });

  it('allows destroying entities while iterating a query', () => {
    const world = new World();
    for (let i = 0; i < 10; i++) world.add(world.createEntity(), Position, { x: i });
    for (const [e, p] of world.query(Position)) if (p.x % 2 === 0) world.destroyEntity(e);
    expect(world.query(Position).map(([, p]) => p.x)).toEqual([1, 3, 5, 7, 9]);
  });

  it('removes all components when an entity is destroyed', () => {
    const world = new World();
    const e = world.createEntity();
    world.add(e, Position, { x: 1 });
    world.add(e, Velocity, { vx: 1 });
    world.destroyEntity(e);
    expect(world.query(Position)).toEqual([]);
    expect(world.query(Velocity)).toEqual([]);
  });
});
