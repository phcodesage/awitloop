/*
 * The "put it on your home screen" invitation: a card that sits at the bottom of the
 * page (never a blocking popup) and, where the browser can't install in one tap,
 * a sheet with the exact steps for that browser.
 */
import { installMode, installSnoozed, isPhone, onInstallChange, promptInstall, snoozeInstall } from "./pwa";
import { copyText, disc, h, icon, openSheet, toast } from "./ui";

/** Installs in one tap when possible, otherwise shows the steps. Resolves true once installed. */
export async function startInstall(): Promise<boolean> {
  const mode = installMode();
  if (mode === "native") {
    const ok = await promptInstall();
    if (ok) toast("Installed. Open Awitloop from your home screen.");
    return ok;
  }
  if (mode) showSteps(mode);
  return false;
}

function showSteps(mode: "ios" | "menu" | "in-app") {
  const step = (ic: string, ...text: (string | Node)[]) => h("li", null, h("span", { class: "step-ic" }, icon(ic, 20)), h("span", null, ...text));
  const b = (t: string) => h("b", null, t);

  if (mode === "in-app") {
    const copy = h("button", { class: "btn btn-primary btn-lg block", type: "button" }, "Copy link");
    copy.addEventListener("click", async () => toast((await copyText(location.href)) ? "Link copied" : location.href));
    openSheet(
      h("h2", null, "Open it in your browser first"),
      h("p", null, "This page is open inside another app, which can't install it."),
      h(
        "ol",
        { class: "install-steps" },
        step("more", "Open this app's menu and choose ", b("Open in browser"), "."),
        step("phone", "Then tap ", b("Install"), " there."),
      ),
      copy,
    );
    return;
  }
  const ios = mode === "ios";
  const done = h("button", { class: "btn btn-primary btn-lg block", type: "button" }, "Got it");
  const sheet = openSheet(
    h("h2", null, "Add Awitloop to your home screen"),
    h(
      "ol",
      { class: "install-steps" },
      ios ? step("share", "Tap ", b("Share"), ". If you don't see it, tap the ••• menu first.") : step("more", "Open your browser's menu, usually ⋮ in the corner."),
      ios ? step("plus", "Scroll down and tap ", b("Add to Home Screen"), ".") : step("plus", "Tap ", b("Install app"), " or ", b("Add to Home screen"), "."),
      step("phone", "Open Awitloop from its new icon."),
    ),
    done,
  );
  done.addEventListener("click", () => sheet.close());
}

/**
 * Shows the card on phones once the page has settled. `place` puts it in the page's
 * own layout; without it the card floats above the bottom edge.
 */
export function offerInstall(place?: (card: HTMLElement) => void, delay = 2500) {
  if (!isPhone() || installSnoozed()) return;

  const go = h("button", { class: "btn btn-primary", type: "button" }, "Install");
  const later = h("button", { class: "icon-btn plain", type: "button", "aria-label": "Not now", title: "Not now" }, icon("x", 18));
  const card = h(
    "aside",
    { class: "install-card" + (place ? "" : " floating"), "aria-label": "Install Awitloop" },
    disc("disc-install"),
    h("div", { class: "install-text" }, h("b", null, "Install Awitloop"), h("span", null, "Full screen, straight from your home screen.")),
    go,
    later,
  );
  const close = () => card.remove();
  later.addEventListener("click", () => {
    snoozeInstall();
    close();
  });
  go.addEventListener("click", async () => {
    const native = installMode() === "native";
    const ok = await startInstall();
    // Said no to the browser's own dialog: don't ask again for a while.
    if (native && !ok) snoozeInstall();
    if (native) close();
  });
  onInstallChange(() => {
    if (!installMode()) close();
  });

  window.setTimeout(() => {
    if (!installMode()) return;
    if (place) place(card);
    else document.body.appendChild(card);
  }, delay);
}
