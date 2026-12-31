import * as fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { type GtfsData, loadGtfs } from "../src/gtfs/GtfsLoader.js";
import { prepare, type TrexData } from "../src/trex/Preparation.js";

// the scripts run the source, which tsx lets a worker load too
export const createWorker = () => new Worker(path.resolve("src/trex/worker.ts"), { execArgv: ["--import", "tsx"] });

export function load(filename: string): Promise<GtfsData> {
  return loadGtfs(fs.createReadStream(filename));
}

/** Prepare a date on the threads TREX_THREADS names, 8 unless it says otherwise. */
export function prepareDate(gtfs: GtfsData, date: Date, previousDay = true): Promise<TrexData> {
  return prepare(gtfs, date, { previousDay, threads: Number(process.env.TREX_THREADS ?? 8), createWorker });
}

export function timeOf(hhmm: string): number {
  const [hours, minutes] = hhmm.split(":").map(Number);

  return hours * 3600 + minutes * 60;
}

/** A date given as 2027-01-12, today unless given. */
export function dateOf(date: string | undefined): Date {
  return date === undefined ? new Date() : new Date(`${date}T00:00:00`);
}
