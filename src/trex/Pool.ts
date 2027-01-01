import { canShareMemory, int32, int32From, IntList, uint8 } from "./memory.js";
import { borderEvents, type LevelTransfers, levelTransfers, RankSearch, successors } from "./Ranks.js";
import type { Timetable } from "./Timetable.js";
import { joinTransfers, TransferBuilder, type Transfers } from "./Transfers.js";

const TRIPS_PER_CHUNK = 256;
const SEARCHES_PER_CHUNK = 64;

/** What preparation needs of a worker: a Node `Worker` from `worker_threads`, or a web `Worker`. */
export type PreparationWorker = {
  postMessage(job: unknown): void;
  terminate(): unknown;
} & ({
  once(event: string, listener: (value: unknown) => void): unknown;
  off(event: string, listener: (value: unknown) => void): unknown;
} | {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
});

/** The chunks a job takes: those numbered `next`, `next + stride` and so on, claimed one at a time. */
interface Claims {
  next: Int32Array;
  stride: number;
}

export interface TransferJob extends Claims {
  kind: "transfers";
  timetable: Timetable;
  counts: Int32Array;
}

export type TransferChunks = [chunk: number, boardings: Int32Array<ArrayBuffer>][];

interface TransferReply {
  chunks: TransferChunks;
  counts: Int32Array;
}

export interface RankJob extends Claims {
  kind: "ranks";
  timetable: Timetable;
  transfers: LevelTransfers;
  successor: Int32Array;
  cell: Int32Array;
  rank: Uint8Array;
  events: Int32Array;
  level: number;
}

export type Job = TransferJob | RankJob;

export function buildTransferChunks({ timetable, counts, next, stride }: TransferJob): TransferChunks {
  const builder = new TransferBuilder(timetable);
  const out = new IntList();
  const chunks: TransferChunks = [];

  for (;;) {
    const chunk = Atomics.add(next, 0, stride);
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

export function searchRankChunks(job: RankJob): void {
  const { timetable, events, level, transfers, successor, cell, rank, next, stride } = job;
  const search = new RankSearch(timetable, cell, rank);

  for (;;) {
    const first = Atomics.add(next, 0, stride) * SEARCHES_PER_CHUNK;

    if (first >= events.length) {
      return;
    }

    for (let i = first, end = Math.min(first + SEARCHES_PER_CHUNK, events.length); i < end; i++) {
      search.run(events[i], level, transfers, successor);
    }
  }
}

/**
 * Does a job in a worker: what to reply, and the buffers to hand over rather than copy. Without
 * shared memory the reply is all the caller sees of what was written.
 */
export function runJob(job: Job): [reply: unknown, transfer: ArrayBuffer[]] {
  if (job.kind === "transfers") {
    const chunks = buildTransferChunks(job);
    const transfer = chunks.map(([, boardings]) => boardings.buffer);
    const reply: TransferReply = { chunks, counts: job.counts };

    return [reply, canShareMemory ? transfer : [...transfer, job.counts.buffer as ArrayBuffer]];
  }

  searchRankChunks(job);

  return [job.rank, canShareMemory ? [] : [job.rank.buffer as ArrayBuffer]];
}

function replyFrom(worker: PreparationWorker): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if ("once" in worker) {
      const answered = (reply: unknown) => {
        worker.off("error", reject);
        resolve(reply);
      };
      worker.once("message", answered);
      worker.once("error", reject);
    }
    else {
      const answered = (event: Event) => {
        worker.removeEventListener("message", answered);
        worker.removeEventListener("error", failed);
        resolve((event as MessageEvent).data);
      };
      const failed = (event: Event) => {
        reject(new Error((event as ErrorEvent).message || "A preparation worker failed"));
      };
      worker.addEventListener("message", answered);
      worker.addEventListener("error", failed);
    }
  });
}

/** Runs the two slow steps of preparation on this thread, or on workers. */
export class Pool {
  private readonly workers: PreparationWorker[] = [];

  constructor(
    private readonly timetable: Timetable,
    threads: number,
    createWorker?: () => PreparationWorker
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
    const job: TransferJob = {
      kind: "transfers", timetable, counts: int32(timetable.events), next: int32(1), stride: 1
    };
    let found: TransferChunks;

    if (this.workers.length > 0) {
      const replies = await this.broadcast<TransferReply>(job);
      found = replies.flatMap(reply => reply.chunks);

      if (!canShareMemory) {
        for (const { counts } of replies) {
          for (let e = 0; e < counts.length; e++) {
            job.counts[e] += counts[e];
          }
        }
      }
    }
    else {
      found = buildTransferChunks(job);
    }

    found.sort(([a], [b]) => a - b);

    return joinTransfers(timetable, job.counts, found.map(([, boardings]) => boardings));
  }

  /** The rank of each transfer: the lowest level at which it is not needed to cross its cell. */
  public async ranks(transfers: Transfers, cell: Int32Array, levels: number): Promise<Uint8Array> {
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
        next: int32(1),
        stride: 1
      };

      if (this.workers.length > 0) {
        const replies = await this.broadcast<Uint8Array>(job);

        // a search only raises ranks, and a level's are higher than those before it
        if (!canShareMemory) {
          for (const reply of replies) {
            for (let x = 0; x < count; x++) {
              rank[x] = Math.max(rank[x], reply[x]);
            }
          }
        }
      }
      else {
        searchRankChunks(job);
      }
    }

    return rank;
  }

  /**
   * Gives every worker the job and waits for their replies. With shared memory they claim chunks from
   * one counter. Without it each has a copy of the job, so takes every nth chunk.
   */
  private broadcast<R>(job: Job): Promise<R[]> {
    const stride = this.workers.length;

    return Promise.all(this.workers.map(async (worker, i) => {
      const reply = replyFrom(worker);
      worker.postMessage(canShareMemory ? job : { ...job, next: int32From([i]), stride });

      return await reply as R;
    }));
  }
}
