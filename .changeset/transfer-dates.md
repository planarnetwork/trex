---
"trex-planner": minor
---

Use a footpath only on the dates it is open.

A walk or link in `transfers.txt` may be limited to some dates and days of the week, which was
ignored. A date is now prepared with the footpaths open on it. A preparation saved before this for a
date on which a footpath is shut has to be made again. This needs `@gb-transit/gtfs-loader` 1.8.0,
which keeps those columns.
