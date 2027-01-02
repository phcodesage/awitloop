import { REACTIONS } from "../../shared/protocol";
import type { RoomClient } from "./room";
import { h } from "./ui";

const MAX_ON_SCREEN = 24;

/** Emoji that drift up the edge of a screen, clear of the lyrics, with the sender's name. */
export function ReactionLayer(room: RoomClient) {
  const el = h("div", { class: "reactions", "aria-hidden": "true" });
  let lane = 0;
  room.onReaction((emoji, name) => {
    if (document.visibilityState !== "visible") return;
    while (el.childElementCount >= MAX_ON_SCREEN) el.removeChild(el.firstChild!);
    const r = h("span", { class: "reaction" }, h("span", { class: "reaction-emoji" }, emoji), h("span", { class: "reaction-name" }, name));
    // Two lanes, taken in turn, so quick reactions don't cover each other's names.
    lane = 1 - lane;
    r.style.left = `${lane * 55 + Math.random() * 12}%`;
    el.appendChild(r);
    window.setTimeout(() => r.remove(), 3600);
  });
  return el;
}

export function ReactionBar(room: RoomClient) {
  let last = 0;
  return h(
    "div",
    { class: "react-bar", role: "group", "aria-label": "Send a reaction" },
    ...REACTIONS.map(([emoji, label]) =>
      h(
        "button",
        {
          class: "react-btn",
          type: "button",
          title: label,
          "aria-label": label,
          onclick: () => {
            if (Date.now() - last < 200) return;
            last = Date.now();
            room.react(emoji);
          },
        },
        emoji,
      ),
    ),
  );
}
