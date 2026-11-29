"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { InfoIcon } from "@/components/icons";
import { useMessage } from "@/components/staff-text";
import { notifyDesktop } from "@/lib/push/desktop-alerts";
import { urlBase64ToUint8Array } from "@/lib/push/keys";
import {
  subscribeToPush,
  syncExistingSubscription,
} from "@/lib/push/subscribe";
import { deletePushSubscription, savePushSubscription } from "../push/actions";

type Device = "installed" | "ios" | "other";
type Support = "unsupported" | NotificationPermission;
type Status = "checking" | "off" | "on" | "desktop" | "working" | "blocked" | "error";

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const nothingToWatch = () => () => {};

function readDevice(): Device {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (standalone) return "installed";
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ? "ios" : "other";
}

function readSupport(): Support {
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  )
    return "unsupported";
  return Notification.permission;
}

/**
 * First-login hint on live tables: install Servdeck to the home screen and turn on notifications for this
 * phone. Without push, the calls list and its sound still work while this page is open.
 */
export function PushSetup() {
  // Browser-only facts: null on the server and during hydration.
  const device = useSyncExternalStore(nothingToWatch, readDevice, () => null);
  const support = useSyncExternalStore(nothingToWatch, readSupport, () => null);
  const [status, setStatus] = useState<Status>("checking");
  const translate = useMessage();
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (support === null || support === "unsupported") return;
    let cancelled = false;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        if (!PUBLIC_KEY) {
          return support === "granted" ? ("desktop" as const) : ("off" as const);
        }
        return syncExistingSubscription(
          registration.pushManager,
          savePushSubscription,
        );
      })
      .then((result) => {
        if (!cancelled) {
          setStatus(result === "off" && support === "granted" && !PUBLIC_KEY ? "desktop" : result);
        }
      })
      .catch(() => {
        if (!cancelled) setStatus(support === "granted" ? "desktop" : "error");
      });
    return () => {
      cancelled = true;
    };
  }, [support]);

  async function enable() {
    setProblem(null);
    setStatus("working");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus("blocked");
        return;
      }
      if (!PUBLIC_KEY) {
        setStatus("desktop");
        void notifyDesktop(
          {
            title: "Servdeck alerts enabled",
            body: "Calls and ready orders will notify this browser while Servdeck is open.",
            tag: "servdeck-alerts-enabled",
            url: "/app/live",
          },
          { dedupe: false },
        );
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await subscribeToPush(
        registration.pushManager,
        urlBase64ToUint8Array(PUBLIC_KEY),
      );
      const saved = await savePushSubscription(subscription.toJSON());
      if (saved.error) {
        await subscription.unsubscribe().catch(() => false);
        setProblem(saved.error);
        setStatus("desktop");
        return;
      }
      setStatus("on");
      void notifyDesktop(
        {
          title: "Servdeck notifications enabled",
          body: "Calls and ready orders will notify this device.",
          tag: "servdeck-alerts-enabled",
          url: "/app/live",
        },
        { dedupe: false },
      );
    } catch (error) {
      if (Notification.permission === "granted") {
        setProblem(error instanceof Error ? error.message : null);
        setStatus("desktop");
      } else {
        setStatus("error");
      }
    }
  }

  async function disable() {
    setProblem(null);
    setStatus("working");
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const deleted = await deletePushSubscription(subscription.endpoint);
        if (deleted.error) {
          setProblem(deleted.error);
          setStatus("on");
          return;
        }
        await subscription.unsubscribe();
      }
      setStatus("off");
    } catch {
      setStatus("error");
    }
  }

  if (device === null || support === null) return null;

  const blocked = status === "blocked" || support === "denied";
  return (
    <section
      aria-label="Phone setup"
      className="flex items-start gap-3 rounded-lg border border-line bg-mist p-4 text-sm text-neutral-700"
    >
      <InfoIcon className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
      <div className="min-w-0 flex-1 space-y-2">
        <h2 className="font-semibold text-ink">
          Get call alerts on this phone
        </h2>
        {device === "ios" && (
          <p>
            Add Servdeck to your home screen: in Safari tap Share, then{" "}
            <strong>Add to Home Screen</strong>, and open it from the new icon.
            iPhones show notifications only for apps on the home screen (iOS
            16.4 or later).
          </p>
        )}
        {device === "other" && (
          <p>
            Add Servdeck to your home screen: open the browser menu and choose{" "}
            <strong>Install app</strong> or <strong>Add to Home screen</strong>.
          </p>
        )}
        {support === "unsupported" ? (
          <p>
            {device === "ios"
              ? "Open Servdeck from its home-screen icon to turn on notifications."
              : "This browser can't show notifications. Keep this page open to hear new calls."}
          </p>
        ) : status === "on" ? (
          <div className="flex flex-wrap items-center gap-3">
            <p>Notifications are on for this phone.</p>
            <button
              type="button"
              onClick={() => void disable()}
              className="btn-secondary"
            >
              Turn off notifications
            </button>
          </div>
        ) : status === "desktop" ? (
          <div className="flex flex-wrap items-center gap-3">
            <p>Desktop notifications are on while Servdeck is open.</p>
            {PUBLIC_KEY && (
              <button
                type="button"
                onClick={() => void enable()}
                className="btn-secondary"
              >
                Retry background push
              </button>
            )}
          </div>
        ) : blocked ? (
          <p>
            Notifications are blocked for this site. Allow them in the
            browser&apos;s site settings, then reload.
          </p>
        ) : (
          <button
            type="button"
            onClick={() => void enable()}
            disabled={status === "checking" || status === "working"}
            className="btn-action min-h-11"
          >
            Enable notifications
          </button>
        )}
        {status === "error" && (
          <p role="alert" className="text-red-700">
            Couldn&apos;t change notifications. Try again.
          </p>
        )}
        {problem && (
          <p role="alert" className="text-red-700">
            {translate(problem)}
          </p>
        )}
      </div>
    </section>
  );
}
