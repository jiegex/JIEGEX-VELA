/** A small generation guard for asynchronous playback work. */
export function createPlaybackSessionGuard() {
  let generation = 0;
  return Object.freeze({
    begin() {
      generation += 1;
      return generation;
    },
    invalidate() {
      generation += 1;
      return generation;
    },
    isCurrent(token) {
      return Number.isInteger(token) && token === generation;
    }
  });
}
