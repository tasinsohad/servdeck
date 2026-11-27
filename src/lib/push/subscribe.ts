type Saved = { error?: string };

/** The slice of PushManager these helpers use (so they can be tested without a browser). */
export type PushManagerLike = {
  getSubscription(): Promise<PushSubscription | null>;
  subscribe(options: PushSubscriptionOptionsInit): Promise<PushSubscription>;
};

/**
 * On page load: if this browser already has a push subscription, save it again for whoever is signed in now.
 * Saving is idempotent and moves the row to the current user, so on a shared phone the alerts follow the
 * person using it. Returns whether notifications are on for this person.
 */
export async function syncExistingSubscription(
  manager: Pick<PushManagerLike, "getSubscription">,
  save: (subscription: PushSubscriptionJSON) => Promise<Saved>,
): Promise<"on" | "off" | "error"> {
  const subscription = await manager.getSubscription();
  if (!subscription) return "off";
  const saved = await save(subscription.toJSON());
  return saved.error ? "error" : "on";
}

/**
 * Subscribes this browser. A subscription made with an older VAPID key makes subscribe() throw
 * InvalidStateError: drop the old one and subscribe again with the current key.
 */
export async function subscribeToPush(
  manager: PushManagerLike,
  key: Uint8Array<ArrayBuffer>,
): Promise<PushSubscription> {
  const options = { userVisibleOnly: true, applicationServerKey: key };
  try {
    return await manager.subscribe(options);
  } catch (err) {
    if (!(err instanceof Error) || err.name !== "InvalidStateError") throw err;
    const stale = await manager.getSubscription();
    await stale?.unsubscribe();
    return manager.subscribe(options);
  }
}
