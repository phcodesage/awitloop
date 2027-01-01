/* Installable app: service worker registration, the install prompt, and "last room". */

/* index.html catches the event early, in case it fires before this bundle has loaded. */
let deferred: any = (window as any).__installEvent ?? null;
const listeners = new Set<() => void>();

export function initPwa() {
  if (isStandalone()) document.documentElement.classList.add("standalone");
  // Built app only: in `vite dev` a cached shell would hide your edits.
  if (import.meta.env.PROD && "serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* offline support is a bonus; the app works without it */
      });
    });
  }
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // show our own button instead of the mini-infobar
    deferred = e;
    write("awitloop:installed", null); // only offered when it isn't installed
    listeners.forEach((fn) => fn());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    write("awitloop:installed", "1");
    listeners.forEach((fn) => fn());
  });
}

export function isStandalone(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true;
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Facebook, Messenger, Instagram and friends open links in a browser that can't install apps. */
function isInAppBrowser(): boolean {
  return /FBAN|FBAV|FB_IAB|Instagram|Messenger|MicroMessenger|BytedanceWebview|musical_ly|TikTok|\bLine\//i.test(navigator.userAgent);
}

export function isPhone(): boolean {
  return isIos() || /android.+mobile/i.test(navigator.userAgent);
}

/**
 * "native": one tap (Chrome, Edge, Samsung Internet). "ios": Share, then Add to Home Screen.
 * "menu": Android browsers that only install from their menu. "in-app": has to leave the app first.
 */
export function installMode(): "native" | "ios" | "menu" | "in-app" | null {
  if (isStandalone()) return null;
  if (deferred) return "native";
  if (read("awitloop:installed")) return null;
  if (!isPhone()) return null;
  if (isInAppBrowser()) return "in-app";
  return isIos() ? "ios" : "menu";
}

const SNOOZE_MS = 7 * 24 * 3600 * 1000;

export function snoozeInstall() {
  write("awitloop:installSnooze", String(Date.now()));
}

export function installSnoozed(): boolean {
  return Date.now() - Number(read("awitloop:installSnooze") || 0) < SNOOZE_MS;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
}

export function onInstallChange(fn: () => void) {
  listeners.add(fn);
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  deferred.prompt();
  const choice = await deferred.userChoice;
  deferred = null;
  listeners.forEach((fn) => fn());
  return choice?.outcome === "accepted";
}

/* ---------- last room, so the installed app can drop you back in ---------- */

export interface LastRoom {
  code: string;
  role: "host" | "remote" | "stage";
  at: number;
}

export function rememberRoom(code: string, role: LastRoom["role"]) {
  try {
    localStorage.setItem("awitloop:lastRoom", JSON.stringify({ code, role, at: Date.now() }));
  } catch {}
}

export function lastRoom(): LastRoom | null {
  try {
    const r = JSON.parse(localStorage.getItem("awitloop:lastRoom") || "null") as LastRoom | null;
    // Rooms are wiped after 3 idle days; don't offer anything older.
    return r && Date.now() - r.at < 3 * 24 * 3600 * 1000 ? r : null;
  } catch {
    return null;
  }
}

export function roomPath(r: LastRoom) {
  return r.role === "host" ? `/r/${r.code}` : r.role === "stage" ? `/tv/${r.code}` : `/${r.code}`;
}
