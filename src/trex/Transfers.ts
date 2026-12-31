import { IntList, int32, NEVER, uint32 } from "./memory.js";
import { DAY, earliestTrip, longestTrip, PICK_UP, SET_DOWN, type Timetable } from "./Timetable.js";

/**
 * The changes from one trip to another worth making, by the event alighted at: those of event `e`
 * are `start[e]` to `start[e + 1]`. A target packs the trip boarded above the position after
 * boarding, `positionBits` wide, so that following a transfer reads one array.
 */
export interface Transfers {
  start: Int32Array;
  target: Uint32Array;
  positionBits: number;
}

export function packTarget(positionBits: number, trip: number, position: number): number {
  return ((trip << positionBits) | position) >>> 0;
}

/** More candidates than any trip has, so that a departure and a candidate's number pack into one key. */
const CANDIDATES = 2 ** 28;

/**
 * Finds the transfers of one trip at a time, as Trip-Based routing does: every trip that can be
 * boarded after alighting, then only those that reach somewhere sooner than staying aboard or
 * changing later would.
 */
export class TransferBuilder {
  private readonly present: Int32Array;
  private readonly ready: Int32Array;
  private readonly touched: Int32Array;
  private touchedCount = 0;
  private readonly candidates = new IntList();
  private readonly candidateStart: Int32Array;
  private keep = new Uint8Array(1024);
  private keys = new Float64Array(1024);
  private unsorted = new Int32Array(1024);

  constructor(private readonly timetable: Timetable) {
    this.present = new Int32Array(timetable.stations).fill(NEVER);
    this.ready = new Int32Array(timetable.stations).fill(NEVER);
    this.touched = new Int32Array(timetable.stations);
    this.candidateStart = new Int32Array(longestTrip(timetable) + 1);
  }

  /**
   * Appends the events boarded by the transfers of trip `a` to `out`, and writes the number from each
   * of its events to `counts`.
   */
  public trip(a: number, out: IntList, counts: Int32Array): void {
    this.generate(a);
    this.reduce(a);
    const first = this.timetable.tripEvent[a];
    const length = this.timetable.tripEvent[a + 1] - first;
    const candidates = this.candidates.data;

    for (let j = 1; j < length; j++) {
      let count = 0;

      for (let c = this.candidateStart[j]; c < this.candidateStart[j + 1]; c++) {
        if (this.keep[c]) {
          out.push(candidates[c]);
          count++;
        }
      }

      counts[first + j] = count;
    }
  }

  /** From each set down of the trip, the trips that can be boarded there or after a walk. */
  private generate(a: number): void {
    const { tripEvent, eventStation, eventArrival, eventFlags, change, walkStart, walkTo, walkDuration } = this.timetable;
    const first = tripEvent[a];
    const length = tripEvent[a + 1] - first;
    this.candidates.length = 0;

    for (let j = 1; j < length; j++) {
      this.candidateStart[j] = this.candidates.length;
      const event = first + j;

      if (!(eventFlags[event] & SET_DOWN)) {
        continue;
      }

      const station = eventStation[event];
      const arrival = eventArrival[event];
      this.board(a, j, station, arrival + change[station]);

      for (let w = walkStart[station]; w < walkStart[station + 1]; w++) {
        const to = walkTo[w];
        this.board(a, j, to, arrival + walkDuration[w] + change[to]);
      }

      this.sortByDeparture(this.candidateStart[j]);
    }

    this.candidateStart[length] = this.candidates.length;
  }

  private board(a: number, j: number, station: number, ready: number): void {
    const t = this.timetable;
    const lineA = t.tripLine[a];
    const previous = t.tripEvent[a] + j - 1;
    const previousStation = t.eventStation[previous];
    // a change back to the station just left could have been made there, without riding out and back
    const uTurnReady = t.eventFlags[previous] & SET_DOWN ? t.eventArrival[previous] + t.change[previousStation] : NEVER;

    for (let k = t.boardingStart[station], end = t.boardingStart[station + 1]; k < end; k++) {
      const line = t.boardingLine[k];
      const i = t.boardingPosition[k];
      const b = earliestTrip(t, line, i, ready);

      if (b < 0 || (line === lineA && b >= a && i >= j)) {
        continue;
      }

      const boarding = t.tripEvent[b] + i;
      const next = boarding + 1;

      if (t.eventStation[next] === previousStation && t.eventFlags[next] & PICK_UP && uTurnReady <= t.eventDeparture[next]) {
        continue;
      }

      this.candidates.push(boarding);
    }
  }

  /** Orders the candidates from `from` on by departure, keeping the order generated among equals. */
  private sortByDeparture(from: number): void {
    const count = this.candidates.length - from;

    if (count < 2) {
      return;
    }

    if (this.unsorted.length < count) {
      this.keys = new Float64Array(count * 2);
      this.unsorted = new Int32Array(count * 2);
    }

    const { keys, unsorted } = this;
    const candidates = this.candidates.data;
    const departure = this.timetable.eventDeparture;

    for (let i = 0; i < count; i++) {
      const boarding = candidates[from + i];
      unsorted[i] = boarding;
      keys[i] = (departure[boarding] + DAY) * CANDIDATES + i;
    }

    keys.subarray(0, count).sort();

    for (let i = 0; i < count; i++) {
      candidates[from + i] = unsorted[keys[i] % CANDIDATES];
    }
  }

  /**
   * Keeps a candidate only if it gets to some station sooner than the alightings and candidates
   * later on the trip, which are looked at first.
   */
  private reduce(a: number): void {
    const { tripEvent, eventTrip, eventStation, eventArrival, eventFlags } = this.timetable;
    const first = tripEvent[a];
    const length = tripEvent[a + 1] - first;
    const candidates = this.candidates.data;

    if (this.keep.length < this.candidates.length) {
      this.keep = new Uint8Array(this.candidates.length * 2);
    }

    for (let j = length - 1; j >= 1; j--) {
      const event = first + j;

      if (!(eventFlags[event] & SET_DOWN)) {
        continue;
      }

      this.mark(eventStation[event], eventArrival[event]);

      for (let c = this.candidateStart[j]; c < this.candidateStart[j + 1]; c++) {
        const boarding = candidates[c];
        const end = tripEvent[eventTrip[boarding] + 1];
        let improved = 0;

        for (let e = boarding + 1; e < end; e++) {
          if (eventFlags[e] & SET_DOWN) {
            improved |= this.mark(eventStation[e], eventArrival[e]);
          }
        }

        this.keep[c] = improved;
      }
    }

    for (let i = 0; i < this.touchedCount; i++) {
      const station = this.touched[i];
      this.present[station] = NEVER;
      this.ready[station] = NEVER;
    }

    this.touchedCount = 0;
  }

  /** Lowers the times reachable by alighting at `station` at `time`; 1 if any got smaller. */
  private mark(station: number, time: number): number {
    const { change, walkStart, walkTo, walkDuration } = this.timetable;
    let improved = this.lower(station, time, time + change[station]);

    for (let w = walkStart[station], end = walkStart[station + 1]; w < end; w++) {
      const to = walkTo[w];
      const walked = time + walkDuration[w];
      improved |= this.lower(to, walked, walked + change[to]);
    }

    return improved;
  }

  private lower(station: number, present: number, ready: number): number {
    let improved = 0;

    if (present < this.present[station]) {
      if (this.present[station] === NEVER && this.ready[station] === NEVER) {
        this.touched[this.touchedCount++] = station;
      }

      this.present[station] = present;
      improved = 1;
    }

    if (ready < this.ready[station]) {
      this.ready[station] = ready;
      improved = 1;
    }

    return improved;
  }
}

/**
 * Joins the boarding events found for each chunk of trips, in trip order, into one packed adjacency
 * array. `counts` holds the transfers from each event.
 */
export function joinTransfers(timetable: Timetable, counts: Int32Array, chunks: Int32Array[]): Transfers {
  const { eventTrip, tripEvent, trips } = timetable;
  const positionBits = 32 - Math.clz32(longestTrip(timetable));

  if (trips > 2 ** (32 - positionBits)) {
    throw new Error("Too many trips to pack a transfer into 32 bits");
  }

  const start = int32(counts.length + 1);
  let total = 0;

  for (let e = 0; e < counts.length; e++) {
    start[e + 1] = total += counts[e];
  }

  const target = uint32(total);
  let x = 0;

  for (let c = 0; c < chunks.length; c++) {
    for (const boarding of chunks[c]) {
      const trip = eventTrip[boarding];
      target[x++] = packTarget(positionBits, trip, boarding - tripEvent[trip] + 1);
    }

    chunks[c] = new Int32Array(0);
  }

  return { start, target, positionBits };
}
