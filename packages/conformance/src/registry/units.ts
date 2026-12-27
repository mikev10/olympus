/**
 * Every unit's registry entries, gathered from `units/` (R121). Each
 * invariant's file spreads its share, so a unit adds its entries by adding
 * `units/<unit id>.ts` and changes no shared line. The glob is literal: the
 * evaluation's isolation check expands it and walks every file it matches
 * (`./evaluation.ts`), as it walks a static import.
 */
import { gatherUnitEntries, type GatheredEntries } from '../kit/units.js';

export const UNIT_ENTRIES: GatheredEntries = gatherUnitEntries(import.meta.glob('./units/*.ts', { eager: true }));
