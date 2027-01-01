import { defineUnitEntries } from '../../kit/units.js';
import { R49_I1, R49_I2, R49_I5, R49_I8 } from '../store-history.js';

/** R49: the store authenticates its own history, and a bundle names its attempt. */
export const ENTRIES = defineUnitEntries({ I1: R49_I1, I2: R49_I2, I5: R49_I5, I8: R49_I8 });
