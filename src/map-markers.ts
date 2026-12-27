import type { Shop } from './types';

export const mapMarkerKind = (shop: Pick<Shop, 'michelin'>) =>
  shop.michelin === 'bib_gourmand' ? 'bib_gourmand' : 'none';

// Fixed artwork shared by map pins and their legend; no user-provided markup.
export const mapMarkerIcons = {
  bib_gourmand:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="10" r="6"/><path d="m8 15-1 6 5-3 5 3-1-6M9 10l2 2 4-4"/></svg>',
  none: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 10h18c-1 7-5 10-9 10S4 17 3 10ZM8 6V3m4 3V2m4 4V3"/></svg>',
};
