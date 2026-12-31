import { int32, uint32 } from "./memory.js";
import { successors } from "./Ranks.js";
import type { Timetable } from "./Timetable.js";
import type { Transfers } from "./Transfers.js";

/** What a query reads besides the timetable. */
export interface Overlays {
  levels: number;
  cell: Int32Array;
  /** `byLevel[l]` holds the transfers of rank `l` or more. */
  byLevel: Transfers[];
  /**
   * `successor[l * events + e]` is the first event after `e` on its trip whose cell on level `l`
   * differs from that of `e`, or the end of the trip.
   */
  successor: Int32Array;
}

export function buildOverlays(
  timetable: Timetable,
  transfers: Transfers,
  rank: Uint8Array,
  cell: Int32Array,
  levels: number
): Overlays {
  const byLevel: Transfers[] = [transfers];
  let ranks = rank;

  for (let level = 1; level <= levels; level++) {
    const next = ranked(byLevel[level - 1], ranks, level);
    byLevel.push(next.transfers);
    ranks = next.ranks;
  }

  const { events } = timetable;
  // with no levels a query still splits its segments, on level 0
  const rows = Math.max(levels, 1);
  const successor = int32(rows * events);

  for (let level = 0; level < rows; level++) {
    successor.set(successors(timetable, cell, level), level * events);
  }

  return { levels, cell, byLevel, successor };
}

/** The transfers of rank `level` or more, and their ranks. */
function ranked(previous: Transfers, ranks: Uint8Array, level: number) {
  let count = 0;

  for (let x = 0; x < ranks.length; x++) {
    if (ranks[x] >= level) {
      count++;
    }
  }

  const start = int32(previous.start.length);
  const target = uint32(count);
  const kept = new Uint8Array(count);
  let next = 0;

  for (let e = 0; e + 1 < previous.start.length; e++) {
    for (let x = previous.start[e], end = previous.start[e + 1]; x < end; x++) {
      if (ranks[x] >= level) {
        target[next] = previous.target[x];
        kept[next] = ranks[x];
        next++;
      }
    }

    start[e + 1] = next;
  }

  return { transfers: { start, target, positionBits: previous.positionBits }, ranks: kept };
}
