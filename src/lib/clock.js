// The code asks a clock for the time, so tests can control "now".
// The real server uses the system clock. Tests use the fake one and move it by hand.

export function createSystemClock() {
  return { now: () => new Date() };
}

export function createFakeClock(start = '2026-12-01T10:00:00.000Z') {
  let time = new Date(start).getTime();
  return {
    now: () => new Date(time),
    set(date) { time = new Date(date).getTime(); },
    advance(ms) { time += ms; },
  };
}
