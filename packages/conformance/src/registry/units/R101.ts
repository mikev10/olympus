import { defineUnitEntries } from '../../kit/units.js';
import { R101_ASSERTIONS } from '../review-families.js';

/** R101: the policy names the families that may review. */
export const ENTRIES = defineUnitEntries({ I4: R101_ASSERTIONS.I4, I5: R101_ASSERTIONS.I5, I6: R101_ASSERTIONS.I6 });
