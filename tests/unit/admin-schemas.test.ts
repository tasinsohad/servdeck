import { describe, it, expect } from "vitest";
import {
  adminListSchema,
  auditPageSchema,
  overviewSchema,
  platformSettingsSchema,
  restaurantDetailSchema,
  restaurantListSchema,
} from "@/lib/admin/schemas";

const totals = { orders: 4, bills: 3, gmv: 120000, paidOrders: 3, helpCalls: 2 };
const OVERVIEW = {
  restaurants: {
    total: 12,
    active7d: 8,
    newThisWeek: 2,
    suspended: 1,
    closed: 0,
  },
  today: totals,
  last30Days: { orders: 90, bills: 80, gmv: 3500000, paidOrders: 80, helpCalls: 40 },
  aiImportsThisMonth: 3,
  signups: [
    { day: "2026-11-29", count: 1 },
    { day: "2026-11-30", count: 0 },
  ],
  attention: [
    {
      restaurantId: "r1",
      name: "Dhaka Diner",
      reason: "no_menu",
      limit: null,
      used: null,
      max: null,
    },
    {
      restaurantId: "r2",
      name: "Big Bistro",
      reason: "near_limit",
      limit: "tables",
      used: 27,
      max: 30,
    },
  ],
  subscriptions: {
    byPhase: { active: 6, endingSoon: 2, grace: 1, paused: 1, none: 0, trial: 3 },
    mrr: 349800,
    collectedThisMonth: 199900,
    collectedLastMonth: 99900,
    trialsEndingThisWeek: [],
    needsRenewal: [],
  },
};

const ROW = {
  id: "r1",
  name: "Dhaka Diner",
  slug: "dhaka-diner-1a2b3c",
  status: "active",
  plan: "trial",
  kind: "trial",
  endsOn: "2026-12-14",
  phase: "active",
  createdAt: "2026-11-20T10:00:00+00:00",
  ownerName: "Maya",
  ownerEmail: "maya@example.com",
  tables: 6,
  staff: 3,
  orders7d: 40,
  revenue30d: 1250050,
  lastActivityAt: "2026-11-30T09:00:00+00:00",
};

const AUDIT_ROW = {
  id: 7,
  createdAt: "2026-11-30T09:00:00+00:00",
  adminUserId: "a1",
  adminEmail: "olive@example.com",
  adminRole: "owner",
  action: "restaurant_suspended",
  restaurantId: "r1",
  restaurantName: "Dhaka Diner",
  targetUserId: null,
  targetLabel: null,
  reason: "Unpaid invoices",
  before: { status: "active" },
  after: { status: "suspended" },
  ip: "203.0.113.9",
};

const DETAIL = {
  id: "r1",
  name: "Dhaka Diner",
  slug: "dhaka-diner-1a2b3c",
  logoPath: null,
  createdAt: "2026-11-20T10:00:00+00:00",
  status: "suspended",
  statusReason: "Unpaid invoices",
  statusChangedAt: "2026-11-30T09:00:00+00:00",
  plan: "pro",
  settings: {
    defaultWaitMinutes: 20,
    confirmFirstOrder: false,
    orderingPaused: false,
    orderingLocked: false,
    aiImportEnabled: true,
  },
  limits: {
    maxTables: 30,
    maxStaff: 15,
    maxDishes: 200,
    storageMb: 100,
    aiImportsPerMonth: 5,
  },
  usage: { tables: 6, staff: 3, dishes: 42, storageBytes: 5242880 },
  aiImportsThisMonth: 2,
  owner: {
    staffId: "s1",
    userId: "u1",
    name: "Maya",
    email: "maya@example.com",
    lastSignInAt: null,
  },
  staff: [
    {
      id: "s2",
      userId: "u2",
      name: "Wasi Waiter",
      role: "waiter",
      phone: "+8801712345678",
      active: false,
      isOwner: false,
      mustChangePassword: true,
      lastSignInAt: "2026-11-29T18:00:00+00:00",
      pushDevices: 1,
    },
  ],
  tables: { total: 7, active: 6 },
  menu: {
    categories: 4,
    dishes: 42,
    unavailable: 2,
    byCategory: [{ name: "Mains", dishes: 20 }],
  },
  today: { orders: 5, revenue: 98000, openTabs: 2, openCalls: 1 },
  recentOrders: [
    {
      id: "o1",
      orderNo: 7,
      roundNo: 1,
      status: "served",
      total: 25000,
      placedAt: "2026-11-30T08:00:00+00:00",
      tableLabel: "T1",
    },
  ],
  notes: [
    {
      id: "n1",
      adminEmail: "olive@example.com",
      body: "Owner called",
      createdAt: "2026-11-30T08:30:00+00:00",
    },
  ],
  audit: [AUDIT_ROW],
  subscription: {
    kind: null,
    endsOn: null,
    phase: "none",
    qrBrandingRemovable: false,
  },
};

const AI_SETTINGS = {
  enabled: false,
  provider: "anthropic",
  model: null,
  baseUrl: null,
  keySaved: true,
  keyLast4: "1a2b",
  keyProvider: "anthropic",
  keyMismatch: false,
  updatedAt: "2026-11-30T00:00:00+00:00",
};

describe("admin RPC schemas", () => {
  it("reads admin_overview()", () => {
    const overview = overviewSchema.parse(OVERVIEW);
    expect(overview.attention[1]).toMatchObject({
      limit: "tables",
      used: 27,
      max: 30,
    });
    expect(overview.aiImportsThisMonth).toBe(3);
  });

  it("refuses takings that are not whole poisha", () => {
    expect(() =>
      overviewSchema.parse({ ...OVERVIEW, today: { ...totals, gmv: 10.5 } }),
    ).toThrow();
  });

  it("reads this month's AI imports on the overview and the restaurant detail (Plan 5)", () => {
    expect(restaurantDetailSchema.parse(DETAIL).aiImportsThisMonth).toBe(2)
    expect(() => overviewSchema.parse({ ...OVERVIEW, aiImportsThisMonth: null })).toThrow()
  })

  it("reads admin_list_restaurants()", () => {
    const list = restaurantListSchema.parse({
      total: 1,
      page: 1,
      pageSize: 25,
      rows: [ROW],
    });
    expect(list.rows[0].revenue30d).toBe(1250050);
  });

  it("refuses an unknown restaurant status", () => {
    expect(() =>
      restaurantListSchema.parse({
        total: 1,
        page: 1,
        pageSize: 25,
        rows: [{ ...ROW, status: "deleted" }],
      }),
    ).toThrow();
  });

  it("reads admin_restaurant_detail(), with or without an owner account", () => {
    expect(restaurantDetailSchema.parse(DETAIL).staff[0].phone).toBe(
      "+8801712345678",
    );
    expect(
      restaurantDetailSchema.parse({ ...DETAIL, owner: null }).owner,
    ).toBeNull();
  });

  it("reads admin_audit_entries() with empty and filled before/after", () => {
    const page = auditPageSchema.parse({
      total: 2,
      page: 1,
      pageSize: 50,
      rows: [
        AUDIT_ROW,
        {
          ...AUDIT_ROW,
          id: 8,
          action: "login_failed",
          adminUserId: null,
          adminRole: null,
          before: null,
          after: { stage: "password" },
        },
      ],
    });
    expect(page.rows[1].after).toEqual({ stage: "password" });
  });

  it("reads the admins list and the platform settings", () => {
    expect(
      adminListSchema.parse([
        {
          userId: "a1",
          email: "olive@example.com",
          role: "owner",
          createdAt: "2026-11-30T00:00:00+00:00",
          lastLoginAt: null,
          totpVerified: true,
        },
      ])[0].totpVerified,
    ).toBe(true);
    expect(
      platformSettingsSchema.parse({
        signupsOpen: false,
        bannerEnabled: true,
        bannerTextEn: "Maintenance tonight",
        updatedAt: "2026-11-30T00:00:00+00:00",
        ai: AI_SETTINGS,
      }).signupsOpen,
    ).toBe(false);
  });

  it("reads the AI settings without the key (Plan 5 Addendum A)", () => {
    const ai = platformSettingsSchema.parse({
      signupsOpen: true,
      bannerEnabled: false,
      bannerTextEn: "",
      updatedAt: "2026-11-30T00:00:00+00:00",
      ai: { ...AI_SETTINGS, key: "sk-should-never-be-here" },
    }).ai;
    expect(ai).toEqual(AI_SETTINGS);
    expect(ai).not.toHaveProperty("key");
  });
});
