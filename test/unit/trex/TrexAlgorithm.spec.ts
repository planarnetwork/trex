import { describe, expect, it } from "vitest";
import { isTransfer } from "../../../src/journey/Journey.js";
import { PICK_UP } from "../../../src/trex/Timetable.js";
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

type Times = { departure?: number, arrival: number, trips: number };

/** The results no other beats on departure, arrival and number of trips, as times in no particular order. */
const unbeaten = (results: Times[]) => {
  const all = times(results);
  const beats = (a: number[], b: number[]) => a[0] >= b[0] && a[1] <= b[1] && a[2] <= b[2];

  return [...new Set(all.filter(a => !all.some(b => beats(b, a) && !beats(a, b))).map(String))].sort();
};

describe("TrexAlgorithm", () => {

  it("answers a set with the best of its pairs, however it is listed, boarding at the last origin", async () => {
    let found = 0;

    for await (const { trex, origins, destinations, time } of randomQueries(8, 60)) {
      const stations = (s: number) => trex.data.gtfs.stopTable.indexOf(`S${s}`);
      const [from, to] = [[...new Set(origins)].map(stations), [...new Set(destinations)].map(stations)];
      const single = algorithm(trex);
      const departAfter = single.departAfter(from, to, time);
      const range = single.range(from, to, time, time + 3 * HOUR);
      const pairs = from.flatMap(o => to.map(d => [o, d]));
      const walk = Math.min(...pairs.flatMap(([o, d]) => single.departAfter([o], [d], time)
        .filter(r => r.trips === 0).map(r => r.arrival - time)));

      expect(unbeaten(departAfter)).toEqual(unbeaten(pairs.flatMap(([o, d]) => single.departAfter([o], [d], time))));
      // the pairs' journeys of the rest of the day, since one leaving after the window can beat one in
      // it, without those a walk between another pair beats
      const later = unbeaten(pairs
        .flatMap(([o, d]) => single.range([o], [d], time, 48 * HOUR))
        .filter(r => r.arrival < r.departure + walk));
      expect(unbeaten(range)).toEqual(later.filter(r => Number(r.split(",")[0]) <= time + 3 * HOUR));
      expect(single.departAfter([...from].reverse(), [...to].reverse(), time)).toEqual(departAfter);
      expect(single.range([...from].reverse(), [...to].reverse(), time, time + 3 * HOUR)).toEqual(range);

      for (const { connections } of [...departAfter, ...range]) {
        const { eventStation, eventFlags } = trex.data.timetable;

        for (const connection of connections) {
          if ("board" in connection) {
            for (let e = connection.board + 1; e < connection.alight; e++) {
              expect((eventFlags[e] & PICK_UP) !== 0 && from.includes(eventStation[e])).toBe(false);
            }
          }
        }
      }

      found += departAfter.length + range.length;
    }

    expect(found).toBeGreaterThan(500);
  });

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
