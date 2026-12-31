import type { GTFSFeed, StopTime, Transfer } from "@gb-transit/gtfs-loader";
import { byOrigin, feed, platform, station, st, trip, walk } from "./util.js";

/** A generator of the same numbers every run. */
export function random(seed: number): (below: number) => number {
  let state = seed;

  return below => {
    state = (state * 48271) % 2147483647;

    return state % below;
  };
}

/**
 * A feed with what makes planning awkward: platforms, interchange times, footpaths which lead on
 * from each other, trips which overtake, calls which only set down or pick up, trips which carry on
 * as another and trips running past midnight.
 */
export function randomFeed(seed: number, stations = 30, trips = 220): GTFSFeed {
  const next = random(seed);
  const stops: GTFSFeed["stops"] = {};
  const interchange: GTFSFeed["interchange"] = {};
  const name = (s: number) => `S${s}`;

  for (let s = 0; s < stations; s++) {
    const [latitude, longitude] = [51 + next(1000) / 500, -2 + next(1000) / 400];
    stops[name(s)] = station(name(s), latitude, longitude);
    stops[`${name(s)}_1`] = platform(`${name(s)}_1`, name(s), latitude, longitude);
    interchange[name(s)] = 60 * (1 + next(8));
  }

  const footpaths: Transfer[] = [];

  for (let w = 0; w < stations / 3; w++) {
    const from = next(stations);
    const to = next(stations);

    if (from !== to) {
      const duration = 60 * (2 + next(15));
      footpaths.push(walk(name(from), name(to), duration), walk(name(to), name(from), duration));
    }
  }

  const routes = Array.from({ length: stations / 2 }, () => {
    const route = [next(stations)];
    const length = 3 + next(5);

    while (route.length < length) {
      const s = next(stations);

      if (!route.includes(s)) {
        route.push(s);
      }
    }

    return route;
  });

  const all = Array.from({ length: trips }, (_, t) => {
    const route = routes[next(routes.length)];
    let time = 4 * 3600 + 60 * next(22 * 60);
    const calls: StopTime[] = route.map((s, i) => {
      const arrivalTime = time;
      const departureTime = arrivalTime + 60 * next(3);
      time = departureTime + 60 * (4 + next(30));
      const call = st(next(2) === 0 ? name(s) : `${name(s)}_1`, departureTime);
      const restricted = i > 0 && i < route.length - 1 ? next(12) : 9;

      return { ...call, arrivalTime, pickUp: restricted !== 0, dropOff: restricted !== 1 };
    });

    return trip(`T${t}`, calls);
  });

  // trips which start where another ends carry on from it
  const links: GTFSFeed["links"] = [];

  for (const from of all) {
    const end = from.stopTimes[from.stopTimes.length - 1];
    const to = all.find(t =>
      t.stopTimes[0].stop === end.stop
      && t.stopTimes[0].departureTime >= end.arrivalTime
      && t.stopTimes[0].departureTime <= end.arrivalTime + 900
    );

    if (to !== undefined && links.length < 10) {
      links.push({ fromTripId: from.tripId, toTripId: to.tripId, fromStop: end.stop, toStop: end.stop });
    }
  }

  return feed({ trips: all, stops, interchange, links, transfers: byOrigin(...footpaths) });
}
