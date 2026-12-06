/**
 * The payload ceiling bounds what one review costs and how much one reviewer
 * is asked to read. It is in bytes, checked locally before anything is sent.
 * The runner cannot ask Google for a token count first: `countTokens` takes
 * the payload, which is egress, and an egress refused on its answer would
 * leave the bundle with Google and no manifest saying so.
 *
 * The figure was set for Gemini 3.1 Pro, which billed a whole request at about
 * double once the prompt passed 200k tokens. I1a's 681,058-byte payload
 * counted 206,196 tokens and crossed that line (D-TOOLING-07). 600,000 bytes
 * stayed under it at the lowest bytes-per-token ratio any of those runs
 * measured: 3.16, P8's 408,788 bytes at 129,275 tokens. Every other run
 * measured between 3.26 and 3.64.
 *
 * Gemini 4 Neon, pinned since D-TOOLING-25, lists one price at every prompt
 * size, so no price step stands behind the ceiling now. It is kept as the
 * bound it has been: a bundle past it should be cut down, not paid for. The
 * ratio is carried over from Gemini 3.1 Pro and has not been measured on
 * Neon, so the estimate below is exact only once a Neon run has reported its
 * token count.
 *
 * The ceiling holds for both families. A bundle one family is refused cannot
 * get the unit its two reviews, and Codex alone is not a review of the unit.
 */
export const BYTES_PER_TOKEN_LOW = 3.16;
export const PAYLOAD_BYTES_CEILING = 600_000;

/**
 * Standard paid-tier prices for `gemini-4-neon`, in dollars per million
 * tokens, as Google's pricing page listed them on 2026-11-28. Thinking tokens
 * are billed as output. The page shows no free tier for this model.
 */
const INPUT_PER_MILLION = 3;
const OUTPUT_PER_MILLION = 15;

/**
 * Output a run is assumed to bill: the most thinking any run has used (34,274
 * tokens, I1a) rounded up, plus a reply larger than any yet returned (1,329,
 * P12). Both were measured on Gemini 3.1 Pro. An estimate, never a cap: the
 * request still allows 65,536, and `gemini-4-neon` at its default thinking
 * level used all of it twice (D-TOOLING-26). At `low` a 281,720-byte payload used 9,916 thinking tokens (D-TOOLING-31). What `medium` uses is
 * read from the first run that counts.
 */
const ASSUMED_OUTPUT_TOKENS = 36_500;

export interface CostEstimate {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly dollars: number;
}

/** An upper estimate for a payload under the ceiling, for the dry run to print. */
export function estimateGeminiCost(payloadBytes: number): CostEstimate {
  const inputTokens = Math.ceil(payloadBytes / BYTES_PER_TOKEN_LOW);
  const dollars = (inputTokens * INPUT_PER_MILLION + ASSUMED_OUTPUT_TOKENS * OUTPUT_PER_MILLION) / 1_000_000;
  return { inputTokens, outputTokens: ASSUMED_OUTPUT_TOKENS, dollars };
}

export interface RunCost {
  readonly inputTokens: number;
  readonly thinkingTokens: number;
  readonly replyTokens: number;
  readonly dollars: number;
}

/**
 * What a finished call cost, from the counts Google's service reported for
 * it: the prompt at the input price, and the reply and the thinking at the
 * output price. Null when the prompt count or both output counts are absent,
 * so a figure is never made from a count nobody reported. A call that failed
 * after the model ran is billed too, and reports its counts the same way.
 */
export function geminiRunCost(usage: Readonly<Record<string, number>> | null): RunCost | null {
  const inputTokens = usage?.promptTokenCount;
  const thinking = usage?.thoughtsTokenCount;
  const reply = usage?.candidatesTokenCount;
  if (inputTokens === undefined || (thinking === undefined && reply === undefined)) return null;
  const thinkingTokens = thinking ?? 0;
  const replyTokens = reply ?? 0;
  const dollars = (inputTokens * INPUT_PER_MILLION + (thinkingTokens + replyTokens) * OUTPUT_PER_MILLION) / 1_000_000;
  return { inputTokens, thinkingTokens, replyTokens, dollars };
}
