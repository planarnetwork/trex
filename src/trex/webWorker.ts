import { type Job, runJob } from "./Pool.js";

const scope = globalThis as unknown as {
  onmessage: (event: { data: Job }) => void;
  postMessage(message: unknown, transfer: ArrayBuffer[]): void;
};

/** The worker entry point for preparation in a browser, which `trex-planner/worker` is there. */
scope.onmessage = ({ data }) => scope.postMessage(...runJob(data));
