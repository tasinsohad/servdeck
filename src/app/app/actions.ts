"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { STAFF_TEAM_TAG, invalidateTag } from "@/lib/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff, requireStaff } from "@/lib/auth/staff";
import { changePasswordSchema } from "@/lib/validation";
import { firstIssue, type FormState } from "@/lib/forms";
import { fail } from "@/lib/actions";
import { leaveAccount } from "@/lib/admin/access";
import { STAFF_LANG_COOKIE } from "@/lib/i18n/staff";

export async function signOut() {
  const supabase = await createClient();
  // Servdeck's admin inside this account: leave it and go back to the admin panel. The owner stays signed in elsewhere.
  const current = await getCurrentStaff().catch(() => null);
  if (current?.adminAccess) {
    await leaveAccount();
    redirect(`/admin/restaurants/${current.restaurantId}`);
  }
  // A waiter who signs out is off shift, so help calls stop going to this phone. Never blocks signing out.
  try {
    const staff = await getCurrentStaff();
    if (staff?.restaurantId) {
      const { recordActivity } = await import("@/lib/activity/log");
      await recordActivity({
        restaurantId: staff.restaurantId,
        actor: "staff",
        staffId: staff.staffId,
        staffName: staff.name,
        staffRole: staff.role,
        action: "auth.logout",
        targetType: "auth",
        targetId: staff.staffId,
        targetLabel: staff.name,
      });
    }
    if (staff?.role === "waiter")
      await supabase.rpc("set_my_on_shift", { p_on_shift: false });
  } catch {
    // ignored
  }
  await supabase.auth.signOut();
  redirect("/login");
}

export async function changeOwnPassword(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/login");
  if (staff.adminAccess) return { error: "Only the owner can change this password." };
  const parsed = changePasswordSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });
  if (error?.code === "same_password")
    return { error: "Choose a password different from the temporary one" };
  if (error?.code === "weak_password")
    return { error: "Choose a longer, harder-to-guess password" };
  if (error) return { error: fail("updateUser", error) };
  const { error: rpcError } = await supabase.rpc("clear_must_change_password");
  if (rpcError) return { error: fail("clear_must_change_password", rpcError) };

  invalidateTag(STAFF_TEAM_TAG);
  revalidatePath("/app", "layout");
  redirect("/app");
}

const LANG_COOKIE_OPTIONS = {
  maxAge: 60 * 60 * 24 * 365,
  sameSite: "lax",
  path: "/",
  httpOnly: false,
} as const;

/** The signed-in staff member's own language ('default' = follow the restaurant). */
export async function setMyLanguage(
  choice: "en" | "bn" | "default",
): Promise<{ error?: string }> {
  if (choice !== "en" && choice !== "bn" && choice !== "default")
    return { error: "Choose English or Bangla" };
  // Staff who still have to replace their temporary password can use the language menu on that screen too.
  const staff = await requireStaff(undefined, { allowMustChangePassword: true });
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_my_language", {
    // null clears the personal choice; the generated type for this argument does not allow null.
    p_lang: (choice === "default" ? null : choice) as string,
  });
  if (error) return { error: fail("set language", error) };
  // The login page shows the same language after logging out: the chosen one, or the restaurant's default.
  (await cookies()).set(
    STAFF_LANG_COOKIE,
    choice === "default" ? staff.restaurantLang : choice,
    LANG_COOKIE_OPTIONS,
  );
  revalidatePath("/app", "layout");
  return {};
}
