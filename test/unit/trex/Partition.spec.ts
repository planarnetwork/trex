import { describe, expect, it } from "vitest";
import { partition } from "../../../src/trex/Partition.js";
import { buildTimetable } from "../../../src/trex/Timetable.js";
import { toGtfsData } from "../../../src/gtfs/GtfsLoader.js";
import { randomFeed } from "../random.js";

describe("partition", () => {
  const gtfs = toGtfsData(randomFeed(1));
  const timetable = buildTimetable(gtfs, 20260908);
  const cell = partition(timetable, gtfs.positions, 3, 25);

  it("splits the stations into no more cells than the levels allow", () => {
    expect(new Set(cell).size).toBeGreaterThan(2);
    expect(Math.max(...cell)).toBeLessThan(8);
  });

  it("keeps stations joined by a walk together", () => {
    for (let w = 0; w < timetable.walkTo.length; w++) {
      expect(cell[timetable.walkFrom[w]]).toBe(cell[timetable.walkTo[w]]);
    }
  });

});
