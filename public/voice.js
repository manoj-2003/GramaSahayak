// Decides when a speaker has finished. `levels` holds one loudness value (0 to 1) per 100 ms.
export const STEP_MS = 100;
export function speechState(levels, pauseMs = 2200) {
  const sorted = [...levels].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)] ?? 0; // background noise in this room
  const limit = Math.max(0.008, Math.min(floor * 3, 0.06));
  const loud = levels.map(l => l > limit);
  const heard = loud.filter(Boolean).length >= 3;
  const quietMs = (levels.length - 1 - loud.lastIndexOf(true)) * STEP_MS;
  const silentMic = levels.length * STEP_MS >= 4000 && sorted.at(-1) < 0.0015;
  return { heard, silentMic, done: heard && quietMs >= pauseMs };
}
