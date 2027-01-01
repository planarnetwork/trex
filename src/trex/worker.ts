import { parentPort } from "node:worker_threads";
import { type Job, runJob } from "./Pool.js";

/**
 * The worker entry point for preparation in Node. Start it with
 * `new Worker(require.resolve("trex-planner/worker"))`.
 */
parentPort?.on("message", (job: Job) => parentPort?.postMessage(...runJob(job)));
