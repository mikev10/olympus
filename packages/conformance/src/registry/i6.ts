import { UNIT_ENTRIES } from './units.js';
import { R73_ASSERTIONS } from './review-depth.js';
import { R31_ASSERTIONS } from './panel.js';
import { compileError } from '../kit/assert.js';
import { INVARIANTS, type InvariantEntry } from '../kit/types.js';
import { REVIEW_SEAT_FAMILY_CHECK, REVIEWER_RECEIVES_NO_AUTHOR_MATERIAL } from './line-assertions.js';
import { EVERY_MODEL_THAT_BUILT_IS_AN_AUTHOR } from './tier.js';
import { REVIEW_SEAT_READS_ONLY_ITS_GRANTS } from './verification.js';
import { R19_ASSERTIONS } from './drafting.js';
import { R5A_ASSERTIONS } from './planning.js';
import { CODEX_FAMILY_IS_DECLARED } from './codex.js';
import { OPENAI_COMPATIBLE_FAMILY_IS_DECLARED } from './openai-compatible.js';
import { AUTHOR_IDENTITY_NEVER_REVIEWS, SECURITY_SEAT_FAMILY_CHECKED } from './separation.js';
import { R13B_I6 } from './nightly-review.js';

/** I6: Reviewers never share the author's model family. */
export const I6: InvariantEntry = {
  title: INVARIANTS.I6,
  assertions: [
    // R121: the entries of every unit file under units/, gathered without naming one.
    ...UNIT_ENTRIES.I6,
    // R31: the review panel.
    ...R31_ASSERTIONS.I6,
    ...R73_ASSERTIONS.I6,
    // R19: drafting at spec and test-design.
    ...R19_ASSERTIONS.I6,
    // R5a: drafting at plan.
    ...R5A_ASSERTIONS.I6,
    compileError({
      id: 'I6.model-family-is-explicit',
      title: 'ModelFamily is branded: a plain string, the driver id, the provider, or the model name cannot be passed as a family',
      fixture: 'i6/model-family-is-explicit.ts',
    }),
    compileError({
      id: 'I6.review-context-excludes-author-material',
      title: 'the station contract table cannot grant a review seat the author narrative or the plan',
      fixture: 'i6/review-context-excludes-author-material.ts',
    }),
    REVIEW_SEAT_FAMILY_CHECK,
    REVIEWER_RECEIVES_NO_AUTHOR_MATERIAL,
    REVIEW_SEAT_READS_ONLY_ITS_GRANTS,
    // R14: after an escalation, every model that built a task is one of its authors (D-A-BR-01).
    EVERY_MODEL_THAT_BUILT_IS_AN_AUTHOR,
    // R6: a family the driver cannot see is the operator's declaration, and an answer from another model is refused.
    OPENAI_COMPATIBLE_FAMILY_IS_DECLARED,
    // R26: the second vendor harness states a family of its own.
    CODEX_FAMILY_IS_DECLARED,
    // R9: identity, not family alone, at every review seat, and a security seat graded as the reviewer is.
    AUTHOR_IDENTITY_NEVER_REVIEWS,
    SECURITY_SEAT_FAMILY_CHECKED,
    // R13b: each nightly reviewer graded against every author.
    ...R13B_I6,
  ],
  pending: [],
};
