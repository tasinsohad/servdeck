import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { getCurrentStaff } from "@/lib/auth/staff";
import { signOut } from "@/app/app/actions";

export const metadata: Metadata = {
  title: "Restaurant unavailable",
  robots: { index: false, follow: false },
};

/** Where requireStaff() sends staff of a suspended or closed restaurant. Never shows the admin's reason. */
export default async function SuspendedPage() {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/login");
  if (staff.restaurantStatus === "active") redirect("/app");
  const closed = staff.restaurantStatus === "closed";
  return (
    <AuthShell
      title={
        closed
          ? "This restaurant's account is closed"
          : "This restaurant is suspended"
      }
      subtitle={staff.restaurantName}
    >
      <p className="text-sm text-neutral-600">
        {closed
          ? "Servdeck is no longer available for this restaurant."
          : "Servdeck is paused for this restaurant, so staff can't use the app or take orders right now."}{" "}
        The restaurant owner can contact Servdeck support to find out more.
      </p>
      <form action={signOut} className="mt-6">
        <button className="btn-secondary w-full">Log out</button>
      </form>
    </AuthShell>
  );
}
