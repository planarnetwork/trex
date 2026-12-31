import { JourneyFactory } from "../src/journey/JourneyFactory.js";
import { DepartAfterQuery } from "../src/query/DepartAfterQuery.js";
import { RangeQuery } from "../src/query/RangeQuery.js";
import { Trex } from "../src/query/Trex.js";
import { loadPreparation, savePreparation } from "../src/trex/Preparation.js";
import { dateOf, load, prepareDate } from "./feed.js";
import { queries } from "./queries.js";

async function run() {
  const [filename = "gtfs.zip", on] = process.argv.slice(2);
  const date = dateOf(on);
  const time = async <T>(name: string, fn: () => T | Promise<T>): Promise<T> => {
    const start = performance.now();
    const result = await fn();
    console.log(`${name}: ${(performance.now() - start).toFixed(1)} ms`);

    return result;
  };

  const gtfs = await time("initial load", () => load(filename));
  const data = await time("prepare", () => prepareDate(gtfs, date));
  const bytes = await time("save", () => savePreparation(data));
  await time("load preparation", () => loadPreparation(gtfs, bytes));
  console.log(`Saved preparation: ${(bytes.length / 1024 / 1024).toFixed(1)} MB`);

  const trex = new Trex(data);
  const factory = new JourneyFactory(data);
  const departAfter = new DepartAfterQuery(trex, factory);
  const range = new RangeQuery(trex, factory);

  for (const [name, plan] of [
    ["depart after", (o: string[], d: string[]) => departAfter.plan(o, d, date, 36000)],
    ["range", (o: string[], d: string[]) => range.plan(o, d, date)]
  ] as const) {
    let best = Infinity;
    let journeys = 0;

    for (let run = 0; run < 5; run++) {
      const start = performance.now();
      journeys = 0;

      for (const [origins, destinations] of queries) {
        journeys += plan(origins, destinations).length;
      }

      best = Math.min(best, performance.now() - start);
    }

    console.log(`${name}: ${(best / queries.length).toFixed(2)} ms a query, ${journeys} journeys from ${queries.length} queries`);
  }

  console.log(`Peak memory: ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
}

run().catch(e => console.error(e));
