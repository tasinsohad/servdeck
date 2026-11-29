"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useT } from "@/components/staff-text";

export type LiveTable =
  "orders" | "table_sessions" | "help_calls" | "menu_items";

type Status = "connecting" | "live" | "offline";

const FALLBACK_MS = 30_000;

// menu_items rows are hard-deleted (deleteDish), and Realtime filters DELETE events neither by RLS nor by
// column, so for dishes only inserts and updates are subscribed. The other tables are never hard-deleted.
const INSERTS_AND_UPDATES_ONLY: ReadonlySet<LiveTable> = new Set([
  "menu_items",
]);

/**
 * Keeps a staff screen current: any change to these tables for this restaurant re-renders the page from
 * the server (payloads are never rendered). RLS decides which rows this user is told about.
 */
export function LiveUpdates({
  restaurantId,
  tables,
  renderedAt,
}: {
  restaurantId: string;
  tables: LiveTable[];
  renderedAt?: number;
}) {
  const router = useRouter();
  const t = useT();
  const [status, setStatus] = useState<Status>("connecting");
  const watched = tables.join(",");

  useEffect(() => {
    let cancelled = false;
    let removeChannel: (() => void) | undefined;
    let pending: ReturnType<typeof setTimeout> | undefined;
    let wasOffline = false;
    // A new order writes several rows at once: refresh once for the burst. Every trigger goes through here.
    const refresh = () => {
      if (cancelled) return;
      clearTimeout(pending);
      pending = setTimeout(() => {
        if (!cancelled) router.refresh();
      }, 250);
    };

    // SWR for instant tab switches: if this RSC tree came from Client Router Cache or prefetch (>2.5s old),
    // paint it immediately on click and quietly revalidate in the background.
    if (renderedAt && Date.now() - renderedAt > 2_500) {
      refresh();
    }

    // The Supabase client (and its Realtime socket code) loads after the page is on screen, keeping it out of
    // the first download; the page is already current from the server render.
    void import("@/lib/supabase/browser")
      .then(({ createBrowserSupabase }) => {
        if (cancelled) return;
        const supabase = createBrowserSupabase();
        // A topic of its own per mount, so a fast remount never reuses a channel that is still leaving.
        const topic = `staff-live:${restaurantId}:${watched}:${Math.random().toString(36).slice(2)}`;
        const channel = supabase.channel(topic, {
          config: { postgres_changes_options: { wait: true } },
        });
        for (const table of watched.split(",") as LiveTable[]) {
          const filter = `restaurant_id=eq.${restaurantId}`;
          if (INSERTS_AND_UPDATES_ONLY.has(table)) {
            channel.on(
              "postgres_changes",
              { event: "INSERT", schema: "public", table, filter },
              refresh,
            );
            channel.on(
              "postgres_changes",
              { event: "UPDATE", schema: "public", table, filter },
              refresh,
            );
          } else {
            channel.on(
              "postgres_changes",
              { event: "*", schema: "public", table, filter },
              refresh,
            );
          }
        }
        channel.subscribe((state) => {
          if (cancelled) return;
          if (state === "SUBSCRIBED") {
            setStatus("live");
            // Only catch up on reconnect; the initial SSR render already reflects current DB state.
            if (wasOffline) {
              wasOffline = false;
              refresh();
            }
          } else {
            wasOffline = true;
            setStatus("offline"); // CHANNEL_ERROR, TIMED_OUT and CLOSED all mean the client is trying again
          }
        });
        removeChannel = () => void supabase.removeChannel(channel);
      })
      .catch(() => {
        if (!cancelled) setStatus("offline");
      });

    // Fallbacks for a socket that drops silently: on focus and every 30 s.
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    const interval = setInterval(onVisible, FALLBACK_MS);

    return () => {
      cancelled = true;
      clearTimeout(pending);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      removeChannel?.();
    };
  }, [restaurantId, watched, renderedAt, router]);

  const live = status === "live";
  return (
    <p
      role="status"
      aria-label={t.live.liveUpdates}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium ${live ? "bg-brand-tint text-brand-strong" : "bg-amber-50 text-amber-800"}`}
    >
      <span
        aria-hidden
        className={`h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-amber-500"}`}
      />
      {status === "live" ? t.live.live : status === "connecting" ? t.live.connecting : t.live.reconnecting}
    </p>
  );
}
