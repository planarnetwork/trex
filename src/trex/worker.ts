import { parentPort } from "node:worker_threads";
import { buildTransferChunks, type Job, searchRankChunks } from "./Pool.js";

/**
 * The worker entry point for preparation. Start it with
 * `new Worker(require.resolve("trex-planner/worker"))`.
 */
parentPort?.on("message", (job: Job) => {
  if (job.kind === "transfers") {
    const chunks = buildTransferChunks(job);
    parentPort?.postMessage(chunks, chunks.map(([, boardings]) => boardings.buffer));
  }
  else {
    searchRankChunks(job);
    parentPort?.postMessage(null);
  }
});
