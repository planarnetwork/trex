# trex-planner

## 0.2.0

### Minor Changes

- ce9b41b: Run in a browser.
  
  The main entry no longer imports anything from Node, and `trex-planner/worker` resolves to a web worker
  where a bundler asks for the browser build. A page without `SharedArrayBuffer` (one that is not
  cross-origin isolated) can plan, and prepare on several workers, each given a copy of the timetable.
  `createWorker` may return a Node or a web worker.
- c32e8dc: Use a footpath only on the dates it is open.
  
  A walk or link in `transfers.txt` may be limited to some dates and days of the week, which was
  ignored. A date is now prepared with the footpaths open on it. A preparation saved before this for a
  date on which a footpath is shut has to be made again. This needs `@gb-transit/gtfs-loader` 1.8.0,
  which keeps those columns.
