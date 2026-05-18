/**
 * Everflow paste parser.
 *
 * Format from Emilio's browser extension is one record per line:
 *   name,revenue,events
 * with some special marker lines:
 *   __OFFER__,<offer name>
 *   __TOTAL__,<revenue>,<events>
 *
 * The `name` column is the adset name as it appears in Everflow's tracking,
 * which mirrors the Meta adset name closely (sometimes with whitespace diffs).
 */

export interface EverflowRow {
  name: string;
  revenue: number;
  events: number;
}

export interface EverflowParseResult {
  offer: string | null;
  totalRevenue: number;
  totalEvents: number;
  rows: EverflowRow[];
}

function normalizeName(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function parseEverflow(raw: string): EverflowParseResult {
  const out: EverflowParseResult = {
    offer: null,
    totalRevenue: 0,
    totalEvents: 0,
    rows: [],
  };
  if (!raw) return out;

  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    const parts = line.split(',').map(p => p.trim());
    if (parts.length === 0) continue;
    const [a, b, c] = parts;

    if (a === '__OFFER__') {
      // Extension sends: __OFFER__,<name>,<offer_total_rev>,<offer_total_events>
      // The rev/events here are the offer's grand total — use as authoritative totals.
      out.offer = b || null;
      const offRev = Number(parts[2]);
      const offEv  = Number(parts[3]);
      if (Number.isFinite(offRev)) out.totalRevenue = offRev;
      if (Number.isFinite(offEv))  out.totalEvents  = offEv;
      continue;
    }
    if (a === '__TOTAL__') {
      out.totalRevenue = Number(b) || 0;
      out.totalEvents = Number(c) || 0;
      continue;
    }
    if (!a || parts.length < 3) continue;
    const rev = Number(b);
    const ev = Number(c);
    if (Number.isNaN(rev) && Number.isNaN(ev)) continue;
    out.rows.push({
      name: a,
      revenue: Number.isFinite(rev) ? rev : 0,
      events: Number.isFinite(ev) ? ev : 0,
    });
  }

  // Fallback: if neither __OFFER__ nor __TOTAL__ carried totals, derive from rows.
  if (out.totalRevenue === 0 && out.totalEvents === 0 && out.rows.length > 0) {
    out.totalRevenue = out.rows.reduce((s, r) => s + (r.revenue || 0), 0);
    out.totalEvents  = out.rows.reduce((s, r) => s + (r.events  || 0), 0);
  }

  return out;
}

export interface MatchedRow {
  adsetId: string;
  adsetName: string;
  revenue: number;
  events: number;
}

/** Match Everflow rows by adset name (case-insensitive, whitespace-collapsed). */
export function matchEverflowToAdsets(
  parsed: EverflowParseResult,
  adsets: Array<{ adset_id: string; adset_name: string }>,
): { matched: MatchedRow[]; unmatched: EverflowRow[] } {
  const byNorm = new Map<string, { id: string; name: string }>();
  for (const a of adsets) byNorm.set(normalizeName(a.adset_name), { id: a.adset_id, name: a.adset_name });

  const matched: MatchedRow[] = [];
  const unmatched: EverflowRow[] = [];
  for (const r of parsed.rows) {
    const hit = byNorm.get(normalizeName(r.name));
    if (hit) {
      matched.push({ adsetId: hit.id, adsetName: hit.name, revenue: r.revenue, events: r.events });
    } else {
      unmatched.push(r);
    }
  }
  return { matched, unmatched };
}
