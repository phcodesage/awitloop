import type { Quality } from "../../shared/protocol";
import type { RoomClient } from "./room";
import { h, icon, openSheet } from "./ui";

const CHOICES: [Quality, string, string][] = [
  ["auto", "Auto", "Lowers itself when the internet is slow"],
  ["1080", "1080p", "Sharpest, needs fast internet"],
  ["720", "720p", "Good on most connections"],
  ["480", "480p", "Uses the least data"],
];

export function qualityLabel(room: RoomClient): string {
  const q = room.state?.quality ?? "auto";
  return CHOICES.find((c) => c[0] === q)![1];
}

/** One setting for the whole room, so a phone can change it for the TV. */
export function qualitySheet(room: RoomClient) {
  const now = room.state?.quality ?? "auto";
  const sheet = openSheet(
    h("h2", null, "Video quality"),
    h("p", null, "Changes every screen in this room."),
    ...CHOICES.map(([value, label, hint]) =>
      h(
        "button",
        {
          class: "sheet-row choice",
          type: "button",
          "aria-pressed": String(value === now),
          onclick: () => {
            room.send({ t: "quality", value });
            sheet.close();
          },
        },
        h("span", { class: "choice-text" }, h("b", null, label), h("span", null, hint)),
        value === now ? icon("check", 20) : null,
      ),
    ),
  );
}
