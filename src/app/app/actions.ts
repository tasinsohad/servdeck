"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { STAFF_TEAM_TAG, invalidateTag } from "@/lib/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/auth/staff";
import { changePasswordSchema } from "@/lib/validation";
import { firstIssue, type FormState } from "@/lib/forms";

export async function signOut() {
  const supabase = await createClient();
  // A waiter who signs out is off shift, so help calls stop going to this phone. Never blocks signing out.
  try {
    const staff = await getCurrentStaff();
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
  const parsed = changePasswordSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });
  if (error) {
    return {
      error:
        error.code === "same_password"
          ? "Choose a password different from the temporary one"
          : error.message,
    };
  }
  const { error: rpcError } = await supabase.rpc("clear_must_change_password");
  if (rpcError) return { error: rpcError.message };

  invalidateTag(STAFF_TEAM_TAG);
  revalidatePath("/app", "layout");
  redirect("/app");
}
