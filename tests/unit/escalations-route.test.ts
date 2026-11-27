import { describe, it, expect, vi, beforeEach } from "vitest";

const SECRET = "c".repeat(64);

const state = vi.hoisted(() => ({
  secret: null as string | null,
  configured: true,
  data: [] as unknown,
  error: null as { code?: string; message: string } | null,
  rpc: [] as string[],
  sent: [] as {
    recipients: unknown[];
    message: { title: string; tag: string };
  }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/push/config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/push/config")>()),
  cronSecret: () => state.secret,
  pushConfig: () =>
    state.configured
      ? { publicKey: "p", privateKey: "k", subject: "mailto:push@servdeck.app" }
      : null,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string) => {
      state.rpc.push(fn);
      return { data: state.data, error: state.error };
    },
  }),
}));
vi.mock("@/lib/push/send", () => ({
  sendPush: async (
    recipients: unknown[],
    message: { title: string; tag: string },
  ) => {
    state.sent.push({ recipients, message });
    return { sent: recipients.length, pruned: 0, failed: 0 };
  },
}));

import { POST } from "@/app/api/push/escalations/route";

const ESCALATION = {
  callId: "c1",
  restaurantId: "r1",
  tableLabel: "T1",
  type: "waiter",
  escalationCount: 2,
  createdAt: "2026-11-29T10:00:00+00:00",
  recipients: [
    {
      id: "s1",
      endpoint: "https://push.example.com/s1",
      p256dh: "p",
      auth: "a",
    },
  ],
};

function request(authorization?: string): Request {
  return new Request("http://localhost:3000/api/push/escalations", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

beforeEach(() => {
  state.secret = SECRET;
  state.configured = true;
  state.data = [ESCALATION];
  state.error = null;
  state.rpc = [];
  state.sent = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/push/escalations", () => {
  it("is unavailable until push and the cron secret are configured", async () => {
    state.secret = null;
    const response = await POST(request(`Bearer ${SECRET}`));
    expect(response.status).toBe(503);
    expect(state.rpc).toEqual([]);
  });

  it("refuses a request without the bearer secret", async () => {
    expect((await POST(request())).status).toBe(401);
    expect(state.rpc).toEqual([]);
  });

  it("refuses a wrong bearer secret", async () => {
    expect((await POST(request("Bearer not-the-secret"))).status).toBe(401);
    expect(state.rpc).toEqual([]);
  });

  it("takes the escalations and pushes each one to its recipients", async () => {
    const response = await POST(request(`Bearer ${SECRET}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ calls: 1, sent: 1 });
    expect(state.rpc).toEqual(["take_escalations"]);
    expect(state.sent[0].recipients).toEqual(ESCALATION.recipients);
    expect(state.sent[0].message).toMatchObject({
      title: "Still waiting: Table T1",
      tag: "help-c1",
    });
  });

  it("reports a failed take as a server error", async () => {
    state.error = { code: "XX000", message: "boom" };
    expect((await POST(request(`Bearer ${SECRET}`))).status).toBe(500);
    expect(console.error).toHaveBeenCalledWith(
      "take escalations failed",
      "XX000",
      "boom",
    );
  });

  it("reports a malformed reply as a server error", async () => {
    state.data = [{ callId: "c1" }];
    expect((await POST(request(`Bearer ${SECRET}`))).status).toBe(500);
    expect(state.sent).toEqual([]);
  });
});
