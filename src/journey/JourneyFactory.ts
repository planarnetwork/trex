import type { StopTime, Time } from "@gb-transit/gtfs-loader";
import { footpathsOf } from "../trex/Footpaths.js";
import type { TrexData } from "../trex/Preparation.js";
import { type Connection, isWalk, type Ride } from "./Connection.js";
import { type AnyLeg, isTransfer, type Journey, type TimetableLeg } from "./Journey.js";

/**
 * Creates journeys from the connections the algorithm finds.
 */
export class JourneyFactory {

  constructor(
    private readonly data: TrexData
  ) {}

  /**
   * The journey of the connections. One that is walked all the way leaves at `time`.
   */
  public getJourney(connections: Connection[], time: Time): Journey {
    const legs = connections.flatMap(c => isWalk(c) ? this.toTransfers(c.walk) : [this.toLeg(c)]);

    return {
      origin: legs[0].origin,
      destination: legs[legs.length - 1].destination,
      departureTime: this.getDepartureTime(legs, time),
      arrivalTime: this.getArrivalTime(legs, time),
      legs
    };
  }

  /** A walk is a leg for each footpath of the feed it takes. */
  private toTransfers(walk: number): AnyLeg[] {
    const { timetable, gtfs } = this.data;

    return footpathsOf(timetable, walk, gtfs).map(footpath => gtfs.transfers[footpath]);
  }

  /**
   * The stop times of a leg are the feed's own, so a leg between two stations still says which
   * platform it uses at each end. Those of a trip of the day before are put on the clock of the date.
   */
  private toLeg({ board, alight }: Ride): TimetableLeg {
    const { timetable, gtfs } = this.data;
    const trip = timetable.eventTrip[board];
    const source = timetable.tripSource[trip];
    const shift = timetable.tripShift[trip];
    const first = timetable.tripEvent[trip];
    const calls = gtfs.calls[source].slice(board - first, alight - first + 1);

    return {
      origin: gtfs.stopTable.nameOf(timetable.eventStation[board]),
      destination: gtfs.stopTable.nameOf(timetable.eventStation[alight]),
      trip: gtfs.trips[source],
      stopTimes: shift === 0 ? calls : calls.map(call => shifted(call, shift))
    };
  }

  private getDepartureTime(legs: AnyLeg[], time: Time): Time {
    let walking = 0;

    for (const leg of legs) {
      if (isTransfer(leg)) {
        walking += leg.duration;
      }
      else {
        return leg.stopTimes[0].departureTime - walking;
      }
    }

    return time;
  }

  private getArrivalTime(legs: AnyLeg[], time: Time): Time {
    let walking = 0;

    for (let i = legs.length - 1; i >= 0; i--) {
      const leg = legs[i];

      if (isTransfer(leg)) {
        walking += leg.duration;
      }
      else {
        return leg.stopTimes[leg.stopTimes.length - 1].arrivalTime + walking;
      }
    }

    return time + walking;
  }

}

function shifted(call: StopTime, shift: number): StopTime {
  return { ...call, arrivalTime: call.arrivalTime + shift, departureTime: call.departureTime + shift };
}
