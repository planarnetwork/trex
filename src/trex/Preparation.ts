import type { DateNumber } from "@gb-transit/gtfs-loader";
import type { Worker } from "node:worker_threads";
import type { GtfsData } from "../gtfs/GtfsLoader.js";
import { dateNumber } from "../query/dates.js";
import { uint32, int32, uint8 } from "./memory.js";
import { buildOverlays, type Overlays } from "./Overlays.js";
import { partition } from "./Partition.js";
import { Pool } from "./Pool.js";
import { buildTimetable, type Timetable } from "./Timetable.js";
import type { Transfers } from "./Transfers.js";

export interface PrepareOptions {
  /** how many times the network is split in two, 5 unless given. 0 leaves out T-REX: plain Trip-Based routing */
  levels?: number;
  /** the share of each end of a split that stays on its side, in per cent */
  imbalance?: number;
  /** also plan with the trips of the day before still running after midnight, true unless given */
  previousDay?: boolean;
  /** the number of workers to prepare with. More than one needs createWorker */
  threads?: number;
  /** starts a worker: `() => new Worker(require.resolve("trex-planner/worker"))` */
  createWorker?: () => Worker;
}

/** Everything queries need for one date. */
export interface TrexData {
  gtfs: GtfsData;
  date: DateNumber;
  previousDay: boolean;
  timetable: Timetable;
  overlays: Overlays;
  /** the rank of each transfer, which saving keeps */
  rank: Uint8Array;
}

/**
 * Prepares the queries of one date: the trips that run, the transfers between them, the partition of
 * the stations and the rank of each transfer.
 */
export async function prepare(gtfs: GtfsData, date: Date, options: PrepareOptions = {}): Promise<TrexData> {
  const { levels = 5, imbalance = 25, previousDay = true, threads = 1, createWorker } = options;

  if (!Number.isInteger(levels) || levels < 0 || levels > 16) {
    throw new Error(`levels is a whole number from 0 to 16, not ${levels}`);
  }

  const timetable = buildTimetable(gtfs, dateNumber(date), previousDay);
  const cell = partition(timetable, gtfs.positions, levels, imbalance);
  const pool = new Pool(timetable, threads, createWorker);

  try {
    const transfers = await pool.transfers();
    const rank = await pool.ranks(transfers, cell, levels);
    const overlays = buildOverlays(timetable, transfers, rank, cell, levels);

    return { gtfs, date: dateNumber(date), previousDay, timetable, overlays, rank };
  }
  finally {
    await pool.close();
  }
}

const FORMAT = 1;

interface Header {
  format: number;
  date: DateNumber;
  previousDay: boolean;
  levels: number;
  positionBits: number;
  events: number;
  stations: number;
  transfers: number;
  /** a checksum of the timetable, which the feed loaded against must give again */
  check: number;
}

/**
 * The slow part of a preparation as bytes: the transfers, their ranks and the cells. The feed is not
 * in it.
 */
export function savePreparation({ date, previousDay, timetable, overlays, rank }: TrexData): Uint8Array {
  const [transfers] = overlays.byLevel;
  const header: Header = {
    format: FORMAT,
    date,
    previousDay,
    levels: overlays.levels,
    positionBits: transfers.positionBits,
    events: timetable.events,
    stations: timetable.stations,
    transfers: transfers.target.length,
    check: checksum(timetable)
  };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const sections = [overlays.cell, transfers.start, transfers.target, rank];
  const size = sections.reduce((total, section) => total + section.byteLength, 4 + json.length);
  const bytes = new Uint8Array(size);
  new DataView(bytes.buffer).setUint32(0, json.length, true);
  bytes.set(json, 4);
  let offset = 4 + json.length;

  for (const section of sections) {
    bytes.set(new Uint8Array(section.buffer, section.byteOffset, section.byteLength), offset);
    offset += section.byteLength;
  }

  return bytes;
}

/**
 * A saved preparation, put back together with the feed it was made from. The timetable is built from
 * the feed again, which is quick beside finding the transfers.
 */
export function loadPreparation(gtfs: GtfsData, bytes: Uint8Array): TrexData {
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  const header: Header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length)));

  if (header.format !== FORMAT) {
    throw new Error(`This preparation was saved in format ${header.format}, not ${FORMAT}`);
  }

  const timetable = buildTimetable(gtfs, header.date, header.previousDay);

  if (timetable.events !== header.events || timetable.stations !== header.stations || checksum(timetable) !== header.check) {
    throw new Error("This preparation was made from a different feed");
  }

  let offset = 4 + length;
  const read = <T extends Int32Array | Uint32Array | Uint8Array>(into: T): T => {
    new Uint8Array(into.buffer).set(bytes.subarray(offset, offset + into.byteLength));
    offset += into.byteLength;

    return into;
  };
  const cell = read(int32(header.stations));
  const transfers: Transfers = {
    start: read(int32(header.events + 1)),
    target: read(uint32(header.transfers)),
    positionBits: header.positionBits
  };
  const rank = read(uint8(header.transfers));
  const overlays = buildOverlays(timetable, transfers, rank, cell, header.levels);

  return { gtfs, date: header.date, previousDay: header.previousDay, timetable, overlays, rank };
}

function checksum(timetable: Timetable): number {
  let hash = 0;

  for (const array of [timetable.eventStation, timetable.eventArrival, timetable.eventDeparture, timetable.walkDuration]) {
    for (let i = 0; i < array.length; i++) {
      hash = (Math.imul(hash, 31) + array[i]) | 0;
    }
  }

  return hash;
}
