import {
  ConnectionScanAlgorithm, DepartAfterQuery as CsaQuery, JourneyFactory as CsaJourneyFactory, ScanResultsFactory,
  toGtfsData as toCsaData
} from "connection-scan-algorithm";
import { describe, expect, it } from "vitest";
import type { Journey } from "../../src/journey/Journey.js";
import { compare, trains } from "../charged.js";
import { random, randomFeed } from "./random.js";
import { queries, TUESDAY } from "./util.js";

describe("compared with connection-scan-algorithm", () => {

  it("arrives at the same time, with no more trains, on random feeds", async () => {
    const differences: string[] = [];
    let compared = 0;
    let fewerTrains = 0;

    for (let seed = 1; seed <= 20; seed++) {
      const gtfs = randomFeed(seed);
      const csaData = toCsaData(gtfs);
      const csa = new CsaQuery(new ConnectionScanAlgorithm(csaData, new ScanResultsFactory(csaData)), new CsaJourneyFactory(csaData));
      const { departAfter, data } = await queries(gtfs);
      const interchangeAt = (station: string) => data.gtfs.interchange[data.gtfs.stopTable.indexOf(station)];
      const next = random(seed + 100);

      for (let q = 0; q < 150; q++) {
        const origin = `S${next(30)}`;
        const destination = `S${next(30)}`;
        const time = 4 * 3600 + 60 * next(16 * 60);

        if (origin === destination) {
          continue;
        }

        const [expected] = csa.plan([origin], [destination], TUESDAY, time);
        const found = departAfter.plan([origin], [destination], TUESDAY, time);
        // CSA gives the times of a journey walked all the way as 0
        if (expected !== undefined && trains(expected as Journey) === 0) {
          continue;
        }

        compared++;
        const outcome = compare(expected as Journey | undefined, found, interchangeAt);

        if (outcome === "fewer trains") {
          fewerTrains++;
        }
        else if (outcome !== "same") {
          differences.push(`seed ${seed} ${origin}-${destination} at ${time}: ${outcome}`);
        }
      }
    }

    expect(differences).toEqual([]);
    expect(compared).toBeGreaterThan(2000);
    expect(fewerTrains).toBeLessThan(compared / 20);
  });

});
