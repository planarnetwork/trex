import { isTransfer, type Journey } from "../src/journey/Journey.js";

/**
 * When a journey arrives as CSA and T-REX compare it: a footpath is charged the interchange time of
 * the station it leaves, which the journey's own arrival time does not count.
 */
export function chargedArrival(journey: Journey, interchangeAt: (station: string) => number): number {
  let time = journey.arrivalTime;

  for (let i = journey.legs.length - 1; i >= 0 && isTransfer(journey.legs[i]); i--) {
    time += interchangeAt(journey.legs[i].origin);
  }

  return time;
}

export const trains = (journey: Journey) => journey.legs.filter(leg => !isTransfer(leg)).length;

/**
 * How the earliest journey T-REX finds compares with the journey CSA finds: the same, or with fewer
 * trains, or a difference to explain.
 */
export function compare(
  expected: Journey | undefined,
  found: Journey[],
  interchangeAt: (station: string) => number
): "same" | "fewer trains" | string {
  const charged = (journey: Journey) => chargedArrival(journey, interchangeAt);
  const [earliest] = [...found].sort((a, b) => charged(a) - charged(b) || trains(a) - trains(b));

  if (earliest === undefined || expected === undefined) {
    return earliest === expected ? "same" : `${earliest === undefined ? "no journey" : "a journey"} where CSA has ${expected === undefined ? "none" : "one"}`;
  }

  if (charged(earliest) !== charged(expected)) {
    return `arrives ${charged(earliest)}, CSA ${charged(expected)}`;
  }

  if (trains(earliest) > trains(expected)) {
    return `${trains(earliest)} trains, CSA ${trains(expected)}`;
  }

  // CSA counts a walk as a leg like a train, so among journeys arriving together it may take one
  // more train to save two walks
  return trains(earliest) < trains(expected) ? "fewer trains" : "same";
}
