/*
 * Keeps open pages and installed apps on the latest version. A phone can keep the app
 * in memory for days, so it asks for /version.json when it comes back to the front and
 * every few minutes, then reloads once nobody would notice.
 */
const CHECK_EVERY_MS = 3 * 60_000;
const QUIET_MS = 20_000;
const KEY = "awitloop:updatedTo";

let latest = __BUILD__;
let lastTouch = Date.now();
let busy: () => boolean = () => false;

/** Pages say when a reload would interrupt something, e.g. while a song is playing here. */
export function holdUpdatesWhile(fn: () => boolean) {
  busy = fn;
}

export function initUpdates(onUpdated: () => void) {
  if (!import.meta.env.PROD) return;
  if (store(KEY) === __BUILD__) {
    sessionStorage.removeItem(KEY);
    onUpdated();
  }
  ["pointerdown", "touchstart", "keydown", "scroll"].forEach((ev) => window.addEventListener(ev, () => (lastTouch = Date.now()), { capture: true, passive: true }));
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "visible") await check();
    apply(true); // leaving or just returning: the best moment to swap
  });
  window.addEventListener("online", check);
  window.setInterval(check, CHECK_EVERY_MS);
  window.setInterval(() => apply(false), 5000);
  void check();
}

async function check() {
  try {
    const res = await fetch("/version.json", { cache: "no-store" });
    const v = ((await res.json()) as { build?: string }).build;
    if (v) latest = v;
  } catch {
    /* offline: try again later */
  }
}

function apply(now: boolean) {
  if (latest === __BUILD__ || store(KEY) === latest) return; // second test: never reload twice for one version
  if (!now && Date.now() - lastTouch < QUIET_MS) return;
  const el = document.activeElement as HTMLInputElement | null;
  if (busy() || document.querySelector(".sheet") || (el?.tagName === "INPUT" && el.value)) return;
  try {
    sessionStorage.setItem(KEY, latest);
  } catch {
    return;
  }
  location.reload();
}

function store(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
