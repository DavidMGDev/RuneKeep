import type { ReactNode } from 'react';

/** A domain card summary for the level-up picker + its carousel (#167). Shared, UI-agnostic shape. */
export interface DomainCardInfo {
  id: string;
  title: string;
  /** Absent on a homebrew card, which is drawn live by `custom` instead. */
  thumb?: { uri: string } | number;
  /** A homebrew domain card (v0.50.13), drawn live: it has no printed art. */
  custom?: ReactNode;
  /** Full-res card art (for the level-up carousel). */
  source?: { uri: string } | number;
  domain?: string;
  level?: number;
}
