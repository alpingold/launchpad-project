/**
 * The Screen's side of a Room, without React: the socket to the server, the Game frame, and what is
 * saved in localStorage so a reload carries on. The Screen page draws whatever `state` says.
 *
 * The Screen is the referee: it runs the Game in the frame, and after every result it draws the
 * Screen's View, sends each phone its own View (only those that changed), and saves the Match.
 */
import { PROTOCOL_VERSION, serverToScreen, type Room, type ServerToScreen } from "@boilergames/protocol";
import type { Look, Player, ScreenView } from "@boilergames/sdk/v1";
import { Connection } from "../net/connection.js";
import { packViews } from "../net/pack-views.js";
import type { LibraryEntry } from "../library/library-api.js";
import { forget, load, save } from "../net/saved.js";
import type { SiteConfig } from "../site-config.js";
import { GameFrame, type FrameResult } from "./game-frame.js";

/**
 * A Game the Lobby offers: an Official game by its name, or an uploaded Game by its Version's id. A
 * Match is of one Version, so it keeps the code it started with, even after a reload.
 */
export interface GameListing {
  readonly id: string;
  readonly title: string;
  readonly players: { readonly min: number; readonly max: number };
  readonly look?: Look;
  /** An uploaded Game's Creator, by display name. */
  readonly creator?: string;
  /** Uploaded by a Creator, not one of the site's own: the Lobby says so. */
  readonly uploaded?: true;
  /** How it was made, when the Library's list said: the Lobby's label. */
  readonly madeBy?: LibraryEntry["madeBy"];
  /** What the Library's list says about it, for the Lobby's chosen panel. A Creator's unpublished Version has none. */
  readonly description?: string;
}

/** A Game in the Library's list, as the Lobby offers it: named by what a Match of it is started with. */
function listingOf(entry: LibraryEntry): GameListing {
  const { playId, title, players, look, creator, madeBy, description } = entry;
  return { id: playId, title, players, madeBy, description, ...(look === undefined ? {} : { look }), ...(creator === null ? {} : { creator, uploaded: true as const }) };
}

interface Saved {
  readonly code: string;
  readonly hostToken: string;
  /**
   * The Match being played. `game` is kept with it: after a reload the list may no longer name its
   * Version (a newer one published, or one only its Creator can play).
   */
  readonly match?: { readonly game: GameListing; readonly snapshot: unknown; readonly timerDeadline: number | null };
}

/** What the Screen says when a Game's code is refused: only its Creator may load an unpublished Version. */
export const CODE_REFUSED = "This Game's code can't be loaded: it has been unpublished, or it's an unpublished Version and only its Creator, signed in on this browser, can play it.";

/** What the Screen says when, before a Room is open, the site can't be reached or answers with an error. */
export const SITE_SILENT = "The site didn't answer, so no Room could be opened. Check this device's connection, then try again.";
export const SITE_ERROR = "The site answered with an error, so no Room could be opened. Wait a minute, then try again.";

const SAVED = "boilergames.screen";

/** How long the Screen waits for its Room before saying it is still trying. */
const STILL_TRYING_AFTER_MS = 5_000;

export interface ScreenState {
  /** connecting: no Room yet; lobby; match: a Match is on; gone: the Room is over for this page. */
  readonly phase: "connecting" | "lobby" | "match" | "gone";
  readonly room: Room | null;
  /** The socket is open. */
  readonly online: boolean;
  readonly games: readonly GameListing[];
  /** A Version its Creator is trying out (Play it, on the Creator's page): offered above the list. */
  readonly trying: GameListing | null;
  /**
   * The Game the Host has picked to start next, by its id; null until one is picked. A Game the page
   * was opened for (Host this Game, Play it) is picked from the start. The server is told its title,
   * for the phones' Lobby.
   */
  readonly chosenId: string | null;
  /** Something to tell the Host, such as why a Game couldn't start. */
  readonly notice: string | null;
  /** Why no Room could be opened, when the site didn't give what opening one needs. `begin` tries again. */
  readonly cantOpen: string | null;
  /**
   * The site answered, but the Room hasn't come over the socket within a few seconds: the page says
   * it is still trying and offers Try now (`tryNow`). False again once the Room opens.
   */
  readonly stillTrying: boolean;
  /** Why this page's Room is over, when phase is gone. */
  readonly gone: string | null;
  readonly match: { readonly title: string; readonly look: Look | undefined; readonly view: ScreenView | null; readonly timerEndsAt: number | null } | null;
}

export class ScreenRoom {
  state: ScreenState = { phase: "connecting", room: null, online: false, games: [], trying: null, chosenId: null, notice: null, cantOpen: null, stillTrying: false, gone: null, match: null };
  /** The page is done with this object (see `close`). */
  #done = false;
  readonly #listeners = new Set<() => void>();
  readonly #frameContainer: HTMLElement;
  #frameUrl = "";
  #connection: Connection<ServerToScreen> | undefined;
  /** Runs out when the Room has taken too long to open (see `stillTrying`). */
  #stillTryingTimer: ReturnType<typeof setTimeout> | undefined;
  #saved: Saved | undefined = load<Saved>(SAVED);
  #frame: GameFrame | undefined;
  /** The Game the frame is playing: set before every frame is made, so there is one whenever a frame answers. */
  #game: GameListing | undefined;
  /** The Version to try out, from the address (/screen?play=<id>). */
  readonly #play: string | null;
  /** Whether the server has been told about the Match running in the frame. */
  #announced = false;
  /** The Views each phone was last sent, as JSON, and the timer deadline they carried. */
  #sent = new Map<string, string>();
  #sentDeadline: number | null = null;
  /** The Player ids the frame was last given. */
  #players = "";
  /** Each phone's latest View, to send again after the Screen's socket comes back. */
  #latestViews: Readonly<Record<string, unknown>> = {};
  /** How the last Match ended, to send again if the socket was down when it did. */
  #lastEnd: EndMatch | undefined;

  constructor(frameContainer: HTMLElement, options: { readonly play?: string | null } = {}) {
    this.#frameContainer = frameContainer;
    this.#play = options.play ?? null;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Learns where the frame and the Games are, then opens (or takes back) the Room. If the site
   * doesn't give them, `state.cantOpen` says why, and calling this again tries again.
   */
  async begin(): Promise<void> {
    this.#set({ cantOpen: null });
    try {
      const [config, games] = await Promise.all([fromSite("/api/config"), fromSite("/api/library")]);
      let trying: GameListing | null = null;
      let notice: string | null = null;
      if (this.#play !== null) {
        const response = await fetch(`/api/games/${encodeURIComponent(this.#play)}`);
        if (response.ok) trying = (await response.json()) as GameListing;
        else notice = CODE_REFUSED;
      }
      if (this.#done) return;
      this.#frameUrl = (config as SiteConfig).frameUrl;
      this.#set({ games: (games as LibraryEntry[]).map(listingOf), trying, chosenId: trying?.id ?? null, notice });
    } catch (error) {
      if (!this.#done) this.#set({ cantOpen: error instanceof SiteError ? SITE_ERROR : SITE_SILENT });
      return;
    }
    this.#connection = new Connection({
      schema: serverToScreen,
      hello: () => (this.#saved === undefined ? { type: "openRoom", v: PROTOCOL_VERSION } : { type: "resumeRoom", v: PROTOCOL_VERSION, code: this.#saved.code, hostToken: this.#saved.hostToken }),
      onMessage: (message) => this.#receive(message),
      onStatus: (online) => this.#set({ online }),
    });
    this.#waitForRoom();
  }

  /**
   * The page is done with this object: it lets go of its socket and its frame, and a `begin` still
   * waiting for the site opens nothing. The Room itself stays, for the next page to take back.
   */
  close(): void {
    this.#done = true;
    clearTimeout(this.#stillTryingTimer);
    this.#connection?.stop();
    this.#frame?.destroy();
    this.#frame = undefined;
  }

  /** Starts a Match of `gameId` with everyone in the Room. */
  async startMatch(gameId: string): Promise<void> {
    const game = [...(this.state.trying === null ? [] : [this.state.trying]), ...this.state.games].find((g) => g.id === gameId);
    const room = this.state.room;
    if (game === undefined || room === null || this.#frame !== undefined) return;
    this.#set({ notice: null });
    const bundle = await codeOf(gameId);
    if (bundle === undefined) return this.#set({ notice: CODE_REFUSED });
    if (this.#frame !== undefined) return;
    this.#game = game;
    this.#announced = false;
    this.#frame = this.#newFrame();
    this.#players = room.seats.map((s) => s.id).join(",");
    await this.#frame.start(bundle, room.seats.map(toPlayer), Math.floor(Math.random() * 2 ** 31));
  }

  /** The Host stops the Match. */
  stopMatch(): void {
    if (this.#frame === undefined) return;
    this.#endMatch({ type: "endMatch", reason: "stopped" });
  }

  removeSeat(seatId: string): void {
    this.#connection?.send({ type: "removeSeat", seatId });
  }

  /** The Host picks the Game to start next, from those the Lobby offers. */
  choose(gameId: string): void {
    if (this.#offered(gameId) === undefined) return;
    this.#set({ chosenId: gameId });
    this.#sayChosen();
  }

  /** A Game the Lobby offers, by its id: the one being tried out, or one in the list. */
  #offered(gameId: string): GameListing | undefined {
    return this.state.trying?.id === gameId ? this.state.trying : this.state.games.find((game) => game.id === gameId);
  }

  #sayChosen(): void {
    const chosen = this.state.chosenId === null ? undefined : this.#offered(this.state.chosenId);
    this.#connection?.send({ type: "chooseGame", title: chosen?.title ?? null });
  }

  /** Starts over with a new Room, after this one is gone. */
  openNewRoom(): void {
    forget(SAVED);
    this.#saved = undefined;
    this.#set({ phase: "connecting", room: null, gone: null, notice: null, match: null });
    this.#connection?.restart();
    this.#waitForRoom();
  }

  /**
   * "Try now", while the Room can't be reached: opens a fresh socket at once, without waiting out the
   * pause between tries (up to 8 seconds).
   */
  tryNow(): void {
    this.#connection?.restart();
  }

  /** Gives the Room a few seconds to come before the page says it is still trying. */
  #waitForRoom(): void {
    clearTimeout(this.#stillTryingTimer);
    this.#set({ stillTrying: false });
    this.#stillTryingTimer = setTimeout(() => this.#set({ stillTrying: this.state.room === null }), STILL_TRYING_AFTER_MS);
  }

  // -------------------------------------------------------------------------------------------

  #receive(message: ServerToScreen): void {
    switch (message.type) {
      case "roomOpened": {
        this.#saved = { ...this.#saved, code: message.room.code, hostToken: message.hostToken };
        save(SAVED, this.#saved);
        clearTimeout(this.#stillTryingTimer);
        this.#set({ room: message.room, phase: this.#frame === undefined ? "lobby" : "match", stillTrying: false });
        // A page that has chosen nothing (a reload) takes the Game its Room had chosen, which the
        // server kept, if the Lobby still offers one of that title.
        if (this.state.chosenId === null && message.room.chosen !== null) {
          const title = message.room.chosen;
          this.#set({ chosenId: this.state.games.find((game) => game.title === title)?.id ?? null });
        }
        if (this.#frame !== undefined) this.#catchUp(message.room);
        // Back after a reload, with a Match the server still has: carry on with it.
        else if (this.#saved.match !== undefined) {
          if (message.room.match !== null) void this.#resumeMatch(this.#saved.match);
          else this.#forgetMatch();
        } else if (message.room.match !== null) {
          // The server still has a Match this Screen ended while its socket was down.
          this.#connection?.send(this.#lastEnd ?? { type: "endMatch", reason: "broken" });
        }
        // What this page chose while its socket was down, or was opened for, the server doesn't
        // have yet. Last, so a Match ended meanwhile is over first: the server takes a choice only
        // in the Lobby.
        this.#sayChosen();
        return;
      }
      case "room":
        this.#set({ room: message.room });
        this.#tellFramePlayers(message.room);
        return;
      case "action":
        void this.#frame?.act(message.seatId, message.action);
        return;
      case "refused":
        return this.#refused(message.reason);
      case "closed":
        return this.#closed(message.reason);
    }
  }

  #refused(reason: Extract<ServerToScreen, { type: "refused" }>["reason"]): void {
    switch (reason) {
      case "noSuchRoom":
      case "badToken":
        // The saved Room is gone (or was never ours): open a new one.
        forget(SAVED);
        this.#saved = undefined;
        this.#connection?.restart();
        return;
      case "tooManyRooms":
        this.#connection?.stop();
        return this.#set({ phase: "gone", gone: "The site has as many Rooms open as it can hold right now. Try again in a few minutes." });
      case "tooManyRoomsHere":
        this.#connection?.stop();
        return this.#set({ phase: "gone", gone: "This network already has as many Rooms open as it may. Close one on its Screen, or wait a minute for an empty one to close." });
      case "oldPage":
        this.#connection?.stop();
        return this.#set({ phase: "gone", gone: "This page is out of date. Reload it." });
      case "tooFast":
        return this.#set({ notice: "Slow down: the Screen sent too much at once." });
      default:
        return this.#set({ notice: "The server didn't understand something the Screen sent." });
    }
  }

  #closed(reason: Extract<ServerToScreen, { type: "closed" }>["reason"]): void {
    this.#connection?.stop();
    this.#frame?.destroy();
    this.#frame = undefined;
    if (reason === "replaced") {
      // Not forgotten: the other tab has this Room now, and this one must not take it back.
      return this.#set({ phase: "gone", gone: "This Room is open in another tab or on another device." });
    }
    forget(SAVED);
    this.#saved = undefined;
    const why = reason === "hostClosed" ? "You closed the Room." : "The Room closed while the Screen was away.";
    this.#set({ phase: "gone", gone: why, match: null });
  }

  /**
   * The socket came back while a Match runs in the frame: anything sent while it was down was lost.
   * Announce the Match again if the server doesn't have it, send every phone its latest View, and
   * give the frame the Room's Seats (some may have come or gone meanwhile).
   */
  #catchUp(room: Room): void {
    if (!this.#announced) return;
    if (room.match === null) this.#announce();
    this.#sent.clear();
    this.#sentDeadline = null;
    this.#sendViews(this.#latestViews, this.#frame?.timerDeadline ?? null, true);
    this.#tellFramePlayers(room);
  }

  #announce(): void {
    const game = this.#game!;
    this.#connection?.send({ type: "startMatch", match: { gameId: game.id, title: game.title, look: game.look ?? {} } });
  }

  #newFrame(): GameFrame {
    return new GameFrame({ frameUrl: this.#frameUrl, container: this.#frameContainer, onResult: (result) => this.#result(result) });
  }

  async #resumeMatch(match: NonNullable<Saved["match"]>): Promise<void> {
    this.#game = match.game;
    this.#announced = true;
    const bundle = await codeOf(match.game.id);
    if (bundle === undefined) {
      // Its code is refused now (taken down, or the Creator signed out): the Match can't go on.
      this.#endMatch({ type: "endMatch", reason: "broken" });
      return this.#set({ notice: CODE_REFUSED });
    }
    this.#sent.clear();
    this.#sentDeadline = null;
    const players = (match.snapshot as { players?: { id: string }[] } | null)?.players ?? [];
    this.#players = players.map((p) => p.id).join(",");
    this.#frame = this.#newFrame();
    this.#set({ phase: "match" });
    await this.#frame.resume(bundle, match.snapshot, match.timerDeadline);
    // Seats may have come or gone while the Screen was away.
    if (this.state.room !== null) this.#tellFramePlayers(this.state.room);
  }

  /** Gives the frame the Room's Seats, connected or not, when they changed: a Seat that is gone has left. */
  #tellFramePlayers(room: Room): void {
    const ids = room.seats.map((s) => s.id).join(",");
    if (this.#frame === undefined || ids === this.#players) return;
    this.#players = ids;
    void this.#frame.setPlayers(room.seats.map(toPlayer));
  }

  #result(result: FrameResult): void {
    if (result.kind === "couldNotStart") {
      this.#frame = undefined;
      if (this.#announced) this.#endMatch({ type: "endMatch", reason: "broken" });
      return this.#set({ notice: `The Game couldn't start: ${result.why}`, phase: "lobby", match: null });
    }
    if (result.kind === "failed") {
      this.#endMatch({ type: "endMatch", reason: "broken" });
      return this.#set({ notice: `The Game stopped: ${result.problem}` });
    }
    const game = this.#game!;
    if (!this.#announced) {
      this.#announced = true;
      this.#sent.clear();
      this.#sentDeadline = null;
      this.#announce();
    }
    const outcome = result.outcome;
    if (outcome.status === "ended") {
      return this.#endMatch({ type: "endMatch", reason: outcome.reason, ...outcome.end });
    }
    if (outcome.status === "broken") {
      this.#endMatch({ type: "endMatch", reason: "broken" });
      return this.#set({ notice: `The Game broke: ${outcome.problem}` });
    }
    const deadline = this.#frame?.timerDeadline ?? null;
    this.#set({ phase: "match", match: { title: game.title, look: game.look, view: result.views.screen, timerEndsAt: deadline } });
    if (outcome.status === "ignored") return;
    this.#latestViews = result.views.controllers;
    this.#sendViews(result.views.controllers, deadline);
    this.#saved = { ...this.#saved!, match: { game, snapshot: result.snapshot, timerDeadline: deadline } };
    save(SAVED, this.#saved);
  }

  /**
   * Sends each phone whose View changed its new View, in as few messages as fit. When the timer
   * changed, every phone gets its View again: a phone learns the time left only from a `view`
   * message, so one whose View stayed the same would otherwise keep counting down the old timer.
   */
  #sendViews(views: Readonly<Record<string, unknown>>, deadline: number | null, always = false): void {
    if (deadline !== this.#sentDeadline) this.#sent.clear();
    const changed = new Map<string, unknown>();
    for (const [seatId, view] of Object.entries(views)) {
      const text = JSON.stringify(view);
      if (this.#sent.get(seatId) === text) continue;
      this.#sent.set(seatId, text);
      changed.set(seatId, view);
    }
    if (!always && changed.size === 0 && deadline === this.#sentDeadline) return;
    this.#sentDeadline = deadline;
    const timerMs = deadline === null ? null : Math.max(0, deadline - Date.now());
    for (const message of packViews(changed, timerMs)) this.#connection?.send(message);
  }

  #endMatch(message: EndMatch): void {
    this.#lastEnd = message;
    this.#latestViews = {};
    this.#connection?.send(message);
    // Back in the Lobby: a choice the server wouldn't take during the Match (the page was opened
    // for a Game while one ran) is said now.
    this.#sayChosen();
    this.#frame?.destroy();
    this.#frame = undefined;
    this.#forgetMatch();
    this.#set({ phase: "lobby", match: null });
  }

  #forgetMatch(): void {
    if (this.#saved === undefined) return;
    const { match: _match, ...rest } = this.#saved;
    this.#saved = rest;
    save(SAVED, this.#saved);
  }

  #set(change: Partial<ScreenState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.#listeners) listener();
  }
}

const toPlayer = (seat: Room["seats"][number]): Player => ({ id: seat.id, name: seat.name });

/**
 * A Game's code, or undefined if the site refuses it. An unpublished Version's code goes only to its
 * Creator: the browser sends the session cookie with this request, as with any to the site itself.
 */
async function codeOf(gameId: string): Promise<string | undefined> {
  try {
    const response = await fetch(`/api/games/${encodeURIComponent(gameId)}/bundle.js`);
    return response.ok ? await response.text() : undefined;
  } catch {
    return undefined;
  }
}

/** The site answered, but not with what was asked for. */
class SiteError extends Error {}

/** What the site answers a GET with, as JSON; a SiteError if it answers with an error or something unreadable. */
async function fromSite(path: string): Promise<unknown> {
  const response = await fetch(path);
  if (!response.ok) throw new SiteError(path);
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new SiteError(path);
  }
}

type EndMatch = { type: "endMatch"; reason: "finished" | "stopped" | "broken" | "tooFewPlayers"; scores?: Readonly<Record<string, number>>; winners?: readonly string[] };
