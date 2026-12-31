import {
  type GTFSFeed, type GTFSSource, type Interchange, loadGTFS, normalise, type StopID, type StopIndex,
  type StopTime, type Trip
} from "@gb-transit/gtfs-loader";
import type { Transfer } from "../journey/Journey.js";
import { StopTable } from "./StopTable.js";

/**
 * Returns the stations, trips, footpaths and interchange times of a GTFS zip.
 */
export async function loadGtfs(source: GTFSSource): Promise<GtfsData> {
  return toGtfsData(await loadGTFS(source));
}

/**
 * Puts a feed into the terms the planner works in.
 *
 * `normalise` resolves stops to the station they belong to, defines footpaths and interchange times
 * at those stations, picks out the calls a passenger can actually use, and adds a trip for each
 * coupling so that staying on a vehicle that carries on as another service is one trip rather than
 * a change. What is left here is numbering the stations.
 */
export function toGtfsData(feed: GTFSFeed): GtfsData {
  const { trips, calls, transfers, interchange, stations } = normalise(feed);
  const stopTable = new StopTable();
  const callStations = calls.map(trip => Int32Array.from(trip, call => stopTable.intern(stations.get(call.stop) ?? call.stop)));

  for (const transfer of transfers) {
    stopTable.intern(transfer.origin);
    stopTable.intern(transfer.destination);
  }

  return {
    trips,
    calls,
    callStations,
    transfers,
    interchange: indexInterchange(interchange, stopTable),
    positions: stationPositions(feed.stops, stations, stopTable),
    stopTable,
    stops: feed.stops,
    stations
  };
}

/**
 * The interchange time at each station, by index. A station the feed gave no time for is one a
 * change takes no time at.
 */
function indexInterchange(interchange: Interchange, stops: StopTable): Int32Array {
  const times = new Int32Array(stops.size);

  for (let s = 0; s < stops.size; s++) {
    times[s] = interchange[stops.nameOf(s)] ?? 0;
  }

  return times;
}

/**
 * Where each station is, which the network is partitioned by: the stop the others belong to, or
 * any of its stops where the feed has no such row.
 */
function stationPositions(stops: StopIndex, stations: Map<StopID, StopID>, stopTable: StopTable): Position[] {
  const positions: Position[] = Array.from({ length: stopTable.size }, () => ({ latitude: 0, longitude: 0 }));
  const hasParent = new Uint8Array(stopTable.size);

  for (const stop of Object.values(stops)) {
    const station = stopTable.indexOf(stations.get(stop.id) ?? stop.id);

    if (station >= 0 && !hasParent[station]) {
      positions[station] = { latitude: stop.latitude, longitude: stop.longitude };
      hasParent[station] = stop.parentStation === undefined ? 1 : 0;
    }
  }

  return positions;
}

export interface Position {
  latitude: number;
  longitude: number;
}

/**
 * Contents of the GTFS zip file
 */
export interface GtfsData {
  /** the trips a passenger can use, including the through trip of each coupling */
  trips: Trip[];
  /** the calls of each trip that can be boarded or alighted at */
  calls: StopTime[][];
  /** the station of each of those calls */
  callStations: Int32Array[];
  /** the footpaths between stations */
  transfers: Transfer[];
  /** interchange time at each station, by index */
  interchange: Int32Array;
  /** where each station is, by index */
  positions: Position[];
  /** the stations, numbered */
  stopTable: StopTable;
  /** the feed's stops, as it gave them, which may identify individual platforms */
  stops: StopIndex;
  /** feed stop id to the station it belongs to, which is what journeys are planned between */
  stations: Map<StopID, StopID>;
}

