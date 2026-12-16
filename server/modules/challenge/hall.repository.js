// A hall's own storage inside its Durable Object: one record, the whole game state.
// Kept in storage (not only in memory) so the hall survives the Durable Object sleeping
// between messages (WebSocket hibernation) and wakes up exactly where it was.
const KEY = "hall";

export function createHallStore(storage) {
  return {
    load: () => storage.get(KEY),
    save: (state) => storage.put(KEY, state),
    clear: () => storage.deleteAll(),
    wakeAt: (time) => (time ? storage.setAlarm(time) : storage.deleteAlarm()),
  };
}
