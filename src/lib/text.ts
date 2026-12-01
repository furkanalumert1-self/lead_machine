/**
 * Case folding that works for BOTH Turkish and English text:
 *  - "İ" → "i" (Turkish capital dotted I)
 *  - "I" → "i" (English capital I; Turkish-locale lowercasing would wrongly give "ı")
 *  - "ı" stays "ı" when it is already lowercase
 * Lengths are preserved, so match offsets can be mapped back to the original text.
 */
export function fold(s: string): string {
  let out = "";
  for (const ch of s) {
    if (ch === "İ") out += "i";
    else {
      const l = ch.toLowerCase();
      out += l.length === ch.length ? l : ch; // never change string length
    }
  }
  return out;
}
