import { buildEmojiMap } from './emoji';

const ALERT_RE = /^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/im;
const FOOTNOTE_REF_RE = /\[\^[^\]\s]+\]/;
const EMOJI_CANDIDATE_RE = /:([a-zA-Z0-9_+-]{2,}):/g;

export type GhOnlyFeature = 'alerts' | 'footnotes' | 'emoji';

// Scans raw markdown for GitHub-only syntax (the three extensions gated
// behind the GH Ext toggle - see render.ts). Single-tilde ~strikethrough~
// is deliberately not here: marked's GFM mode renders it with GH Ext off.
// Only meaningful to call when GH Ext is off: the point is telling a user
// "this document has syntax that isn't rendering right now," not
// describing what's already working.
export function detectGhOnlyFeatures(source: string): GhOnlyFeature[] {
  const found: GhOnlyFeature[] = [];
  if (ALERT_RE.test(source)) found.push('alerts');
  if (FOOTNOTE_REF_RE.test(source)) found.push('footnotes');

  // Emoji shortcodes: checked against the real gemoji name list rather
  // than a bare `:word:` regex, which would false-positive on plain text
  // like "time: 10:30 pm" or a URL fragment.
  const emojiMap = buildEmojiMap();
  for (const m of source.matchAll(EMOJI_CANDIDATE_RE)) {
    if (emojiMap[m[1]!]) {
      found.push('emoji');
      break;
    }
  }
  return found;
}

export const GH_FEATURE_LABELS: Record<GhOnlyFeature, string> = {
  alerts: 'alerts',
  footnotes: 'footnotes',
  emoji: 'emoji shortcodes',
};
