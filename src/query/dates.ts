import type { DateNumber } from "@gb-transit/gtfs-loader";

// read in local time, as CSA does
export function dateNumber(date: Date): DateNumber {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}
