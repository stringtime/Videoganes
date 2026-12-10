/** One block of a daily routine: from `from` o'clock on, be at `place` doing `activity`. */
export interface ScheduleEntry {
  /** Start hour [0, 24). The block lasts until the next entry starts (wrapping over midnight). */
  readonly from: number;
  /** Place id (see `buildVillageNav`). */
  readonly place: string;
  /** What the NPC does there, in German ("verkauft Brot"). */
  readonly activity: string;
}

export type Schedule = readonly ScheduleEntry[];

/** Throws if the schedule is empty, unsorted or has hours outside [0, 24). */
export function validateSchedule(schedule: Schedule): void {
  if (schedule.length === 0) throw new RangeError('Empty schedule');
  schedule.forEach((e, i) => {
    if (!(e.from >= 0 && e.from < 24)) throw new RangeError(`Schedule hour out of range: ${e.from}`);
    if (i > 0 && e.from <= schedule[i - 1]!.from) throw new RangeError('Schedule entries must be sorted by start hour');
  });
}

/** Index of the entry active at `hours` (the last one before midnight carries over into the next day). */
export function scheduleIndexAt(schedule: Schedule, hours: number): number {
  const h = ((hours % 24) + 24) % 24;
  let index = schedule.length - 1;
  for (let i = 0; i < schedule.length; i++) if (schedule[i]!.from <= h) index = i;
  return index;
}
