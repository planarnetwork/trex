// Reading a feed is @gb-transit/gtfs-loader's job. These are the names connection-scan-algorithm
// exports from it too.
export { loadGTFS, loadGTFSFromUrl, Service, TimeParser } from "@gb-transit/gtfs-loader";
export type {
  Calendar, CalendarIndex, DateIndex, DateNumber, DayOfWeek, Duration, GTFSFeed, GTFSSource, Interchange,
  ServiceCalendar, ServiceID, Stop, StopID, StopIndex, StopTime, Time, Trip, TripID
} from "@gb-transit/gtfs-loader";

export * from "./gtfs/GtfsLoader.js";
export * from "./gtfs/StopTable.js";

export * from "./journey/Connection.js";
export * from "./journey/Journey.js";
export * from "./journey/JourneyFactory.js";

export * from "./query/DepartAfterQuery.js";
export * from "./query/JourneyFilter.js";
export * from "./query/MultipleCriteriaFilter.js";
export * from "./query/RangeQuery.js";
export * from "./query/Trex.js";

export { loadPreparation, prepare, type PrepareOptions, savePreparation, type TrexData } from "./trex/Preparation.js";
export type { PreparationWorker } from "./trex/Pool.js";
export * from "./trex/TrexAlgorithm.js";
