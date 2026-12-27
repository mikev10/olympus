import { defineUnitEntries } from '../../kit/units.js';
import { R120_I5 } from '../audit-errors.js';

/** R120: what each audit's tool asks its advisory host after an error, a rate limit and a redirect. */
export const ENTRIES = defineUnitEntries({ I5: R120_I5 });
