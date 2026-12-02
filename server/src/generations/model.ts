/**
 * Talking to the model: one small interface, as email is (mail.ts). The real client speaks to
 * Purdue's GenAI Studio; a scripted fake (fake-model.ts) answers in development, the browser tests
 * and every unit test. Nothing in the tests or scripts reaches the internet.
 *
 * The Creator's own key is passed on each call and goes nowhere but the request's authorization
 * header: never into a log line, an error, or what a call answers.
 *
 * The answer is streamed: it arrives a few characters at a time as the model writes it. Asked for
 * all at once, nothing came until the whole answer was written, so a long healthy answer looked the
 * same as a stuck call, and both live eval runs on 2026-12-02 lost a call after about 5 minutes
 * (probably a gateway that gave up waiting). Streamed, a call is judged by its silence: one that
 * keeps sending is waited for, one that sends nothing for IDLE_TIMEOUT_MS (2 minutes) is stuck.
 */
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { StringDecoder } from "node:string_decoder";
import { COMPLETION_TIMEOUT_MS, IDLE_TIMEOUT_MS, KEY_CHECK_TIMEOUT_MS, MAX_ANSWER_BYTES } from "./numbers.js";

export interface ChatMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

/**
 * How a call can fail, each something the Creator can be told:
 * - keyRejected: GenAI Studio refused the key (401, 403). Check the key.
 * - rateLimited: it is busy with this key (429, or a `null` answer, which is how it says so).
 * - unavailable: anything else: no connection, a timeout, another status, an answer that isn't the
 *   expected JSON, a web page, a redirect.
 */
export type ModelFailure = "keyRejected" | "rateLimited" | "unavailable";

/**
 * The whole answer, or how the call failed. `timedOut`: it failed (as unavailable) because its time
 * ran out, not at once: such a call isn't made again (the pipeline). `cutOff`: the model stopped
 * because its answer reached the longest it may write (`finish_reason: "length"`), so the text ends
 * mid-way: its own outcome, since "write it shorter" is what fixes it, not "add a code block".
 */
export type Completion = { readonly ok: true; readonly text: string; readonly cutOff?: true } | { readonly ok: false; readonly failure: ModelFailure; readonly timedOut?: true };

export interface CompleteOptions {
  /** Gives the call up (a cancelled Generation): it then fails as unavailable, at once. */
  readonly signal?: AbortSignal;
  /** This call's time limit, if less than the client's own (COMPLETION_TIMEOUT_MS). */
  readonly timeoutMs?: number;
}

export interface Model {
  /** Asks the model, with the Creator's key, and returns its whole answer or how it failed. It never throws. */
  complete(key: string, messages: readonly ChatMessage[], options?: CompleteOptions): Promise<Completion>;
  /** Whether GenAI Studio takes this key: "valid", or how the check failed. */
  checkKey(key: string): Promise<"valid" | ModelFailure>;
}

export interface GenaiOptions {
  /** Where GenAI Studio's API is, such as https://genai.rcac.purdue.edu/api. From the settings only. */
  readonly baseUrl: string;
  /** Which model to ask. */
  readonly model: string;
  /** COMPLETION_TIMEOUT_MS unless a test wants less. */
  readonly completionTimeoutMs?: number;
  /** IDLE_TIMEOUT_MS unless a test wants less. */
  readonly idleTimeoutMs?: number;
  /** KEY_CHECK_TIMEOUT_MS unless a test wants less. */
  readonly keyCheckTimeoutMs?: number;
  /**
   * Where each answer's usage, and each failed call's facts (failedCallText), are written: the
   * server's log unless given. Numbers and fixed words only, never a key.
   */
  readonly log?: (line: string) => void;
  /** Hears each failed call's facts, as the log does: the eval puts them in its report. */
  readonly onFailedCall?: (call: FailedCall) => void;
}

/**
 * One line for the log about an answer: why the model stopped and the token counts it reports, so
 * the first live calls show how much room an answer has. Only a plain word and whole numbers are
 * written out: nothing else from the answer, and nothing from the request (so never the key).
 */
function usageLine(finishReason: unknown, usage: unknown): string {
  const counts = typeof usage === "object" && usage !== null ? (usage as Record<string, unknown>) : {};
  const numbers = ["prompt_tokens", "completion_tokens", "total_tokens"].flatMap((name) => (Number.isSafeInteger(counts[name]) ? [`${name} ${String(counts[name])}`] : []));
  return `GenAI Studio answered: finish_reason ${typeof finishReason === "string" && /^[a-z_]{1,30}$/.test(finishReason) ? finishReason : "not given"}, ${numbers.length > 0 ? numbers.join(", ") : "usage not given"}`;
}

type Answer = { readonly status: number; readonly body: string } | { readonly failed: true; readonly timedOut?: true };

/**
 * One request whose answer is read whole, for checking a key (a model call streams: streamChat).
 * With `node:http` or `node:https`, as streamChat, for the same reasons: redirects are never
 * followed (these modules don't), so a key is never sent anywhere but the configured address.
 */
function send(url: URL, method: "GET" | "POST", key: string, body: string | undefined, timeoutMs: number, signal?: AbortSignal): Promise<Answer> {
  return new Promise((resolve) => {
    let settled = false;
    let deadline: NodeJS.Timeout | undefined;
    const finish = (answer: Answer) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      signal?.removeEventListener("abort", abort);
      resolve(answer);
    };
    const abort = () => {
      outgoing?.destroy();
      finish({ failed: true });
    };
    if (signal?.aborted === true) return finish({ failed: true });
    const make = url.protocol === "https:" ? httpsRequest : httpRequest;
    let outgoing: ReturnType<typeof make> | undefined;
    try {
      outgoing = makeRequest();
    } catch {
      // A header Node won't send (a key holding a line break or a character it can't write) throws
      // here, naming only the header. It is a failure like any other, never an exception.
      return finish({ failed: true });
    }
    signal?.addEventListener("abort", abort, { once: true });
    // The whole call, headers and answer, within the time; the error (if any) carries no key, and
    // is never passed on anyway: only "failed".
    deadline = setTimeout(() => {
      outgoing?.destroy();
      finish({ failed: true, timedOut: true });
    }, timeoutMs);
    outgoing.on("error", () => finish({ failed: true }));
    outgoing.end(body);

    function makeRequest() {
      return make(
      url,
      {
        method,
        // A connection of its own, not one kept from a shared pool: a call is minutes long, and a
        // pool's own timeouts must have no say in when it gives up.
        agent: false,
        headers: {
          authorization: `Bearer ${key}`,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json", "content-length": Buffer.byteLength(body) }),
        },
      },
      (response: IncomingMessage) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_ANSWER_BYTES) {
            response.destroy();
            return finish({ failed: true });
          }
          chunks.push(chunk);
        });
        response.on("end", () => finish({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
        response.on("error", () => finish({ failed: true }));
      },
      );
    }
  });
}

/**
 * Why a call to the model failed, in fixed words (never anything the answer said):
 * - status: GenAI Studio answered with a status other than 200.
 * - busy: status 200 and a body of `null`, how it says the key is busy.
 * - idleLimit: nothing at all arrived for IDLE_TIMEOUT_MS.
 * - overallLimit: the call's whole time (COMPLETION_TIMEOUT_MS, or less) ran out.
 * - closedEarly: the answer stopped before it said it had ended.
 * - tooLarge: the answer was longer than MAX_ANSWER_BYTES.
 * - notAnAnswer: what came back isn't an answer (a web page, JSON of another shape).
 * - noConnection: the request got no answer at all (no connection, or it was cut before a status).
 * - unsendable: the request couldn't be sent (a key Node won't put in a header).
 * - givenUp: the call was given up (a cancelled Generation, or the server stopping).
 */
export type FailedCallWhy = "status" | "busy" | "idleLimit" | "overallLimit" | "closedEarly" | "tooLarge" | "notAnAnswer" | "noConnection" | "unsendable" | "givenUp";

/**
 * What is known about a failed call, for the log and the eval's report: numbers and fixed words only,
 * never the key, the prompt, or any of the answer or an error's body.
 */
export interface FailedCall {
  readonly why: FailedCallWhy;
  /** The HTTP status, or null when none came. */
  readonly status: number | null;
  /** From sending the request to giving up on it. */
  readonly seconds: number;
  /** The answer's media type, if it is one of a few known ones; "other" if not, null if none was sent. */
  readonly contentType: string | null;
  /** How many characters of the answer itself (not the thinking) had arrived. */
  readonly answerChars: number;
}

/** The media types a failed call's log line may name: anything else the server sends is "other", so nothing it chose is ever written out. */
const KNOWN_TYPES = ["text/event-stream", "application/json", "text/html", "text/plain"];

function knownType(header: string | undefined): string | null {
  if (header === undefined) return null;
  const type = header.split(";")[0]?.trim().toLowerCase() ?? "";
  return KNOWN_TYPES.includes(type) ? type : "other";
}

const WHY_WORDS: Record<FailedCallWhy, string> = {
  status: "an error status",
  busy: "busy (an answer of null)",
  idleLimit: "the idle limit fired: nothing arrived for too long",
  overallLimit: "the overall limit fired: the call's whole time ran out",
  closedEarly: "the answer stopped before its end",
  tooLarge: "the answer was too large",
  notAnAnswer: "not an answer",
  noConnection: "no connection",
  unsendable: "the request couldn't be sent",
  givenUp: "given up",
};

/** A failed call's facts in a few words, the same in the log and in the eval's report. */
export function failedCallText(call: FailedCall): string {
  const status = call.status === null ? "no status" : `HTTP ${String(call.status)}`;
  return `${WHY_WORDS[call.why]}; ${status}, ${String(call.seconds)} s, content-type ${call.contentType ?? "none"}, ${String(call.answerChars)} answer characters`;
}

type Streamed =
  | { readonly ok: true; readonly text: string; readonly finishReason: unknown; readonly usage: unknown }
  | { readonly ok: false; readonly failure: ModelFailure; readonly timedOut?: true; readonly call: FailedCall };

interface StreamLimits {
  readonly overallMs: number;
  readonly idleMs: number;
}

/**
 * One call to the chat API, its answer read as it arrives. GenAI Studio streams the answer as
 * server-sent events, a few characters at a time (and the model's thinking the same way, which is
 * read and thrown away): so a long answer that keeps coming is never cut off, and one that stops
 * coming is given up after `idleMs` of silence, minutes before the overall limit. A reply that comes
 * as one JSON body instead (as the busy `null` does) is read whole, as before streaming.
 *
 * With `node:http` or `node:https` rather than fetch: fetch gives up after 5 minutes without headers
 * and can't be told otherwise without a dependency. Redirects are never followed (these modules
 * don't), so a key is never sent anywhere but the configured address. A connection of its own
 * (`agent: false`), not one kept from a shared pool: a call is minutes long, and a pool's own
 * timeouts must have no say in when it gives up.
 */
function streamChat(url: URL, key: string, body: string, limits: StreamLimits, signal?: AbortSignal): Promise<Streamed> {
  return new Promise((resolve) => {
    const began = Date.now();
    let settled = false;
    let status: number | null = null;
    let contentType: string | null = null;
    let answerChars = 0;
    let outgoing: ReturnType<typeof httpRequest> | undefined;
    let incoming: IncomingMessage | undefined;
    let overall: NodeJS.Timeout | undefined;
    let idle: NodeJS.Timeout | undefined;
    const settle = (result: Streamed) => {
      if (settled) return;
      settled = true;
      clearTimeout(overall);
      clearTimeout(idle);
      signal?.removeEventListener("abort", abort);
      incoming?.destroy();
      outgoing?.destroy();
      resolve(result);
    };
    const fail = (why: FailedCallWhy, failure: ModelFailure = "unavailable") => {
      const call: FailedCall = { why, status, seconds: Math.round((Date.now() - began) / 1000), contentType, answerChars };
      settle(why === "idleLimit" || why === "overallLimit" ? { ok: false, failure, timedOut: true, call } : { ok: false, failure, call });
    };
    const abort = () => fail("givenUp");
    if (signal?.aborted === true) return fail("givenUp");
    const make = url.protocol === "https:" ? httpsRequest : httpRequest;
    try {
      outgoing = make(
        url,
        {
          method: "POST",
          agent: false,
          headers: {
            authorization: `Bearer ${key}`,
            accept: "text/event-stream, application/json",
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
          },
        },
        answered,
      );
    } catch {
      // A header Node won't send (a key holding a line break or a character it can't write) throws
      // here, naming only the header. It is a failure like any other, never an exception.
      return fail("unsendable");
    }
    signal?.addEventListener("abort", abort, { once: true });
    overall = setTimeout(() => fail("overallLimit"), limits.overallMs);
    // Anything arriving (the headers, a piece of the answer or of the thinking) starts it again.
    idle = setTimeout(() => fail("idleLimit"), limits.idleMs);
    // The error (if any) carries no key, and is never passed on anyway.
    outgoing.on("error", () => fail(status === null ? "noConnection" : "closedEarly"));
    outgoing.end(body);

    function answered(response: IncomingMessage) {
      incoming = response;
      idle?.refresh();
      status = response.statusCode ?? 0;
      contentType = knownType(response.headers["content-type"]);
      if (status !== 200) return fail("status", failureOf(status));
      const read = contentType === "text/event-stream" ? readEvents() : readWhole();
      const decoder = new StringDecoder("utf8");
      response.on("data", (chunk: Buffer) => {
        idle?.refresh();
        read.more(decoder.write(chunk), chunk.length);
      });
      response.on("end", () => read.ended(decoder.end()));
      response.on("error", () => fail("closedEarly"));
      // Closed without its end (the connection cut mid-answer): after "end", this does nothing.
      response.on("close", () => fail("closedEarly"));
    }

    /** A JSON body, read whole: an answer as before streaming, or `null` when the key is busy. */
    function readWhole() {
      let text = "";
      let size = 0;
      return {
        more(piece: string, bytes: number) {
          size += bytes;
          if (size > MAX_ANSWER_BYTES) return fail("tooLarge");
          text += piece;
        },
        ended(rest: string) {
          const parsed = parseJson(text + rest);
          if (!parsed.ok) return fail("notAnAnswer");
          // GenAI Studio answers a busy key with a body of `null` and status 200.
          if (parsed.value === null) return fail("busy", "rateLimited");
          const choice = (parsed.value as { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] }).choices?.[0];
          const content = choice?.message?.content;
          if (typeof content !== "string") return fail("notAnAnswer");
          settle({ ok: true, text: content, finishReason: choice?.finish_reason, usage: (parsed.value as { usage?: unknown }).usage });
        },
      };
    }

    /**
     * Server-sent events: lines of `data: {json}`, ending with `data: [DONE]`. Each chunk holds a
     * piece of the answer (`delta.content`) or of the thinking (`delta.reasoning_content`, not kept);
     * the last ones say why it stopped (`finish_reason`) and, in a chunk with no choices, the usage.
     * The answer is whole only once it says it ended: `[DONE]`, or a finish_reason and then the end
     * of the body. MAX_ANSWER_BYTES caps the answer, not what arrives: every piece is wrapped in its
     * own JSON, and the thinking can be many times the answer.
     */
    function readEvents() {
      const pieces: string[] = [];
      let answerBytes = 0;
      let line = "";
      let sawChoice = false;
      let finishReason: unknown;
      let usage: unknown;
      const take = (text: string): boolean => {
        const data = text.trim();
        if (!data.startsWith("data:")) return true;
        const value = data.slice(5).trim();
        if (value === "[DONE]") {
          if (sawChoice) settle({ ok: true, text: pieces.join(""), finishReason, usage });
          else fail("notAnAnswer");
          return false;
        }
        const parsed = parseJson(value);
        if (!parsed.ok || typeof parsed.value !== "object" || parsed.value === null) return true;
        const chunk = parsed.value as { choices?: { delta?: { content?: unknown }; finish_reason?: unknown }[]; usage?: unknown };
        if (chunk.usage !== undefined && chunk.usage !== null) usage = chunk.usage;
        const choice = chunk.choices?.[0];
        if (choice === undefined) return true;
        sawChoice = true;
        if (typeof choice.finish_reason === "string") finishReason = choice.finish_reason;
        const content = choice.delta?.content;
        if (typeof content === "string" && content !== "") {
          answerBytes += Buffer.byteLength(content);
          if (answerBytes > MAX_ANSWER_BYTES) {
            fail("tooLarge");
            return false;
          }
          pieces.push(content);
          answerChars += content.length;
        }
        return true;
      };
      return {
        more(text: string) {
          line += text;
          let newline: number;
          while (!settled && (newline = line.indexOf("\n")) !== -1) {
            const whole = line.slice(0, newline);
            line = line.slice(newline + 1);
            if (!take(whole)) return;
          }
          // One line without an end, longer than any answer: no use reading on.
          if (line.length > MAX_ANSWER_BYTES) fail("tooLarge");
        },
        ended(rest: string) {
          if (line + rest !== "" && !take(line + rest)) return;
          if (typeof finishReason === "string") settle({ ok: true, text: pieces.join(""), finishReason, usage });
          else fail(sawChoice ? "closedEarly" : "notAnAnswer");
        },
      };
    }
  });
}

function failureOf(status: number): ModelFailure {
  if (status === 401 || status === 403) return "keyRejected";
  if (status === 429) return "rateLimited";
  return "unavailable";
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** The real client, for GenAI Studio's OpenAI-style API. */
export function genaiModel(options: GenaiOptions): Model {
  const base = options.baseUrl.replace(/\/+$/, "");
  const log = options.log ?? ((line: string) => console.error(line));
  return {
    async complete(key, messages, call = {}) {
      const body = JSON.stringify({ model: options.model, messages, stream: true, stream_options: { include_usage: true } });
      const limits = {
        overallMs: Math.min(options.completionTimeoutMs ?? COMPLETION_TIMEOUT_MS, call.timeoutMs ?? Number.POSITIVE_INFINITY),
        idleMs: options.idleTimeoutMs ?? IDLE_TIMEOUT_MS,
      };
      const answer = await streamChat(new URL(`${base}/chat/completions`), key, body, limits, call.signal);
      if (!answer.ok) {
        log(`GenAI Studio call failed: ${failedCallText(answer.call)}`);
        options.onFailedCall?.(answer.call);
        return answer.timedOut === true ? { ok: false, failure: answer.failure, timedOut: true } : { ok: false, failure: answer.failure };
      }
      log(usageLine(answer.finishReason, answer.usage));
      return answer.finishReason === "length" ? { ok: true, text: answer.text, cutOff: true } : { ok: true, text: answer.text };
    },
    async checkKey(key) {
      const answer = await send(new URL(`${base}/models`), "GET", key, undefined, options.keyCheckTimeoutMs ?? KEY_CHECK_TIMEOUT_MS);
      if ("failed" in answer) return "unavailable";
      if (answer.status !== 200) return failureOf(answer.status);
      const parsed = parseJson(answer.body);
      if (!parsed.ok || parsed.value === null) return parsed.ok ? "rateLimited" : "unavailable";
      return Array.isArray((parsed.value as { data?: unknown }).data) ? "valid" : "unavailable";
    },
  };
}

/**
 * The messages again, with a note at the end of the last: for when the model's answer held nothing
 * to send back. Still one message: two `user` messages in a row are refused by some models, and an
 * empty `assistant` one must not be sent.
 */
export function withNote(messages: readonly ChatMessage[], note: string): ChatMessage[] {
  const last = messages.at(-1);
  if (last === undefined) return [];
  return [...messages.slice(0, -1), { ...last, content: `${last.content}\n\n${note}` }];
}

// --- Reading an answer -----------------------------------------------------------------------------

/** The answer without the model's thinking (`<think>...</think>`), which some models write first. */
export function withoutThinking(text: string): string {
  // Each <think>...</think>, and a <think> never closed (all of the rest is thinking).
  if (text.includes("<think>")) return text.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim();
  // Some models leave out the opening tag: everything up to the first </think> is thinking.
  return text.replace(/^[\s\S]*?<\/think>/, "").trim();
}

/** The longest fenced code block in the answer (```ts ... ```), or undefined if it has none. */
export function longestCodeBlock(text: string): string | undefined {
  let longest: string | undefined;
  for (const match of withoutThinking(text).matchAll(/```[^\n`]*\n([\s\S]*?)```/g)) {
    const code = match[1] ?? "";
    if (longest === undefined || code.length > longest.length) longest = code;
  }
  return longest;
}

/** The answer from its first `{` to its last `}`, for a Concept, or undefined if it has no braces. */
export function jsonObjectText(text: string): string | undefined {
  const plain = withoutThinking(text);
  const first = plain.indexOf("{");
  const last = plain.lastIndexOf("}");
  return first === -1 || last < first ? undefined : plain.slice(first, last + 1);
}
