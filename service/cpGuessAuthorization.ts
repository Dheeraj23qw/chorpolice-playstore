/**
 * SEC-04: who may submit the police guess.
 *
 * Authorisation uses only AUTHORITATIVE host state:
 *  - the police seat comes from the host engine's own role assignment;
 *  - the sender comes from the player id the host bound to that TCP connection.
 * Any `playerId`, `role` or similar field inside the packet is ignored.
 *
 * Local packets (no source connection) originate on the host itself — the
 * host's own UI or a bot — and are allowed.
 */
export type GuessAuthorizationInput = {
  sourceIp?: string;
  policePlayerId: string | undefined;
  /** Host-side mapping of connection → registered player id. */
  resolveSender: (sourceIp: string) => string | undefined;
};

export const isAuthorizedPoliceGuess = ({
  sourceIp,
  policePlayerId,
  resolveSender,
}: GuessAuthorizationInput): boolean => {
  if (!sourceIp) return true; // host-local UI or bot
  if (!policePlayerId) return false; // no active police seat
  const sender = resolveSender(sourceIp);
  return !!sender && sender === policePlayerId;
};
