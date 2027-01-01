import { type DateNumber, getDayOfWeek, addDays } from "@gb-transit/gtfs-loader";
import type { GtfsData } from "../gtfs/GtfsLoader.js";
import { buildWalks, type Walks } from "./Footpaths.js";
import { int32, int32From, uint16, uint8 } from "./memory.js";

export const DAY = 86400;

export const PICK_UP = 1;
export const SET_DOWN = 2;

/**
 * The trips of one date as flat arrays in shared memory. Trips of line `l` are `lineTrip[l]` to
 * `lineTrip[l + 1]`; events (calls) of trip `t` are `tripEvent[t]` to `tripEvent[t + 1]`. A line's
 * trips call at the same stations and none overtakes another. Departures of line `l` are also held
 * by column: the departure at position `i` of its `k`th trip is
 * `departures[lineDepartures[l] + i * trips + k]`.
 *
 * Times are seconds after midnight at the start of the date, so a trip of the day before still
 * running has times from before it.
 */
export interface Timetable extends Walks {
  stations: number;
  trips: number;
  lines: number;
  events: number;

  lineTrip: Int32Array;
  lineDepartures: Int32Array;
  departures: Int32Array;

  tripLine: Int32Array;
  tripEvent: Int32Array;
  tripLength: Uint16Array;
  /** The feed's trip each trip is, as an index into `GtfsData.trips`, and what to add to its times. */
  tripSource: Int32Array;
  tripShift: Int32Array;

  eventTrip: Int32Array;
  eventStation: Int32Array;
  eventArrival: Int32Array;
  eventDeparture: Int32Array;
  eventFlags: Uint8Array;

  /** The interchange time at each station. */
  change: Int32Array;

  /** The lines picking up at station `s`, and where on them: `boardingStart[s]` to `boardingStart[s + 1]`. */
  boardingStart: Int32Array;
  boardingLine: Int32Array;
  boardingPosition: Int32Array;
}

/** A trip of the feed running on a date `shift` seconds from the one planned for. */
interface Instance {
  source: number;
  shift: number;
}

/**
 * The trips running on the date, and those of the day before still running after midnight.
 */
export function buildTimetable(gtfs: GtfsData, date: DateNumber, previousDay = true): Timetable {
  const instances = running(gtfs, date, 0);

  if (previousDay) {
    instances.push(...running(gtfs, addDays(date, -1), -DAY));
  }

  return layOut(gtfs, groupLines(gtfs, instances), date);
}

function running({ trips, calls }: GtfsData, date: DateNumber, shift: number): Instance[] {
  const dow = getDayOfWeek(date);
  const instances: Instance[] = [];

  for (let source = 0; source < trips.length; source++) {
    if (trips[source].service.runsOn(date, dow) && calls[source][calls[source].length - 1].arrivalTime + shift >= 0) {
      instances.push({ source, shift });
    }
  }

  return instances;
}

/** Puts each instance on the first line of its stopping pattern whose last trip is nowhere later. */
function groupLines({ calls, callStations }: GtfsData, instances: Instance[]): Instance[][] {
  const first = (i: Instance) => calls[i.source][0].departureTime + i.shift;
  const last = (i: Instance) => calls[i.source][calls[i.source].length - 1].arrivalTime + i.shift;
  instances.sort((a, b) => first(a) - first(b) || last(a) - last(b) || a.source - b.source || a.shift - b.shift);

  const lines: Instance[][] = [];
  const patterns = new Map<string, Instance[][]>();

  for (const instance of instances) {
    const stations = callStations[instance.source];
    const trip = calls[instance.source];
    const key = trip.map((call, i) => `${stations[i]}${call.pickUp ? "p" : ""}${call.dropOff ? "d" : ""}`).join();
    let pattern = patterns.get(key);

    if (pattern === undefined) {
      pattern = [];
      patterns.set(key, pattern);
    }

    const line = pattern.find(candidate => {
      const earlier = candidate[candidate.length - 1];

      return calls[earlier.source].every((call, i) =>
        call.arrivalTime + earlier.shift <= trip[i].arrivalTime + instance.shift
        && call.departureTime + earlier.shift <= trip[i].departureTime + instance.shift
      );
    });

    if (line === undefined) {
      const created = [instance];
      pattern.push(created);
      lines.push(created);
    }
    else {
      line.push(instance);
    }
  }

  return lines;
}

/** The flags of a call. A journey cannot start by alighting at the first or end by boarding at the last. */
function flagsOf(gtfs: GtfsData, source: number, position: number): number {
  const trip = gtfs.calls[source];
  const call = trip[position];

  return (call.pickUp && position < trip.length - 1 ? PICK_UP : 0) | (call.dropOff && position > 0 ? SET_DOWN : 0);
}

function layOut(gtfs: GtfsData, lines: Instance[][], date: DateNumber): Timetable {
  const { calls, callStations, stopTable } = gtfs;
  const stations = stopTable.size;
  let trips = 0;
  let events = 0;

  for (const line of lines) {
    trips += line.length;
    events += line.length * calls[line[0].source].length;
  }

  if (events >= 2 ** 30) {
    throw new Error(`Too many calls in one day: ${events}`);
  }

  const lineTrip = int32(lines.length + 1);
  const lineDepartures = int32(lines.length + 1);
  const departures = int32(events);
  const tripLine = int32(trips);
  const tripEvent = int32(trips + 1);
  const tripLength = uint16(trips);
  const tripSource = int32(trips);
  const tripShift = int32(trips);
  const eventTrip = int32(events);
  const eventStation = int32(events);
  const eventArrival = int32(events);
  const eventDeparture = int32(events);
  const eventFlags = uint8(events);
  const boardingStart = int32(stations + 1);

  let trip = 0;
  let event = 0;

  lines.forEach((line, l) => {
    const firstEvent = event;
    const length = calls[line[0].source].length;
    lineTrip[l] = trip;
    lineDepartures[l] = firstEvent;

    line.forEach(({ source, shift }, k) => {
      tripLine[trip] = l;
      tripEvent[trip] = event;
      tripLength[trip] = length;
      tripSource[trip] = source;
      tripShift[trip] = shift;

      for (let i = 0; i < length; i++, event++) {
        eventTrip[event] = trip;
        eventStation[event] = callStations[source][i];
        eventArrival[event] = calls[source][i].arrivalTime + shift;
        eventDeparture[event] = calls[source][i].departureTime + shift;
        eventFlags[event] = flagsOf(gtfs, source, i);
        departures[firstEvent + i * line.length + k] = eventDeparture[event];
      }

      trip++;
    });

    for (let i = 0; i < length; i++) {
      if (eventFlags[firstEvent + i] & PICK_UP) {
        boardingStart[eventStation[firstEvent + i] + 1]++;
      }
    }
  });
  lineTrip[lines.length] = trip;
  lineDepartures[lines.length] = event;
  tripEvent[trips] = event;

  for (let s = 0; s < stations; s++) {
    boardingStart[s + 1] += boardingStart[s];
  }

  const boardingLine = int32(boardingStart[stations]);
  const boardingPosition = int32(boardingStart[stations]);
  const next = boardingStart.slice(0, stations);

  lines.forEach((_, l) => {
    const first = tripEvent[lineTrip[l]];

    for (let e = first, end = tripEvent[lineTrip[l] + 1]; e < end; e++) {
      if (eventFlags[e] & PICK_UP) {
        const boarding = next[eventStation[e]]++;
        boardingLine[boarding] = l;
        boardingPosition[boarding] = e - first;
      }
    }
  });

  return {
    stations,
    trips,
    lines: lines.length,
    events,
    lineTrip,
    lineDepartures,
    departures,
    tripLine,
    tripEvent,
    tripLength,
    tripSource,
    tripShift,
    eventTrip,
    eventStation,
    eventArrival,
    eventDeparture,
    eventFlags,
    change: int32From(gtfs.interchange),
    boardingStart,
    boardingLine,
    boardingPosition,
    ...buildWalks(gtfs, date)
  };
}

export function longestTrip({ tripLength }: Timetable): number {
  let longest = 0;

  for (const length of tripLength) {
    longest = Math.max(longest, length);
  }

  return longest;
}

/** The first trip of `line` leaving position `position` at or after `ready`, or -1. */
export function earliestTrip(timetable: Timetable, line: number, position: number, ready: number): number {
  const firstTrip = timetable.lineTrip[line];
  const count = timetable.lineTrip[line + 1] - firstTrip;
  const base = timetable.lineDepartures[line] + position * count;
  const departures = timetable.departures;
  let low = 0;
  let high = count;

  while (low < high) {
    const middle = (low + high) >>> 1;

    if (departures[base + middle] < ready) {
      low = middle + 1;
    }
    else {
      high = middle;
    }
  }

  return low === count ? -1 : firstTrip + low;
}
