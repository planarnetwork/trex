import path from "node:path";
import { Worker } from "node:worker_threads";
import { describe, expect, it, vi } from "vitest";
import { loadPreparation, prepare, savePreparation } from "../../../src/trex/Preparation.js";
import { randomFeed } from "../random.js";
import { gtfsOf, TUESDAY } from "../util.js";

// the workers run the source, which tsx lets them load
const createWorker = () => new Worker(path.resolve("src/trex/worker.ts"), { execArgv: ["--import", "tsx"] });

describe("prepare", () => {
  const gtfs = gtfsOf(randomFeed(2, 40, 600));

  it("gives the same result on workers as on one thread", async () => {
    const single = await prepare(gtfs, TUESDAY);
    const parallel = await prepare(gtfs, TUESDAY, { threads: 3, createWorker });

    expect(savePreparation(parallel)).toEqual(savePreparation(single));
  }, 30000);

  it("gives the same result on workers which cannot share memory", async () => {
    const single = await prepare(gtfs, TUESDAY);
    const unshare = "data:text/javascript,delete globalThis.SharedArrayBuffer";
    const isolated = () => new Worker(path.resolve("src/trex/worker.ts"), { execArgv: ["--import", "tsx", "--import", unshare] });
    vi.stubGlobal("SharedArrayBuffer", undefined);
    vi.resetModules();

    try {
      const unshared = await import("../../../src/trex/Preparation.js");
      const parallel = await unshared.prepare(gtfs, TUESDAY, { threads: 3, createWorker: isolated });

      expect(parallel.rank.buffer).toBeInstanceOf(ArrayBuffer);
      expect(unshared.savePreparation(parallel)).toEqual(savePreparation(single));
    }
    finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  }, 30000);

  it("loads what it saved", async () => {
    const data = await prepare(gtfs, TUESDAY, { levels: 3 });
    const loaded = loadPreparation(gtfs, savePreparation(data));

    expect(loaded.date).toBe(20260908);
    expect(loaded.overlays).toEqual(data.overlays);
  });

  it("refuses to load against another feed", async () => {
    const bytes = savePreparation(await prepare(gtfs, TUESDAY));

    expect(() => loadPreparation(gtfsOf(randomFeed(3, 40, 600)), bytes)).toThrow("different feed");
  });

  it("needs workers to use more than one thread", async () => {
    await expect(prepare(gtfs, TUESDAY, { threads: 2 })).rejects.toThrow("createWorker");
  });

});
