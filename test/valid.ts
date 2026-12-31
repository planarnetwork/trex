import { isTransfer, type Journey, type TimetableLeg } from "../src/journey/Journey.js";

/**
 * What is wrong with a journey asked for from `time`, or null: its legs must join up, each train be
 * boarded and left where it may be, and each change leave the time it takes.
 */
export function problemWith(journey: Journey, time: number, interchangeAt: (station: string) => number): string | null {
  let station = journey.origin;
  let ready = time;
  let first = true;

  for (const leg of journey.legs) {
    if (leg.origin !== station) {
      return `a leg starts at ${leg.origin}, not ${station}`;
    }

    if (isTransfer(leg)) {
      ready += interchangeAt(leg.origin) + leg.duration;
    }
    else {
      const { stopTimes } = leg as TimetableLeg;
      const boardable = ready + (first && ready === time ? 0 : interchangeAt(leg.origin));

      if (stopTimes[0].departureTime < boardable) {
        return `departs ${leg.origin} at ${stopTimes[0].departureTime}, before ${boardable}`;
      }

      if (!stopTimes[0].pickUp || !stopTimes[stopTimes.length - 1].dropOff) {
        return `boards or leaves ${leg.trip.tripId} where it may not`;
      }

      ready = stopTimes[stopTimes.length - 1].arrivalTime;
      first = false;
    }

    station = leg.destination;
  }

  return station === journey.destination ? null : `ends at ${station}, not ${journey.destination}`;
}
