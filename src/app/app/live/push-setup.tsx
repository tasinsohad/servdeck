"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { InfoIcon } from "@/components/icons";
import { useMessage, useT } from "@/components/staff-text";
import { notifyDesktop } from "@/lib/push/desktop-alerts";
import {
  getMobileReadiness,
  isNativeApp,
  requestFullScreenCallPermission,
  requestNativeNotifications,
  requestUnrestrictedBattery,
  type MobileReadiness,
} from "@/lib/mobile/native-bridge";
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
    typeof window.Notification === "undefined"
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
  const nativeApp = useSyncExternalStore(nothingToWatch, isNativeApp, () => null);
  const device = useSyncExternalStore(nothingToWatch, readDevice, () => null);
  const support = useSyncExternalStore(nothingToWatch, readSupport, () => null);
  const [status, setStatus] = useState<Status>("checking");
  const [nativeReadiness, setNativeReadiness] = useState<MobileReadiness | null>(null);
  const translate = useMessage();
  const t = useT();
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!nativeApp) return;
    let cancelled = false;
    const refresh = () => {
      void getMobileReadiness().then((state) => {
        if (!cancelled) setNativeReadiness(state);
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
    };
  }, [nativeApp]);

  useEffect(() => {
    if (nativeApp !== false || support === null || support === "unsupported") return;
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
  }, [nativeApp, support]);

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
            title: t.live.alertsEnabledTitle,
            body: t.live.alertsEnabledDesktopBody,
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
          title: t.live.notificationsEnabledTitle,
          body: t.live.notificationsEnabledBody,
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

  async function enableNativeAlerts() {
    await requestNativeNotifications();
    setNativeReadiness(await getMobileReadiness());
  }

  async function enableBackgroundRinging() {
    await requestUnrestrictedBattery(false);
    setNativeReadiness(await getMobileReadiness());
  }

  async function enableLockScreenPopups() {
    await requestFullScreenCallPermission();
    setNativeReadiness(await getMobileReadiness());
  }

  if (nativeApp === null) return null;

  if (nativeApp) {
    const notif = nativeReadiness?.notifications ?? "prompt";
    const needsBattery = nativeReadiness ? !nativeReadiness.batteryUnrestricted : false;
    const needsFullScreen = nativeReadiness ? !nativeReadiness.fullScreenCallAllowed : false;
    return (
      <section
        aria-label={t.live.phoneSetup}
        className="flex items-start gap-3 rounded-lg border border-line bg-mist p-4 text-sm text-neutral-700"
      >
        <InfoIcon className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
        <div className="min-w-0 flex-1 space-y-2.5">
          <h2 className="font-semibold text-ink">{t.live.getCallAlerts}</h2>
          {notif === "granted" ? (
            <p>{t.live.notificationsOn}</p>
          ) : notif === "denied" ? (
            <p>{t.live.blockedMobile}</p>
          ) : (
            <>
              <p>{t.live.mobileAppIntro}</p>
              <button
                type="button"
                onClick={() => void enableNativeAlerts()}
                disabled={nativeReadiness === null}
                className="btn-action min-h-11"
              >
                {t.live.enableNotifications}
              </button>
            </>
          )}
          {needsBattery && (
            <div className="space-y-1.5 border-t border-line pt-2.5">
              <p>{t.live.allowBackgroundHint}</p>
              <button
                type="button"
                onClick={() => void enableBackgroundRinging()}
                className="btn-action min-h-11"
              >
                {t.live.allowBackgroundRinging}
              </button>
            </div>
          )}
          {needsFullScreen && (
            <div className="space-y-1.5 border-t border-line pt-2.5">
              <p>{t.live.allowLockScreenHint}</p>
              <button
                type="button"
                onClick={() => void enableLockScreenPopups()}
                className="btn-secondary min-h-11"
              >
                {t.live.allowLockScreenPopups}
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  if (device === null || support === null) return null;

  const blocked = status === "blocked" || support === "denied";
  return (
    <section
      aria-label={t.live.phoneSetup}
      className="flex items-start gap-3 rounded-lg border border-line bg-mist p-4 text-sm text-neutral-700"
    >
      <InfoIcon className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
      <div className="min-w-0 flex-1 space-y-2">
        <h2 className="font-semibold text-ink">
          {t.live.getCallAlerts}
        </h2>
        {device === "ios" && (
          <p>
            {t.live.iosBefore}
            <strong>{t.live.iosAction}</strong>
            {t.live.iosAfter}
          </p>
        )}
        {device === "other" && (
          <p>
            {t.live.otherBefore}
            <strong>{t.live.otherInstall}</strong>
            {t.live.otherOr}
            <strong>{t.live.otherAddHome}</strong>
            {t.live.otherAfter}
          </p>
        )}
        {support === "unsupported" ? (
          <p>
            {device === "ios"
              ? t.live.iosOpenFromIcon
              : t.live.unsupportedBrowser}
          </p>
        ) : status === "on" ? (
          <div className="flex flex-wrap items-center gap-3">
            <p>{t.live.notificationsOn}</p>
            <button
              type="button"
              onClick={() => void disable()}
              className="btn-secondary"
            >
              {t.live.turnOffNotifications}
            </button>
          </div>
        ) : status === "desktop" ? (
          <div className="flex flex-wrap items-center gap-3">
            <p>{t.live.desktopOn}</p>
            {PUBLIC_KEY && (
              <button
                type="button"
                onClick={() => void enable()}
                className="btn-secondary"
              >
                {t.live.retryBackgroundPush}
              </button>
            )}
          </div>
        ) : blocked ? (
          <p>
            {t.live.blockedSite}
          </p>
        ) : (
          <button
            type="button"
            onClick={() => void enable()}
            disabled={status === "checking" || status === "working"}
            className="btn-action min-h-11"
          >
            {t.live.enableNotifications}
          </button>
        )}
        {status === "error" && (
          <p role="alert" className="text-red-700">
            {t.live.couldntChange}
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
