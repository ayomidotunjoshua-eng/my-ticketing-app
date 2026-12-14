// "Seats came back" in one place. Cancelling, refunding and expiring all end here,
// and from here the freed seats are offered to the waitlist.

export function createSeatService({ waitlistService }) {
  return {
    // Returns the waitlist entries that were just offered seats (maybe none).
    async seatsFreed(tierId) {
      return waitlistService.offerSeats(tierId);
    },
  };
}
