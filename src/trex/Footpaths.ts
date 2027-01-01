import { type DateNumber, isTransferOpen } from "@gb-transit/gtfs-loader";
import type { GtfsData } from "../gtfs/GtfsLoader.js";
import type { Transfer } from "../journey/Journey.js";
import { int32, int32From } from "./memory.js";

/**
 * The walks a passenger can make between two trips, by the station they start at: those of station
 * `s` are `walkStart[s]` to `walkStart[s + 1]`.
 *
 * T-REX takes at most one walk between trips, so footpaths that lead on from one another are joined
 * into a walk of their own. As CSA charges it, each footpath takes the interchange time of the
 * station it leaves and then its own duration, and boarding at the end takes the interchange time
 * there. `walkDuration` is that total without the last, and the legs of a walk are the footpaths on
 * the shortest way.
 */
export interface Walks {
  walkStart: Int32Array;
  walkFrom: Int32Array;
  walkTo: Int32Array;
  walkDuration: Int32Array;
  /** The last footpath of each walk, as an index into the feed's transfers. */
  walkLast: Int32Array;
  /** The walks ending at station `s` are `intoWalk[intoStart[s]]` to `intoWalk[intoStart[s + 1]]`. */
  intoStart: Int32Array;
  intoWalk: Int32Array;
}

export function buildWalks({ transfers, interchange, stopTable }: GtfsData, date?: DateNumber): Walks {
  const stations = stopTable.size;
  const edges: { to: number, cost: number, footpath: number }[][] = Array.from({ length: stations }, () => []);

  transfers.forEach((transfer: Transfer, footpath) => {
    if (date !== undefined && !isTransferOpen(transfer, date)) {
      return;
    }

    const from = stopTable.indexOf(transfer.origin);

    edges[from].push({ to: stopTable.indexOf(transfer.destination), cost: interchange[from] + transfer.duration, footpath });
  });

  const from: number[] = [];
  const to: number[] = [];
  const duration: number[] = [];
  const last: number[] = [];
  const walkStart = int32(stations + 1);
  const intoStart = int32(stations + 1);

  for (let source = 0; source < stations; source++) {
    if (edges[source].length > 0) {
      for (const [station, { cost, footpath }] of shortestPaths(edges, source)) {
        from.push(source);
        to.push(station);
        duration.push(cost);
        last.push(footpath);
        intoStart[station + 1]++;
      }
    }

    walkStart[source + 1] = to.length;
  }

  for (let s = 0; s < stations; s++) {
    intoStart[s + 1] += intoStart[s];
  }

  const intoWalk = int32(to.length);
  const next = intoStart.slice(0, stations);
  to.forEach((station, walk) => {
    intoWalk[next[station]++] = walk;
  });

  return {
    walkStart,
    walkFrom: int32From(from),
    walkTo: int32From(to),
    walkDuration: int32From(duration),
    walkLast: int32From(last),
    intoStart,
    intoWalk
  };
}

/** Dijkstra from one station: for each other station reached, the cost and the last footpath. */
function shortestPaths(
  edges: { to: number, cost: number, footpath: number }[][],
  source: number
): [number, { cost: number, footpath: number }][] {
  const reached = new Map<number, { cost: number, footpath: number }>([[source, { cost: 0, footpath: -1 }]]);
  const open = new Set([source]);

  while (open.size > 0) {
    let nearest = -1;
    let cost = Infinity;

    for (const station of open) {
      const known = reached.get(station)!.cost;

      if (known < cost) {
        nearest = station;
        cost = known;
      }
    }

    open.delete(nearest);

    for (const edge of edges[nearest]) {
      const total = cost + edge.cost;
      const known = reached.get(edge.to);

      if (known === undefined || total < known.cost) {
        reached.set(edge.to, { cost: total, footpath: edge.footpath });
        open.add(edge.to);
      }
    }
  }

  reached.delete(source);

  return [...reached].sort(([a], [b]) => a - b);
}

/** The walk from station `from` to station `to`, or -1. */
export function walkBetween({ walkStart, walkTo }: Walks, from: number, to: number): number {
  for (let w = walkStart[from], end = walkStart[from + 1]; w < end; w++) {
    if (walkTo[w] === to) {
      return w;
    }
  }

  return -1;
}

/** The footpaths of a walk, in the order walked, as indexes into the feed's transfers. */
export function footpathsOf(walks: Walks, walk: number, { transfers, stopTable }: GtfsData): number[] {
  const source = walks.walkFrom[walk];
  const footpaths: number[] = [];

  for (let station = walks.walkTo[walk]; station !== source;) {
    const footpath = walks.walkLast[walkBetween(walks, source, station)];

    footpaths.push(footpath);
    station = stopTable.indexOf(transfers[footpath].origin);
  }

  return footpaths.reverse();
}
