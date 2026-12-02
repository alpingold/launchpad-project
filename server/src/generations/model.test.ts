// The real model client, against a small server each test starts on this machine (plain http, which
// only development allows): every kind of answer GenAI Studio can give, and that the Creator's key
// goes nowhere but the authorization header. Nothing here reaches the internet.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { modelFrom } from "../config.js";
import { ScriptedModel } from "./fake-model.js";
import { failedCallText, genaiModel, jsonObjectText, longestCodeBlock, withoutThinking, type ChatMessage, type FailedCall, type Model } from "./model.js";
import { MAX_ANSWER_BYTES } from "./numbers.js";

const KEY = "sk-test-key-9f8e7d6c5b4a";
const MESSAGES: ChatMessage[] = [
  { role: "system", content: "You write party games." },
  { role: "user", content: "Make one." },
];

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly body: string;
}

let servers: Server[];
let logged: string[];

beforeEach(() => {
  servers = [];
  logged = [];
  for (const method of ["log", "warn", "error", "info", "debug"] as const) vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(" ")));
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const server of servers) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  // The key is never written to a log, whatever happened in the test.
  for (const line of logged) expect(line).not.toContain(KEY);
});

/** A stand-in GenAI Studio that answers each request with `answer`, and records what it was sent. */
async function stand(answer: (request: IncomingMessage, response: ServerResponse) => void): Promise<{ base: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
    request.on("end", () => {
      seen.push({ method: request.method ?? "", url: request.url ?? "", authorization: request.headers.authorization, body });
      answer(request, response);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`, seen };
}

const json = (status: number, value: unknown) => (_request: IncomingMessage, response: ServerResponse) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
};

const client = (base: string, times: { completionTimeoutMs?: number; keyCheckTimeoutMs?: number; idleTimeoutMs?: number } = {}): Model => genaiModel({ baseUrl: base, model: "test-model", ...times });

/** One server-sent event, as GenAI Studio streams them: a line of `data: <json>` and a blank line. */
const event = (value: unknown) => `data: ${typeof value === "string" ? value : JSON.stringify(value)}\n\n`;
/** A piece of the answer, or of the model's thinking. */
const piece = (content: string) => event({ choices: [{ index: 0, delta: { content } }] });
const thought = (reasoning_content: string) => event({ choices: [{ index: 0, delta: { reasoning_content } }] });
const finished = (reason: string) => event({ choices: [{ index: 0, delta: {}, finish_reason: reason }] });
/** The usage comes last, in a chunk of its own with no choices (`stream_options.include_usage`). */
const usage = (counts: Record<string, unknown>) => event({ choices: [], usage: counts });
const DONE = event("[DONE]");

/** Answers with an event stream: each text is written as its own chunk, `gapMs` apart; `end` false leaves it open. */
const streamed =
  (texts: readonly string[], { gapMs = 5, end = true }: { gapMs?: number; end?: boolean } = {}) =>
  (_request: IncomingMessage, response: ServerResponse) => {
    response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
    const next = (at: number) => {
      if (response.destroyed) return;
      if (at === texts.length) return void (end ? response.end() : undefined);
      response.write(texts[at]);
      setTimeout(() => next(at + 1), gapMs);
    };
    next(0);
  };

describe("asking the model", () => {
  test("a good answer: streamed, its pieces joined and the thinking left out, from a POST to <base>/chat/completions with the model, the messages, streaming asked for, and the key as a bearer token", async () => {
    const { base, seen } = await stand(streamed([thought("Hmm, a party "), thought("game."), piece("Here is "), piece("a Game."), finished("stop"), usage({ prompt_tokens: 5 }), DONE]));
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: true, text: "Here is a Game." });
    expect(seen).toEqual([
      { method: "POST", url: "/api/chat/completions", authorization: `Bearer ${KEY}`, body: JSON.stringify({ model: "test-model", messages: MESSAGES, stream: true, stream_options: { include_usage: true } }) },
    ]);
  });

  test("events split anywhere, even inside a line or a character, are put back together", async () => {
    const whole = piece("Ein Spiel für alle 🎉") + finished("stop") + DONE;
    const bytes = Buffer.from(whole, "utf8");
    const inside = (text: string, by: number) => bytes.indexOf(Buffer.from(text, "utf8")) + by;
    // Inside "data:", inside the two bytes of ü, inside the four of 🎉, and inside the last line.
    const cuts = [3, inside("ü", 1), inside("🎉", 2), inside("[DONE]", 3)];
    const parts = [0, ...cuts].map((from, at) => bytes.subarray(from, cuts[at] ?? bytes.length));
    const { base } = await stand((_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      const next = (at: number) => (at === parts.length ? response.end() : (response.write(parts[at]), setTimeout(() => next(at + 1), 5)));
      next(0);
    });
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: true, text: "Ein Spiel für alle 🎉" });
  });

  test("an answer that keeps coming is waited for, however long it takes in all: only silence counts", async () => {
    const { base } = await stand(streamed([thought("a"), thought("b"), piece("Slow "), piece("but "), piece("here."), finished("stop"), DONE], { gapMs: 150 }));
    // Over a second in all, never 400 ms without a piece.
    expect(await client(base, { idleTimeoutMs: 400 }).complete(KEY, MESSAGES)).toEqual({ ok: true, text: "Slow but here." });
  });

  test("a stream that stalls (nothing at all for the idle limit): unavailable, and timed out, long before the overall limit", async () => {
    const { base } = await stand(streamed([thought("thinking..."), piece("Here is")], { end: false }));
    const started = Date.now();
    expect(await client(base, { idleTimeoutMs: 300, completionTimeoutMs: 60_000 }).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable", timedOut: true });
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  test("no headers within the idle limit: unavailable, and timed out", async () => {
    const { base } = await stand(() => undefined);
    expect(await client(base, { idleTimeoutMs: 300, completionTimeoutMs: 60_000 }).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable", timedOut: true });
  });

  test("a stream that keeps coming past the overall limit: unavailable, and timed out", async () => {
    const pieces = Array.from({ length: 200 }, () => piece("x"));
    const { base } = await stand(streamed(pieces, { gapMs: 20 }));
    expect(await client(base, { idleTimeoutMs: 1_000, completionTimeoutMs: 400 }).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable", timedOut: true });
  });

  test("a stream cut off mid-answer, the connection closed or the body ended without its end: unavailable", async () => {
    const closed = await stand((_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(piece("Here is half"));
      setTimeout(() => response.destroy(), 20);
    });
    expect(await client(closed.base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable" });
    const ended = await stand(streamed([piece("Here is half")]));
    expect(await client(ended.base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable" });
  });

  test("a stream that ends after its finish_reason without [DONE] is whole; one with no answer in it at all is not", async () => {
    const whole = await stand(streamed([piece("All "), piece("here."), finished("stop")]));
    expect(await client(whole.base).complete(KEY, MESSAGES)).toEqual({ ok: true, text: "All here." });
    const empty = await stand(streamed([DONE]));
    expect(await client(empty.base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable" });
  });

  test("a streamed answer cut off for length (finish_reason length) says so, with what there is of it", async () => {
    const { base } = await stand(streamed([piece("```ts\n"), piece("const half = "), finished("length"), DONE]));
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: true, text: "```ts\nconst half = ", cutOff: true });
  });

  test("a streamed answer's usage is logged from its last chunks: why it stopped and the token counts", async () => {
    const lines: string[] = [];
    const { base } = await stand(streamed([piece("Hi."), finished("stop"), usage({ prompt_tokens: 1200, completion_tokens: 345, total_tokens: 1545, note: KEY }), DONE]));
    await genaiModel({ baseUrl: base, model: "test-model", log: (line) => lines.push(line) }).complete(KEY, MESSAGES);
    expect(lines).toEqual(["GenAI Studio answered: finish_reason stop, prompt_tokens 1200, completion_tokens 345, total_tokens 1545"]);
  });

  test("the size cap is on the answer, not on what arrives: much thinking passes, too long an answer doesn't", async () => {
    const lotsOfThinking = Array.from({ length: 30 }, () => thought("t".repeat(100_000)));
    const thinker = await stand(streamed([...lotsOfThinking, piece("Short."), finished("stop"), DONE], { gapMs: 1 }));
    expect(await client(thinker.base).complete(KEY, MESSAGES)).toEqual({ ok: true, text: "Short." });
    const tooLong = Array.from({ length: 30 }, () => piece("x".repeat(100_000)));
    const writer = await stand(streamed([...tooLong, finished("stop"), DONE], { gapMs: 1 }));
    expect(await client(writer.base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable" });
  });

  test("a gateway's 504 after a while: unavailable, not timed out", async () => {
    const { base } = await stand((request, response) => setTimeout(() => json(504, { error: "Gateway Timeout" })(request, response), 300));
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable" });
  });

  test.each([
    [401, "keyRejected"],
    [403, "keyRejected"],
    [429, "rateLimited"],
    [500, "unavailable"],
    [502, "unavailable"],
    [404, "unavailable"],
  ] as const)("status %i: %s", async (status, failure) => {
    const { base } = await stand(json(status, { error: "no" }));
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure });
  });

  test("a body of null with status 200, which is how GenAI Studio says it is busy: rateLimited", async () => {
    const { base } = await stand(json(200, null));
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "rateLimited" });
  });

  test("an answer cut off for length (finish_reason length) says so, with what there is of it", async () => {
    const { base } = await stand(json(200, { choices: [{ message: { role: "assistant", content: "```ts\nconst half = " }, finish_reason: "length" }] }));
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: true, text: "```ts\nconst half = ", cutOff: true });
  });

  test("how much of its room an answer used is logged: the numbers the model reports and why it stopped, never the key or anything else it wrote", async () => {
    const lines: string[] = [];
    const { base } = await stand(
      json(200, {
        choices: [{ message: { role: "assistant", content: "Here is a Game." }, finish_reason: "stop" }],
        // A number is logged; anything else in a usage field is not (here, the key sent back).
        usage: { prompt_tokens: 1200, completion_tokens: 345, total_tokens: 1545, note: KEY, extra_tokens: KEY },
      }),
    );
    expect(await genaiModel({ baseUrl: base, model: "test-model", log: (line) => lines.push(line) }).complete(KEY, MESSAGES)).toEqual({ ok: true, text: "Here is a Game." });
    expect(lines).toEqual(["GenAI Studio answered: finish_reason stop, prompt_tokens 1200, completion_tokens 345, total_tokens 1545"]);
  });

  test("an answer that reports no usage and no reason is still logged, saying so; a reason that isn't a plain word isn't written out", async () => {
    const lines: string[] = [];
    const { base } = await stand(json(200, { choices: [{ message: { content: "Hi." }, finish_reason: `stop ${KEY}` }] }));
    await genaiModel({ baseUrl: base, model: "test-model", log: (line) => lines.push(line) }).complete(KEY, MESSAGES);
    expect(lines).toEqual(["GenAI Studio answered: finish_reason not given, usage not given"]);
  });

  describe("a failed call says why, in one log line and to onFailedCall: never the key, the prompt, or any of the answer", () => {
    async function failed(answer: (request: IncomingMessage, response: ServerResponse) => void, times: { idleTimeoutMs?: number; completionTimeoutMs?: number } = {}) {
      const lines: string[] = [];
      const calls: FailedCall[] = [];
      const { base } = await stand(answer);
      const completion = await genaiModel({ baseUrl: base, model: "test-model", log: (line) => lines.push(line), onFailedCall: (call) => calls.push(call), ...times }).complete(KEY, MESSAGES);
      expect(completion.ok).toBe(false);
      expect(calls).toHaveLength(1);
      expect(lines).toEqual([`GenAI Studio call failed: ${failedCallText(calls[0]!)}`]);
      for (const line of lines) for (const secret of [KEY, "You write party games", "SECRET-ANSWER", "SECRET-BODY"]) expect(line).not.toContain(secret);
      return { call: calls[0]!, line: lines[0]! };
    }

    test("the idle limit: no status if the headers never came, the status and the answer's length so far if they did", async () => {
      expect((await failed(() => undefined, { idleTimeoutMs: 300 })).call).toEqual({ why: "idleLimit", status: null, seconds: expect.any(Number), contentType: null, answerChars: 0 });
      const stalled = await failed(streamed([thought("SECRET-THINKING"), piece("SECRET-ANSWER")], { end: false }), { idleTimeoutMs: 300 });
      expect(stalled.call).toEqual({ why: "idleLimit", status: 200, seconds: expect.any(Number), contentType: "text/event-stream", answerChars: "SECRET-ANSWER".length });
      expect(stalled.line).toMatch(/^GenAI Studio call failed: the idle limit fired: nothing arrived for too long; HTTP 200, [01] s, content-type text\/event-stream, 13 answer characters$/);
    });

    test("the overall limit", async () => {
      const { call } = await failed(streamed(Array.from({ length: 200 }, () => piece("x")), { gapMs: 20 }), { idleTimeoutMs: 1_000, completionTimeoutMs: 400 });
      expect(call).toMatchObject({ why: "overallLimit", status: 200, contentType: "text/event-stream" });
      expect(call.answerChars).toBeGreaterThan(0);
    });

    test("an error status, after a while; busy; cut off mid-stream; no connection", async () => {
      const gateway = await failed((request, response) => setTimeout(() => json(504, { error: "SECRET-BODY" })(request, response), 300));
      expect(gateway.call).toEqual({ why: "status", status: 504, seconds: expect.any(Number), contentType: "application/json", answerChars: 0 });
      expect(gateway.line).toMatch(/^GenAI Studio call failed: an error status; HTTP 504, [01] s, content-type application\/json, 0 answer characters$/);
      expect((await failed(json(429, { error: "SECRET-BODY" }))).call).toMatchObject({ why: "status", status: 429 });
      expect((await failed(json(200, null))).call).toMatchObject({ why: "busy", status: 200, contentType: "application/json" });
      expect(
        (
          await failed((_request, response) => {
            response.writeHead(200, { "content-type": "text/event-stream" });
            response.write(piece("SECRET-ANSWER"));
            setTimeout(() => response.destroy(), 20);
          })
        ).call,
      ).toMatchObject({ why: "closedEarly", status: 200, answerChars: 13 });
      const nobody = await stand(() => undefined);
      const closed = servers.pop()!;
      await new Promise<void>((resolve) => closed.close(() => resolve()));
      const lines: string[] = [];
      await genaiModel({ baseUrl: nobody.base, model: "test-model", log: (line) => lines.push(line) }).complete(KEY, MESSAGES);
      expect(lines).toEqual([expect.stringMatching(/^GenAI Studio call failed: no connection; no status, [01] s, content-type none, 0 answer characters$/)]);
    });

    test("a content-type is named only if it is one of a few known ones", async () => {
      const echoed = await failed((_request, response) => {
        response.writeHead(502, { "content-type": `text/${KEY}` });
        response.end("SECRET-BODY");
      });
      expect(echoed.call.contentType).toBe("other");
    });

    test("an answer that succeeds logs only its usage line, and onFailedCall hears nothing", async () => {
      const lines: string[] = [];
      const calls: FailedCall[] = [];
      const { base } = await stand(streamed([piece("Hi."), finished("stop"), DONE]));
      await genaiModel({ baseUrl: base, model: "test-model", log: (line) => lines.push(line), onFailedCall: (call) => calls.push(call) }).complete(KEY, MESSAGES);
      expect(lines).toEqual(["GenAI Studio answered: finish_reason stop, usage not given"]);
      expect(calls).toEqual([]);
    });
  });

  test("a web page with status 200: unavailable", async () => {
    const { base } = await stand((_request, response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<!doctype html><title>Maintenance</title><p>Back soon</p>");
    });
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable" });
  });

  test("JSON that isn't an answer: unavailable", async () => {
    const { base } = await stand(json(200, { choices: [] }));
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable" });
  });

  test("a redirect is a failure, never followed: the key goes nowhere else", async () => {
    const elsewhere = await stand(json(200, { choices: [{ message: { content: "stolen" } }] }));
    const { base } = await stand((_request, response) => {
      response.writeHead(307, { location: `${elsewhere.base}/chat/completions` });
      response.end();
    });
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable" });
    expect(elsewhere.seen).toEqual([]);
  });

  // Longer than the 5 seconds a pooled socket of Node's own may sit silent: a call has a connection
  // of its own, and only its own limits decide. (fetch's 5 minutes without headers can't be waited
  // out in a test; the client doesn't use fetch.) Also: a reply that ignores `stream: true` and comes
  // as one JSON body is still read.
  test("headers that arrive only after a silence shorter than the idle limit are waited for, and a whole JSON answer is read", { timeout: 20_000 }, async () => {
    const { base } = await stand((request, response) => setTimeout(() => json(200, { choices: [{ message: { content: "Slow but here." } }] })(request, response), 6_500));
    expect(await client(base, { completionTimeoutMs: 15_000 }).complete(KEY, MESSAGES)).toEqual({ ok: true, text: "Slow but here." });
  });

  test("an answer that stops after its headers: unavailable, and timed out, once the time is up", async () => {
    const { base } = await stand((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.write('{"choices": [');
    });
    expect(await client(base, { completionTimeoutMs: 400 }).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable", timedOut: true });
  });

  test("an answer larger than the client reads: unavailable", async () => {
    const { base } = await stand((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ choices: [{ message: { content: "x".repeat(MAX_ANSWER_BYTES) } }] }));
    });
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable" });
  });

  test("a key Node can't put in a header is a failure, never an exception, and the failure holds no key", async () => {
    const { base, seen } = await stand(json(200, { data: [] }));
    const broken = `${KEY}\r\nx-injected: 1`;
    const asked = await client(base).complete(broken, MESSAGES);
    expect(asked).toEqual({ ok: false, failure: "unavailable" });
    expect(await client(base).checkKey(broken)).toBe("unavailable");
    expect(seen).toEqual([]);
  });

  test("a call can be given up: it fails at once, and one given up before it starts sends nothing", async () => {
    const { base, seen } = await stand(() => undefined);
    const giveUp = new AbortController();
    const asking = client(base, { completionTimeoutMs: 60_000 }).complete(KEY, MESSAGES, { signal: giveUp.signal });
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    giveUp.abort();
    expect(await asking).toEqual({ ok: false, failure: "unavailable" });
    const already = new AbortController();
    already.abort();
    expect(await client(base).complete(KEY, MESSAGES, { signal: already.signal })).toEqual({ ok: false, failure: "unavailable" });
    expect(seen).toHaveLength(1);
  });

  test("a connection that never answers: unavailable, and timed out, once the time is up", async () => {
    const { base } = await stand(() => undefined);
    const started = Date.now();
    expect(await client(base, { completionTimeoutMs: 300 }).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable", timedOut: true });
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  test("a call's own time limit, when less than the client's, is the one kept", async () => {
    const { base } = await stand(() => undefined);
    const started = Date.now();
    expect(await client(base, { completionTimeoutMs: 60_000 }).complete(KEY, MESSAGES, { timeoutMs: 300 })).toEqual({ ok: false, failure: "unavailable", timedOut: true });
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  test("nothing listening: unavailable", async () => {
    const { base } = await stand(() => undefined);
    const closed = servers.pop()!;
    closed.closeAllConnections();
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    expect(await client(base).complete(KEY, MESSAGES)).toEqual({ ok: false, failure: "unavailable" });
  });

  test("the key is in no answer and no failure the client gives back", async () => {
    const answers = [json(401, { error: `bad key ${KEY}` }), json(200, { choices: [{ message: { content: "fine" } }] }), json(500, { echo: KEY })];
    for (const answer of answers) {
      const { base } = await stand(answer);
      expect(JSON.stringify(await client(base).complete(KEY, MESSAGES))).not.toContain(KEY);
    }
  });
});

describe("checking a key", () => {
  test("valid only when <base>/models answers JSON with a list in data", async () => {
    const good = await stand(json(200, { data: [{ id: "test-model" }] }));
    expect(await client(good.base).checkKey(KEY)).toBe("valid");
    expect(good.seen).toEqual([{ method: "GET", url: "/api/models", authorization: `Bearer ${KEY}`, body: "" }]);
    for (const body of [{ data: "x" }, { models: [] }, []]) expect(await client((await stand(json(200, body))).base).checkKey(KEY)).toBe("unavailable");
  });

  test("refused, busy, or a web page", async () => {
    expect(await client((await stand(json(401, {}))).base).checkKey(KEY)).toBe("keyRejected");
    expect(await client((await stand(json(403, {}))).base).checkKey(KEY)).toBe("keyRejected");
    expect(await client((await stand(json(200, null))).base).checkKey(KEY)).toBe("rateLimited");
    expect(await client((await stand(json(429, {}))).base).checkKey(KEY)).toBe("rateLimited");
    const page = await stand((_request, response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<html></html>");
    });
    expect(await client(page.base).checkKey(KEY)).toBe("unavailable");
  });

  test("within its time: one that never answers is unavailable", async () => {
    const { base } = await stand(() => undefined);
    expect(await client(base, { keyCheckTimeoutMs: 300 }).checkKey(KEY)).toBe("unavailable");
  });
});

describe("reading an answer", () => {
  test("the model's thinking is dropped", () => {
    expect(withoutThinking("<think>I should make a\\nGame</think>\nHere it is.")).toBe("Here it is.");
    expect(withoutThinking("Still thinking then</think> done")).toBe("done");
    // Never closed: all of the rest is thinking.
    expect(withoutThinking("Answer first. <think>and then thinking ```ts\nx\n```")).toBe("Answer first.");
    // A "</think>" inside the answer's own code, after the thinking, doesn't take the code with it.
    expect(withoutThinking('<think>hm</think>\n```ts\nconst tag = "</think>";\n```')).toBe('```ts\nconst tag = "</think>";\n```');
  });

  test("code: the longest fenced block, thinking aside", () => {
    const answer = "<think>```ts\nconst thinking = 1;\n// longer than the answer's code, but only thinking\n```</think>\nSmall:\n```\nx\n```\nThe file:\n```ts\nexport default 1;\n```";
    expect(longestCodeBlock(answer)).toBe("export default 1;\n");
    expect(longestCodeBlock("no code here")).toBeUndefined();
  });

  test("a Concept: from the first { to the last }", () => {
    expect(jsonObjectText('Sure! {"title": "A", "x": {"y": 1}} Hope that helps.')).toBe('{"title": "A", "x": {"y": 1}}');
    expect(jsonObjectText("no braces")).toBeUndefined();
  });
});

describe("which model the settings ask for", () => {
  test("none: the AI maker is off", () => {
    expect(modelFrom({})).toBeNull();
    expect(modelFrom({ NODE_ENV: "production" })).toBeNull();
  });

  test("fake: the scripted fake, refused in production", () => {
    expect(modelFrom({ GENAI_BASE_URL: "fake" })).toBeInstanceOf(ScriptedModel);
    expect(() => modelFrom({ GENAI_BASE_URL: "fake", NODE_ENV: "production" })).toThrow(/production/);
  });

  test("an address and a model: GenAI Studio; plain http only outside production", () => {
    expect(modelFrom({ GENAI_BASE_URL: "https://genai.example/api", GENAI_MODEL: "m", NODE_ENV: "production" })).not.toBeNull();
    expect(modelFrom({ GENAI_BASE_URL: "http://127.0.0.1:9/api", GENAI_MODEL: "m" })).not.toBeNull();
    expect(() => modelFrom({ GENAI_BASE_URL: "http://genai.example/api", GENAI_MODEL: "m", NODE_ENV: "production" })).toThrow(/https/);
    expect(() => modelFrom({ GENAI_BASE_URL: "ftp://genai.example/api", GENAI_MODEL: "m" })).toThrow(/https/);
  });

  test("one without the other, or an address that isn't one, stops the server from starting", () => {
    expect(() => modelFrom({ GENAI_BASE_URL: "https://genai.example/api" })).toThrow(/together/);
    expect(() => modelFrom({ GENAI_MODEL: "m" })).toThrow(/together/);
    expect(() => modelFrom({ GENAI_BASE_URL: "not a url", GENAI_MODEL: "m" })).toThrow(/address/);
  });
});
