import type { Transfer } from "@gb-transit/gtfs-loader";
import { describe, expect, it } from "vitest";
import { DepartAfterQuery } from "../../../src/query/DepartAfterQuery.js";
import { RangeQuery } from "../../../src/query/RangeQuery.js";
import { Trex } from "../../../src/query/Trex.js";
import { JourneyFactory } from "../../../src/journey/JourneyFactory.js";
import { loadPreparation, prepare, savePreparation } from "../../../src/trex/Preparation.js";
import { byOrigin, gtfsOf, legsOf, st, trip, walk } from "../util.js";

const weekend = { 0: true, 1: false, 2: false, 3: false, 4: false, 5: false, 6: true };

// 8 September 2026 is a Tuesday and the 12th a Saturday
const tuesday = "2026-09-08";
const saturday = "2026-09-12";

/** A train from B to C, reached from A on foot by whichever of the transfers is open */
function walkThenTrain(...transfers: Transfer[]) {
  return gtfsOf({ trips: [trip("t", [st("B", 1000), st("C", 1100)])], transfers: byOrigin(...transfers) });
}

const queries = { DepartAfterQuery, RangeQuery };

describe.each(Object.entries(queries))("%s with transfers limited to some dates", (_, Query) => {

  /** The seconds walked by each journey found, which says which row was taken */
  async function walked(gtfs: ReturnType<typeof walkThenTrain>, date: string): Promise<number[]> {
    const day = new Date(`${date}T09:00:00`);
    const data = await prepare(gtfs, day);
    const query = new Query(new Trex(data), new JourneyFactory(data));
    const journeys = query instanceof RangeQuery ? query.plan(["A"], ["C"], day) : query.plan(["A"], ["C"], day, 500);

    return journeys.map(journey => (journey.legs[0] as Transfer).duration);
  }

  it("uses a weekend transfer on a Saturday and not on a Tuesday", async () => {
    const gtfs = walkThenTrain({ ...walk("A", "B", 100), days: weekend });

    expect(await walked(gtfs, tuesday)).toEqual([]);
    expect(await walked(gtfs, saturday)).toEqual([100]);
  });

  it("uses a transfer from its first date to its last", async () => {
    const gtfs = walkThenTrain({ ...walk("A", "B", 100), startDate: 20260908, endDate: 20260910 });

    expect(await walked(gtfs, "2026-09-07")).toEqual([]);
    expect(await walked(gtfs, "2026-09-08")).toEqual([100]);
    expect(await walked(gtfs, "2026-09-10")).toEqual([100]);
    expect(await walked(gtfs, "2026-09-11")).toEqual([]);
  });

  it("takes the row open on the date where a pair has several", async () => {
    const gtfs = walkThenTrain(
      { ...walk("A", "B", 100), endDate: 20260909 },
      { ...walk("A", "B", 200), startDate: 20260910 }
    );

    expect(await walked(gtfs, tuesday)).toEqual([100]);
    expect(await walked(gtfs, saturday)).toEqual([200]);
  });

  it("uses an unlimited transfer on any date", async () => {
    const gtfs = walkThenTrain(walk("A", "B", 100));

    expect(await walked(gtfs, tuesday)).toEqual([100]);
    expect(await walked(gtfs, saturday)).toEqual([100]);
  });

});

describe("A preparation with transfers limited to some dates", () => {

  it("joins only the footpaths open on the date, and does so again when loaded", async () => {
    const gtfs = walkThenTrain(
      { ...walk("A", "D", 10), days: weekend },
      walk("D", "B", 10),
      walk("A", "E", 20),
      walk("E", "B", 30)
    );
    const day = new Date(`${tuesday}T09:00:00`);
    const data = loadPreparation(gtfs, savePreparation(await prepare(gtfs, day)));
    const [journey] = new DepartAfterQuery(new Trex(data), new JourneyFactory(data)).plan(["A"], ["C"], day, 500);

    expect(legsOf(journey)).toEqual(["walk:A-E", "walk:E-B", "t:B-C"]);
  });

});
