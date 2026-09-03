/**
 * P15.23 Task 4C — global "only one active video" coordinator.
 *
 * A lesson day can contain more than one `video` item (SecureVideoPlayer instance). Without
 * this, starting playback on Video B while Video A is still playing would leave both running
 * simultaneously — two audio tracks fighting each other. This is a tiny module-level pub/sub:
 * whenever any player reports it started playing, every *other* currently-registered player is
 * told to pause itself. No React Context is needed since SecureVideoPlayer instances are
 * siblings scattered across a FlatList, not a subtree that shares a common nearby provider — a
 * plain module-level registry (the same pattern already used for e.g. src/api/queryClient.js's
 * single shared QueryClient) is the simplest correct tool here.
 */

let activeId = null;
const pauseFns = new Map(); // id -> () => void

/** Called once by each SecureVideoPlayer instance on mount; call the returned fn on unmount. */
export function registerPlayer(id, pauseFn) {
  pauseFns.set(id, pauseFn);
  return () => {
    pauseFns.delete(id);
    if (activeId === id) activeId = null;
  };
}

/** Called by a player the moment it detects its own playback has started. */
export function notifyPlaying(id) {
  if (activeId === id) return;
  activeId = id;
  pauseFns.forEach((pause, otherId) => {
    if (otherId !== id) pause();
  });
}

/** Called by a player when it pauses/stops itself, so a future notifyPlaying(id) elsewhere
 *  doesn't skip re-pausing it if it somehow resumes without going through notifyPlaying again. */
export function notifyStopped(id) {
  if (activeId === id) activeId = null;
}
