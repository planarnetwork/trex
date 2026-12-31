import type { Overlays } from "./Overlays.js";
import type { Timetable } from "./Timetable.js";

/** Trip segments in the order enqueued: the events `[from, to)` of one trip, and the segment whose transfer led there. */
export class Segments {
  public readonly from: Int32Array;
  public readonly to: Int32Array;
  public readonly parent: Int32Array;
  public length = 0;

  constructor(capacity: number) {
    this.from = new Int32Array(capacity);
    this.to = new Int32Array(capacity);
    this.parent = new Int32Array(capacity);
  }

  public push(from: number, to: number, parent: number): void {
    const i = this.length++;
    this.from[i] = from;
    this.to[i] = to;
    this.parent[i] = parent;
  }
}

/**
 * The queue of a query: segments split at cell boundaries, so that each piece has one level and
 * follows the transfers of that level. The level is the lowest at which the cell of the piece is
 * also that of an origin or a destination.
 */
export class CellSegments extends Segments {
  public readonly level: Uint8Array;
  /** The event at which the trip of each piece was boarded. */
  public readonly boarding: Int32Array;
  /** The pieces in a destination's cell, the only ones that can reach one. */
  public readonly inTargetCell: Int32Array;
  public inTargetCellLength = 0;
  private originCells: number[] = [];
  private targetCells: number[] = [];

  constructor(private readonly timetable: Timetable, private readonly overlays: Overlays) {
    super(timetable.events);
    this.level = new Uint8Array(timetable.events);
    this.boarding = new Int32Array(timetable.events);
    this.inTargetCell = new Int32Array(timetable.events);
  }

  public between(origins: number[], destinations: number[]): void {
    const cellsOf = (stations: number[]) => [...new Set(stations.map(s => this.overlays.cell[s]))];
    this.originCells = cellsOf(origins);
    this.targetCells = cellsOf(destinations);
  }

  public clear(): void {
    this.length = 0;
    this.inTargetCellLength = 0;
  }

  /** Appends the pieces of every segment of `pending`, and empties it. */
  public split(pending: Segments): void {
    const { eventStation, events } = this.timetable;
    const { cell, successor } = this.overlays;
    const { originCells, targetCells, from, to, parent, level, boarding, inTargetCell } = this;

    for (let i = 0; i < pending.length; i++) {
      let start = pending.from[i];
      const end = pending.to[i];
      const boarded = start - 1;

      do {
        const here = cell[eventStation[start]];
        let fromTarget = 32;

        for (let c = 0; c < targetCells.length; c++) {
          fromTarget = Math.min(fromTarget, 32 - Math.clz32(here ^ targetCells[c]));
        }

        let own = fromTarget;

        for (let c = 0; c < originCells.length; c++) {
          own = Math.min(own, 32 - Math.clz32(here ^ originCells[c]));
        }

        const piece = this.length++;
        let next = successor[(own > 0 ? own - 1 : 0) * events + start];

        if (next > end) {
          next = end;
        }

        from[piece] = start;
        to[piece] = next;
        parent[piece] = pending.parent[i];
        level[piece] = own;
        boarding[piece] = boarded;

        if (fromTarget === 0) {
          inTargetCell[this.inTargetCellLength++] = piece;
        }

        start = next;
      } while (start < end);
    }

    pending.length = 0;
  }
}
