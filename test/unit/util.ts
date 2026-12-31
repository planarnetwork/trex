import {
  type GTFSFeed, Service, type ServiceCalendar, type Stop, type StopID, type StopTime, type Time, type Transfer,
  type Trip
} from "@gb-transit/gtfs-loader";
import { type GtfsData, toGtfsData } from "../../src/gtfs/GtfsLoader.js";
import { isTransfer, type Journey } from "../../src/journey/Journey.js";
import { JourneyFactory } from "../../src/journey/JourneyFactory.js";
import { DepartAfterQuery } from "../../src/query/DepartAfterQuery.js";
import { RangeQuery } from "../../src/query/RangeQuery.js";
import { Trex } from "../../src/query/Trex.js";
import { type PrepareOptions, prepare } from "../../src/trex/Preparation.js";

export const allDays = { 0: true, 1: true, 2: true, 3: true, 4: true, 5: true, 6: true };

export const everyDay = new Service(20190101, 20991231, allDays, {});

export const TUESDAY = new Date("2026-09-08T09:00:00");

/**
 * A call at a stop, arriving and departing at the same time.
 */
export function st(stop: StopID, time: Time): StopTime {
  return { stop, pickUp: true, dropOff: true, departureTime: time, arrivalTime: time };
}

/**
 * A trip with the given calls, running every day unless given a calendar.
 */
export function trip(tripId: string, stopTimes: StopTime[], service: ServiceCalendar = everyDay): Trip {
  return { tripId, serviceId: tripId, service, stopTimes };
}

/**
 * A footpath, available all day.
 */
export function walk(origin: StopID, destination: StopID, duration: Time): Transfer {
  return { origin, destination, duration, startTime: 0, endTime: Number.MAX_SAFE_INTEGER };
}

/**
 * The footpaths indexed by the stop they leave from, as the loader gives them.
 */
export function byOrigin(...transfers: Transfer[]): GTFSFeed["transfers"] {
  const index: GTFSFeed["transfers"] = {};

  for (const transfer of transfers) {
    index[transfer.origin] ??= [];
    index[transfer.origin].push(transfer);
  }

  return index;
}

export function feed(overrides: Partial<GTFSFeed> = {}): GTFSFeed {
  return {
    trips: [],
    transfers: {},
    links: [],
    interchange: {},
    stops: {},
    routes: {},
    agencies: {},
    areas: {},
    shapes: {},
    ...overrides
  };
}

export function station(id: StopID, latitude = 0, longitude = 0): Stop {
  return { id, code: id, latitude, longitude, locationType: 1 };
}

export function platform(id: StopID, parentStation: StopID, latitude = 0, longitude = 0): Stop {
  return { id, latitude, longitude, locationType: 0, parentStation };
}

export const platforms: Record<StopID, Stop> = {
  NRW: station("NRW"),
  NRW1: platform("NRW1", "NRW"),
  NRW2: platform("NRW2", "NRW"),
  DIS: station("DIS"),
  DIS1: platform("DIS1", "DIS"),
  DIS2: platform("DIS2", "DIS"),
  LST: station("LST"),
  LST8: platform("LST8", "LST")
};

export function gtfsOf(overrides: Partial<GTFSFeed>): GtfsData {
  return toGtfsData(feed(overrides));
}

/**
 * The queries a caller would wire together over a feed, prepared for TUESDAY.
 */
export async function queries(overrides: Partial<GTFSFeed>, options: PrepareOptions = {}) {
  const data = await prepare(gtfsOf(overrides), TUESDAY, options);
  const trex = new Trex(data);
  const factory = new JourneyFactory(data);

  return {
    data,
    departAfter: new DepartAfterQuery(trex, factory),
    range: new RangeQuery(trex, factory)
  };
}

/**
 * Each leg as the trip it was taken on and the stations it ran between, or a walk.
 */
export function legsOf(journey: Journey): string[] {
  return journey.legs.map(leg => isTransfer(leg)
    ? `walk:${leg.origin}-${leg.destination}`
    : `${leg.trip.tripId}:${leg.origin}-${leg.destination}`
  );
}
