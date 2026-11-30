import { z } from "zod";
import { ORDER_STATUSES } from "@/lib/orders/schemas";
import { SUBSCRIPTION_PHASES } from "@/lib/subscription/state";
import { ADMIN_ROLES } from "./permissions";

// What the admin RPCs return (20261130000140_admin_read_rpcs.sql). Timestamps are ISO strings; money is integer
// poisha, checked to be whole numbers before formatTaka() sees it.

export const RESTAURANT_STATUSES = ["active", "suspended", "closed"] as const;
export type RestaurantStatus = (typeof RESTAURANT_STATUSES)[number];
export const PLANS = ["trial", "starter", "standard", "pro", "custom", "free"] as const;
export type Plan = (typeof PLANS)[number];
export const LIMIT_KINDS = ["tables", "staff", "dishes", "storage"] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];
export const ATTENTION_REASONS = [
  "unanswered_calls",
  "near_limit",
  "no_menu",
  "no_tables",
] as const;

const count = z.number().int().nonnegative();
const timestamp = z.string();
const status = z.enum(RESTAURANT_STATUSES);
const plan = z.enum(PLANS);

const totalsSchema = z.object({
  orders: count,
  bills: count,
  gmv: count,
  paidOrders: count,
  helpCalls: count,
});
export type Totals = z.infer<typeof totalsSchema>;

const attentionSchema = z.object({
  restaurantId: z.string(),
  name: z.string(),
  reason: z.enum(ATTENTION_REASONS),
  limit: z.enum(LIMIT_KINDS).nullable(),
  used: count.nullable(),
  max: count.nullable(),
});
export type AttentionItem = z.infer<typeof attentionSchema>;

export const overviewSchema = z.object({
  restaurants: z.object({
    total: count,
    active7d: count,
    newThisWeek: count,
    suspended: count,
    closed: count,
  }),
  today: totalsSchema,
  last30Days: totalsSchema,
  aiImportsThisMonth: count,
  signups: z.array(z.object({ day: z.string(), count })),
  attention: z.array(attentionSchema),
  subscriptions: z.object({
    byPhase: z.object({
      active: count,
      endingSoon: count,
      grace: count,
      paused: count,
      none: count,
      trial: count,
    }),
    mrr: count,
    collectedThisMonth: count,
    collectedLastMonth: count,
    trialsEndingThisWeek: z.array(
      z.object({ restaurantId: z.string(), name: z.string(), endsOn: z.string() }),
    ),
    needsRenewal: z.array(
      z.object({
        restaurantId: z.string(),
        name: z.string(),
        phase: z.enum(SUBSCRIPTION_PHASES),
        endsOn: z.string(),
      }),
    ),
  }),
});
export type Overview = z.infer<typeof overviewSchema>;

const restaurantRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  status,
  plan,
  kind: z.enum(["trial", "paid", "complimentary"]).nullable(),
  endsOn: z.string().nullable(),
  phase: z.enum(["active", "ending_soon", "grace", "paused", "none"]),
  createdAt: timestamp,
  ownerName: z.string().nullable(),
  ownerEmail: z.string().nullable(),
  tables: count,
  staff: count,
  orders7d: count,
  revenue30d: count,
  lastActivityAt: timestamp,
});
export type RestaurantRow = z.infer<typeof restaurantRowSchema>;

export const restaurantListSchema = z.object({
  total: count,
  page: count,
  pageSize: count,
  rows: z.array(restaurantRowSchema),
});
export type RestaurantList = z.infer<typeof restaurantListSchema>;

export const auditEntrySchema = z.object({
  id: count,
  createdAt: timestamp,
  adminUserId: z.string().nullable(),
  adminEmail: z.string().nullable(),
  adminRole: z.enum(ADMIN_ROLES).nullable(),
  action: z.string(),
  restaurantId: z.string().nullable(),
  restaurantName: z.string().nullable(),
  targetUserId: z.string().nullable(),
  targetLabel: z.string().nullable(),
  reason: z.string().nullable(),
  before: z.unknown(),
  after: z.unknown(),
  ip: z.string().nullable(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const auditPageSchema = z.object({
  total: count,
  page: count,
  pageSize: count,
  rows: z.array(auditEntrySchema),
});
export type AuditPage = z.infer<typeof auditPageSchema>;

const limitsSchema = z.object({
  maxTables: count,
  maxStaff: count,
  maxDishes: count,
  storageMb: count,
  aiImportsPerMonth: count,
});
export type Limits = z.infer<typeof limitsSchema>;

const staffMemberSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  role: z.enum(["manager", "kitchen", "waiter"]),
  phone: z.string().nullable(),
  active: z.boolean(),
  isOwner: z.boolean(),
  mustChangePassword: z.boolean(),
  lastSignInAt: timestamp.nullable(),
  pushDevices: count,
});
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const restaurantDetailSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  logoPath: z.string().nullable(),
  createdAt: timestamp,
  status,
  statusReason: z.string().nullable(),
  statusChangedAt: timestamp.nullable(),
  plan,
  settings: z.object({
    defaultWaitMinutes: count,
    confirmFirstOrder: z.boolean(),
    orderingPaused: z.boolean(),
    orderingLocked: z.boolean(),
    aiImportEnabled: z.boolean(),
  }),
  limits: limitsSchema,
  usage: z.object({
    tables: count,
    staff: count,
    dishes: count,
    storageBytes: count,
  }),
  aiImportsThisMonth: count,
  owner: z
    .object({
      staffId: z.string(),
      userId: z.string(),
      name: z.string(),
      email: z.string().nullable(),
      lastSignInAt: timestamp.nullable(),
    })
    .nullable(),
  staff: z.array(staffMemberSchema),
  tables: z.object({ total: count, active: count }),
  menu: z.object({
    categories: count,
    dishes: count,
    unavailable: count,
    byCategory: z.array(z.object({ name: z.string(), dishes: count })),
  }),
  today: z.object({
    orders: count,
    revenue: count,
    openTabs: count,
    openCalls: count,
  }),
  recentOrders: z.array(
    z.object({
      id: z.string(),
      orderNo: count,
      roundNo: count,
      status: z.enum(ORDER_STATUSES),
      total: count,
      placedAt: timestamp,
      tableLabel: z.string(),
    }),
  ),
  notes: z.array(
    z.object({
      id: z.string(),
      adminEmail: z.string(),
      body: z.string(),
      createdAt: timestamp,
    }),
  ),
  audit: z.array(auditEntrySchema),
  subscription: z.object({
    kind: z.enum(["trial", "paid", "complimentary"]).nullable(),
    endsOn: z.string().nullable(),
    phase: z.enum(["active", "ending_soon", "grace", "paused", "none"]),
    qrBrandingRemovable: z.boolean(),
  }),
});
export type RestaurantDetail = z.infer<typeof restaurantDetailSchema>;

export const adminListSchema = z.array(
  z.object({
    userId: z.string(),
    email: z.string().nullable(),
    role: z.enum(ADMIN_ROLES),
    createdAt: timestamp,
    lastLoginAt: timestamp.nullable(),
    totpVerified: z.boolean(),
  }),
);
export type AdminEntry = z.infer<typeof adminListSchema>[number];

/** admin_get_settings().ai (Plan 5 Addendum A): never the key itself, only whether one is saved and its last 4. */
const aiSettingsSchema = z.object({
  enabled: z.boolean(),
  /** One of AI_PROVIDERS (src/lib/ai/providers/registry.ts); the database checks the list. */
  provider: z.string(),
  model: z.string().nullable(),
  baseUrl: z.string().nullable(),
  keySaved: z.boolean(),
  keyLast4: z.string().nullable(),
  /** The provider the saved key was saved for (null: none saved). */
  keyProvider: z.string().nullable(),
  /** A key is saved, but for another provider or base-URL host than the settings now name: it is not used. */
  keyMismatch: z.boolean(),
  updatedAt: timestamp,
});
export type AiSettings = z.infer<typeof aiSettingsSchema>;

export const platformSettingsSchema = z.object({
  signupsOpen: z.boolean(),
  bannerEnabled: z.boolean(),
  bannerTextEn: z.string(),
  updatedAt: timestamp,
  ai: aiSettingsSchema,
});
export type PlatformSettings = z.infer<typeof platformSettingsSchema>;

/** admin_begin_restaurant_delete(): what the server removes before the restaurant row goes. */
export const deletePlanSchema = z.object({
  userIds: z.array(z.string()),
  objects: z.array(z.string()),
  /** Photos in the private menu-imports bucket (Plan 5). */
  importObjects: z.array(z.string()),
})

/** admin_staff_target(): the staff login an admin is about to reset or release. */
export const staffTargetSchema = z.object({
  staffId: z.string(),
  userId: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  phone: z.string(),
  role: z.enum(['manager', 'kitchen', 'waiter']),
})

/** admin_orphan_objects(): menu-images paths nothing uses. */
export const orphanListSchema = z.array(z.string())
