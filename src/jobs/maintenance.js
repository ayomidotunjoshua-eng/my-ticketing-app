// The background cleaner. Tests call runMaintenance() directly.
// The server calls startMaintenance(), which repeats it with setInterval.

export async function runMaintenance({ bookingService, waitlistService }) {
  // First free the seats of unpaid bookings (this offers them to the waitlist),
  // then expire waitlist offers that ran out of time.
  const expiredBookings = await bookingService.expireUnpaid();
  const expiredOffers = await waitlistService.processExpiredOffers();
  return { expiredBookings, expiredOffers };
}

// Returns a function that stops the job.
export function startMaintenance(deps, { intervalMs = 30_000, logger = console } = {}) {
  const timer = setInterval(() => {
    runMaintenance(deps).catch((error) => logger.error(error));
  }, intervalMs);
  timer.unref(); // the timer never keeps the program alive on its own
  return () => clearInterval(timer);
}
