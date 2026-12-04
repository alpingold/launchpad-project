/**
 * Every number the AI maker uses, in one file, each with the reason it has. They are the numbers in
 * docs/SPEC.md, "Making Games" (and docs/adr/0008, amended 2026-12-01): change one here and there
 * together. **None is proven yet:** the experiment's numbers behind several of them are weak
 * evidence (it had a different SDK, a Playtest that stopped at the first problem, and an eval that
 * began at Build). The eval set against the real model will tell.
 */

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;

// --- The model -------------------------------------------------------------------

/**
 * What the experiment measured, and what docs/DEVELOPMENT.md ("The eval set") suggests setting. For the site they are
 * settings (GENAI_MODEL, GENAI_BASE_URL), never defaults: the maker is off unless both are set. Only
 * a live eval run, which the owner starts with --live, falls back on them (eval.ts).
 */
export const SUGGESTED_MODEL = "qwen3.8:27b";
export const SUGGESTED_BASE_URL = "https://genai.rcac.purdue.edu/api";

/**
 * The longest one model call may take, however steadily its answer keeps coming. The answer is
 * streamed, so a long one is no longer a failure: the idle limit below catches a stuck call, and this
 * is only the backstop. What is known: the old site found healthy answers outran a 5-minute total
 * (and moved to streaming, 2026-10-15), and a call that thought until it ran out of room took about
 * 15 minutes (practice-old, generator/src/llm.js). Before streaming here, both live eval runs on
 * 2026-12-02 lost a call after about 5 minutes while GenAI Studio was up, probably a gateway giving
 * up on an answer it hadn't seen a byte of. 20 minutes leaves room above those 15.
 */
export const COMPLETION_TIMEOUT_MS = 20 * MINUTE_MS;
/**
 * A call is given up as stuck when nothing at all (not a piece of the answer, nor of the model's
 * thinking) has arrived for this long, the wait for the first piece included. Pieces normally come
 * many times a second; 2 minutes is what the old site used.
 */
export const IDLE_TIMEOUT_MS = 2 * MINUTE_MS;
/** How long checking a key may take: one quick list of the models. */
export const KEY_CHECK_TIMEOUT_MS = 5 * SECOND_MS;
/** The largest answer read from the model. A Game's source is at most 256 KB; an answer is that and some words. */
export const MAX_ANSWER_BYTES = 2 * 1024 * 1024;

// --- The caps on one Generation ---------------------------------------------------

/** Builds per Generation: the experiment needed 2 to 4 for every Game. */
export const MAX_BUILDS = 4;
/** Type fixes per Build: type errors are cheap to fix and don't use up a Build. */
export const MAX_TYPE_FIXES_PER_BUILD = 4;
/**
 * When the site's own check fails (the Playtest, not the Game: a runner that died, say), it is made
 * again this many more times, after CHECK_RETRY_WAIT_MS each, before the Generation fails.
 */
export const CHECK_RETRIES = 2;
export const CHECK_RETRY_WAIT_MS = 10 * SECOND_MS;
/** Invalid Concepts per draft before the Generation fails. */
export const MAX_INVALID_CONCEPTS = 3;
/**
 * Asks of the model in all, for one Generation or Revision: its one budget, so nothing can spend a
 * Creator's key without end. An ask is one thing wanted from the model (a Concept, a file, a type
 * fix), counted and written down before its first call. Calls made again inside it while GenAI
 * Studio fails quickly (UNAVAILABLE_WAITS_MS) aren't counted apart: at most 1 +
 * UNAVAILABLE_WAITS_MS.length calls an ask, so at most 80 calls a Generation. 16 is room for a
 * Concept and three whole Builds (1 + 3 x 5).
 */
export const MAX_ASKS = 16;
/**
 * A new draft of the Concept is refused unless this many asks are left: as many as a draft can
 * take (MAX_INVALID_CONCEPTS answers, 3) and then one whole Build (its first file and every type fix,
 * 1 + MAX_TYPE_FIXES_PER_BUILD = 5): 8.
 */
export const ASKS_LEFT_FOR_A_REDRAFT = MAX_INVALID_CONCEPTS + 1 + MAX_TYPE_FIXES_PER_BUILD;

// --- The queue and the daily limits -------------------------------------------------

/**
 * Generations an account may start in a day. Every one started counts, whatever stops it (GenAI
 * Studio down, the site's own failure): counting only some let a Creator with a throttled key hold a
 * running slot again and again. So it is 8, not fewer: an outage can cost a Creator some of them.
 */
export const GENERATIONS_PER_DAY = 8;
/** Revisions an account may ask for in a day. Every one counts, as for Generations. */
export const REVISIONS_PER_DAY = 10;
/** Generations or Revisions running at once on the whole site. */
export const RUNNING_AT_ONCE = 2;
/** Waiting in the queue, in all, before the site says it is busy. */
export const MAX_WAITING_GENERATIONS = 20;

/**
 * The waits when GenAI Studio is down or busy, inside one ask: after each, the call is made again;
 * after the last, the Generation fails as unavailable. Only a call that failed quickly (within
 * QUICK_FAILURE_MS) is made again: one whose time ran out, or that failed only after minutes (a
 * gateway giving up, say), isn't. So an ask is bounded without a cap of its own: 5 calls of at most
 * QUICK_FAILURE_MS and these waits, or one call of at most COMPLETION_TIMEOUT_MS.
 */
export const UNAVAILABLE_WAITS_MS = [30 * SECOND_MS, 60 * SECOND_MS, 120 * SECOND_MS, 240 * SECOND_MS] as const;
/** A failed call that took longer than this isn't made again: a refusal or a busy answer comes in seconds. */
export const QUICK_FAILURE_MS = MINUTE_MS;

/**
 * How many of a Creator's Generations and Revisions their list shows, newest first. Concepts wait
 * for their Creator without expiring, so this is what keeps the list, and its answer, bounded.
 */
export const MAX_LISTED_GENERATIONS = 50;

// --- Keys --------------------------------------------------------------------------

/** Saving a key: at most this many tries in KEY_SAVES_WINDOW_MS per account. */
export const KEY_SAVES = 10;
export const KEY_SAVES_WINDOW_MS = 15 * MINUTE_MS;

// --- What a Creator types ------------------------------------------------------------------------

/** The longest idea for a Generation, in characters. */
export const MAX_IDEA_CHARS = 2_000;
/** The longest request for a Revision, in characters. */
export const MAX_REQUEST_CHARS = 1_000;
