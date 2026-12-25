/**
 * R2's bounds, kept in `core` since R11 so the learning loop and R2 read one
 * rule (D-R11-02). Re-exported here, so every reader of `@olympus-ai/api`
 * keeps the names it had.
 */
export { CONFIDENCE, distribution, failureRate, successRate, type Distribution, type Proportion } from '@olympus-ai/core';
