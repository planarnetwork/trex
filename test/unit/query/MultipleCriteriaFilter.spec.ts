import { describe, expect, it } from "vitest";
import type { Journey } from "../../../src/journey/Journey.js";
import { MultipleCriteriaFilter } from "../../../src/query/MultipleCriteriaFilter.js";

function journey(departureTime: number, arrivalTime: number, legs: number): Journey {
  return { origin: "A", destination: "B", departureTime, arrivalTime, legs: Array.from({ length: legs }) };
}

describe("MultipleCriteriaFilter", () => {

  it("removes a journey that a later departure beats on arrival and legs", () => {
    const beaten = journey(100, 300, 2);
    const better = journey(200, 300, 2);
    const fewerLegs = journey(150, 400, 1);

    expect(new MultipleCriteriaFilter().apply([beaten, better, fewerLegs])).toEqual([fewerLegs, better]);
  });

});
