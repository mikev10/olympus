/**
 * The two facts an `observe` step reports about one element, from what the
 * browser read of it (A-R134-01). It runs in the browser's container, inside
 * the program `browseProgram` writes, which carries this function's own
 * source; it is exported so what decides the facts can be tested without a
 * browser. So it holds no import, no type it needs at run time, and no name
 * from outside itself.
 *
 * `reading` is what the program's in-page reading returned, or null where the
 * browser gave no answer. Anything but a whole reading is neither: no fact is
 * true on an answer the browser did not give. `scrolled` is false where the
 * browser could not scroll to the element, which only an element with no
 * layout causes; then only "not rendered" can make it hidden.
 *
 * - `visible`: scrolled to, drawn, with an area, the whole box inside the
 *   viewport and unclipped (a ratio of exactly 1), nothing drawn over it and
 *   no effect changing how it is drawn (the observer's `isVisible`), its own
 *   content not cut by its own box, and its text and value unchanged since
 *   they were read.
 * - `hidden`: nothing of it can be drawn (not itself, and not an element
 *   inside it), or, scrolled to and drawn with an area, none of its box left.
 */
export function decideSight(reading: unknown, scrolled: boolean): { readonly visible: boolean; readonly hidden: boolean } {
  const neither = { visible: false, hidden: false };
  if (typeof reading !== 'object' || reading === null) return neither;
  const r = reading as Record<string, unknown>;
  const flags = ['same', 'drawn', 'rendered', 'area', 'unobscured', 'overflows'];
  for (const name of flags) if (typeof r[name] !== 'boolean') return neither;
  if (typeof r.ratio !== 'number' || !(r.ratio >= 0 && r.ratio <= 1)) return neither;
  // Text or a value changed between being read and being seen: what was seen is not what is reported.
  if (r.same !== true) return neither;
  const drawnWithArea = r.drawn === true && r.area === true;
  return {
    visible: scrolled && drawnWithArea && r.ratio === 1 && r.unobscured === true && r.overflows === false,
    hidden: r.rendered === false || (scrolled && drawnWithArea && r.ratio === 0),
  };
}
