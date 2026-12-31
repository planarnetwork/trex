import type { Connection, Result } from "../journey/Connection.js";
import { walkBetween } from "./Footpaths.js";
import { IntList, NEVER } from "./memory.js";
import type { Overlays } from "./Overlays.js";
import { COLUMNS, ReachedTable } from "./ReachedTable.js";
import { CellSegments, Segments } from "./Segments.js";
import { TargetSearch } from "./TargetSearch.js";
import { earliestTrip, PICK_UP, type Timetable } from "./Timetable.js";
import { packTarget } from "./Transfers.js";

/** Stations in one order however they are listed, so that a tie between journeys goes the same way. */
const inOrder = (stations: number[]) => [...stations].sort((a, b) => a - b);

/** A boarding's key for sorting is its departure above its number, so this exceeds the number of boardings. */
const BOARDINGS = 2 ** 24;

/**
 * T-REX queries: Trip-Based routing that follows, from each cell, only the transfers ranked high
 * enough to matter there. Both queries give every journey that no other beats on arrival and number
 * of trips, and the range query on departure too.
 *
 * Both take the sets as places: a journey does not walk from one origin to another or from one
 * destination to another, and a trip which calls at several origins is boarded at the last.
 *
 * With no levels in the overlays this is Trip-Based routing.
 */
export class TrexAlgorithm {
  private readonly reached: ReachedTable;
  private readonly targets: TargetSearch;
  /** The segments of the next round, before they are split at cell boundaries. */
  private readonly pending: Segments;
  private readonly queue: CellSegments;
  /** `bestWithin[n]`: the best arrival with at most `n` trips so far. */
  private bestWithin = new Int32Array(COLUMNS);
  private origins: number[] = [];
  private results: (Result & { departure: number })[] = [];

  private readonly boardingTrip = new IntList();
  private readonly boardingPosition = new IntList();
  private readonly boardingDeparture = new IntList();
  private order = new Float64Array(1024);

  constructor(
    private readonly timetable: Timetable,
    private readonly overlays: Overlays
  ) {
    this.reached = new ReachedTable(timetable);
    this.targets = new TargetSearch(timetable);
    this.pending = new Segments(timetable.events);
    this.queue = new CellSegments(timetable, overlays);
  }

  /** The journeys from the stations `origins` to `destinations` leaving at or after `time`, by ascending trips. */
  public departAfter(origins: number[], destinations: number[], time: number): Result[] {
    origins = inOrder(origins);
    destinations = inOrder(destinations);
    this.start(origins, destinations);
    this.collectEarliest(time);

    const walk = this.shortestWalk(destinations);

    if (walk >= 0) {
      const arrival = time + this.timetable.walkDuration[walk];
      this.improve(1, arrival);
      this.results.push({ departure: time, arrival, trips: 0, connections: [{ walk }] });
    }

    this.runGroup(time, this.boardingTrip.length, true);

    return this.results;
  }

  /**
   * The journeys leaving between `from` and `to`, by departure descending, then trips ascending.
   * Walking all the way is not one of them, but no journey with a trip that it beats is either.
   *
   * Boardings are grouped by departure and taken latest first, each group running the rounds of a
   * query on what the groups before it have scanned and found.
   */
  public range(origins: number[], destinations: number[], from: number, to: number): (Result & { departure: number })[] {
    origins = inOrder(origins);
    destinations = inOrder(destinations);
    this.start(origins, destinations);
    this.collectBetween(from, to);

    const count = this.sortBoardings();
    const walk = this.shortestWalk(destinations);
    const order = this.order;

    for (let next = count - 1; next >= 0;) {
      const departure = Math.floor(order[next] / BOARDINGS);
      let last = next;

      while (last >= 0 && order[last] >= departure * BOARDINGS) {
        last--;
      }

      if (walk >= 0) {
        this.improve(1, departure + this.timetable.walkDuration[walk]);
      }

      // the group after `to` only bounds the journeys leaving in time
      this.runGroup(departure, next - last, departure <= to, next);
      next = last;
    }

    return this.results;
  }

  private start(origins: number[], destinations: number[]): void {
    this.origins = origins;
    this.results = [];
    this.reached.clear();
    this.bestWithin.fill(NEVER);
    this.targets.aimAt(destinations);
    this.queue.between(origins, destinations);
    this.boardingTrip.length = this.boardingPosition.length = this.boardingDeparture.length = 0;
  }

  /** The shortest walk from an origin to a destination, or -1. */
  private shortestWalk(destinations: number[]): number {
    const { walkDuration } = this.timetable;
    let best = -1;

    for (const origin of this.origins) {
      for (const destination of destinations) {
        const walk = walkBetween(this.timetable, origin, destination);

        if (walk >= 0 && (best < 0 || walkDuration[walk] < walkDuration[best])) {
          best = walk;
        }
      }
    }

    return best;
  }

  /**
   * The stations a journey can board its first trip at, each with how long after setting off: the
   * origins at once, and those walked to from them by the shortest of the walks. A walk to another
   * origin is never one, as nothing is sooner than being there.
   */
  private startingStations(): Map<number, number> {
    const { walkStart, walkTo, walkDuration, change } = this.timetable;
    const starts = new Map(this.origins.map(origin => [origin, 0]));

    for (const origin of this.origins) {
      for (let w = walkStart[origin]; w < walkStart[origin + 1]; w++) {
        const station = walkTo[w];
        const walking = walkDuration[w] + change[station];

        if (walking < (starts.get(station) ?? NEVER)) {
          starts.set(station, walking);
        }
      }
    }

    return starts;
  }

  /** The first trip of each line that can be caught at an origin, or after walking from one. */
  private collectEarliest(time: number): void {
    const t = this.timetable;

    for (const [station, walking] of this.startingStations()) {
      for (let k = t.boardingStart[station], end = t.boardingStart[station + 1]; k < end; k++) {
        const position = t.boardingPosition[k];
        const trip = earliestTrip(t, t.boardingLine[k], position, time + walking);

        if (trip >= 0) {
          this.addBoarding(trip, position, time);
        }
      }
    }
  }

  /**
   * Every trip that can be caught by setting off between `from` and `to`, with the latest time to set
   * off for it, and the first of each line after that, which counts as setting off at `to + 1`.
   */
  private collectBetween(from: number, to: number): void {
    const { boardingStart, boardingLine, boardingPosition } = this.timetable;

    for (const [station, walking] of this.startingStations()) {
      for (let k = boardingStart[station]; k < boardingStart[station + 1]; k++) {
        this.collectLine(boardingLine[k], boardingPosition[k], from, to, walking);
      }
    }
  }

  private collectLine(line: number, position: number, from: number, to: number, walking: number): void {
    const t = this.timetable;
    let trip = earliestTrip(t, line, position, from + walking);

    if (trip < 0) {
      return;
    }

    const firstTrip = t.lineTrip[line];
    const lineEnd = t.lineTrip[line + 1];
    const column = t.lineDepartures[line] + position * (lineEnd - firstTrip);

    for (; trip < lineEnd; trip++) {
      const departure = t.departures[column + trip - firstTrip] - walking;

      this.addBoarding(trip, position, Math.min(departure, to + 1));

      if (departure > to) {
        return;
      }
    }
  }

  private addBoarding(trip: number, position: number, departure: number): void {
    this.boardingTrip.push(trip);
    this.boardingPosition.push(position + 1);
    this.boardingDeparture.push(departure);
  }

  /** Orders the boardings by departure, and returns how many there are. */
  private sortBoardings(): number {
    const count = this.boardingDeparture.length;

    if (this.order.length < count) {
      this.order = new Float64Array(count * 2);
    }

    const departures = this.boardingDeparture.data;

    for (let i = 0; i < count; i++) {
      this.order[i] = departures[i] * BOARDINGS + i;
    }

    this.order.subarray(0, count).sort();

    return count;
  }

  /**
   * Boards the trips of one departure and runs the rounds. With `newest` they are the `count` entries
   * of `order` from there down, otherwise all the boardings.
   */
  private runGroup(departure: number, count: number, recording: boolean, newest = -1): void {
    const { queue, pending } = this;
    queue.clear();
    pending.length = 0;

    for (let n = 0; n < count; n++) {
      const i = newest < 0 ? n : this.order[newest - n] - departure * BOARDINGS;
      const trip = this.boardingTrip.data[i];
      const position = this.boardingPosition.data[i];

      if (position < this.reached.positions[trip * this.reached.columns + 1]) {
        this.enqueue(trip, position, -1, 1);
      }
    }

    this.runRounds(departure, recording);
  }

  private runRounds(departure: number, recording: boolean): void {
    const { eventArrival } = this.timetable;
    const { byLevel } = this.overlays;
    const { queue, pending, targets } = this;
    const { from, to, level, inTargetCell } = queue;
    let first = 0;
    let firstInTargetCell = 0;

    for (let trips = 1; pending.length > 0; trips++) {
      queue.split(pending);
      const end = queue.length;

      if (trips + 1 >= this.reached.columns) {
        this.widen();
      }

      targets.best = this.bestWithin[trips];

      for (let i = firstInTargetCell; i < queue.inTargetCellLength; i++) {
        const s = inTargetCell[i];
        targets.scan(s, from[s], to[s]);
      }

      firstInTargetCell = queue.inTargetCellLength;

      if (targets.best < this.bestWithin[trips]) {
        if (recording) {
          this.record(departure, trips);
        }

        this.improve(trips, targets.best);
      }

      const bound = this.bestWithin[trips + 1];

      for (let s = first; s < end; s++) {
        // a segment that starts too late cannot lead anywhere sooner
        if (eventArrival[from[s]] < bound) {
          const { start, target, positionBits } = byLevel[level[s]];
          const mask = (1 << positionBits) - 1;
          const { positions, columns } = this.reached;

          for (let x = start[from[s]], last = start[to[s]]; x < last; x++) {
            const packed = target[x];
            const trip = packed >>> positionBits;
            const position = packed & mask;

            if (position < positions[trip * columns + trips + 1]) {
              this.enqueue(trip, position, s, trips + 1);
            }
          }
        }
      }

      first = end;
    }
  }

  /** Queues the unscanned part of a trip from `position`, for a segment of `trips` trips. */
  private enqueue(trip: number, position: number, parent: number, trips: number): void {
    const { tripEvent, tripLength } = this.timetable;
    const first = tripEvent[trip];
    const scanned = this.reached.positions[trip * this.reached.columns + trips];

    this.pending.push(first + position, first + Math.min(scanned, tripLength[trip]), parent);
    this.reached.mark(trip, position, trips);
  }

  /** Lowers the best arrival with `trips` trips and more. */
  private improve(trips: number, arrival: number): void {
    const { bestWithin } = this;

    for (let n = trips; n < this.reached.columns && bestWithin[n] > arrival; n++) {
      bestWithin[n] = arrival;
    }
  }

  private widen(): void {
    const before = this.reached.columns;
    this.reached.widen();
    const { columns } = this.reached;

    if (this.bestWithin.length < columns) {
      const grown = new Int32Array(columns);
      grown.set(this.bestWithin);
      this.bestWithin = grown;
    }

    this.bestWithin.fill(this.bestWithin[before - 1], before, columns);
  }

  private record(departure: number, trips: number): void {
    const { targets } = this;
    const connections = this.connectionsTo(targets.bestSegment, targets.bestEvent, departure);

    this.results.push({ departure, arrival: targets.best, trips, connections });
  }

  /** The journey that alights at `alight` from the segment, read back through the parents. */
  private connectionsTo(segment: number, alight: number, departure: number): Connection[] {
    const t = this.timetable;
    const { parent, boarding } = this.queue;
    const connections: Connection[] = [];
    const lastWalk = this.targets.lastWalk(t.eventStation[alight]);

    if (lastWalk >= 0) {
      connections.push({ walk: lastWalk });
    }

    let s = segment;
    let event = alight;

    for (;;) {
      const first = parent[s] < 0;
      const board = first ? this.lastOrigin(boarding[s], event) : boarding[s];
      connections.push({ board, alight: event });
      s = parent[s];

      if (first) {
        const walk = this.firstWalk(board, departure);

        if (walk >= 0) {
          connections.push({ walk });
        }

        return connections.reverse();
      }

      event = this.transferEvent(s, board);

      if (t.eventStation[event] !== t.eventStation[board]) {
        connections.push({ walk: walkBetween(t, t.eventStation[event], t.eventStation[board]) });
      }
    }
  }

  /** Where to board a journey's first trip: the last origin it picks up at before `alight`, else `board`. */
  private lastOrigin(board: number, alight: number): number {
    const { eventFlags, eventStation } = this.timetable;

    for (let e = alight - 1; e > board; e--) {
      if (eventFlags[e] & PICK_UP && this.origins.includes(eventStation[e])) {
        return e;
      }
    }

    return board;
  }

  /** The walk that begins a journey boarding at `board`, or -1 where that is at an origin. */
  private firstWalk(board: number, departure: number): number {
    const t = this.timetable;
    const station = t.eventStation[board];
    const leaves = t.eventDeparture[board];

    if (this.origins.includes(station)) {
      return -1;
    }

    let best = -1;

    for (const origin of this.origins) {
      const walk = walkBetween(t, origin, station);

      if (
        walk >= 0
        && departure + t.walkDuration[walk] + t.change[station] <= leaves
        && (best < 0 || t.walkDuration[walk] < t.walkDuration[best])
      ) {
        best = walk;
      }
    }

    return best;
  }

  /** The event of a segment whose transfers lead to `boarding`. */
  private transferEvent(segment: number, boarding: number): number {
    const t = this.timetable;
    const { from, to, level } = this.queue;
    const { start, target, positionBits } = this.overlays.byLevel[level[segment]];
    const trip = t.eventTrip[boarding];
    const wanted = packTarget(positionBits, trip, boarding - t.tripEvent[trip] + 1);

    for (let e = from[segment]; e < to[segment]; e++) {
      for (let x = start[e]; x < start[e + 1]; x++) {
        if (target[x] === wanted) {
          return e;
        }
      }
    }

    throw new Error("No transfer leads to the next trip of the journey");
  }
}
