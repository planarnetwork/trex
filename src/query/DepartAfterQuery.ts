import type { StopID, Time } from "@gb-transit/gtfs-loader";
import type { Journey } from "../journey/Journey.js";
import type { JourneyFactory } from "../journey/JourneyFactory.js";
import type { JourneyFilter } from "./JourneyFilter.js";
import type { Trex } from "./Trex.js";

/**
 * Searches for the journeys between a set of origins and destinations that leave at or after a time:
 * from any origin to any destination, those no other beats on both arrival and number of trips.
 */
export class DepartAfterQuery {

  constructor(
    private readonly trex: Trex,
    private readonly resultsFactory: JourneyFactory,
    private readonly filters: JourneyFilter[] = []
  ) { }

  /**
   * Plan a journey between the origin and destination set of stations on the given date and time
   */
  public plan(origins: StopID[], destinations: StopID[], date: Date, time: Time): Journey[] {
    const { algorithm, from, to } = this.trex.stations(origins, destinations, date);
    const journeys = from.length === 0 || to.length === 0
      ? []
      : algorithm.departAfter(from, to, time).map(r => this.resultsFactory.getJourney(r.connections, time));

    // apply each filter to the results
    return this.filters.reduce((rs, filter) => filter.apply(rs), journeys);
  }

}
