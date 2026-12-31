import type { Trip } from "@gb-transit/gtfs-loader";
import { describe, expect, it } from "vitest";
import { queries, st, trip } from "../util.js";

/** Each transfer as the trip and station left, and the trip boarded. */
async function transfersOf(trips: Trip[], interchange: Record<string, number> = {}): Promise<string[]> {
  const { data } = await queries({ trips, interchange }, { levels: 0 });
  const { timetable, gtfs, overlays: { byLevel: [{ start, target, positionBits }] } } = data;
  const id = (t: number) => gtfs.trips[timetable.tripSource[t]].tripId;
  const found: string[] = [];

  for (let e = 0; e < timetable.events; e++) {
    for (let x = start[e]; x < start[e + 1]; x++) {
      found.push(`${id(timetable.eventTrip[e])}@${gtfs.stopTable.nameOf(timetable.eventStation[e])}>${id(target[x] >>> positionBits)}`);
    }
  }

  return found;
}

describe("TransferBuilder", () => {
  const first = trip("first", [st("A", 1000), st("B", 2000)]);

  it("leaves the interchange time to change", async () => {
    const tight = trip("tight", [st("B", 2100), st("C", 3000)]);
    const later = trip("later", [st("B", 2300), st("D", 3000)]);

    expect(await transfersOf([first, tight, later], { B: 200 })).toEqual(["first@B>later"]);
  });

  it("changes to the first trip of a line that can be caught, and no later one", async () => {
    const next = trip("next", [st("B", 2100), st("C", 3000)]);
    const after = trip("after", [st("B", 2200), st("C", 3100)]);

    expect(await transfersOf([first, next, after])).toEqual(["first@B>next"]);
  });

  it("changes where the train was, not after riding out and coming straight back", async () => {
    const out = trip("out", [st("A", 1000), st("B", 2000), st("C", 3000)]);
    const back = trip("back", [st("C", 3100), st("B", 4000), st("D", 5000)]);

    expect(await transfersOf([out, back])).toEqual(["out@B>back"]);
  });

  it("leaves out a change that reaches nowhere sooner", async () => {
    const through = trip("through", [st("A", 1000), st("B", 2000), st("C", 3000)]);
    const slower = trip("slower", [st("B", 2100), st("C", 3500)]);

    expect(await transfersOf([through, slower])).toEqual([]);
  });

});
