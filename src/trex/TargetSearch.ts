import { NEVER } from "./memory.js";
import { SET_DOWN, type Timetable } from "./Timetable.js";

/** The destinations of a query, and the best arrival at one of them found by scanning segments. */
export class TargetSearch {
  public best = NEVER;
  /** The segment and event that reached `best`. */
  public bestSegment = -1;
  public bestEvent = -1;
  /** For each station, -1 for a destination, 1 + the shortest walk from it to one, else 0. */
  private readonly toTarget: Int32Array;
  /** The lines that set down at each station, each with one past the last position at which they do. */
  private readonly alightingStart: Int32Array;
  private readonly alightingLine: Int32Array;
  private readonly alightingLimit: Int32Array;
  /** For each line, one past the last position from which a destination can be reached, else 0. */
  private readonly lineLimit: Int32Array;
  /** The stations marked, to clear them again. */
  private marked: number[] = [];

  constructor(private readonly timetable: Timetable) {
    const { stations, lines } = timetable;
    this.toTarget = new Int32Array(stations);
    this.lineLimit = new Int32Array(lines);
    this.alightingStart = new Int32Array(stations + 1);
    this.forEachAlighting(station => {
      this.alightingStart[station + 1]++;
    });

    for (let s = 0; s < stations; s++) {
      this.alightingStart[s + 1] += this.alightingStart[s];
    }

    this.alightingLine = new Int32Array(this.alightingStart[stations]);
    this.alightingLimit = new Int32Array(this.alightingStart[stations]);
    const next = this.alightingStart.slice(0, stations);
    this.forEachAlighting((station, line, position) => {
      const k = next[station]++;
      this.alightingLine[k] = line;
      this.alightingLimit[k] = position + 1;
    });
  }

  private forEachAlighting(visit: (station: number, line: number, position: number) => void): void {
    const { lines, lineTrip, tripEvent, eventStation, eventFlags } = this.timetable;

    for (let l = 0; l < lines; l++) {
      const first = tripEvent[lineTrip[l]];

      for (let e = first, end = tripEvent[lineTrip[l] + 1]; e < end; e++) {
        if (eventFlags[e] & SET_DOWN) {
          visit(eventStation[e], l, e - first);
        }
      }
    }
  }

  /** Marks the stations from which a destination is reached, until the next call. */
  public aimAt(destinations: number[]): void {
    const { intoStart, intoWalk, walkFrom, walkDuration } = this.timetable;

    for (const station of this.marked) {
      this.toTarget[station] = 0;
    }

    this.marked = [];
    this.lineLimit.fill(0);

    for (const destination of destinations) {
      this.mark(destination, -1);
    }

    for (const destination of destinations) {
      for (let k = intoStart[destination]; k < intoStart[destination + 1]; k++) {
        const walk = intoWalk[k];
        const station = walkFrom[walk];
        const known = this.toTarget[station];

        if (known === 0 || (known > 0 && walkDuration[walk] < walkDuration[known - 1])) {
          this.mark(station, walk + 1);
        }
      }
    }
  }

  /** The walk that ends a journey alighting at `station`, or -1 where it is a destination itself. */
  public lastWalk(station: number): number {
    return Math.max(this.toTarget[station] - 1, -1);
  }

  /** Offers every set down of a segment, the events `[first, end)`, as the last one of a journey. */
  public scan(segment: number, first: number, end: number): void {
    const { eventArrival, eventStation, eventFlags, eventTrip, tripLine, tripEvent, walkDuration } = this.timetable;
    const trip = eventTrip[first];
    const limit = this.lineLimit[tripLine[trip]];

    if (limit === 0) {
      return;
    }

    const last = Math.min(tripEvent[trip] + limit, end);

    for (let e = first; e < last; e++) {
      let arrival = eventArrival[e];

      if (arrival >= this.best) {
        return;
      }

      const walk = this.toTarget[eventStation[e]];

      if (walk === 0 || !(eventFlags[e] & SET_DOWN)) {
        continue;
      }

      if (walk > 0) {
        arrival += walkDuration[walk - 1];
      }

      if (arrival < this.best) {
        this.best = arrival;
        this.bestSegment = segment;
        this.bestEvent = e;
      }
    }
  }

  private mark(station: number, value: number): void {
    if (this.toTarget[station] === 0) {
      this.marked.push(station);
    }

    this.toTarget[station] = value;

    for (let k = this.alightingStart[station]; k < this.alightingStart[station + 1]; k++) {
      const line = this.alightingLine[k];
      this.lineLimit[line] = Math.max(this.lineLimit[line], this.alightingLimit[k]);
    }
  }
}
