---
"trex-planner": minor
---

Run in a browser.

The main entry no longer imports anything from Node, and `trex-planner/worker` resolves to a web worker
where a bundler asks for the browser build. A page without `SharedArrayBuffer` (one that is not
cross-origin isolated) can plan, and prepare on several workers, each given a copy of the timetable.
`createWorker` may return a Node or a web worker.
