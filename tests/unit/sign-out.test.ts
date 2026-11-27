import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  role: "waiter" as string | null,
  rpcFails: false,
  calls: [] as string[],
}));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    state.calls.push(`redirect:${to}`);
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth/staff", () => ({
  getCurrentStaff: async () => (state.role ? { role: state.role } : null),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: unknown) => {
      state.calls.push(`rpc:${fn}:${JSON.stringify(args)}`);
      if (state.rpcFails) throw new Error("network");
      return { error: null };
    },
    auth: {
      signOut: async () => {
        state.calls.push("signOut");
      },
    },
  }),
}));

import { signOut } from "@/app/app/actions";

beforeEach(() => {
  state.role = "waiter";
  state.rpcFails = false;
  state.calls = [];
});

describe("signOut", () => {
  it("takes a waiter off shift before signing out", async () => {
    await expect(signOut()).rejects.toThrow("NEXT_REDIRECT");
    expect(state.calls).toEqual([
      'rpc:set_my_on_shift:{"p_on_shift":false}',
      "signOut",
      "redirect:/login",
    ]);
  });

  it("leaves managers and kitchen staff alone", async () => {
    state.role = "manager";
    await expect(signOut()).rejects.toThrow("NEXT_REDIRECT");
    expect(state.calls).toEqual(["signOut", "redirect:/login"]);
  });

  it("still signs out when the shift switch fails", async () => {
    state.rpcFails = true;
    await expect(signOut()).rejects.toThrow("NEXT_REDIRECT");
    expect(state.calls).toContain("signOut");
  });
});
