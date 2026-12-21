import { MARKS } from "./forecast";

export const PAPER_ENTRY_MINUTE = 11;

export function paperSchedule(at: number) {
  const minute = new Date(at).getUTCMinutes() % 15;
  return {
    capture: minute === PAPER_ENTRY_MINUTE || MARKS.some(mark => mark === minute),
    settle: minute % 5 === 0,
  };
}
