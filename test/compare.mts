import {
  ConnectionScanAlgorithm, DepartAfterQuery as CsaQuery, JourneyFactory as CsaJourneyFactory, ScanResultsFactory,
  toGtfsData as toCsaData
} from "connection-scan-algorithm";
import { loadGTFS } from "@gb-transit/gtfs-loader";
import * as fs from "node:fs";
import { toGtfsData } from "../src/gtfs/GtfsLoader.js";
import type { Journey } from "../src/journey/Journey.js";
import { JourneyFactory } from "../src/journey/JourneyFactory.js";
import { DepartAfterQuery } from "../src/query/DepartAfterQuery.js";
import { Trex } from "../src/query/Trex.js";
import { chargedArrival, compare, trains } from "./charged.js";
import { dateOf, prepareDate } from "./feed.js";
import { queries } from "./queries.js";
import { problemWith } from "./valid.js";

/**
 * Plan the same journeys with connection-scan-algorithm and compare when they arrive and how many
 * trains they take: `npm run compare -- gtfs.zip 2027-01-12 [queries] [--previous-day] [--night]`
 *
 * The journeys are asked for between 05:00 and 22:00, or between midnight and 05:00 with `--night`.
 */
async function run() {
  const [filename = "gtfs.zip", on, count = "1000", ...flags] = process.argv.slice(2);
  const night = flags.includes("--night");
  const date = dateOf(on);
  const feed = await loadGTFS(fs.createReadStream(filename));
  const gtfs = toGtfsData(feed);
  const data = await prepareDate(gtfs, date, flags.includes("--previous-day"));
  const csaData = toCsaData(feed);
  const csa = new CsaQuery(new ConnectionScanAlgorithm(csaData, new ScanResultsFactory(csaData)), new CsaJourneyFactory(csaData));
  const departAfter = new DepartAfterQuery(new Trex(data), new JourneyFactory(data));
  const interchangeAt = (station: string) => gtfs.interchange[gtfs.stopTable.indexOf(station)];

  let state = 20261231;
  const next = (below: number) => {
    state = (state * 48271) % 2147483647;

    return state % below;
  };
  const codes = gtfs.callStations.flatMap(stations => [...stations]);
  const busy = () => gtfs.stopTable.nameOf(codes[next(codes.length)]);
  const sample: [string[], string[], number][] = [
    ...queries.flatMap(([o, d]) => (night ? [0, 1, 4] : [7, 10, 17]).map(hour => [o, d, hour * 3600] as [string[], string[], number])),
    ...Array.from({ length: Number(count) }, () => [[busy()], [busy()], 60 * (night ? next(5 * 60) : 5 * 60 + next(17 * 60))] as [string[], string[], number])
  ];
  const outcomes = new Map<string, number>();
  const differences: string[] = [];
  let invalid = 0;

  for (const [origins, destinations, time] of sample) {
    if (origins.some(o => destinations.includes(o))) {
      continue;
    }

    const found = departAfter.plan(origins, destinations, date, time);
    // CSA returns a journey for each destination: the earliest of them answers for the set
    const [expected] = (csa.plan(origins, destinations, date, time) as Journey[])
      .filter(journey => trains(journey) > 0)
      .sort((a, b) => chargedArrival(a, interchangeAt) - chargedArrival(b, interchangeAt) || trains(a) - trains(b));
    let outcome = compare(expected, found.filter(journey => trains(journey) > 0), interchangeAt);
    invalid += found.filter(journey => problemWith(journey, time, interchangeAt) !== null).length;

    if (outcome !== "same" && outcome !== "fewer trains") {
      differences.push(`${origins}-${destinations} at ${time}: ${outcome}`);
      const earlier = expected !== undefined && found.length > 0
        && Math.min(...found.map(j => chargedArrival(j, interchangeAt))) < chargedArrival(expected, interchangeAt);
      outcome = expected === undefined ? "only T-REX finds a journey" : earlier ? "T-REX arrives earlier" : "other";
    }
    else if (expected === undefined) {
      outcome = "neither finds a journey";
    }

    outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
  }

  console.log(differences.slice(0, 40).join("\n"));
  console.log(Object.fromEntries(outcomes), `invalid journeys: ${invalid}`);
}

run().catch(e => console.error(e));
