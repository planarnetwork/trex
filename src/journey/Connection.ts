/**
 * How part of a journey is made, as the algorithm finds it: a trip ridden between two of its calls,
 * given as events of the timetable, or a walk of the timetable.
 */
export type Connection = Ride | Walk;

export interface Ride {
  board: number;
  alight: number;
}

export interface Walk {
  walk: number;
}

export function isWalk(connection: Connection): connection is Walk {
  return "walk" in connection;
}

/** A journey as the algorithm finds it, which JourneyFactory turns into one of the feed's. */
export interface Result {
  arrival: number;
  /** the number of trips */
  trips: number;
  connections: Connection[];
}
