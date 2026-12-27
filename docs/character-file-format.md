# The character file (`.rune`)

What Share writes for a character, as of v0.50.15. The code is `src/lib/rkp.ts` (envelope),
`src/lib/character-file.ts` (the character) and `src/lib/character-bundle.ts` (the expansions it carries).

## Shape

A UTF-8 JSON object:

```json
{
  "format": "rkp",
  "rkpVersion": 1,
  "kind": "character",
  "payload": { "schemaVersion": 1, "id": "…", "name": "…", "enabledExpansionIds": ["pyre"], "libraryCards": [ … ], … },
  "expansions": [ { "id": "pyre", "name": "Pyre", "version": 3, "author": "…", "description": "…", "createdAt": "…", "cards": [ … ] } ],
  "expansionsEnabled": ["pyre", "void"],
  "expansionsUsed": ["pyre"]
}
```

- `format` is `"rkp"` (readers also take `"rune"`), `rkpVersion` is 1, `kind` is `"character"`. The same envelope
  carries `"card"` and `"expansion"` files.
- `payload` is the whole character (`CharacterFile`), history and embedded images included. Two fields matter here:
  - `enabledExpansionIds`: the packs switched on while the character was made (written since v0.12.2).
  - `libraryCards`: copies of every homebrew card the character uses, so the sheet renders even with no pack at all.

## The expansion fields (v0.50.15)

- `expansions`: every homebrew pack the character needs, each one whole: the same object an expansion file's
  `payload` is (`id`, `name`, `author`, `description`, `version`, `createdAt`, `cards`, optional `campaign`). Images
  are embedded as data URIs. Pack ids are stable across versions; `version` is a whole number that goes up when a
  shared pack's content changed.
- `expansionsEnabled`: every pack id the character needs. It is the packs enabled when it was made, plus any pack it
  takes a card from (which covers characters made before `enabledExpansionIds` existed). A pack that was only switched
  on counts, even if nothing custom was chosen.
- `expansionsUsed`: the pack ids it really takes content from. Always a subset of `expansionsEnabled`; the difference
  is the packs that were only enabled.
- Official packs (`void`, `thevoid`) ship inside every copy of RuneKeep. They appear in the two id lists but never in
  `expansions`.

## Compatibility

- Additive only. The three fields sit beside `payload`, so an app that predates them reads the character and ignores
  them. A file without them is a character on its own, as before.
- A reader checks `expansionsEnabled` is an array before trusting any of the three, and validates each pack as it
  would an expansion file. A damaged pack makes the file unreadable rather than half-imported.

## Import rule in RuneKeep

Packs in `expansions` that are missing here, or installed at a lower `version`, must come in with the character. The
person is asked once ("depends on X, which is not in your library"). Yes installs those packs, then the character.
No imports nothing for that character.
