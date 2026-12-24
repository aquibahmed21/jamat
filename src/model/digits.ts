/**
 * Keyboards set to Arabic or Urdu type Eastern digits and separators. Stored values and parsers use Western ones.
 * Covers Arabic-Indic (U+0660-9), Extended Arabic-Indic (U+06F0-9), the decimal (U+066B) and thousands (U+066C) marks.
 */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, ".")
    .replace(/\u066c/g, ",");
}
