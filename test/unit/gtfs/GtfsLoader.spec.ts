import { describe, expect, it } from "vitest";
import { byOrigin, gtfsOf, platforms, st, trip, walk } from "../util.js";

describe("toGtfsData", () => {

  it("plans between the stations the platforms belong to", () => {
    const gtfs = gtfsOf({ stops: platforms, trips: [trip("1", [st("NRW1", 1000), st("DIS2", 1100)])] });

    expect([...gtfs.callStations[0]].map(s => gtfs.stopTable.nameOf(s))).toEqual(["NRW", "DIS"]);
    expect(gtfs.stations.get("NRW1")).toBe("NRW");
  });

  it("leaves out the points a trip only passes", () => {
    const passing = { ...st("B", 1100), pickUp: false, dropOff: false };
    const gtfs = gtfsOf({ trips: [trip("1", [st("A", 1000), passing, st("C", 1200)])] });

    expect(gtfs.calls[0].map(c => c.stop)).toEqual(["A", "C"]);
  });

  it("adds the trip a passenger stays on across a coupling", () => {
    const gtfs = gtfsOf({
      stops: platforms,
      trips: [trip("front", [st("NRW1", 1000), st("DIS2", 1100)]), trip("rear", [st("DIS1", 1130), st("LST8", 1230)])],
      links: [{ fromTripId: "front", toTripId: "rear", fromStop: "DIS2", toStop: "DIS1" }]
    });

    expect(gtfs.trips.map(t => t.tripId)).toEqual(["front", "rear", "front_rear"]);
  });

  it("reports interchange time against the station, and none where the feed gives none", () => {
    const gtfs = gtfsOf({
      stops: platforms,
      trips: [trip("1", [st("NRW1", 1000), st("DIS2", 1100)])],
      interchange: { NRW1: 300 },
      transfers: byOrigin(walk("NRW1", "LST8", 600))
    });

    expect(gtfs.interchange[gtfs.stopTable.indexOf("NRW")]).toBe(300);
    expect(gtfs.interchange[gtfs.stopTable.indexOf("DIS")]).toBe(0);
    expect(gtfs.stopTable.indexOf("LST")).toBeGreaterThanOrEqual(0);
  });

});
