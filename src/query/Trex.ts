import type { StopID } from "@gb-transit/gtfs-loader";
import type { TrexData } from "../trex/Preparation.js";
import { TrexAlgorithm } from "../trex/TrexAlgorithm.js";
import { dateNumber } from "./dates.js";

/** The algorithm over one preparation, asked about stations by code and about the date it was made for. */
export class Trex {
  private readonly algorithm: TrexAlgorithm;

  constructor(private readonly data: TrexData) {
    this.algorithm = new TrexAlgorithm(data.timetable, data.overlays);
  }

  public stations(origins: StopID[], destinations: StopID[], date: Date) {
    if (dateNumber(date) !== this.data.date) {
      throw new Error(`Prepared for ${this.data.date}, not ${dateNumber(date)}: prepare that date to plan on it`);
    }

    const { stopTable } = this.data.gtfs;
    // a code the feed does not have is one nothing runs to or from
    const indexes = (codes: StopID[]) => [...new Set(codes.map(code => stopTable.indexOf(code)).filter(s => s >= 0))];
    const from = indexes(origins);

    return { algorithm: this.algorithm, from, to: indexes(destinations).filter(s => !from.includes(s)) };
  }
}
