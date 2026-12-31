import { Service } from "@gb-transit/gtfs-loader";
import { describe, expect, it } from "vitest";
import { allDays, byOrigin, legsOf, platforms, queries, st, trip, TUESDAY, walk } from "../util.js";

describe("DepartAfterQuery", () => {
  const stopping = trip("stopping", [st("NRW1", 1000), st("DIS2", 3000)]);
  const fast = trip("fast", [st("DIS1", 2000), st("LST8", 2600)]);
  const first = trip("first", [st("NRW2", 1000), st("DIS1", 1500)]);
  const through = trip("through", [st("NRW1", 1100), st("LST8", 3600)]);
  const overrides = { stops: platforms, trips: [stopping, first, fast, through] };

  it("returns the journeys no other beats on arrival and trains, between stations", async () => {
    const { departAfter } = await queries(overrides);
    const journeys = departAfter.plan(["NRW"], ["LST"], TUESDAY, 900);

    expect(journeys.map(legsOf)).toEqual([["through:NRW-LST"], ["first:NRW-DIS", "fast:DIS-LST"]]);
    expect(journeys.map(j => [j.departureTime, j.arrivalTime])).toEqual([[1100, 3600], [1000, 2600]]);
  });

  it("returns a walk the whole way, leaving at the time asked", async () => {
    const { departAfter } = await queries({ ...overrides, transfers: byOrigin(walk("NRW1", "LST8", 500)) });
    const journeys = departAfter.plan(["NRW"], ["LST"], TUESDAY, 900);

    expect(journeys.map(j => [j.departureTime, j.arrivalTime, legsOf(j)])).toEqual([[900, 1400, ["walk:NRW-LST"]]]);
  });

  it("walks to the first train and on from the last, on the clock of the journey", async () => {
    const { departAfter } = await queries({
      trips: [trip("1", [st("B", 1000), st("C", 2000)])],
      transfers: byOrigin(walk("A", "B", 300), walk("C", "D", 200)),
      interchange: { A: 100, B: 60, C: 30 }
    });
    const [journey] = departAfter.plan(["A"], ["D"], TUESDAY, 500);

    expect(legsOf(journey)).toEqual(["walk:A-B", "1:B-C", "walk:C-D"]);
    expect([journey.departureTime, journey.arrivalTime]).toEqual([700, 2200]);
    expect(departAfter.plan(["A"], ["D"], TUESDAY, 600)).toEqual([]);
  });

  it("plans from and to any station of a set", async () => {
    const { departAfter } = await queries(overrides);

    expect(departAfter.plan(["NRW", "DIS"], ["LST"], TUESDAY, 1600).map(legsOf)).toEqual([["fast:DIS-LST"]]);
    expect(departAfter.plan(["NRW"], ["LST", "DIS"], TUESDAY, 900).map(legsOf)).toEqual([["first:NRW-DIS"]]);
  });

  it("boards a trip which calls at several origins at the last of them, however they are listed", async () => {
    const { departAfter, range } = await queries({ trips: [trip("1", [st("A", 1000), st("B", 1100), st("C", 2000)])] });

    for (const origins of [["A", "B"], ["B", "A"]]) {
      expect(departAfter.plan(origins, ["C"], TUESDAY, 900).map(legsOf)).toEqual([["1:B-C"]]);
      expect(range.plan(origins, ["C"], TUESDAY).map(legsOf)).toEqual([["1:B-C"]]);
    }
  });

  it("boards at the last origin rather than walk to the trip before it", async () => {
    const { departAfter } = await queries({
      trips: [trip("1", [st("S", 1000), st("B", 1100), st("C", 2000)])],
      transfers: byOrigin(walk("A", "S", 60))
    });

    expect(departAfter.plan(["A", "B"], ["C"], TUESDAY, 900).map(legsOf)).toEqual([["1:B-C"]]);
  });

  it("walks to a station outside the origins from the nearest of them", async () => {
    const { departAfter } = await queries({
      trips: [trip("1", [st("S", 1000), st("C", 2000)])],
      transfers: byOrigin(walk("A", "B", 100), walk("A", "S", 400), walk("B", "S", 200))
    });

    expect(departAfter.plan(["A", "B"], ["C"], TUESDAY, 500).map(legsOf)).toEqual([["walk:B-S", "1:S-C"]]);
  });

  it("walks to the same one of two destinations as near, however they are listed", async () => {
    const { departAfter } = await queries({
      trips: [trip("1", [st("A", 1000), st("B", 2000), st("C", 2100)])],
      transfers: byOrigin(walk("A", "B", 100), walk("A", "C", 100))
    });
    const [listed, reversed] = [["B", "C"], ["C", "B"]].map(to => departAfter.plan(["A"], to, TUESDAY, 900).map(legsOf));

    expect(listed).toHaveLength(1);
    expect(reversed).toEqual(listed);
  });

  it("returns nothing for stations the feed does not have", async () => {
    const { departAfter } = await queries(overrides);

    expect(departAfter.plan(["XXX"], ["LST"], TUESDAY, 900)).toEqual([]);
    expect(departAfter.plan(["NRW"], ["NRW"], TUESDAY, 900)).toEqual([]);
  });

  it("refuses a date other than the one prepared", async () => {
    const { departAfter } = await queries(overrides);

    expect(() => departAfter.plan(["NRW"], ["LST"], new Date("2026-09-09T09:00:00"), 900)).toThrow("Prepared for 20260908");
  });

  it("puts a train of the day before on the clock of the date", async () => {
    const { departAfter } = await queries({ trips: [trip("night", [st("A", 86000), st("B", 87000), st("C", 88000)])] });
    const [journey] = departAfter.plan(["B"], ["C"], TUESDAY, 0);

    expect([journey.departureTime, journey.arrivalTime]).toEqual([600, 1600]);
  });

});

describe("RangeQuery", () => {
  const trips = [
    trip("early", [st("A", 1000), st("B", 2000)]),
    trip("overtaken", [st("A", 1500), st("B", 4000)]),
    trip("late", [st("A", 1600), st("B", 2600)]),
    trip("tomorrow", [st("A", 90000), st("B", 91000)], new Service(20260908, 20260908, allDays, {}))
  ];

  it("returns every journey leaving in the window that no later one beats, earliest first", async () => {
    const { range } = await queries({ trips });

    expect(range.plan(["A"], ["B"], TUESDAY).map(legsOf)).toEqual([["early:A-B"], ["late:A-B"]]);
    expect(range.plan(["A"], ["B"], TUESDAY, 1200, 1550)).toEqual([]);
    expect(range.plan(["A"], ["B"], TUESDAY, 1200, 1700).map(legsOf)).toEqual([["late:A-B"]]);
  });

});
