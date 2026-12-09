/** How often an open app asks the browser for a newer service worker. */
export const UPDATE_CHECK_MS = 3 * 60 * 1000;

/**
 * An installed app should offer Update when a waiting worker is ready,
 * or when the server build id is a different real deploy.
 * A first visit (no waiting worker, dev ids) stays quiet.
 */
export function shouldOfferUpdate(input: {
  buildId: string;
  remoteId?: string | null;
  hasWaitingWorker: boolean;
}): boolean {
  if (input.hasWaitingWorker) return true;
  const remote = input.remoteId?.trim() ?? "";
  if (!remote || remote === "dev" || input.buildId === "dev") return false;
  return remote !== input.buildId;
}
