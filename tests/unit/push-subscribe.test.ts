import { describe, it, expect, vi } from "vitest";
import {
  subscribeToPush,
  syncExistingSubscription,
} from "@/lib/push/subscribe";

const KEY = new Uint8Array(new ArrayBuffer(4));

function fakeSubscription(endpoint = "https://push.example.com/a") {
  return {
    endpoint,
    toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: vi.fn(async () => true),
  } as unknown as PushSubscription & { unsubscribe: ReturnType<typeof vi.fn> };
}

describe("syncExistingSubscription", () => {
  it("is off when the browser has no subscription, without saving anything", async () => {
    const save = vi.fn();
    expect(
      await syncExistingSubscription(
        { getSubscription: async () => null },
        save,
      ),
    ).toBe("off");
    expect(save).not.toHaveBeenCalled();
  });

  it("saves an existing subscription again for the person now signed in, then reports on", async () => {
    const subscription = fakeSubscription();
    const save = vi.fn(async () => ({}));
    expect(
      await syncExistingSubscription(
        { getSubscription: async () => subscription },
        save,
      ),
    ).toBe("on");
    expect(save).toHaveBeenCalledWith(subscription.toJSON());
  });

  it("does not claim notifications are on when saving fails", async () => {
    const save = vi.fn(async () => ({ error: "nope" }));
    expect(
      await syncExistingSubscription(
        { getSubscription: async () => fakeSubscription() },
        save,
      ),
    ).toBe("error");
  });
});

describe("subscribeToPush", () => {
  it("subscribes with the key", async () => {
    const created = fakeSubscription();
    const subscribe = vi.fn(async () => created);
    expect(
      await subscribeToPush(
        { getSubscription: async () => null, subscribe },
        KEY,
      ),
    ).toBe(created);
    expect(subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: KEY,
    });
  });

  it("drops a subscription made with an old key (InvalidStateError) and subscribes again", async () => {
    const stale = fakeSubscription("https://push.example.com/stale");
    const fresh = fakeSubscription("https://push.example.com/fresh");
    const invalid = Object.assign(new Error("different key"), {
      name: "InvalidStateError",
    });
    const subscribe = vi
      .fn()
      .mockRejectedValueOnce(invalid)
      .mockResolvedValueOnce(fresh);
    const result = await subscribeToPush(
      { getSubscription: async () => stale, subscribe },
      KEY,
    );
    expect(result).toBe(fresh);
    expect(stale.unsubscribe).toHaveBeenCalled();
    expect(subscribe).toHaveBeenCalledTimes(2);
  });

  it("passes any other error on", async () => {
    const subscribe = vi.fn().mockRejectedValue(new Error("denied"));
    await expect(
      subscribeToPush({ getSubscription: async () => null, subscribe }, KEY),
    ).rejects.toThrow("denied");
  });
});
