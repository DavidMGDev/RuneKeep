import { useCallback, useRef, useState } from 'react';

import { PopupDialog } from '@/components/popup-dialog';
import { packNeedLine } from '@/lib/character-bundle';
import type { Expansion } from '@/lib/library';

/**
 * "This character depends on this expansion, do you want to import it?" (v0.50.15, owner).
 *
 * `ask` resolves true when the person takes the packs, false when they cancel, which imports nothing.
 * Render `dialog` somewhere in the screen.
 */
export function usePackPrompt(dm?: boolean) {
  const [asking, setAsking] = useState<{ packs: Expansion[]; who: string } | null>(null);
  const answer = useRef<(yes: boolean) => void>(() => {});
  const ask = useCallback(
    (packs: Expansion[], who: string) =>
      new Promise<boolean>((resolve) => {
        answer.current = resolve;
        setAsking({ packs, who });
      }),
    [],
  );
  const settle = (yes: boolean) => {
    setAsking(null);
    answer.current(yes);
  };
  const dialog = asking ? (
    <PopupDialog
      title={asking.packs.length === 1 ? 'This needs an expansion' : 'This needs expansions'}
      body={packNeedLine(asking.who, asking.packs)}
      confirmLabel="Import both"
      dm={dm}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
    />
  ) : null;
  return { ask, dialog, open: !!asking };
}
