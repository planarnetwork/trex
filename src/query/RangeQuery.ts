import type { StopID, Time } from "@gb-transit/gtfs-loader";
import type { Journey } from "../journey/Journey.js";
import type { JourneyFactory } from "../journey/JourneyFactory.js";
import type { JourneyFilter } from "./JourneyFilter.js";
import type { Trex } from "./Trex.js";

/**
 * Searches for every journey between two sets of stations leaving in a window of time: those no
 * other beats on departure, arrival and number of trips.
 */
export class RangeQuery {

  constructor(
    private readonly trex: Trex,
    private readonly resultsFactory: JourneyFactory,
    private readonly filters: JourneyFilter[] = []
  ) { }

  /**
   * Plan the journeys that set off from `time` to `endTime`, the whole day unless given
   */
  public plan(
    origins: StopID[],
    destinations: StopID[],
    date: Date,
    time: Time = 0,
    endTime: Time = 24 * 60 * 60 - 1
  ): Journey[] {
    const { algorithm, from, to } = this.trex.stations(origins, destinations, date);
    const journeys = from.length === 0 || to.length === 0
      ? []
      : algorithm.range(from, to, time, endTime)
        // the algorithm finds the latest departures first
        .reverse()
        .map(r => this.resultsFactory.getJourney(r.connections, r.departure));

    return this.filters.reduce((rs, filter) => filter.apply(rs), journeys);
  }

}
