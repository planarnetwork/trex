import { journeyToString } from "../src/journey/Journey.js";
import { JourneyFactory } from "../src/journey/JourneyFactory.js";
import { DepartAfterQuery } from "../src/query/DepartAfterQuery.js";
import { RangeQuery } from "../src/query/RangeQuery.js";
import { Trex } from "../src/query/Trex.js";
import { dateOf, load, prepareDate, timeOf } from "./feed.js";

async function run() {
  const [filename = "gtfs.zip", from = "TBW", to = "NRW", at = "09:00", on] = process.argv.slice(2);
  const [origins, destinations, date] = [from.split(","), to.split(","), dateOf(on)];

  console.log(`Loading ${filename}`);
  console.time("initial load");
  const gtfs = await load(filename);
  console.timeEnd("initial load");

  console.time("prepare");
  const data = await prepareDate(gtfs, date);
  console.timeEnd("prepare");

  const trex = new Trex(data);
  const factory = new JourneyFactory(data);

  console.time("query");
  const results = new DepartAfterQuery(trex, factory).plan(origins, destinations, date, timeOf(at));
  console.timeEnd("query");

  for (const result of results) {
    console.log(journeyToString(result));
  }

  console.time("range query");
  const day = new RangeQuery(trex, factory).plan(origins, destinations, date);
  console.timeEnd("range query");

  for (const result of day) {
    console.log(journeyToString(result));
  }
}

run().catch(e => console.error(e));
