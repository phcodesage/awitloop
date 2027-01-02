import type { RoomState } from "../../shared/protocol";
import { positionAt } from "../../shared/protocol";
import { SyncedPlayer } from "../lib/player";
import { qualityLabel, qualitySheet } from "../lib/quality";
import { ReactionBar, ReactionLayer } from "../lib/reactions";
import { holdUpdatesWhile } from "../lib/update";
import { RoomClient, roomExists } from "../lib/room";
import { Songbook } from "../lib/songbook";
import { offerInstall, startInstall } from "../lib/install";
import { installMode, rememberRoom } from "../lib/pwa";
import { bootMessage, brand, clear, cleanTitle, currentTheme, disc, getName, h, icon, inviteSheet, led, openSheet, setName, sheetRow, toast, toggleTheme } from "../lib/ui";

/** Phone remote: the songbook, plus a mini transport for whoever's holding the mic. */
export async function Remote(root: HTMLElement, code: string) {
  document.title = `Songbook · ${code}`;

  const exists = await roomExists(code);
  if (exists === null) return bootMessage(root, "You're offline. Connect to the internet to join the room.", { label: "Try again", onClick: () => location.reload() });
  if (!exists) return bootMessage(root, `Room ${code} has ended or doesn't exist.`, { label: "Go home", href: "/" });
  rememberRoom(code, "remote");

  let name = getName();
  if (!name) name = await askName(root);

  const room = new RoomClient(code, "remote", name);
  room.onToast((t, err) => toast(t, err ? "error" : "info"));

  const nameBtn = h("button", { class: "name-btn", type: "button", title: "Your name and settings", "aria-label": "Your name and settings" }, icon("mic", 14), h("span", null, name));
  nameBtn.addEventListener("click", () => {
    const input = nameInput(name);
    const save = () => {
      const n = input.value.trim().slice(0, 24) || name;
      if (n === name) return;
      name = n;
      setName(n);
      (nameBtn.lastChild as HTMLElement).textContent = n;
      room.setName(n);
      toast(`You're singing as ${n}`);
    };
    const act = (fn: () => void) => () => {
      sheet.close();
      fn();
    };
    const form = h("form", { class: "name-form" }, input, h("button", { class: "btn btn-primary", type: "submit" }, "Save name"));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      act(save)();
    });
    const sheet = openSheet(
      h("h2", null, "Singing as"),
      form,
      sheetRow(currentTheme() === "dark" ? "sun" : "moon", currentTheme() === "dark" ? "Use light theme" : "Use dark theme", act(toggleTheme)),
      sheetRow("gear", `Video quality: ${qualityLabel(room)}`, act(() => qualitySheet(room))),
      installMode() ? sheetRow("phone", "Install app", act(startInstall)) : null,
      sheetRow("logout", "Leave room", () => (location.href = "/")),
    );
  });

  const codeBtn = h("button", { class: "room-code", type: "button", title: "Invite singers", "aria-label": `Room ${code}. Invite singers` }, led(code), icon("share", 16));
  codeBtn.addEventListener("click", () => inviteSheet(code));

  const songbook = Songbook(room, { singer: () => name, compact: true });

  const npThumb = h("img", { class: "mini-thumb", alt: "" }) as HTMLImageElement;
  const npDisc = disc("disc-mini-player", npThumb);
  const npTitle = h("div", { class: "mini-title" }, "Nothing playing");
  const npSub = h("div", { class: "mini-sub" }, "Queue a song to start");
  const npFill = h("div", { class: "mini-fill" });
  const playBtn = h("button", { class: "ctrl ctrl-hot", type: "button", title: "Play / pause", "aria-label": "Play or pause" });
  const skipBtn = h("button", { class: "ctrl", type: "button", title: "Skip", "aria-label": "Skip song" }, icon("skip", 16));
  const stopBtn = h("button", { class: "ctrl", type: "button", title: "Stop", "aria-label": "Stop song" }, icon("stop", 16));
  stopBtn.addEventListener("click", () => {
    const cur = room.state?.current;
    if (!cur) return;
    room.send({ t: "stop", currentId: cur.id });
    toast("Stopped. Press play for the next song.");
  });
  playBtn.addEventListener("click", () => room.send({ t: room.state?.playback.status === "playing" ? "pause" : "play" }));
  skipBtn.addEventListener("click", () => {
    const cur = room.state?.current;
    if (!cur) return;
    room.send({ t: "skip", currentId: cur.id });
    toast(`Skipped ${cleanTitle(cur.title)}`);
  });
  /*
   * Phones are remotes by default: the host screen or TV plays the sound. "Play here"
   * opens a synced player on this phone, for singing along without a TV nearby.
   */
  const where = h("span", { class: "where-text" });
  const hereBtn = h("button", { class: "btn btn-ghost btn-sm here-btn", type: "button" });
  const phoneGate = h("button", { class: "gate", type: "button", hidden: true }, h("span", { class: "gate-ic" }, icon("volume", 24)), h("span", null, "Tap for sound"));
  const phoneVideo = h("div", { class: "video" });
  const phoneScreen = h("div", { class: "phone-screen", hidden: true }, phoneVideo, phoneGate);
  let phonePlayer: SyncedPlayer | null = null;

  const paintWhere = (s: RoomState | null) => {
    const stage = s?.members.some((m) => m.role === "stage");
    const host = s?.members.some((m) => m.role === "host");
    if (phonePlayer) where.textContent = "Sound on this phone";
    else if (stage) where.textContent = "Sound on the TV";
    else if (host) where.textContent = "Sound on the host's screen";
    else where.textContent = "No sound playing yet";
    mini.classList.toggle("here", !!phonePlayer);
    clear(hereBtn);
    hereBtn.appendChild(icon(phonePlayer ? "mute" : "volume", 14));
    hereBtn.appendChild(h("span", null, phonePlayer ? "Turn off" : "Play here"));
  };

  hereBtn.addEventListener("click", () => {
    if (phonePlayer) {
      phonePlayer.destroy();
      phonePlayer = null;
      phoneScreen.hidden = true;
      phoneGate.hidden = true;
    } else {
      phoneScreen.hidden = false;
      phonePlayer = new SyncedPlayer(phoneVideo, room, {
        muted: () => false,
        onNeedsGesture: (needs) => (phoneGate.hidden = !needs),
      });
      phonePlayer.unlock();
      const s = room.state;
      if (s?.members.some((m) => m.role === "stage" || m.role === "host")) {
        toast("Use headphones if you're in the same room as the TV, or you'll hear an echo.");
      }
    }
    paintWhere(room.state);
  });
  phoneGate.addEventListener("click", () => phonePlayer?.unlock());

  const mini = h(
    "div",
    { class: "mini-player" },
    h("div", { class: "mini-progress" }, npFill),
    phoneScreen,
    h("div", { class: "mini-row" }, npDisc, h("div", { class: "mini-text", onclick: () => songbook.setTab("queue") }, npTitle, npSub, where), hereBtn),
    h("div", { class: "mini-controls" }, playBtn, stopBtn, skipBtn, ReactionBar(room)),
  );

  const conn = h("span", { class: "conn" });
  document.body.classList.add("has-mini");
  root.appendChild(
    h(
      "div",
      { class: "remote" },
      h("header", { class: "remote-bar" }, brand(), h("div", { class: "bar-right" }, conn, codeBtn, nameBtn)),
      h("main", { class: "remote-main" }, songbook.el),
      mini,
      songbook.tabs,
    ),
  );
  root.appendChild(ReactionLayer(room));
  holdUpdatesWhile(() => !!phonePlayer);
  offerInstall((card) => mini.parentNode!.insertBefore(card, mini), 4000);

  let status = "";
  room.onState((s) => {
    paintWhere(s);
    mini.classList.toggle("idle", !s.current);
    mini.classList.toggle("empty-room", !s.current && !s.queue.length);
    if (s.current) {
      npThumb.src = s.current.thumb;
      npTitle.textContent = cleanTitle(s.current.title);
      npSub.textContent = s.queue.length ? `${s.current.singer} is singing, ${s.queue.length} up next` : `${s.current.singer} is singing`;
    } else {
      npTitle.textContent = "Nothing playing";
      npSub.textContent = s.queue.length ? `${s.queue.length} in queue, press play` : "Queue a song to start";
    }
    npDisc.classList.toggle("spinning", s.playback.status === "playing");
    if (s.playback.status !== status) {
      status = s.playback.status;
      clear(playBtn);
      playBtn.appendChild(icon(status === "playing" ? "pause" : "play", 18));
    }
  });
  room.onStatus((st) => {
    conn.textContent = st === "online" || st === "polling" ? "" : "Reconnecting…";
    conn.className = `conn ${st}`;
  });
  window.setInterval(() => {
    const s = room.state;
    const d = s?.current?.duration ?? 0;
    const p = s ? positionAt(s.playback, room.now()) : 0;
    npFill.style.width = d ? `${Math.min(100, (p / d) * 100)}%` : "0%";
  }, 1000);
}

function nameInput(value = "") {
  return h("input", { class: "name-input", maxlength: 24, placeholder: "e.g. Tita Baby", value, autocomplete: "nickname", "aria-label": "Your name" }) as HTMLInputElement;
}

function askName(host: HTMLElement): Promise<string> {
  return new Promise((resolve) => {
    const input = nameInput();
    const sheet = h(
      "div",
      { class: "sheet-backdrop" },
      h(
        "form",
        {
          class: "sheet",
          onsubmit: (e: Event) => {
            e.preventDefault();
            const n = input.value.trim().slice(0, 24) || "Guest";
            setName(n);
            sheet.remove();
            resolve(n);
          },
        },
        disc("disc-sheet", icon("mic", 22)),
        h("h2", null, "Who's singing?"),
        h("p", { class: "muted" }, "Your name shows on the TV when your song comes up."),
        input,
        h("button", { class: "btn btn-primary btn-lg block", type: "submit" }, "Let's go"),
      ),
    );
    host.appendChild(sheet);
    window.setTimeout(() => input.focus(), 50);
  });
}
