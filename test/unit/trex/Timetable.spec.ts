import { Service } from "@gb-transit/gtfs-loader";
import { describe, expect, it } from "vitest";
import { buildTimetable, DAY } from "../../../src/trex/Timetable.js";
import { allDays, gtfsOf, st, trip } from "../util.js";

describe("buildTimetable", () => {

  it("keeps trips that overtake on lines of their own", () => {
    const gtfs = gtfsOf({
      trips: [
        trip("slow", [st("A", 1000), st("B", 3000)]),
        trip("fast", [st("A", 1100), st("B", 2000)]),
        trip("later", [st("A", 1200), st("B", 3100)])
      ]
    });

    expect(buildTimetable(gtfs, 20260908).lines).toBe(2);
  });

  it("has the trips of the date, and those of the day before still running after midnight", () => {
    const monday = new Service(20260907, 20260907, allDays, {});
    const gtfs = gtfsOf({
      trips: [
        trip("over", [st("A", DAY - 600), st("B", DAY + 600)], monday),
        trip("done", [st("A", 1000), st("B", 2000)], monday),
        trip("today", [st("A", 1000), st("B", 2000)], new Service(20260908, 20260908, allDays, {}))
      ]
    });
    const timetable = buildTimetable(gtfs, 20260908);

    expect([...timetable.tripSource].map(t => gtfs.trips[t].tripId)).toEqual(["over", "today"]);
    expect(timetable.eventDeparture[0]).toBe(-600);
    expect(buildTimetable(gtfs, 20260908, false).trips).toBe(1);
  });

});
