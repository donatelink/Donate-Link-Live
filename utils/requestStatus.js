// Where a beneficiary request stands, in plain words. The request follows the
// donations that pay for it, so nobody moves it by hand.
// received: dollars given to it so far (leave out when unknown).
export function requestStatus(request, received = 0) {
  if (request.status === "rejected") return "Rejected";
  if (request.status === "pending") return "Waiting for NGO review";
  if (request.stage >= 5) return "Completed";
  if (request.status === "funded" || request.stage >= 4) return "Money received";
  if (received > 0) return `Received $${received.toFixed(2)} of $${Number(request.amount).toFixed(2)}`;
  return "Waiting for a donation";
}
