import { describe, expect, it } from "vitest";
import { buildWalks, footpathsOf, walkBetween } from "../../../src/trex/Footpaths.js";
import { byOrigin, gtfsOf, walk } from "../util.js";

describe("buildWalks", () => {
  const gtfs = gtfsOf({
    transfers: byOrigin(walk("A", "B", 100), walk("B", "C", 100), walk("A", "C", 1000), walk("C", "A", 50)),
    interchange: { A: 10, B: 20, C: 30 }
  });
  const walks = buildWalks(gtfs);
  const between = (from: string, to: string) => walkBetween(walks, gtfs.stopTable.indexOf(from), gtfs.stopTable.indexOf(to));

  it("joins footpaths where that is shorter, charging the interchange time of each station left", () => {
    const walked = between("A", "C");

    expect(walks.walkDuration[walked]).toBe(10 + 100 + 20 + 100);
    expect(footpathsOf(walks, walked, gtfs).map(f => gtfs.transfers[f].destination)).toEqual(["B", "C"]);
  });

  it("joins footpaths into walks no single row gives", () => {
    expect(walks.walkDuration[between("C", "B")]).toBe(30 + 50 + 10 + 100);
    expect(between("A", "A")).toBe(-1);
  });

});
