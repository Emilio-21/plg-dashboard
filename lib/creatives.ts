/**
 * Creative name extraction & grouping — PLG real naming convention.
 *
 * Adset format:
 *   E-{creator_code}-{video_name}-V{version}-{MMDD}-{dup_number}-{notes}
 *
 * Examples:
 *   E-C01-Sus-Flexer-V2-0514-1-NOTAS    → C01-Sus-Flexer-V2
 *   E-C01-Sus-Flexer-V2-0515-3          → C01-Sus-Flexer-V2
 *   E-C03-Hook-A-V1-0514-1              → C03-Hook-A-V1
 *
 * Strategy:
 *   1. Strip leading `E-` (media buyer, always Emilio)
 *   2. Cut everything from the first MMDD token (4 digits) onward — this
 *      removes the date, duplicate number, and any free-form notes in one shot,
 *      since they always appear AFTER the date.
 *   3. What remains = stable creative key (creator + video + version)
 *
 * If no MMDD is found we return the trimmed name as-is, so an oddly-named
 * adset still groups with itself instead of getting silently split.
 *
 * Note: 0514 is intentionally matched without a separator (per Emilio's
 * convention). We also defensively handle MM/DD and MM-DD in case naming
 * drifts — the first 4-digit run OR the first MM[/-]DD pattern wins.
 */

// Matches a real MMDD date token + everything after it.
// Date token must:
//   - be preceded by a hyphen
//   - have month 01-12 (so 2024 won't match as a "date")
//   - be followed by another hyphen or end-of-string
const DATE_AND_REST = /-(?:0[1-9]|1[0-2])\d{2}(?:[-_/].*)?$|\s*[-–—]\s*\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?(?:\s.*)?$/;

// Leading media-buyer prefix to strip. Only single-letter for now (E-).
const LEADING_PREFIX = /^E-/i;

export function extractCreativeName(adsetName: string | null | undefined): string {
  if (!adsetName) return '';
  let s = adsetName.trim();
  s = s.replace(LEADING_PREFIX, '');
  s = s.replace(DATE_AND_REST, '');
  return s.trim();
}

/** True if the name actually had a date token we could strip.
 *  Useful for UI warnings when an adset name looks non-conformant. */
export function hasDateSuffix(adsetName: string | null | undefined): boolean {
  if (!adsetName) return false;
  return DATE_AND_REST.test(adsetName);
}

export interface MinimalSnapshot {
  creative_name?: string | null;
  entity_name?: string | null;
  [k: string]: unknown;
}

/** Group snapshots by creative_name. Falls back to extracting from entity_name
 *  when creative_name is missing (e.g. older rows). */
export function groupSnapshotsByCreative<T extends MinimalSnapshot>(
  snapshots: T[]
): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const s of snapshots) {
    const key =
      (s.creative_name && s.creative_name.length > 0)
        ? s.creative_name
        : extractCreativeName(s.entity_name as string | undefined);
    if (!key) continue;
    (out[key] ||= []).push(s);
  }
  return out;
}

/** Safe URL encoding for creative names (used in /creatives/[name] routes). */
export function encodeCreativeName(name: string): string {
  return encodeURIComponent(name);
}
export function decodeCreativeName(slug: string): string {
  try {
    return decodeURIComponent(slug);
  } catch {
    return slug;
  }
}
