import { defineUnitEntries } from '../../kit/units.js';
import { R74_I2, R74_I3, R74_I4, R74_I5 } from '../carried-spec.js';

/** R74: a run can start from a spec a person already approved. */
export const ENTRIES = defineUnitEntries({ I2: R74_I2, I3: R74_I3, I4: R74_I4, I5: R74_I5 });
