import { describe, expect, it } from "vitest";
import { isTransfer } from "../../../src/journey/Journey.js";
import { TrexAlgorithm } from "../../../src/trex/TrexAlgorithm.js";
import { problemWith } from "../../valid.js";
import { random, randomFeed } from "../random.js";
import { queries, TUESDAY } from "../util.js";

const HOUR = 3600;

/** Queries over random feeds, prepared with T-REX and as plain Trip-Based routing. */
async function* randomQueries(feeds: number, each: number) {
  for (let seed = 1; seed <= feeds; seed++) {
    const feed = randomFeed(seed, 40, 320);
    const trex = await queries(feed, { levels: 4 });
    const tripBased = await queries(feed, { levels: 0 });
    const next = random(seed + 500);

    for (let q = 0; q < each; q++) {
      const origins = [next(40), next(40)].slice(0, 1 + next(2));
      const destinations = [next(40), next(40), next(40)].slice(0, 1 + next(3)).filter(s => !origins.includes(s));

      if (destinations.length > 0) {
        yield { seed, trex, tripBased, origins, destinations, time: 4 * HOUR + next(18 * HOUR) };
      }
    }
  }
}

const algorithm = ({ data }: Awaited<ReturnType<typeof queries>>) => new TrexAlgorithm(data.timetable, data.overlays);
const times = (results: { departure?: number, arrival: number, trips: number }[]) =>
  results.map(r => [r.departure ?? 0, r.arrival, r.trips]);

describe("TrexAlgorithm", () => {

  it("finds the arrivals of Trip-Based routing", async () => {
    let found = 0;

    for await (const { trex, tripBased, origins, destinations, time } of randomQueries(10, 100)) {
      const stations = (s: number) => trex.data.gtfs.stopTable.indexOf(`S${s}`);
      const [from, to] = [origins.map(stations), destinations.map(stations)];
      const expected = times(algorithm(tripBased).departAfter(from, to, time));

      expect(times(algorithm(trex).departAfter(from, to, time))).toEqual(expected);
      found += expected.length;
    }

    expect(found).toBeGreaterThan(500);
  });

  it("finds over a window what it finds at each time in it", async () => {
    let found = 0;

    for await (const { trex, tripBased, origins, destinations, time } of randomQueries(6, 30)) {
      const stations = (s: number) => trex.data.gtfs.stopTable.indexOf(`S${s}`);
      const [from, to] = [origins.map(stations), destinations.map(stations)];
      const single = algorithm(tripBased);
      const window = algorithm(trex).range(from, to, time, time + 3 * HOUR);
      found += window.length;

      expect(times(window)).toEqual(times(algorithm(tripBased).range(from, to, time, time + 3 * HOUR)));

      for (const { departure, arrival, trips } of window) {
        expect(single.departAfter(from, to, departure).some(r => r.arrival <= arrival && r.trips <= trips)).toBe(true);
      }

      for (let t = time; t <= time + 3 * HOUR; t += 1000) {
        for (const result of single.departAfter(from, to, t)) {
          const covered = result.trips === 0
            // walking there bounds every later journey, and one leaving after the window is not listed
            || window.some(r => r.departure >= t && r.arrival <= result.arrival && r.trips <= result.trips)
            || single.departAfter(from, to, time + 3 * HOUR + 1).some(r => r.arrival <= result.arrival && r.trips <= result.trips);

          expect(covered).toBe(true);
        }
      }
    }

    expect(found).toBeGreaterThan(300);
  });

  it("returns journeys which can be made", async () => {
    let walks = 0;

    for await (const { trex, origins, destinations, time } of randomQueries(8, 60)) {
      const interchangeAt = (s: string) => trex.data.gtfs.interchange[trex.data.gtfs.stopTable.indexOf(s)];
      const codes = (s: number[]) => s.map(n => `S${n}`);
      const journeys = [
        ...trex.departAfter.plan(codes(origins), codes(destinations), TUESDAY, time).map(journey => ({ journey, from: time })),
        ...trex.range.plan(codes(origins), codes(destinations), TUESDAY, time, time + 2 * HOUR)
          .map(journey => ({ journey, from: time }))
      ];

      for (const { journey, from } of journeys) {
        expect(problemWith(journey, from, interchangeAt)).toBeNull();
        expect(codes(origins)).toContain(journey.origin);
        expect(codes(destinations)).toContain(journey.destination);
        walks += journey.legs.filter(isTransfer).length;
      }
    }

    expect(walks).toBeGreaterThan(100);
  });

});
