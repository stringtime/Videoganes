/** A point of the waypoint graph on the XZ plane. */
export interface NavNode {
  readonly id: number;
  readonly x: number;
  readonly z: number;
}

/**
 * Undirected waypoint graph: NPCs walk straight from node to node, so every
 * edge must be free of obstacles (the builder guarantees that, e.g. by
 * keeping edges on streets).
 */
export class NavGraph {
  readonly nodes: NavNode[] = [];
  private readonly edges: number[][] = [];

  addNode(x: number, z: number): number {
    const id = this.nodes.length;
    this.nodes.push({ id, x, z });
    this.edges.push([]);
    return id;
  }

  connect(a: number, b: number): void {
    if (a === b) return;
    this.node(a);
    this.node(b);
    if (!this.edges[a]!.includes(b)) this.edges[a]!.push(b);
    if (!this.edges[b]!.includes(a)) this.edges[b]!.push(a);
  }

  node(id: number): NavNode {
    const n = this.nodes[id];
    if (!n) throw new RangeError(`No nav node ${id}`);
    return n;
  }

  neighbors(id: number): readonly number[] {
    return this.edges[id] ?? [];
  }

  get edgeCount(): number {
    return this.edges.reduce((sum, e) => sum + e.length, 0) / 2;
  }

  /** Node closest to (x, z). */
  nearest(x: number, z: number): number {
    let best = -1;
    let bestD = Infinity;
    for (const n of this.nodes) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = n.id;
      }
    }
    if (best < 0) throw new RangeError('Empty nav graph');
    return best;
  }

  /** Shortest path (A*, Euclidean edge lengths) as node ids including both ends, or null if unreachable. */
  path(from: number, to: number): number[] | null {
    this.node(from);
    const goal = this.node(to);
    const dist = (a: NavNode, b: NavNode): number => Math.hypot(a.x - b.x, a.z - b.z);
    const g = new Map<number, number>([[from, 0]]);
    const came = new Map<number, number>();
    const open = new Set<number>([from]);
    const closed = new Set<number>();
    while (open.size > 0) {
      let current = -1;
      let bestF = Infinity;
      for (const id of open) {
        const f = g.get(id)! + dist(this.nodes[id]!, goal);
        if (f < bestF || (f === bestF && id < current)) {
          bestF = f;
          current = id;
        }
      }
      if (current === to) {
        const path = [to];
        while (came.has(path[0]!)) path.unshift(came.get(path[0]!)!);
        return path;
      }
      open.delete(current);
      closed.add(current);
      for (const next of this.edges[current]!) {
        if (closed.has(next)) continue;
        const cost = g.get(current)! + dist(this.nodes[current]!, this.nodes[next]!);
        if (cost < (g.get(next) ?? Infinity)) {
          g.set(next, cost);
          came.set(next, current);
          open.add(next);
        }
      }
    }
    return null;
  }
}
