T-REX
=====
[![Test](https://github.com/planarnetwork/trex/actions/workflows/ci.yml/badge.svg)](https://github.com/planarnetwork/trex/actions/workflows/ci.yml) ![npm](https://img.shields.io/npm/v/trex-planner.svg?style=flat-square)

Implementation of T-REX (Transfer-Ranked EXploration) in TypeScript, from the paper by Sauer, Steil and
Witt: [T-REX: Fast and Dynamic Journey Planning for Continental-Scale Public Transit Networks](https://arxiv.org/abs/2605.18778)
(ESA 2026). It is an independent implementation written from the paper, with no code from the authors'
C++ project.

Additional features not in the paper implementation:
 - Calendars are checked to ensure services are running on the planned date, with the trains of the day
   before which are still running after midnight
 - The origin and destination may be [sets of stations](#sets-of-stations)
 - Interchange time at each station is applied
 - Pickup / set down marker of stop times are obeyed
 - Footpaths from `transfers.txt` can be used, including ones which lead on from each other
 - Journeys are planned between stations, and the platforms are retained for display
 - A vehicle that carries on as another service is planned as one trip rather than a change
 - Range queries, and multi-criteria journey filtering
 - Preparation on worker threads or web workers, which can be saved and loaded

## Usage

It will work with any well formed GTFS data set.

Node 22 or later is required for all examples.

```
npm install --save trex-planner
```

The package ships both CommonJS and ES modules, so `require` and `import` both work. The examples
below use `require`; the equivalent `import` is the same names from the same place.

Reading the feed is [`@gb-transit/gtfs-loader`](https://www.npmjs.com/package/@gb-transit/gtfs-loader)'s
job, and it is the only runtime dependency.

### Preparation

T-REX does most of its work before the first query, for one date:

```javascript
const fs = require("fs");
const { Worker } = require("worker_threads");
const {
  loadGtfs, prepare, savePreparation, loadPreparation, Trex, JourneyFactory, DepartAfterQuery, RangeQuery,
  MultipleCriteriaFilter, journeyToString
} = require("trex-planner");

const gtfs = await loadGtfs(fs.createReadStream("gtfs.zip"));
// or toGtfsData(feed) if you already have a feed from @gb-transit/gtfs-loader

const date = new Date("2027-01-12T00:00:00");
const data = await prepare(gtfs, date, {
  threads: 8,
  createWorker: () => new Worker(require.resolve("trex-planner/worker"))
});
```

Without `threads` it prepares on the calling thread. In an ES module the worker is
`new Worker(new URL(import.meta.resolve("trex-planner/worker")))`.

The slow part can be kept and put back together with the same feed later:

```javascript
fs.writeFileSync("2027-01-12.trex", savePreparation(data));

const loaded = loadPreparation(gtfs, fs.readFileSync("2027-01-12.trex"));
```

### Depart After Query

Find the results that depart after a specific time

```javascript
const query = new DepartAfterQuery(new Trex(data), new JourneyFactory(data), [new MultipleCriteriaFilter()]);
const results = query.plan(["TBW"], ["NRW"], date, 9 * 3600);

results.forEach(journey => console.log(journeyToString(journey)));
// 09:11:00, 12:47:00, TBW-CHX-LST-NRW
```

The results are the journeys no other beats on both arrival time and number of trains, so there may
be an earlier arrival with more changes beside a later one with fewer. `MultipleCriteriaFilter`
is optional here. It compares legs, and a footpath is a leg, so it can remove a journey with fewer
trains and more walking.

### Range Query

Find every journey setting off within a window of time, the whole day unless one is given

```javascript
const range = new RangeQuery(new Trex(data), new JourneyFactory(data));
const results = range.plan(["TBW"], ["NRW"], date, 9 * 3600, 11 * 3600);

results.forEach(journey => console.log(journeyToString(journey)));
// 09:19:00, 12:47:00, TBW-LBG-LST-NRW
// 10:09:00, 13:18:00, TBW-LBG-SRA-NRW
// 10:19:00, 13:46:00, TBW-LBG-LST-NRW
```

A journey walked all the way can set off at any time, so a range query does not list it.

### Sets of stations

Either query answers a set of origins and destinations with the best journeys from any of the one to any of
the other, each naming the stations it uses. A journey does not walk from one origin to another or from
one destination to another, a train which calls at several origins is boarded at the last, and a station
in both sets is not a destination. For the best journeys to each of several stations, plan once for each
and join the results.

### Journeys

Journeys are in the form [connection-scan-algorithm](https://github.com/planarnetwork/connection-scan-algorithm)
returns them: an origin, destination, departure and arrival time, and legs which are either trains
(`trip` and `stopTimes`) or footpaths (`duration`).

### Dates

A preparation is for one date, and a query for any other throws. It holds:

 - every trip whose service runs on that date, including the hours of it after midnight
 - every trip of the day before which is still running after midnight, on the clock of the date, so
   00:10 is `600`

It does not hold the trips of the following day: a journey late in the evening does not carry on to
the next morning's trains. Pass `previousDay: false` to `prepare` to leave out yesterday's trips.

## In a browser

The package runs on a page with no polyfills. A bundler resolves `trex-planner/worker` to a web
worker, so give preparation one of your own which imports it:

```javascript
// prepare.worker.js
import "trex-planner/worker";

// where the queries run, which for a feed of any size should itself be a web worker
import { loadGTFSFromUrl, prepare, toGtfsData } from "trex-planner";

const gtfs = toGtfsData(await loadGTFSFromUrl("gtfs.zip"));
const data = await prepare(gtfs, date, {
  threads: Math.min(8, navigator.hardwareConcurrency),
  createWorker: () => new Worker(new URL("./prepare.worker.js", import.meta.url), { type: "module" })
});
```

A page which is [cross-origin isolated](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated)
has `SharedArrayBuffer`, and its workers read the timetable where it is. Any other page posts each
worker a copy and gives it a fixed share of the work, which costs some memory and no special headers.
The preparation is the same either way, byte for byte.

## How it works

Preparation is in four steps:

 1. **Timetable.** The trips of the date are grouped into lines: trips calling at the same stations
    in the same order, none overtaking another.
 2. **Transfers.** As in [Trip-Based routing](https://arxiv.org/abs/1504.07149), for each call of each
    trip, the trips it is worth changing to.
 3. **Partition.** The stations are split in two five times over, cutting as few trains as possible,
    into 32 cells nested one in another.
 4. **Ranks.** For each level, searching from where trains enter a cell finds the transfers needed to
    cross it. A transfer's rank is the lowest level at which it is not needed.

A query is a Trip-Based search which, far from the origin and destination, only follows transfers of
a high enough rank. With `levels: 0` every transfer is followed, which is plain Trip-Based routing,
and the tests check that both give the same answers.

### Stations and footpaths

A stop that gives a `parent_station` belongs to it, and a station is named by its `stop_code` where
it has one. Those are the codes queries are made with.

As in connection-scan-algorithm, a `transfers.txt` row from a stop back to itself is the interchange
time at that station, a row between two stations is a footpath, a footpath is charged the
interchange time at both ends, and the hours of a footpath are not read. A footpath is used only on the
dates `transfers.txt` allows, by the date prepared for even after midnight. A journey's own departure
and arrival times count the footpath's duration and not the interchange time at the station walked
from, so a journey ending on foot may be listed as arriving a few minutes before one on a train which
is in fact as quick.

Footpaths which lead on from each other are joined before preparing, since T-REX takes at most one
walk between two trains. The journey has a leg for each footpath.

### Compared with connection-scan-algorithm

`npm run compare -- gtfs.zip 2027-01-12 5000` plans the same journeys with both and compares when the
earliest arrives and how many trains it takes. On the GB rail feed of 17 December 2026, for 5066
queries after 05:00 with a journey or none in either:

| | queries |
|---|---|
| same arrival and number of trains | 4315 |
| same arrival, T-REX with fewer trains | 353 |
| neither finds a journey | 398 |
| any other difference | 0 |

Where T-REX has fewer trains, CSA has fewer legs: it counts a footpath as a leg like a train. CSA
3.1.0 also gives a journey for each destination, the best of which is compared, where T-REX returns one for
each number of trains.

Between midnight and 05:00 (`--night`) every arrival is the same too, over 3067 queries, 238 of them
with fewer trains. With the trains of the day before included as well (`--night --previous-day`), 183
of them arrive earlier than CSA's, which does not use those trains.

## Performance

GB rail feed of 17 December 2026, 2027-01-12, on an AMD Ryzen Threadripper 9980X with Node 26,
restricted to eight logical processors. `npm run perf -- gtfs.zip 2027-01-12`, the best of five runs
of the queries connection-scan-algorithm is timed with.

| | |
|---|---|
| Loading the feed | 2.3 s |
| Preparing, 8 threads | 3.1 s |
| Preparing, 1 thread | 19 s |
| Saved preparation | 16 MB |
| Loading a saved preparation | 0.15 s |
| Depart after query | 0.24 ms |
| Range query over the day | 2.2 ms |
| Peak memory, preparing on 8 threads | 920 MB |

connection-scan-algorithm 3.1.0 answers the same depart after queries in 2.1 ms each, from 2.6 s of
loading and no other preparation.

## Contributing

Issues and PRs are very welcome. To get the project set up run:

```
git clone git@github.com:planarnetwork/trex
npm install
npm test
```

`npm test` lints with [biome](https://biomejs.dev/), typechecks, and runs the unit tests with
[vitest](https://vitest.dev/). `npm run watch-test` reruns them as you edit.

`npm run int -- gtfs.zip TBW NRW 09:00 2027-01-12` plans a journey over a real feed, and
`npm run perf -- gtfs.zip` times a set of queries over the GB rail network.

Any change that should reach a user needs a changeset, see [.changeset/README.md](.changeset/README.md).

If you would like to send a pull request please write your contribution in TypeScript and if possible, add a test.

## License

This software is licensed under [GNU GPLv3](https://www.gnu.org/licenses/gpl-3.0.en.html).
