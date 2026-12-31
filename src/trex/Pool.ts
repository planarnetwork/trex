import { once } from "node:events";
import type { Worker } from "node:worker_threads";
import { int32, IntList, uint8 } from "./memory.js";
import { borderEvents, type LevelTransfers, levelTransfers, RankSearch, successors } from "./Ranks.js";
import type { Timetable } from "./Timetable.js";
import { joinTransfers, TransferBuilder, type Transfers } from "./Transfers.js";

const TRIPS_PER_CHUNK = 256;
const SEARCHES_PER_CHUNK = 64;

export interface TransferJob {
  kind: "transfers";
  timetable: Timetable;
  counts: Int32Array;
  next: Int32Array;
}

export type TransferResult = [chunk: number, boardings: Int32Array<ArrayBuffer>][];

export interface RankJob {
  kind: "ranks";
  timetable: Timetable;
  transfers: LevelTransfers;
  successor: Int32Array;
  cell: Int32Array;
  rank: Uint8Array;
  events: Int32Array;
  level: number;
  next: Int32Array;
}

export type Job = TransferJob | RankJob;

export function buildTransferChunks({ timetable, counts, next }: TransferJob): TransferResult {
  const builder = new TransferBuilder(timetable);
  const out = new IntList();
  const chunks: TransferResult = [];

  for (;;) {
    const chunk = Atomics.add(next, 0, 1);
    const first = chunk * TRIPS_PER_CHUNK;

    if (first >= timetable.trips) {
      return chunks;
    }

    out.length = 0;

    for (let trip = first, end = Math.min(first + TRIPS_PER_CHUNK, timetable.trips); trip < end; trip++) {
      builder.trip(trip, out, counts);
    }

    chunks.push([chunk, out.toArray()]);
  }
}

export function searchRankChunks({ timetable, events, level, transfers, successor, cell, rank, next }: RankJob): void {
  const search = new RankSearch(timetable, cell, rank);

  for (;;) {
    const first = Atomics.add(next, 0, SEARCHES_PER_CHUNK);

    if (first >= events.length) {
      return;
    }

    for (let i = first, end = Math.min(first + SEARCHES_PER_CHUNK, events.length); i < end; i++) {
      search.run(events[i], level, transfers, successor);
    }
  }
}

/** Runs the two slow steps of preparation on this thread, or on workers sharing the timetable. */
export class Pool {
  private readonly workers: Worker[] = [];

  constructor(
    private readonly timetable: Timetable,
    threads: number,
    createWorker?: () => Worker
  ) {
    if (threads > 1) {
      if (createWorker === undefined) {
        throw new Error("Preparing on more than one thread needs createWorker");
      }

      for (let i = 0; i < threads; i++) {
        this.workers.push(createWorker());
      }
    }
  }

  public async close(): Promise<void> {
    await Promise.all(this.workers.map(worker => worker.terminate()));
  }

  public async transfers(): Promise<Transfers> {
    const { timetable } = this;
    const job: TransferJob = { kind: "transfers", timetable, counts: int32(timetable.events), next: int32(1) };
    const results = this.workers.length > 0 ? await this.broadcast<TransferResult>(job) : [buildTransferChunks(job)];
    const chunks = results.flat().sort(([a], [b]) => a - b);

    return joinTransfers(timetable, job.counts, chunks.map(([, boardings]) => boardings));
  }

  /** The rank of each transfer: the lowest level at which it is not needed to cross its cell. */
  public async ranks(transfers: Transfers, cell: Int32Array, levels: number): Promise<Uint8Array<SharedArrayBuffer>> {
    const { timetable } = this;
    const count = transfers.target.length;
    let followed: LevelTransfers = { ...transfers, id: int32(count) };

    for (let x = 0; x < count; x++) {
      followed.id[x] = x;
    }

    const rank = uint8(count);

    for (let level = 0; level < levels; level++) {
      const border = borderEvents(timetable, cell, level);
      const events = int32(border.length);
      events.set(border);

      if (level > 0) {
        followed = levelTransfers(followed, rank, level);
      }

      const job: RankJob = {
        kind: "ranks",
        timetable,
        transfers: followed,
        successor: successors(timetable, cell, level),
        cell,
        rank,
        events,
        level,
        next: int32(1)
      };

      if (this.workers.length > 0) {
        await this.broadcast(job);
      }
      else {
        searchRankChunks(job);
      }
    }

    return rank;
  }

  private broadcast<R>(job: Job): Promise<R[]> {
    return Promise.all(this.workers.map(async worker => {
      const reply = once(worker, "message");
      worker.postMessage(job);
      const [result] = await reply;

      return result as R;
    }));
  }
}
