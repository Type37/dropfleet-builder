# Changelog

Long form, newest first. The short version is the What's New panel in the app.

TTCombat publishes no official changelog, so dated edition notes are my reading
of what changed between stats PDFs.

### 2026-12-09: Fewer lines

An audit measured every line each screen draws, desktop and phone, and
removed the ones spacing already does the job of.

- **Play mode.** Each card lost its lines under the header, Spikes and the
  orders, the box round the weapons table (and the launch table) inside the
  card, the line between ships of one group, and the line under the score
  header. 63 lines on the desktop Play screen down to 16, all card edges.
- **Phone ship screen.** No lines under the name, group size and stats, and
  no doubled line between the weapons table and Lore.
- **Interactive Rules.** Section headings (h3) lose their navy underline, so a
  chapter no longer opens with two stacked bars; the chapter bar stays.
- **Smaller.** Settings group titles, builder and ship popup section labels,
  calculator sub-headings, the lore text inside its box, and the phone footer's
  top line (it sat 8px under the last list row).

### 2026-12-09: TTCombat FAQ in Interactive Rules

- **FAQ chapter.** `data/rules-faq.json`, lifted by `scripts/extract-rules-faq.py`
  from `Dropfleet_Commander_FAQ_v1.4.1.pdf`: the 21 questions TTCombat marks as
  new to v1.4 (printed blue) whose answer the rulebook and cards don't already
  give, in TTCombat's own groups, after chapter 14 in Interactive Rules on
  desktop and mobile.
- **Errata half not added.** 116 of its 120 replacement texts are already word
  for word in the 2.4.1 rulebook the app reproduces.
- **Left out.** The 108 answers from earlier FAQ editions (printed green), every
  struck-through answer (three of them with no "r1.x" mark), the 3 product
  questions, 12 new answers the rulebook or a card already gives (modifiers,
  Atmosphere drag, Coherency, Crippled, Priority Target and others), and 7
  answers the 2.4.1 rulebook contradicts: forming and dividing Wings (8.3.2 to
  8.3.4), who allocates damage (7.3.5), Status tokens (14.2.27) and Shield saves
  (14.1.16). The JSON lists each left-out new answer with its reason.
- **For a person to settle.** 14.1.21 Reinforced Armour reads differently in the
  FAQ errata (criticals need 1 more) and the rulebook (criticals only on 3 above
  Lock). Same for a plain weapon, different for one that already crits early.

### 2026-12-09: End Round, objectives in Play mode, Overcharge in the side calculator

From the open issues.

- **End Round (#11).** `playEndRound` and `mPlayEndRound` cleared every
  Group's activation and never touched `round`, so the counter sat on 1 unless
  you pressed its plus. End Round now adds one, stopping at 6.
- **Objectives panel (#12).** The fleet's two Secondary Objectives show above
  the Groups in Play mode on desktop and mobile, name and full text. The bar
  folds to the names alone; the fold is remembered per device
  (`dfc_play_obj_folded`). A fleet with none chosen shows nothing.
- **Overcharge (#16).** The full calculator already had an Overcharging tick.
  The builder's side calculator shows roster weapons read-only, so an Overcharge
  gun could not be fired overcharged there. It now offers Overcharging, and
  Sustaining for Sustained Fire weapons, and prints the doubled Damage. In the
  full calculator, a greyed Overcharging tick explains that Overcharge must be
  ticked first.

### 2026-11-24: New Orleans crew

The New Orleans Strike Carrier's lore panel lists its permanent UCMF crew:
27 Admiralty Staff, 30 Colonial Marines (Ship Security Detail), 20 Fleet Air
Arm Aircrew and 123 Other Ship's Company. Any ship can carry a `crew` list
now, shown on desktop and mobile.

### 2026-11-24: Hull specs for most of the fleet

Length, beam, height and displacement now appear in the lore panel for 122
ships and sculpts, up from 13. The figures come from TTCombat's faction compendiums:
Combined_UCM_230818, Combined_Scourge_240402, Combined_Resistance_231215 and
Combined_PHR_231215. There is no Shaltari compendium, so Shaltari gains only
the Hyperyacht Aurorum. Frigates and smaller print length and displacement
only. Counts-as sculpts carry their own figures, shown in the desktop builder.

Two figures are left out. The block labelled Amazon sits on the Phalanx page
with battlecruiser numbers, and the Palatine's printed 22,331,000m³ exceeds its
own 585 by 188 by 127m box. Some others look copied between ships (Scipio and
Leonidas, Sisyphus and Achilles, Collins and Seneca) and stay as printed.

### 2026-11-22: Glaive presets in the calculator

The calculator's PHR Glaive presets still carried 2.3 stats: Energy Glaives
3 attacks at 3+, Glaive Lance 3 at 2+, and the Energy Glaive Battery that 2.4.1
took off the Romulus. They are now Energy Glaives (Pulse) and (Beam), Glaive
Lance (Pulse) and (Beam), and Energy Glaives (Beam, Cutting Power) for Gaius
Chau, encoded with `exportWeapon` and edited in place in both
`js/calc-data.js` and `scripts/calc-preset-tables.json`. Alt, Volley, Focused
and High Power have no calculator field. `test-calc-data.mjs` keeps Jafdy's
original Battery code for its reference matchup.

Also from the 2.4.1 diff: 14.1.6 Escort gains its closing full stop in the
wiki, the glossary, the scenario terms and the faction files, and
`scenario-civilian.js` takes the new Buckling sentence.

### 2026-11-21: TTCombat 2.4.1

TTCombat posted 2.4.1 on 19 November: the A5 rulebook 2.4.1, FAQ v1.4.1, Ship
Updates v1.4.1, and new UCM, PHR, Resistance, Bioficer and Fleet Space Stations
sheets (`_261119`). `auto-update.py` found no stat changes on the ordinary
cards. Everything below came from a text diff of each new file against the
4 November copy, and was copied in word for word.

- Rulebook: 3.1.2.1 Buckling, 5 Game Rounds (Activate Dropsites moves into the
  Asset Phase), 7.3.6 Crippled for the rest of the game, 8 and 8.1 Battalion
  Combat & Dropsite Activation, 8.1.1, 11.2.1 Collateral Damage, 14.2.17 High
  Power, 14.2.31 Anti Wing. Escort, the Shield Spike and the 6.3 note were
  already in from v532. `patch-rules-wiki.py` keeps the new Game Rounds table.
- UCM Mass Driver Volley, PHR Weapons Hack, Resistance Big Guns a' Blazing,
  Bioficer Esoteric Ammunition reworded, in the faction files and `ref/`.
- PHR Gaius Chau's Romulus: six Energy Glaives (Pulse)/(Beam) profiles replace
  the three Batteries, Cutting Power reworded, Burnthrough-2 added to its rules.
- Resistance Xerxes NL-9 Laser Turret Pair: Flash-1, Fusillade-1.
- Stations: Medium and Large Hardpoints add Weapons Control; Launch and Weapons
  Control add "Deployed Features may still be used." (`build-station-features.py`).
- Not changed: the calculator's PHR Energy Glaive presets, which predate the
  2.4 Pulse/Beam split for every PHR ship, not only the Romulus.

### 2026-11-15: Imminent, Backline and Staggered in the Mission Maker

Scenario Expansion 1 adds three deployment types but no table to roll them on,
so the generator's Approach picker gains them as picks 7 to 9 (`APP` in
`scenarios/dropfleet/generator/index.html`). Random still rolls the rulebook's
d6 Approach table. A picked mode applies to every player and renders with
`pubSE1`, the same round by round steps as the Scenario Reference. The generator
has no game size, so Staggered prints X with its size line. Shared links accept
`a7` to `a9`.

### 2026-11-08: Admiral abilities in Play mode, and photos of your models

AP per turn took the sum of every Admiral's Level. Rulebook 4.2.1: "only your
highest-level Admiral present on the table counts towards any rules that
specify one", so `updatePoints` now takes the highest effective Level (Command
Ship-X included) plus the one point every player generates (6.1). Reported by
RidelasTyren.

Play mode gets an Abilities button (and the Admiral's name on a group card opens
the same list). It renders `fleetAbilityGroups`, the list the printed sheet
uses. `getAdmiralAbilityInfo` (desktop) and `getAdmiralInfo` (mobile) now take
the fleet's faction: they read the builder's open fleet, which after a reload on
`#play/<id>` is not the fleet in Play mode, so a Famous Admiral's Abilities went
missing. Asked for by RazorWing.

Collection cards take a photo of your own model per ship class.
`js/ship-photos.js` keeps them in IndexedDB (`dfc_photos`), shrunk to a JPEG of
at most 900px a side, shared by both apps on the same origin. The desktop print
sheet uses the photo in place of the ship art in Cards and Big cards. Mobile's
print sheet has no art, so it has no photos either. Nothing syncs online.

### 2026-11-05: Space stations buy Features

Fleet_Space_Stations_261104 page 2: every station has some Features built in
and may or must buy more. `scripts/build-station-features.py` now writes all of
it: `stationArmaments` in `fleet-index.json` (Weapon Systems, four Structures,
eight Features, two Upgrades) and, on each faction station, `featurePicks`
{required, optional} read from its Hardpoints. It rewrites only the
`spaceStations` block of each faction file.

Picks, from the sheet: Medium 3, Large 4, Gatestation 1, Anchor 2 plus 1;
Defence Halo, Orbital Spire, Shuriken, Grand Station, Astrobotanical Outpost,
Hypershredder and Hypersummoner 1 optional. Generic stations were still on the
250828 sheet: Medium 55 to 45, Large 90 to 65, armaments "up to" instead of
"must take", and an upgrade may be one Feature. Defensive Garrison and Forward
Operating Base added (free, exclusive). Astrobotanical Lab text is the 2.4 one.

Both apps share one rule set: `stationArmamentSpec` returns armMax, featReq,
featOpt and upgradeCap; Features past featReq + featOpt spend an upgrade slot.
The warning asks for missing required Features instead of armaments. Desktop's
station list was dropping `featurePicks` when it copied station fields, and its
alerts did not refresh after a module change; both fixed. The "Choose its
armaments after adding it" caption is gone.

Checked by hand in both apps: Anchor (cap 3, warning clears at 2, 100 to 145),
Large (65, four Features 85, fifth Feature fills an upgrade, Lab fills the
other, Grid and a sixth Feature refused, Garrison blocks Deep Space Tracking,
155 total), mobile Anchor 115 with the fourth Feature refused.

### 2026-11-05: TTCombat's 5 November corrections

TTCombat re-uploaded nine files on 5 November under the same names: the 2.4
rulebook, FAQ v1.4, Ship Updates v1.4, Fleet Space Stations and the Bioficer,
Civilian, PHR, Resistance and UCM stats. `auto-update.py` picked up the card
weapon changes. The rest was read by hand from a text diff of each file
against the 4 November copy.

Rules. The new rulebook PDF only drops 7.4.5 Recall Launch. The other rules
fixes in TTCombat's list sit in FAQ v1.4 (Escort, Shield, 6.3 marked r1.4) or
in no file yet (Hangar Hull 5, the Inaccurate spelling). All six are in
`rules-wiki.json`. The Shield wording ("if at least one attack dice hits",
from the FAQ) is also in every Shaltari Shield-X entry, the shared rules, the
scenario glossary and the game summary. Escort's "you may assign" is in the
shared rules, the PHR and UCM escort ships and the scenario glossary.

UCM. Istanbul weapons renamed to UF-B-9000s Mass Driver (Anti-Ship) and
(Bombardment); the card reader split "Anti-Ship" over a line break and that
was fixed by hand. Havelock's Tip of the Spear drops the board edge option.

PHR. Heracles, Minos, Rhadamanthus, Octavius and Claudia Rhee's Heracles
broadsides are Calibre-H/C. The Brutus is a Pocket Battleship and its card
still says Calibre-H, so it keeps it. Antigonus takes the Agrippa's Holo
Interference Field text.

Resistance. Ark Lander points at 8.1.1 and lets the controller fire the
Dropsite's Scenario Feature weapons and launch its assets.

Bioficer. Fugue Lightvice Att 4, Cosmic Barb Stinger Reave-1, Binary and
Brutal Scythe Nodules Fusillade-2.

Space stations. Shaltari Gatestation, Grav Hook, Anchor and Shuriken
Signature 6" to 2". Shaltari stations had no Hardpoints line, so all four
gained theirs from the sheet. Grand Station, Astrobotanical Outpost and
Hypershredder Hardpoints rewritten. Station Features. New `scripts/build-station-features.py` writes the eight
Space Station Features (page 2 of the sheet) to `fleet-index.json` as
`stationFeatures`, and gives every faction station a rule per built-in
Feature named in its Hardpoints, with saves, Hull and effect. Stations that
may buy more get the whole list with points. Buying extra Features in the
picker is still the open station design item in `docs/2.4-RELEASE.md`.

Rearm on every faction's civilian resupply ship reads "affected by Rearm
once". Calculator presets: Bioficer Lightvice Attack 4, Battleship Scythe
Nodule Fusillade-2, Istanbul preset names follow the card.

### 2026-11-04: Genitor Tower no longer asks for a feature

The 2.4 change to `isFeatureCarrier` matched `(choose|must be assigned)
... Deployable Feature` anywhere in a rule. The Genitor Tower's own rule reads
"This Deployable Feature must be assigned to a Ship with the Porter special
rule", so it matched, showed the required picker and raised the missing
feature warning. Both apps now match "choose ... Deployable Feature" or
"this Ship must be assigned", so the subject has to be the ship.

Audited every ship in `fleet-data.json` and the six faction files whose rules
mention a Feature. 29 carriers keep the picker: Bioficer 5 (Gravitational Arc or
Ghost Orb Tower only), PHR 4, Resistance 5 (Actium and Salamis two slots), Scourge
3, Shaltari 6 (all two slots), UCM 6. No picker, correctly: Genitor Tower,
M-Type Barge (fixed Military Outpost), EX-7 Packet Runner (fixed Hangar), and
four ships whose weapons or rules only mention Features (Scion, Senator,
Retiarius, Lysander). No famous-admiral flagship is a carrier.

A pick saved on a Genitor Tower under the bug kept adding its cost. New
`dropStrayFeatures` (desktop on builder open, mobile on fleet open) removes a
pick from a ship that cannot carry one, or a second pick from a one-slot
carrier, and recalculates the ship's points. Checked in both apps with a planted
Gravitational Arc on a Genitor Tower (27 to 15 pts) and a second Ghost Orb Tower
on a Sluice (dropped, 168 pts kept). The Sluice still shows its required picker.

### 2026-11-04: Copied lists paste cleanly into Discord

`generateFleetText` (desktop) and `fleetToText` (mobile) wrote sub-items as
`    - name`. Discord reads an indented hyphen as a markdown list item and nests
each following one deeper, so an admiral's three abilities stepped across the
message. Sub-items (abilities, refits, hardpoints, features, station modules)
now use `    • name`, the same bullet as the ships, which Discord leaves as text.
Mobile's single-ship lines and both apps' station line gain the leading `• `
desktop's ship lines already had.

The text importer (both apps) never read that bullet on a single ship:
`SINGLE` kept "• Delhi Battleship" as the name, the lookup failed and the ship
was dropped, so a desktop list pasted back in lost every single ship. `SINGLE`
now takes an optional leading bullet. `NR_ADM` also accepts "Famous Admirals",
the heading both apps write, so the admiral comes back too. Checked by copying
a list from each app and importing it, the old mobile format, and a New
Recruit style list. Sub-items still do not import (features, refits); the
importer never read them.

### 2026-11-04: Every Feature Carrier checked on paper

All 30 carriers (the Genitor Tower and the eight two-slot ships included) were
printed with features in both apps: desktop Cards, Big cards and Table, mobile,
and the Unit Reference. 48 of 48 feature picks print. Fixes from that pass:

- **Mobile prints a mixed group in full.** Its print sheet drew one card per
  group from `g.ships[0]`. Neither app's pickers can mix setups in a group (they
  set every ship of a type at once), but the legacy payload-group merge in
  `loadFleets` can (two old Genitor Tower groups with different features), and
  so can a hand-edited import. Such a group now prints a card per setup, keyed
  as desktop's buckets are, instead of losing every pick but the first ship's.
- **Feature block last.** Cards printed the feature and its rules between the
  launch line and the ship's rules, so the two sets of rules ran together. The
  feature now closes the card in Cards and Big cards.
- **Aegis once per card.** A feature special whose rule the ship already has
  (New Dubai's Aegis-6 with an Aegis Platform's Aegis-4) is not printed again.
- **Unit Reference** no longer repeats the feature name ("Aegis Platform
  (+5 pts): ES 3+ KS 3+ Hull 4, Aegis-4").

### 2026-11-04: Every Deployable Feature checked on paper

All 18 features (UCM 3, PHR 3, Shaltari 3, Scourge 3, Resistance 3, Bioficer 2)
were printed on a carrier in both apps. Fixes from that pass:

- **Mobile printed no feature guns.** The Heavy Calibre Orbital Gun, Electrosurge
  Torus, Skybane Halo and Ghost Orb Tower now print each gun's Scan, Att, Lock,
  Dmg and specials on the feature line, after a semicolon, with the specials in
  the glossary. They range by Scan and have no arc, so they stay off the arc
  weapon table.
- **Doubled rules.** A feature card that carries its own copy of a rule (the
  Heavy Calibre Orbital Gun's Calibre-X and Critical-X) no longer also prints
  the rulebook's Calibre-H/C and Critical-2. Both apps.
- **Two features on one ship** (Actium, Salamis) print a line each on desktop,
  instead of one line joined by an interpunct.
- **"Scan -"** no longer prints for a mounted gun with no Scan, on the fleet
  sheet or the Unit Reference print.

### 2026-11-04: Deployable Features print in full

The desktop fleet sheet printed a chosen Deployable Feature as its name and
stats only, so "Aegis-4" and the Aegis Platform's own rule never reached the
paper. `shipCardHtml` now prints the feature's guns and launch on its line,
then its rules and every special it names (Aegis-4, Limited-4) right under it
in Cards and Big cards. Table layout and fleet-wide rules send them to the end
glossary, as with ship rules. The line drops the repeated name ("Aegis Platform,
ES 3+ KS 3+ Hull 4, Aegis-4").

A feature's loads now feed `allLaunchAssetNames`, so the Torpedo Platform's
Medium Torpedo gets a row in the launch asset table at the top of the sheet.
Mobile already printed feature rules; its print sheet now gives a feature's
loads their own launch table under the feature line (with Hull on the line too)
instead of a one-line "Launch Medium Torpedo (1, Limited-4)".

Checked in the preview with a Milwaukee carrying each platform: Cards, Big
cards and Table on desktop, and the mobile print sheet. Asked for by Padomay
on Discord.

### 2026-10-30: Unit Reference gets a Civilian Ships tab

The cross-faction Misc ships (18 of them, the civilian, mercenary and astrofauna
hulls any fleet can take) now sit in their own Civilian Ships tab after
Resistance, at `#units/civilian`, instead of repeating in all six faction tabs.
The Palatine Command Barge and the Kalium KNC-5 and KNC-12 are Resistance ships
flagged Misc, so they stay in their faction tabs. Only the Unit Reference
changed; the builder's ship picker still lists Misc ships per faction.

### 2026-10-24: TTCombat updates go in by themselves

The weekly watcher now does the whole job instead of opening an issue:

1. `scripts/auto-update.py` asks the downloads page what changed and downloads only
   those sheets, to a temporary folder. No PDFs are kept in the repo.
2. `scripts/card_reader.py` reads every ship card (table, rules, "…of the class"
   line, lore, picture) and `scripts/auto_ingest.py` compares it by ship name with
   `scripts/card-snapshots.json`, the previous edition's cards as text (214 KB for
   all 346 cards). Unchanged cards are skipped; changed ones update only the fields
   that moved; new ones are built whole, with art, when every keyword on them is
   already known (our data or the rulebook's chapter 14).
3. Cards it cannot settle (a new keyword, an ability box it does not model, a rule
   that reads like list building) go to Claude Sonnet one page at a time
   (`docs/AUTO-INGEST.md`). The gate then re-runs the downloads scan, the card audit,
   the mirror check and the tests; only passing work is committed, and Pages deploys
   it. An email goes out only when that fails or Claude writes `NEEDS_JET.md`.

Replayed against the last five releases that were integrated by hand (Civilian
261001, UCM and PHR 260828, Shaltari and Bioficer 260925), it produced the same
ships with no Claude needed; the only differences are TTCombat's own spellings
(Frances/Francis, an em dash) and rule page references the hand versions left out.

`build-civilian-ships.py` now reads the ship order, pages and pictures from the PDF,
so a new Civilian sheet needs no edits. Both apps' menus show "Updated <month> with
<file>", which opens What's New. The 47 one-off ingest and fix scripts this replaces
are removed; git history keeps them.

### 2026-10-24: Civilian Ships 261001, the PSC Interdictor

The weekly scan (#14) found `Civilian_Ships_Scenarios_261001.pdf` replacing 260901.
Diffing the text page by page gives one new card and one cosmetic change; every
other page only moved down one.

  p10  PSC Interdictor, 48 pts, L, groups 2-4, Rare. Mercenary, so it is stored in
       all six faction files with `additional: true`, after the MK Mass Transporters.
  p6   MK Mass Transporter's BS column prints "-" instead of "N/A".

Boardable is dropped from the Interdictor's Special column like every other
civilian hull. Crippling-Navigation Offline applies only on Weapons Free, so it
stays in the UF-2800i rule text rather than the weapon's Special column. Nothing
about it changes what is legal to take beyond Rare, which `isRare` already enforces.

The new sheet carries higher-resolution pictures of the five Scenario Only ships;
`build-civilian-ships.py` now reads 261001 (page and image numbers updated) and the
Civilian Ship picker has 21 ships. fleet-index ship counts recomputed (Bioficer and
Shaltari were one low). Ingest: `scripts/add-civilian-261001.py`.

### 2026-09-28: Francis Mendoza, for good this time

TTCombat's Shopify CDN serves two different files under the one UCM 260828 URL
(`?v=1787908175`), depending on which edge answers. Repeated HEADs return
20083785 or 20083776 bytes. The 20083785 copy was built 2026-08-28 and says
"Frances" on p44; the 20083776 copy was built 2026-09-01 and says "Francis".
Page 44 (name and lore) is the only text difference. The 2026-09-25 switch back
to "Frances" was read from the stale edge, so this restores "Francis".

`SHIP_ART_SPECIAL` in both apps now maps "Francis Mendoza" to `frances.webp`, so
the Flying Dutchman keeps its art under either spelling. The files manifest
records the stale size under `stale_bytes`, so the weekly scan stops flapping
between the two edges; `scan-dfc-files.py` ignores a Content-Length listed there.

New `scripts/cdn_fetch.py` downloads a URL four times and keeps the copy with the
latest PDF `/CreationDate`, so one unlucky download can no longer walk the data
backwards. `audit-cards.py` uses it for the weekly card check, and it runs by
hand as `python scripts/cdn_fetch.py URL DEST` when integrating an edition.

### 2026-09-25: Sign in with Discord

Fleet Sync gained a Discord sign-in. Discord issues no OpenID id_token, so
Firebase Auth cannot take it directly; a Cloudflare Worker
(`worker/discord-sync`, live at dfc-discord-sync.discord-sync.workers.dev) does
the OAuth code exchange and returns HMAC(SYNC_SECRET, discord id) as a
letters-only sync key. That key names a `/sync` document exactly like a six-word
Sync Token does, so the merge engine and Firestore rules are unchanged. The app
asks Discord for `identify` only (name and avatar) and revokes the access token
straight after reading it. Setup and the never-change-SYNC_SECRET warning are in
`docs/AUTH-SETUP.md`.

A device that was on a Sync Token when it signs in with Discord keeps that
token linked (`dfc_sync_linked`) and syncs both documents every time, so
token-only devices and Discord devices converge on one list instead of
splitting. A linked copy deleted elsewhere drops the link rather than being
recreated; "Delete online copy" removes both. Covered by
`scripts/test-fleet-sync-discord.mjs` (27 multi-device checks, 73 total).

### 2026-09-25: Seti the Kinslayer, Aeon, Frances Mendoza

TTCombat published Shaltari and Bioficer Combined Fleet Stats 260925 and re-uploaded
UCM 260828 in place again. A page-by-page diff against the editions they replace
found three changes:

- Shaltari p37: new Hero, **Seti the Kinslayer - Spear of Anubis** (170 pts, M).
  Ancient Thermal Lance Cannon, Dropships 2 (Limited-2), Torpedoes 2 (Limited-4),
  Seti Alpha Strike.
- Bioficer p46: new Hero, **Aeon - The Ring Ship** (175 pts, M). Genitor Bomblets,
  Fighters & Bombers 5, Summoning. The five Feature Carriers now say
  "Gravitational Arc" instead of "Gravitational Lens", which is what the app
  already used.
- UCM p44: the captain is "Frances Mendoza" again (the 2026-09-12 re-upload had
  changed it to "Francis"). That rename had also unhooked the ship's art, hiding it
  from the picker when "Additional ships" was off; the revert restores it.

Separately, mobile's art list was missing twelve Bioficer slugs desktop had (Sluice,
Source, Syntax, Synthesis, Sierra, Shade, Anode and the cells), so those ships were
hidden on phones. Added. Ingest script: `scripts/add-260925-content.py`.

### 2026-09-21: Phone menu scrolls

The mobile action sheet (the gear's Settings menu, and every overflow menu) had
no max-height and no scrolling list. Taller than the screen, it sat with its top
above the viewport, and because the item list never scrolled its `scrollTop`
was always 0, so the swipe-to-dismiss handler took every drag: pulling down to
reach Sync Fleets Online dragged the sheet, which snapped back or closed.

The sheet is now capped at the screen height and its item list scrolls inside
it. The swipe handler reads the scroll position of whatever actually scrolls
between the finger and the sheet (the rule sheet scrolls itself, not its body,
so it had the same fault), and a drag that starts upward is left to the browser
as a scroll. The list opens at the top every time.

### 2026-09-19: Copied list shows group points, not per-model points

`generateFleetText` (desktop) and `fleetToText` (mobile) printed each profile
line as `2x Kyiv [60 pts]`, the cost of one ship, while every other total in the
list is a group or section total. Readers of a pasted list took the bracket as
the line's cost and under-counted. Multi-ship lines now print `count * points`,
so two Kyivs read `120 pts`. Single-ship lines are unchanged.

Reported by devil dodge on Discord.

### 2026-09-14: Shaltari battlecruiser models

The Sapphire, Ruby, Goethite and Hematite get a `models` list like the UCM
battlecruisers: Plastic (`shaltari-battlecruisers-copy`) and Resin (direct)
(`shaltari-battlecruisers`). Both kits build "one of either Ruby or Sapphire" and
"one of either Goethite or Hematite". The Adamant/Palladium alt-sculpt link on
the Sapphire and Ruby is gone: `shaltari-adamant-exclusive` returns 404.

Goethite and Hematite get resin sculpt art (`goethite_resin.webp`,
`hematite_resin.webp`), cut out of TTCombat's photos on the resin kit's product
page. The resin Sapphire and Ruby are the same sculpt as the plastic ones, so
they get none.

### 2026-09-14: Feature Carrier filter

Add Group gets a Feature Carrier chip in both apps (Lou Branch's request). It
matches any rule whose name starts "Feature Carrier", so the M-Type Barge's
"Feature Carrier (Outpost)" and the EX-7 Packet Runner count too, not only the
ships that choose a feature. Like the other chips it only shows when the faction
has a match.

### 2026-09-14: A famous admiral's flagship is a group

Three bugs, all from the same place: the flagship is stored on the admiral, not
in `fleet.battleGroups`, so anything that walked battleGroups alone missed it.

`countableGroups` and the per-class tally chips now add a stand-in group per
famous flagship (`flagshipGroups`, both apps), so Helena of Asgard's Pompeius
reads as the third Heavy group and counts against the game-size cap.

The desktop app looked a famous admiral up by `shipKey`; the phone app writes the
same id as `admiralId` and leaves shipKey unset. A fleet that had been through the
phone app therefore lost its flagship here: gone from the group list and gone from
the printed and exported sheet, with the admiral still listed. `loadFleets` now
resolves either id against the famous table and fills in `shipKey`.

AP per turn was the sum of admiral Levels. Rulebook 6.1: "Players generate one
Ability Point plus an amount equal to their Admiral's Level." The base point is
per player, so it is added once.

### 2026-09-14: BSData cross-check removed from the weekly scan

The scan is three tripwires now, not four. `compare-bsdata.py` is deleted and its
step is gone from `.github/workflows/dfc-files-scan.yml`. It compared our ships
against the BSData community catalogues, which transcribe the same PDFs by hand,
so every finding was really a question about someone else's transcription. The
useful ones it caught, `audit-cards.py` catches too, and that one reads the actual
card. Its last finding, Frances Mendoza on 2026-09-14, was a duplicate of the card
audit's. README keeps the BSData credit: the original stat import came from there.

### 2026-09-13: No WarLore footer on phones

Jet's call: the shared WarLore footer is gone from the phone app (`mobile/index.html`
no longer loads `footer.js`; `.m-bottom-clear` keeps the credits clear of the Create
Fleet bar) and hidden on the desktop app at 768px and below.

### 2026-09-13: Unit Reference card preview

The home screen's Unit Reference card has a hover screenshot
(`assets/screens/unit-reference.webp`, from `scripts/gen-landing-previews.py`).

### 2026-09-13: Scenario Generator Location

A rolled scenario now names where it is fought. `scenarios/dropfleet/scenario-locations.js`
holds 37 places from TTCombat's Commander Universe lore books (Commander Universe
Lore Primer, Reconquest Primers 1 and 2, Zone Primer). Dropfleet is fought in
space, so every place is orbital: planetary orbits, moons, stations, outer markers
and void battles, never a city or other ground site. They cover the Solar system
(Earth Orbit, the Hole over North America, the Moon, Mars, Foundry Prime, Europa,
Ganymede, Callisto, Saturn's moons), every Cradle World system, the Colonies,
Vega IV and Caeruleum Prime. Each has a short summary written from the books, not
copied, with its page cited in `src`. Dates give the year only.

The Generator rolls a place with every scenario and shows it last on the card,
under a select of every place grouped by system. It is the first thing cut from a
printout: if the Location would add a page, it doesn't print. The Location checkbox beside
Competitive turns it off (remembered per device). The place prints in the
section heading, and the Share Link carries it (`x<id>` after the player count),
so a shared scenario opens at the same place.

### 2026-09-13: Scenario printouts match the screen

Printed scenario pages (the Scenario References and a rolled scenario from the
Generator) now use the screen's type system, scaled to paper. A print block at
the end of `scenarios/dropfleet/scenario-card.css` sets `--pfs-*` tokens: body
9pt, and Title 20.25pt, H1 15.75pt, H2 11.25pt, labels 7.875pt, the same
36/28/20/16/14 ratios as the screen. Same faces, weights and caps: Title Roboto
Slab 800 capitals, H1 Roboto Slab 600, H2 Jost 600 on the gold highlighter
(red and blue highlighters for each side), H3 Jost 600 run in, body Jost 400.
Highlighters and banded fills print with `print-color-adjust: exact`.

The print sheet rules win where they differ from the screen: table labels, the
Standard Scoring "Rounds 4 & 6" note and KS saves print black, not grey; the
players box, Variant button and weapon rule chips print as plain text; the
weapon list and ship stat grid drop their hairlines and coloured accent bars
for banded fills. `shell.css` prints the page ground white, which removes a
beige block that printed under short second pages.

The Generator's own print block is now layout only. It sets an 8pt body on the
same ratios so a typical roll stays on one letter landscape page; a long roll
(Extract with Secure Comms Array) continues on a second page, with sections,
tables, the map and headings kept whole. The References page prints with 3mm
margins, as the Generator does. Print Features Reference still hides the
reference tables.

### 2026-09-13: Unit Reference on the phone app

Two new screens in `mobile/`: `screen-units` (faction chips with icons,
weight-class chips, search, a section per class) and `screen-unit-detail`,
reached from Settings under Interactive Rules and from `#units`,
`#units/<faction>`, `#units/<faction>/<ship>` links (a phone opening the desktop
route is bounced to `/mobile/` with the hash). Slugs are built in the same
order as desktop, so one link opens the same ship on both.

Reuse rather than new renderers: rows are the ship picker's (`pickerRowHtml`,
extracted from `renderShipPicker`, with a `ref` argument) and the station
picker's (`stationRowHtml`); a ship is `flagshipShipCard` (now taking a faction,
a title suffix and a body slot) plus the loadout options (`loadoutOptionSheet`),
`renderSystemsPicker` read-only, the Deployable Features (`featureOptionHtml`,
extracted from the group screen) and the Ship Rules; a flagship adds its
admiral's Abilities (`abilityCardHtml`, extracted from the admiral screen); a
station is `stationBodyHtml`, extracted from `renderStationDetail`, with
`renderStationArmamentPicker` read-only. The ··· menu's Export PDF builds the
faction into `#print-root` with the fleet sheet's `printWeaponTable`,
`printLaunchTable` and glossary; `beforeprint` builds it on these screens.

### 2026-09-13: Unit Reference prints a whole faction (desktop)

Print on the Unit Reference goes through the fleet sheet's own print preview
and `#print-container` (`unitsOnScreen()` / `sheetPrintHTML()` pick the sheet;
Layout, Abilities and Secondary objectives are hidden for it, Paper, Colour
and Rules text stay). `unitsPrintHTML()` builds the same `print-fleet` header,
`dp-group` cards packed two-up by `packPrintColumns`, `renderLaunchAssetReference`
and glossary as the fleet sheet, with the fleet sheet's rule span and `-X`
collapse hoisted out of `buildFullPrintHTML` so both share them
(`printRuleSpan`, `collapsePrintGloss`). Loadout-option weapons join the weapon
table with their loadout and price (`dpWeaponTable` reads an optional `note`).
Hardpoint lists, Deployable Features and Space Station Armaments print once
after the cards. It prints what is on screen, so search and the weight-class
chip narrow it. Resistance: 75 cards, 22 A4 pages.

### 2026-09-13: Unit Reference (desktop)

New `#units` screen, modelled on the Dropzone army builder's Unit Reference:
faction tabs, a search box, weight-class chips and a heading per class (Light,
Medium, Heavy, Colossal, Payload, then Space Stations, the picker's own
buckets and order, cheapest first). Home-screen card beside Interactive Rules.
Routes `#units`, `#units/<faction>`, `#units/<faction>/<ship>`; a ship's slug
is its name, a flagship's is its admiral's name.

Nothing is rendered twice. The grid is the ship picker's card
(`renderShipSelectCard` with a `ref` argument: no Add button, no fleet
checks) and a ship opens the picker's ship card (`openShipDetail` with `ref`),
which adds the launch table, every loadout option's weapons, launch and gained
rules, the hardpoint list (`renderSystemsPicker` read-only), the Deployable
Features list (`renderFeatureCarrierBlock` read-only), the Ship Rules text and
`renderShipRulesGlossary` over every option. Stations use the builder's stat
grid, weapon rows, launch table and the armament picker read-only. Flagships
are the famous admirals' own profiles from `admirals[].flagship`, never the
line ship. Misc ships show with the picker's Misc tag. Verified all six
factions, a flagship (Magellan, 570 pts), a Feature Carrier (Actium), a
modular hull (Cruiser) and the generic and faction stations; no sideways
scroll at 320, 393 and 700 px.

### 2026-09-13: Scenario refs match the Dropzone layout

Game sizes two by two with their points on one line, on a row under the Players
selector. A Variant's weapon list in a narrow column wraps names by word and puts
Special chips on their own line (they were clipped). The WarLore footer now closes
the Dropfleet scenario pages, as it does on Dropzone's, and the credits footer stays
at the bottom of the screen until it arrives.

### 2026-09-13: Game size switch where size changes the rules

Every scenario using Staggered Deployment (15 of them) gets the game size switch,
which now includes Reconquest (3001+ pts). Staggered's steps show X for the chosen
size (Skirmish 1, Clash 2, Battle 3; Reconquest keeps X) and its X line marks
that size.

### 2026-09-13: Round-by-round deployment steps

Imminent, Backline and Staggered Deployment (Scenario Expansion 1) show as
Round 1 / Round 2+ / Round 3+ steps on the scenario pages, on Jet's call: every
condition of the book's paragraph kept, tonnage letters written out (L Light,
M Medium, H Heavy, C Colossal), and Staggered's X by game size.

### 2026-09-13: Civilian Ship picker

Scenarios that name a Civilian Ship show the Princess Liner (Civilian Ships &
Scenarios, page 2: the scenarios were designed with it in mind, and any Civilian
Ship can stand in). A select swaps in any of the 20, remembered per device. The five
Scenario Only ships (L-Type Barge, Nirvana, Precedent One, Affluence Liner,
Princess Liner) come from the PDF with their pictures; the other 15 from the fleet
data. `scripts/build-civilian-ships.py` writes `scenarios/dropfleet/scenario-civilian.js`.
On phones, weapon Special chips wrap instead of running off the card.

### 2026-09-13: Generator Print and Share buttons, Print Features Reference

Print and Share Link to This Scenario are icon plus word buttons. A Print
Features Reference checkbox (on by default, remembered per device) prints or
leaves off the Features Added and Dropsite Reference tables.

### 2026-09-13: Scenario Generator Share Link

A Share Link button beside Print and Save Image. The address carries the five
results and the player count (`#d2a3l4v5o6p3`), so a shared link opens the same
scenario instead of rolling a new one.

### 2026-09-13: Game Summary link on the rules

The top of Interactive Rules (desktop and phone) links to Andrew Yep's Game
Summary (`assets/rules/game-summary-dfc.pdf`).

### 2026-09-13: Score sheet VP animation

Scenario score sheets: when a player's VP goes up, their total pops and +VP
rises from the button you pressed. Off with reduced motion
(`scenarios/shared/score.js`, ed2cfc9).

### 2026-09-13: Rules Reference renamed Interactive Rules

The rulebook screen (home-screen card, desktop topbar, phone app bar and
Settings entry) is now called Interactive Rules, and older notes that called it
How to Play follow suit. New link-preview entry page at `/interactive-rules/`;
the old `/rules/` entry page and the `#rules` route still work. A phone that
opens `#rules` or `#rules/<id>` (bounced to `/mobile/`) now lands on the rules
screen instead of the fleet list. Landing preview image renamed
`assets/screens/interactive-rules.webp`, notes moved to
`docs/interactive-rules-notes.md`, OG image title regenerated.

### 2026-09-13: Print preview Abilities names no longer clipped

The narrow-screen launch-table reflow in the desktop print preview also caught
the Abilities table (it shares `.launch-ref-table`), turning its rows into a
grid under a spanning group label, so names like "Brace for Impact" were cut
off against their AP cost. The reflow now skips `.dp-abilities-table`; names
wrap and rows grow. Checked 320 to 1280px on screen; print media unchanged.

### 2026-09-13: No horizontal scrolling on the desktop app, scenarios and references

Audited the desktop app (landing, fleets, Collection, all six builders, every
modal, print preview in all four layouts, play mode, Combat Calculator, How to
Play), the scenario list and views, the generator and the quick references at
320 to 1280px. Fixes, all reflow: long unbroken fleet and group names wrap;
the builder's sticky tallies bar bled past the panel at phone padding; the
ship picker grid and category tabs, the admiral card row, the ship-detail art
(320px minimum), play-mode weapon tables (340px minimum) and launch tables now
shrink or wrap; the Interactive Rules chapter list wraps instead of a sideways strip;
the print preview trims its padding on a phone; the scenario list (360px column
minimum in `scenarios/shared/shell.css`) and scenario ship grid cap their
minimums; the six quick references reflow their letter-size sheet on screen
(print unchanged).

### 2026-09-13: No horizontal scrolling on the phone app

Audited every mobile screen, sheet and modal (six Fast Play fleets with long
names, admirals, stations, play mode expanded, Collection per faction, How to
Play) at 320 to 1280px. The page itself never scrolled sideways; four inner
containers did and now reflow in `mobile/css/mobile.css`: `.chip-row` and
`.filter-row` (ship picker filters) and `.coll-fac-tabs` wrap, and the How to
Play tables fit: cells tighten to 4px side padding, headers lose their wide
tracking, and `overflow-wrap: anywhere` only catches a stray long string. The
8-column Feature weapons table is the one that could not fit a phone without
breaking words, so `mTable` gives every cell a `data-label` and tables of 8+
columns (`.rules-table-stack`) stack into label/value rows below 480px.
`body { overflow-x: hidden }` stays only to hide the slide transitions' brief
translateX; the audit ran with it switched off and found nothing to mask.

### 2026-09-13: Sticky credits footer on the phone fleet list

`.m-footer` in `mobile/css/mobile.css` is `position: sticky`, `bottom` = the fixed
Create Fleet bar's 156px, with tighter padding, so it rides above the bar and
settles above the WarLore footer at the end. Also fixes the bar itself: `.screen`'s
`will-change: transform` made it the containing block for `position: fixed`, so on
a long fleet list the Create Fleet bar sat at the end of the screen. The resting
fleet list now drops the hint. Cache `dfc-cache-v484`.

### 2026-09-13: WarLore footer on the phone app

`mobile/index.html` loads the shared footer (`type37.github.io/warlore-footer/footer.js`,
`data-current="dropfleet"`) into a `[data-warlore-footer]` host inside
`#screen-fleet-list`, below the credits footer. Screens are shown and hidden with
`display`, so the footer only exists on the fleet list. The host carries the
160px clearance for the fixed Create Fleet bar that the credits footer used to
carry. Cache `dfc-cache-v483`.

### 2026-09-13: 1st edition scenarios converted to the current edition

Replaces the verbatim older-edition pages of 2026-09-12. Eleven scenarios in
`scenarios/dropfleet/scenario-legacy.js` now use the normal scenario fields, so
the page explains Deployment, Scoring and Scenery as for any other scenario:
The Ancient Relic, Resistance Spearhead, Heavy Convoy, Monitoring the Situation,
and the Core Scenarios' Take & Hold, Mixed Engagement, Erupting Battlefront,
Station Assault, Grid Control, Power Grab and Defence Relay. The term mapping
(Clusters to Cities with the identical Standard Scoring table, Sectors to
Features, Critical Locations to 6" Focal Points as TTCombat's own Moonshot does,
Column/Rapid Response to Staggered, Battleline to Close) is written out at the
top of that file, read from `Desktop_Dropfleet_Rulebook_1.2.pdf`. Removed because
TTCombat already converted them: Moonshot, the three Princess Liner scenarios
(Civilian Ships & Scenarios). The Tournament Pack 2017 group is gone too.

Maps are redrawn in `scripts/draw-rulebook-maps.js`. Features sit on the City dot
they replace. Dropsites the 1st edition map marks for Clash and Battle (or Battle
only) sit in `data-size` layers; converted scenarios with `sizes:true` get a
Skirmish / Clash / Battle switch (`dfc-scenario-size`, shared by every scenario)
that hides them, map and hover spots alike. `converted:true` puts "From 1st
edition" in the index's Converted column. Each map was checked side by side against
its 1st edition page by three independent reviews (`drafts/conversion-compare/`).
The Automated Dreadnought card follows the Ether Drake's: ES 3+ KS 4+ BS 5+ from
current Hull 15 Heavy ships, Particle to Core, Scald to Scald-1.

### 2026-09-13: Packed print columns, rulebook section numbers, sticky credits footer

**Packing** (`packPrintColumns`, desktop Cards): groups are measured and cut into
explicit pages (`.dp-page`, `break-before: page`, a matching `--pp-push` top
margin on screen). A page is one ordered run split into left and right at the
most even cut that fits both columns; when the next group will not fit, the
tallest later group of the same weight class that does takes the gap. A group
taller than a page gets one to itself. The print container is laid out off
screen at the printed width and 10pt to measure; the preview surface is 10pt
too. Checked by printToPDF: a 3x PHR Fast Play fleet fills four A4 pages.

**Section numbers**: `sharedRules` in `data/fleet-index.json` gains `section`,
each confirmed against the numbered heading in the 2.3.1 rulebook PDF (60 of
60 glossary rules). Close Protection is 8.3.3.1. Reinforced Armour is printed
in the book as 14.1.221 (the next heading is 14.1.22, nothing is 14.1.21) and
is kept as printed. Payload/Porter map to 14.1.11/14.1.12 for S and L only.
Faction-only rules have no section. The print sheet's `p.N` after the name is
replaced by the section at the end of the text, both apps.

**Footer**: `.game-info-footer` is `position: sticky; bottom: 0` off the builder.

### 2026-09-13: Printed Abilities table groups named down the side

Both apps. The group heading rows (`dp-abil-grouprow` / `pr-abil-group`) are
gone: each group's first row carries a `th` with `rowspan` = its row count,
the label set bottom-to-top (`writing-mode: vertical-rl` + 180deg), a rule
right of it and above each group after the first. The "Abilities" section
title is dropped on both sheets.

### 2026-09-13: Crit values on every printed sheet

`weaponCritOn` (Lock + 2, rulebook 7.3.4, only for Penetrator / Critical /
Crippling / Reave / Impel / Burnthrough) was wired into the Cards and Big cards
weapon table but not the Table (roster) layout, the launch asset reference,
the builder's launch table, or any of the mobile print tables. All of those
now show it. Launch assets count a crit rule on the asset or on its bay
(`critOnFor`). Mobile has its own copy of the helper.

### 2026-09-12: Older-edition scenarios on the Scenario Reference

Twenty more scenarios, each with its map, from TTCombat's "Scenarios (Unsupported)"
downloads: The Ancient Relic (`Automated_Dreadnought.pdf`), the three Princess
Liner scenarios (`Princess_Liner_Scenarios.pdf`, newly downloaded), the three
Advent scenarios, the eight 1st-edition Core Scenarios, and the Tournament Pack
2017's five plus its setup and scoring rules. The Tournament Pack prints its
scenarios as pictures, so that text is transcribed by eye; its maps and its
Moonshot Kill Points table (500+/750+/1000+) differ from the Core Scenarios PDF
(600+/760+/1000+), so both are kept. Data lives in
`scenarios/dropfleet/scenario-legacy.js`, following Dragonslayer's `sections`
model (verbatim, typos kept, no current-rulebook explanations, no rounds 4 and 6
scoring). The Automated Dreadnought and Princess Cruise Liner get ship cards with
their page's art; the Princess Liner maps show that PDF's map key. Maps and art:
`scripts/extract-legacy-scenario-maps.py`.

### 2026-09-12: UCM 260828 silent re-upload, Francis Mendoza

TTCombat overwrote `UCM_Combined_Fleet_Stats_260828.pdf` in place (same name,
9 bytes smaller). Only page 44 changed: "Frances Mendoza" is now "Francis
Mendoza" in the Flying Dutchman title and lore. Fixed in `faction-ucm.json`,
`fleet-data.json` and `add-260828-content.py`; manifest rebaselined.

### 2026-09-12: Dropzone switch on the generator, added and removed

A Dropfleet/Dropzone switch on the generator pointed at a Dropzone scenario
generator built on a d66 chart. The Dropzone rulebook has no such chart and no
random setup (players choose the Scenario, 3.3), so both came out the same day.
Dropzone keeps its Scenario Reference, still linked from the reference switch.

### 2026-09-12: Dragonslayer moved to the current edition

On Jet's call, Dragonslayer is no longer shown verbatim: its old-edition terms are mapped
to the current rulebook's. Rapid Response from opposing edges became both players Close
from opposite edges (12.1.1 Line, 12.1.2). 6 turns became the standard 6 rounds (12.1).
2-5 Fine / 4-6 Dense debris became 2-5 Micrometeor Clouds and 4-6 Dense Fields, the counts
Shock And Yaw prints (12.2); nothing states Fine became Micrometeor Cloud, so that is a
judgement. Medium Clusters became Medium Space Stations under Standard Scoring (12.1.5).
The end of the roundup phase became the End Phase's Cleanup step (9.3), and "activated second"
became 2nd initiative (6.3). The Mass Driver and Laser Armaments come from
Fleet_Space_Stations_250828.pdf page 2. The Drake's rules use current terms (Crippling
Effect 7.3.6, explodes 7.3.7, criticals 7.3.3, Regenerate-2 from 13.1). Its stat line
has no current source, so Jet approved these (2026-09-12): ES 3+, KS 3+, BS 5+ (the
saves of the Bioficer Battleships, the current Heavy ships with Hull 17); PD dropped (no
current stat; Dragonscale Armour already ignores Bombers); both Dragon's Breath
weapons E; Flash-1 and Scald-1. The page carries Jet's own note that it was converted
from 1st edition.

### 2026-09-12: Dragonslayer scenario and the Ether Drake

From `Rules-Mechanics-PDFs/Ether_Drake.pdf`. A new "The Ether Drake" group on the
Scenario Reference index. The PDF is an older-edition page (Armour and PD, Rapid
Response, Medium Clusters), so the scenario carries its own headings in `sections`
and `renderScenario` skips the current rulebook's deployment, scoring, scenery and
Dropsite explanations for it. The Drake's card (`SCN_LEVIATHANS`) keeps the page's
columns. Text is verbatim, typos included ("containue", "One both"). Regenerate (2)
is named on the page but not defined there, so it has no text. Map and art pulled
from the PDF's embedded images (`assets/scenarios/dropfleet/dragonslayer.webp`,
`assets/art/ether_drake.webp`).

### 2026-09-12: Lore gets hull Length and Displacement

New optional `specs: {length, displacement}` on a ship in the faction JSON, shown
under Namesake in the lore section on desktop (card + detail pane) and mobile.
Filled for three Resistance ships from their spec cards: Armstrong Destroyer
(651m, 13,058,000m³), Aldrin Colony Ship (651m, 11,745,000m³), Collins Support
Carrier (470m, 3,441,000m³). Shaltari Helium Voidflyer (504m, 1,628,000m³). PHR Harpocrates Guerrilla Lighter
(429m, 1,854,000m³). Scourge Hiruko Boarding Cutter
(454m, 1,800,000m³). Resistance Seneca Detonator (470m, 3,441,000m³), Newton
Kill-Sat (643m, 4,245,000m³), Galileo Orbital Telescope (468m, 3,775,000m³).
Pungari Thresher Hive Ship, in every faction file (741m, Beam 387m, Height 388m,
21,166m³ as printed on its card); `specs` also takes optional `beam` and `height`.

### 2026-09-12: Desktop fleets would not open

`6427e8e` removed the Dropzone Scenarios landing card but left its extra `</div>`,
which closed `#app` right after the landing section. Every other view fell outside
`#app`, so `showView`'s `#app > section` hide loop never hid the fleet list and the
builder rendered below it, off screen.

### 2026-09-12: Interactive Rules, four flattened tables rebuilt

The rulebook extractor recovers a table only where the PDF draws a ruled grid.
Four tables have none, so they came through as stranded column heads (captions)
and loose paragraphs, sometimes with the columns interleaved. `scripts/patch-rules-wiki.py`
now rebuilds them, verbatim, from those same strings, checked against the source
page so nothing is invented:

- **4.2 Tonnage / Restriction** (page 12) — Light, Heavy, Colossal.
- **4.2.1.1 Cost / Effect** (page 13) — the four Core Abilities; the bold Ability
  names are kept.
- **5 Game Rounds** (page 14) — the four phases and their steps, one column each.
- **7.4.1 Type / Target / Range** (page 20) — the four Battalion delivery Assets.

Re-run after `extract-rules-wiki.py`; the patch is idempotent and refuses to run
if the source strings it expects are no longer there. Both apps render these from
the shared `data/rules-wiki.json`, so no app-code change was needed.

### 2026-09-12: Scenery rules on hover, verbatim

- **Hover or tap any scenery.** Planetary Rings and Large Objects on the
  generator's map, and every Micrometeor Cloud, Dense Debris Field, Planetary
  Ring and Large Object named in a layout's scenery list or a published
  scenario's Scenery line, open that scenery's rules.
- **Word for word from rulebook section 10.** The scenery text was typed by
  hand and had drifted: Large Objects read "orbital plates; vast
  installations" where the book prints "orbital plates—vast instillations",
  and dice results and hits were bolded where the book sets no bold. It is now
  read from `data/rules-wiki.json` by `scripts/build-scenario-terms.py`
  (sections 10, 10.1-10.4 and 12.1.3). The sanctioned "Dense Debris Field"
  name is the only change.
- **Placement** was a paraphrase with an invented clause. It is now 12.1.3's
  "Players alternate placing..." and section 10's 4” distance rule, as printed.
- **Layout scenery lists** read as 12.1.3 prints them ("2 8” Large Objects",
  "as shown in orange.").
- **Generator card:** the TT Combat copyright line under a generated scenario
  is gone, as the WarLore credit before it; the page footer carries both.
- **Generator, decluttered.** A roll shows as that die face beside its
  heading (Tabler dice via Iconify) instead of "(result: N)". Option tiles
  lose their borders and numbered boxes and carry die faces; Random is a small
  shuffle control beside each section name, not a full-width tile. The circled
  "i" is gone (hover Competitive for its re-roll rules). Named rules are bold
  lead-ins, not colour-coded labels, which also fixes labels printing pale
  once the printer dropped their fill. Gold diamonds are gone from headings,
  bullets and the layout list, on both games' scenario pages. The Standard
  Scoring table keeps its own width instead of spreading across the card.
- **Game Summary.** A home-page card opens Andrew Yep's three-page Game
  Summary PDF (`assets/rules/game-summary-dfc.pdf`).
- **Score sheet, after Mission Geist.** The round and VP bar is gone. Under
  the scenario title (above the card on the generator) a Score panel lists
  every scoring rule as the rule states it: a tick box when it scores once, a
  counter when it scores per thing, with its VP on the right; Standard, Normal
  and Demolish Scoring are a row per Dropsite size. Rounds 1-6 (scoring rounds
  underlined), players 2-4 with a running total each, Other VP for anything the
  rules do not fix to a number, Clear. Dropzone objectives read their X/Y VP
  and follow the game size and Variant. `scenarios/shared/score.js`.
- **Variants on the generator map, checked against 12.1.4.** Gridlocked had
  armed existing Medium Space Stations too; only the Medium Cities it replaces
  gain the Outpost, Defence Gun and Hangar. Secure Comms Array falls back to
  Small Cities when a layout has no Medium City. The Variant text is word for
  word.
- **Deployment follows the player count.** Only the 2 Players or 3-4 Players
  line shows, and changing the count redraws the same scenario.
- **Hierarchy test.** An objective or arrival mode heads its rules in 16px
  Roboto Slab, between the 18px section heading and bold term labels; the
  objective comes before the Standard Scoring it uses; beige boxes are gone;
  Roboto Slab is for titles and headings only.
- **CI:** GitHub Actions moved off the deprecated Node 20 (checkout v7, Pages
  actions v6/v5/v5, github-script v9).

### 2026-09-12: Hull number once; mobile sheet cleaned up

- **Hull boxes, both apps:** a group of several ships showed "#1 4 [boxes]" and
  "#2 4 [boxes]". The hull number now prints once ("Hull 4") with one row of
  boxes per ship.
- **Mobile Export PDF** gets the desktop sheet rules: stat numbers 12pt bold,
  every colour black, weight class and Unique as plain words, no divider lines
  (header, table header and row rules, ability group rules, section titles),
  light zebra weapon rows, and ability tick boxes drawn like the objectives
  checklist instead of a box round a ballot-box character. Hull no longer prints
  twice (stat line and hull track), and a single ship no longer reads "1×".

### 2026-09-12: Print sheet, said once and in black

- **No doubling.** A group of identical ships is now one card carrying the group
  name, weight class and points (it used to be a group header saying "Bruges
  Cruiser MEDIUM 84 pts, 1 ship" over a card saying "Bruges Cruiser MEDIUM 84
  pts"). Only a group mixing loadouts keeps a header, and its cards drop the class.
  Table layout: the same, no group row for a single card.
- **Space used.** In Cards the picture, stat grid and hull boxes sit side by side.
- **Readable.** Stat numbers 12.5pt bold black, hull number 11pt; every text colour
  on the sheet is black (the Special column, arcs, points, labels and titles were
  grey). Weight class and Unique are plain coloured words, not outlined pills.
- **No lines.** Section-title underlines, group-head rules, table row and header
  rules, the header's double rule, the glossary rule and the dotted hull rule are
  gone; light zebra rows keep tables readable. The left bars on cards, table rows
  and the fleet description are gone.
- **Nothing clickable.** The launch reference prints its specials as text instead of
  tooltip chips, rule keywords print as a plain "Rules:" line, every tooltip and
  click handler is stripped from the sheet, and the preview ignores the pointer.
- **Preview:** the dashed "Page N" lines are gone; the page count remains and still
  allows for blocks pushed to the next page. The Abilities table has no column
  header row. Big-card art 160px wide (was 200), Cards thumbnail 48px (was 58).

### 2026-09-12: Print preview, Columns removed

- **Cards always print two-up.** One-column Cards was Big cards with a smaller
  picture, so the Columns control (and `settings.print2col`) is gone. Desktop only.

### 2026-09-12: Print every Ability the fleet can use, both apps

Researched against rulebook 2.3.1 (4.2.1.1 Abilities and Ability Points, 4.2.1.2
Faction and Famous Admirals) and every faction file. The sheet's Abilities table
(`fleetAbilityGroups`, same logic in both apps) now lists, per source:
- **Each Faction/Famous Admiral:** its own Abilities (and One Upsmanship, the one
  passive bonus the data keeps as an ability, with no AP cost), plus the
  Abilities Table picks chosen for it.
- **Abilities Table still to pick:** while an admiral has picks left, the rest of
  the table prints with tick boxes, chosen picks ticked.
- **Abilities granted by ship rules**, parsed verbatim from "Name (2AP): effect"
  lines: UCMA Battlenet (Rotterdam) and UCMF Battlenet (Venice) Command
  Abilities, and Fuel Transporter (Fully Fuelled) and Bulk Lighter (Battalion
  Support), which every faction can field. Flagship and station rules are scanned
  too.
- **Core Abilities** always print, even with no admiral (they were skipped when
  the fleet had none). Their text is now verbatim: AP Re-roll had lost "You may
  re-roll multiple dice in a single roll this way but", and Time to Target had
  been paraphrased.

Desktop print preview gets an **Abilities** switch (on by default, not shown for
Text list). Abilities always print their full effect text; Rules text no longer
strips it. `**bold**` in ability text renders as bold instead of asterisks.
Mobile also finds the abilities of a famous admiral added on desktop (stored by
`shipKey` only).

**Missing famous-admiral bonuses added (data).** Every Famous Admiral block in the
canonical PDFs (UCM/PHR 260828, Scourge 260626, Bioficer 260529, Shaltari and
Resistance 260731) was checked against the faction files. Most passive bonuses
were already stored as flagship special rules (Winged Bulwark, Savagery, Jink,
Fighter Command, True Disintegration ...). Five were missing and are now added
verbatim as flagship special rules, so they show on the ship card on screen and
in print: Helena of Asgard's **Cull the Weak**, Enslaver's **Doomed**, Baba
Yaga's **Death Mistress** (including the PDF's "This ship cannot be take a Keel
Refit."; her flagship has no Keel Refit to offer), Atom's **Godray Lightvice**,
and the Twins of Aaru's **Twins**. fleet-data.json and the offline manifest
regenerated; audit-special-rules and audit-named-rules pass.

### 2026-09-12: Print preview, Text size removed

- **Text size (Large/Small) is gone.** Small only shrank card text by about 1pt,
  missed the launch, abilities and table text, and saved no pages in Big cards.
  The sheet always uses the larger size (`.pf-comfortable` rules now apply to
  `.print-fleet`; `.pf-compact` and `printDensity` removed).

### 2026-09-12: Print audit, both apps

Every PDF below was printed from real fleets in Chrome (all six factions, plus
test fleets with a famous flagship, the Twins of Aaru, stations with modules,
refits, Resistance systems and a Battle Carrier's two features) and read page by
page.

**Desktop print preview**
- **Controls say what they do.** Seven overlapping checkboxes (Simple list,
  Roster (2-3 pg), Big mode, 2 columns, Ink-saver, Skip rules/obj., Text) are
  now: Layout (Cards / Big cards / Table / Text list), Columns (Cards only),
  Text size (Large / Small), Paper (A4 / Letter), Colour, Rules text and
  Secondary objectives. Options that do nothing for the chosen layout are not
  shown, instead of sitting there disabled. "2 columns" used to be disabled by
  default because Big mode was on. Old settings carry over; anyone who had
  Skip rules/obj. on keeps both rules and objectives hidden.
- **Paper is real.** A4/Letter sets `@page size` for the print and the preview's
  page height and width. Unset, it follows the browser language (US, Canada,
  Mexico, Philippines get Letter).
- **Page count** keeps whole groups together like the printer does
  (`break-inside: avoid` on `.dp-group`) and no longer inserts spacers inside the
  two-column objectives list.

**Desktop sheet**
- **Famous flagships** share the ship-card renderer (`shipCardHtml`): hull boxes
  with one track per hull (Twins of Aaru: two), launch line and launch reference,
  refit, weapon rules, rules from loadouts, and the Rules text toggle.
- **Space stations** print base weapons plus every chosen module's weapons, the
  modules with their effect text, launch, and station rules in full (Gate Node,
  Mothership, weapon specials). Before, a generic station printed no weapons.
- **Big cards** print the Refit line (it was never added to Big mode, the
  default), so Drive Refit / Cloaking Keel show why a stat is green.
- **Rules text off** keeps every ship rule named on its card as a chip. Before,
  rules that weren't hoisted to the end glossary vanished.
- **Table layout** prints systems, deployable features and refits, and every rule
  (including ones from loadouts and system weapons) reaches the Rules glossary.
- **Dark mode** no longer leaks: the sheet pins the light colour tokens, so
  launch-asset and ability names aren't pale grey on white.
- **Stale or blank prints:** `beforeprint` rebuilds every time, and only on the
  builder or Play Mode; the page is only hidden while a sheet exists, so a print
  from the fleet list prints the fleet list. Sheet images are no longer
  `loading="lazy"`.
- **Share links:** points, costs, levels and limits are coerced to numbers, and
  `data-fleet-name` uses `escAttr`; a fleet name with a `"` could inject an
  attribute into the preview.
- **Legibility:** keywords (`.dp-kw`) and arcs don't split across lines, table
  arcs stack icon over label, `#777`/`#999` labels darkened to pass AA, wide
  letter-spacing removed, the printed "pick two for your game" hint removed.
- Rare badge no longer prints (it has no in-game meaning); Unique stays.
- Removed dead print CSS (`.print-ship`, `.print-dmg-*`, `.sp-*`,
  `.dp-flagship`) and unused glossary/summary variables.

**Mobile Export PDF**
- Space stations: stats, hull boxes, base and chosen-armament weapons, launch,
  upgrades with effect text, station rules in full.
- Admiral abilities table (innate + chosen + Core Abilities) with AP and effect.
- Launch table includes refit and system bays (`shipLoadsFor`, also used on the
  group screen); refit-granted rules, Special-column keywords, system effects and
  deployable feature stats all print.
- All secondary objectives as a checklist; hull boxes; "(N ea)"; tonnage; Unique;
  description; no "N groups" count; footer contrast fixed; section titles never
  orphaned; fixed table column widths.
- Imports (`sanitizeImportedFleet`) coerce numbers and recalculate ship, admiral
  and station points from the faction data.
- `beforeprint` only builds the sheet on a fleet screen, and the page is only
  hidden while the sheet has content.

Kept on purpose: the "like— tonnage" em-dash in the Payload rule is verbatim
from the rulebook, and "crit 7+" on a 5+ Lock is what rule 7.3.4 gives.

### 2026-09-11: Scenario pages read like the Dropzone ones; Orbital Support's Variant

- **Index:** the Deployment and Scoring columns put commas between the rules
  they name.
- **Named rules lead their paragraph.** Close, Standard Scoring, Survey and the
  rest are bold lead-ins, the way the Dropzone scenario pages set theirs,
  instead of white text in dark labels.
- **Orbital Support** was drawn with its Variant already applied: Hangars on
  the Medium Space Station. The base map now has its two Military Outposts, and
  the Variant is a toggle that swaps them for Hangars, on the map and in the
  hover stats. `scripts/draw-rulebook-maps.js` draws a Variant as a hidden
  layer; `build-scenario-hotspots.py` carries the layer onto each spot.

### 2026-09-11: Interactive Rules, centred read and Dropsite icons

- **Centred reading column.** The rulebook text now sits as a centred 74ch
  column with the chapter nav pinned out in the left margin (a three-track grid,
  symmetric side tracks; `.rules-view` widened 900 -> 1360). Phones keep the
  single-column stack. Desktop only.
- **Dropsite icons.** The rulebook's chapter 11 Dropsites table prints an
  image-only Icon column that the extractor drops. The six icons (Small/Medium/
  Large Space Station discs and City blocks) are cut as vector from rulebook
  page 26 into `assets/rules/dropsite-*.png` and injected back into that table at
  render time, matched on the Dropsite name, in both apps. Verbatim JSON is not
  touched; the icons sit on a fixed light tile so their black linework reads in
  either theme.

### 2026-09-11: Interactive Rules carries the whole rulebook

Interactive Rules was a legend, a token board and a glossary that signposted the PDF
for everything else. It now holds the entire A5 rulebook, verbatim, lifted out
of the PDF by `scripts/extract-rules-wiki.py` into `data/rules-wiki.json` (a
tree of chapter -> section -> subsection, paragraphs and tables, with the book's
bold kept).

- **Left rail, document on the right**, in the manner of a style guide. The top
  pill bar became a sticky chapter list that highlights the chapter you are in
  as you scroll; on phones it lies flat across the top and scrolls sideways.
- **Chapter 1** opens with the page-5 example ship card (extracted to
  `assets/rules/ship-card-example.png`) above the legend that names every
  abbreviation on it. **Chapter 14** keeps the searchable Special Rules glossary
  under the book's own Special Rules text.
- **Tokens** now explains the Launch assets (Fighters, Bombers, Fire Ships,
  Torpedoes, Mines, Battalions) and the Activation and Pass tokens, each traced
  as vector from the official token sheet by `scripts/extract-tokens.py`.
- **Diagrams**, cut out by `scripts/extract-rules-figures.py` into
  `assets/rules/`: Base Contact (2.3.1.1), Coherency (3.2.1.2), the weapon Arcs
  (3.4), Move (7.2) and the Explosion chain (7.3.7), each placed with its rule.
  The floating labels those diagrams carry ("A", "B", `3"`), which the extractor
  left stranded in the text, are dropped. 1.1 Stats Bar is hidden, being the
  same ground as the example card and legend above it.
- The chapter rail pins below the topbar.
- **Cross-links everywhere.** Every section number, chapter/section name and
  glossary keyword in the text links to its target, as a real `#rules/<id>`
  hash, so the browser Back button returns you to where you were reading. The
  chapter rail links the same way. `linkifyRules()` in `js/app.js`.
- The Dropsites stats table (chapter 11) came out of the extractor as stranded
  captions and paragraphs; `scripts/patch-rules-wiki.py` rebuilds it as a real
  table from those same verbatim values, and is re-runnable after any re-extract.
- Mobile Interactive Rules now carries the same full rulebook (linear stack, chapter
  pills, inline tokens, cross-links, glossary), reading from the shared
  data/rules-wiki.json.

### 2026-09-11: Scenario type scale and hierarchy

The generator and scenarios pages used 19 font sizes between 8px and 24px, with
headings barely larger than the rules under them. On screen they now use one
scale: 28px titles, 16px bold headings, 14px reading text and table numbers,
12px labels. Flavour text went from 8px to 14px.

- The generator's title is the rolled objective; the other four results head
  their own sections, so the slash-joined five-result title is gone.
- Objective and arrival labels are small; Standard Scoring is a label like the
  rest instead of a full-width black bar.
- Bold terms and VP amounts stay in the sentence's own font and colour.
- In the panel a chosen option is outlined rather than filled, so Generate is
  the only solid blue button.
- The scenario bar spans the page width so the tracker stays on one row.
- Moonstruck's map now draws its 12" Large Object at the table centre.

### 2026-09-11: The rulebook's six scenario maps, redrawn

The 2.3.1 rulebook only carries its scenario maps as 240px pictures. Take and
Hold, Erupting Battlefront, Power Grab, Shock and Yaw, Orbital Support and
Entrapmoont are now crisp SVGs in the generator's map style: its zones,
dropsites, measurement lines and real Feature tokens, placed from the inches
printed on the book's maps. Their hover spots come from the same drawing.
`scripts/draw-rulebook-maps.js` draws them; thumbnails prefer the redraw.
Mandatory Festivities now reads "Raze." where the book misprints "Raise.".

### 2026-09-11: Stats on the book's maps, tables, real tokens

- **Published maps:** hover, tap or tab to any symbol on a scenario's map (a
  Space Station, a city, a Feature shape, a Large Object, a named Civilian
  ship) to see its stats. 360 symbols across the 30 maps that have them,
  marked against the rulebook's map key and checked by overlay. Data in
  `data/scenario-hotspots/`, built by `scripts/build-scenario-hotspots.py`.
  Orbital Support's station shows Hangars and Moonbreaker's yellow spots show
  Small Cities, as those scenarios' own rules say. Retrieving Intelligence and
  Shipyard Raid only say "Civilian Ship", so their ships have no card to show.
- **Tables:** Features and Dropsite Reference are tables with the builder's stat
  symbols as headers; each Feature's weapon is a small table of its own. The
  Hangar entry is now the rulebook's Launch table and footnote (it had been
  paraphrased).
- **Generator map:** real Feature tokens on dropsite corners, a map that takes
  half the card, and stats on hover for every dropsite and token.
- The old Neocities Mission Maker address redirects to the generator here.

### 2026-09-11: Scenarios page, separate from the generator

`/scenarios/dropfleet/` is now a reference for every published scenario, in the
spirit of Mission Geist for Infinity. The generator moved to
`/scenarios/dropfleet/generator/` and only rolls; it links to the scenarios page
instead of carrying its own Load Scenario picker.

- **Index:** scenarios grouped by book, each with its map, players, deployment
  and scoring in columns. Search and a Random button.
- **Scenario:** the book's map with every rule it names explained (the same
  renderer the generator used), a round and VP tracker kept per scenario on
  this device, share and print. On phones the tracker sits at the bottom.
- Scenario data, rules tables and card styles now live in
  `scenarios/dropfleet/scenario-lib.js` and `scenario-card.css`, shared by both
  pages. Map thumbnails come from `scripts/gen-scenario-thumbs.py`.
- The builder's landing card opens the generator on GitHub instead of the old
  Neocities Mission Maker.

### 2026-09-11: Scenario generator without the stock styling

The scenario page had the look of every generated app: capitals everywhere,
chamfered buttons, gold bars down the side of boxes, lines across the page,
a phone-style switch, a faded die filling the empty screen. All gone.

- **Type:** normal case throughout. Roboto Slab for headings and the main
  button, Jost for rules text, Libre Baskerville for flavour, Barlow Condensed
  only in stat tables. The Arkhip display face is no longer loaded.
- **Controls:** plain square buttons, a real checkbox for Competitive, and
  disabled buttons that stay readable instead of fading. Each option group has
  its label above it; Random spans the row and the six results are numbered
  1 to 6 like the die they stand for. The die now sits inside Generate and
  tumbles when you roll.
- **Opening:** the page opens on the selected published scenario instead of an
  empty screen.
- **Phones:** below 800px the scenario used to collapse to nothing beside the
  panel. The panel now stacks above it, the order is title, map, rules, and
  Generate or Load scrolls you to the result.
- **Print:** the map is larger (2.6in, was 2.2in), which also balances the two
  columns. The longest of 120 random cards uses 93% of a letter page.
- Small card labels (layout, Features Added, roll results, table heads) are
  larger on screen; the print sizes are unchanged.

### 2026-09-11: Loaded scenarios explain every rule they name

A published scenario says "All players Imminent", "Demolish Scoring", "Focal
Point" or "SLM-9 Resupply Hauler" and leaves the player to find out what that
means. Load Scenario now puts the definition beside the scenario, laid out the
way the generator card does it, and every word is the book's or the ship card's.

- **Deployment:** each arrival mode gets its pill and full rule. Close, Distant
  and Directly Deploy come from the generator's own table; Close Enough, Column
  and Standoff resolve through the Approach Type table (12.1.2); Imminent,
  Backline and Staggered come from Scenario Expansion 1.
- **Scoring:** the scenario's lines as bullets, then the method it names:
  Standard Scoring with its table, or Scenario Expansion 1's Normal, Demolish,
  Focal Points (with the High and Low Value table), Kill Points and Assess.
- **Terms:** Control, Contest, Levelled and Ruined (11.1), and Secondary
  Objectives with Annihilate, Take Prizes and Decapitate (12.3).
- **Beside the map:** the rules for each scenery type named, the Features named
  with their saves and weapons, and the Dropsite Reference.
- **Ships:** any Civilian ship a scenario uses, with its art, stats, weapons and
  every special rule, from the builder's own ship data.

Definitions are generated into `scenarios/dropfleet/scenario-terms.js` by
`scripts/build-scenario-terms.py`, which reads `data/rules-wiki.json` for the
rulebook sections.

**Left unexplained on purpose.** Mandatory Festivities prints "Scoring: Raise."
and is not mapped to Raze. No printed definition was found for "Heavy" on a Large
Object (Entrapmoont), for "Crippled" as used with Low Value, or for the Scanners
Offline token in Shock And Yaw, so those are not explained rather than guessed.

### 2026-09-10: Published scenarios show their maps

Load Scenario rendered every published scenario as text alone, so the part that
matters most for setting up a table was missing. All 35 now show the book's own
map beside the rules: the 6 from the rulebook, 14 from Scenario Expansion 1 and
15 from Civilian Ships & Scenarios. Fauna Rules is a rules page and has none.

**Where the maps come from.** Each scenario page prints its map as one embedded
picture with the setup already drawn in: zones, dropsites and their Features,
scenery, measurement arrows and inch labels. Nothing on top is vector, so there
is no drawing to lift. `scripts/extract-scenario-maps.py` pulls each picture out
at the resolution the book shipped (1123px square in Scenario Expansion 1, 562px
in Civilian, 240px in the rulebook) and pairs it with its scenario by the title
printed above it. Six pairings were checked by eye against the transcribed
scenery lists (Entrapmoont, Supply Run, Moonswipe, Moonskipper, Retrieving
Intelligence, Tug of War); none were swapped.

**Layout.** The scenario now uses the generator card's structure, rules on the
left and map on the right, instead of the old navy header band. The headings
are Roboto Slab without capitals, the tables lose their rules, and the map takes
46% of the width so the inch labels stay readable.

**Still soft.** The rulebook's six maps are only 240px in the PDF. They are
readable but blurry on a large screen, and are the first candidates to redraw
with the generator's own map engine.

### 2026-09-09: Interactive Rules shows the tokens

Interactive Rules named the Crippling Effects in prose and never showed the counter
you put on the ship. It now has a Tokens section, `n: 12`, between Dropsites and
Scenarios, in both the desktop and mobile references.

Grouped the way the rulebook groups them: Spikes are listed apart because 7.3.6
says "Spikes are not a Crippling Effect" in as many words, and each of the six
Crippling Effects carries the 2D6 result that causes it (Fire on 6 through
Orbital Decay on 11+), so the table can be read off the pictures.

Rendered as `<img src="assets/tokens/*.svg">` rather than inlined. Every token
ships with `clipPath id="tk"`, and separate documents cannot collide - the same
trap the generator's legend had to work around by renaming them.

Names wrap under the art instead of truncating; "Defence Systems Offline" is the
longest and has to read in full at phone width. Where a name wraps, its roll pill
is pushed to the bottom with `margin-top:auto` so the pills stay on one line
across the row.

Service worker to `dfc-cache-v412` and the offline manifest regenerated, so the
17 token files are cached with everything else.

### 2026-09-09: The Features legend shows the actual token

The legend drew each Dropsite Feature as an abstract shape - an orange diamond
for Military Outpost, a green square for the Orbital Defence Gun - so the card
described a thing rather than showing it. The token you physically put on the
table is on TTCombat's sheet, and `scripts/extract-tokens.py` already cuts it to
vector. The legend now shows that.

Every token ships with `clipPath id="tk"`, so five in one document collided and
four of them clipped against the first one's outline. Each is renamed on the way
in.

The map's own markers are deliberately left as flat shapes: at 200x200 for a 48"
table they are positional dots, and token art there is a smudge.

Also cut eight more tokens off the sheet - rows 8 to 11, which nothing had
touched. Only Battalion is named; the sheet carries no text and rulebook 7.4
lists the eight Asset types without pairing a name to a picture, so the other
seven are held unnamed rather than guessed.

### 2026-09-09: Every published Dropfleet scenario, transcribed

Load Scenario shipped with eight entries and was never deployed. It now carries
all 35 published scenarios plus the Fauna rules page: 6 from the rulebook's 12.2,
14 from Scenario Expansion 1, and 15 from Civilian Ships & Scenarios.

**Method.** The flattened PDF text interleaves the columns, which is how a
scenario ends up with another scenario's Scenery line. Everything here was
re-extracted with PyMuPDF `get_text('blocks')` and sorted by block position, so
each brief is read out of its own column. Smart quotes arrive as U+FFFD; after a
digit that is an inch mark and everywhere else an apostrophe, which is the only
transformation applied to the text.

Two schema additions: a **Variant** row, which Orbital Support needs, and
support for more than one table, which Supply Run needs - it prints a Launch
table and a weapon profile. Tables now scroll in their own container.

**Left verbatim, and it looks wrong.** Mandatory Festivities prints
"Scoring: Raise." Every other scenario in the pack says Raze. It is quoted as
printed rather than silently corrected.

### 2026-09-09: The scenario generator moves in

The Dropfleet scenario generator lived as a lone untracked `index.html` in a
folder outside every repo, deployed by hand to neocities. It is now
`scenarios/dropfleet/index.html`, under version control, ahead of unifying it
with the Dropzone scenario tool on a shared shell.

**Two rules errors.** The Survey tooltip said each Dropsite could be surveyed
"once each per game"; the rulebook says "once per player per game", which is
twice the VP in a two-player game. And the Standard Scoring card labelled a term
**Ties** while the sentence under it defined Kill Points. Both now match 12.1.5
and 12.4. The card bodies were already verbatim; it was the summaries that had
drifted.

**Contrast.** White text on `#009fe3` is 2.97:1, and that pairing was the
Generate button and every selected tile, so the app's primary action failed AA.
Split the token: `--cobalt` stays an accent on dark navy, where it passes at
5.71, and a new `--action` (`#0072a8`, 5.29:1) carries white text. Four other
failures went with it: the tip's rules citation at 2.28, the footer link at
2.39, the empty-state label at 1.49, and competitive mode's struck-out tiles at
1.52 — those last are still meaningful, so they now use a dashed border and a
legible `--nc` rather than fading to nothing.

**Focus.** There was not one `:focus` rule in the file, and the radios are
`opacity:0;width:0;height:0`, so the browser drew its ring on a zero-by-zero
box. Thirty-eight tiles and the toggle had no keyboard affordance at all.

**Tooltips.** Each tile carried its own absolutely-positioned tip inside
`.ctrl`, which is `overflow-x:hidden` — so three of them, including two map
previews, were clipped off the right edge. Rebuilt as one viewport-fixed
element that flips above or below and clamps into the viewport. It now opens on
focus as well as hover, which is what makes the map previews reachable by
keyboard and on a phone at all.

**Copy.** The generated mission title was a five-slot mad-lib ("In-Atmo Counter
Encirclement Extraction at the Lunar Fields") built from invented vocabulary —
In-Atmo, Networked, Converging, the Lunar Fields — none of it in any PDF. It is
now the five rolled results named exactly as the tables name them. Also gone:
four tooltips reading "Roll randomly for X" on tiles labelled RANDOM, an empty
state captioned "Roll to Generate" beside a button reading Generate Scenario,
and a font stack listing Arkhip three times.

Dead code out: `scnSection()`, `dst()`, a `.ctrl-action-row` rule with no
element, and an empty section header.

Not yet live — deploying still needs the neocities key.

### 2026-09-01: Sign in with Google

Asked for after seeing warcomp.app's Google/Discord sign-in. Google is shipped;
Discord cannot be, for a reason worth writing down.

**Why Google needed no backend.** Firebase Auth speaks Google natively, and the
whole exchange is two documented REST endpoints, so this stays in the app's
existing style: no SDK, no build step, no CDN bundle fighting the offline-first
service worker. `js/fleet-auth.js` posts the Google ID token to
`identitytoolkit.googleapis.com/v1/accounts:signInWithIdp` and refreshes through
`securetoken.googleapis.com`. The only external script is Google Identity
Services, and it loads lazily on first open of the Sync panel, never on app
start, because the app has to work with no network and signing in is the one
action that cannot.

**Why Discord could not come along.** Discord publishes no
`.well-known/openid-configuration` and issues no `id_token`, only an access
token, so Firebase has nothing to verify. It needs a server endpoint holding the
Discord client secret that exchanges the code and mints a Firebase custom token.
A free Cloudflare Worker is the cheapest home for it. Noted in
`docs/AUTH-SETUP.md`, not built.

**Two doors, one merge engine.** `fleet-sync.js` had `/sync/{token}` hardcoded
into its base URL. It now resolves a target per call:

- `token`   -> `/sync/{six-word-phrase}`, unauthenticated, the phrase is the key
- `account` -> `/users/{uid}`, `Authorization: Bearer <Firebase ID token>`

`FleetSync.mode()` says which is live, and a device is only ever in one. Writing
both would put two documents in a race over one list. Signing in therefore parks
the token rather than retiring it: the token's document is untouched, so another
device still holding it keeps working, and `FleetSync.adoptToken()` folds its
fleets into the account once for the person who had a token first.

**Rules.** New `/users/{uid}` block in `firestore.rules`, same payload schema and
900 KB cap as `/sync`, gated on `request.auth.uid == uid`. It needs no length
floor and no deny-list trick, because a request can only ever name its own uid.

**Shipped inert.** `GOOGLE_CLIENT_ID` in `js/fleet-auth.js` is empty until the
Firebase console side is done, and while it is empty `FleetAuth.configured()` is
false, no sign-in button renders in either app, and the Sync Token flow is
byte-for-byte what it was. Setup is five console steps in `docs/AUTH-SETUP.md`.
Worth knowing: `type37.github.io` is not yet an authorized domain on the Firebase
project, and the Firebase authorized-domain list and the OAuth client's
JavaScript origins are two separate settings that both have to include it.

### 2026-08-31: Printing, Command Ship AP, and finding the Sync Token

Four reports from the feedback form.

**Printing sent a blank sheet.** `@media print` in both apps hides every child of
`<body>` except the sheet the app builds (`#print-container` on desktop,
`#print-root` on mobile), and that sheet was only ever built by the app's own
Print / Export PDF button. Any other route into printing (the browser's File >
Print, a Ctrl+P the keyboard handler skipped because the user was on the fleet
list or in Play Mode or had a modal open, Share > Print on a phone) reached a
page with nothing left visible.

- Both apps now build the sheet on `beforeprint`, so it exists for whoever
  started the print, and clear it on `afterprint`.
- Desktop no longer removes `#print-container` on the line after `window.print()`.
  That call returns before the sheet is rasterised on WebKit and on Chrome's
  system-dialog path, which is a second way to print nothing.
- Ctrl+P with Print Preview open now prints. It used to call `printFleet()`,
  which rebuilt the preview and looked like nothing had happened.

**Command Ship-X did not raise the admiral's Level.** The rule (p.36) reads
"Increase the Level of any Admiral assigned to this Ship by X". The old
`fleetCommandShipBonus` took the best Command Ship value anywhere in the fleet
and added it once, walking only `fleet.battleGroups`.

- Replaced with `commandShipBonusFor(fleet, admiral)` / `admiralEffectiveLevel`,
  which read the group the admiral is assigned to via `assignedGroupId`.
- A famous admiral is aboard their own flagship, which is not a battlegroup: it
  hangs off the admiral entry, so the old code could never see it. Magellan
  (Level 3, Command Ship-2 Coloniser) and "Granite" Halsey were both showing
  their base Level.
- AP/turn, the fleet admiral card, the Play Mode group header and the printed
  admiral card all show the effective Level, annotated "Lv3 +2 Command Ship" so
  the number is traceable.

**A famous admiral's ship was missing from the mobile printout.** `exportPdf`
mapped `f.battleGroups` only and printed admirals as a one-line name and cost, so
a Resistance list with Magellan printed no Coloniser. Flagships now go through
the same group-card renderer, showing the hull cost the way the desktop sheet
does (their cost is already inside the admiral's points).

**Sync Token was hard to find.** It sat behind Settings > Sync > Sync Fleets
Online > "Already have one?". Added a Sync button to the fleet list header beside
Import and New Fleet, which is the screen you land on with a token in hand, and
relabelled the join field "Enter a Sync Token from another device" in both apps.

**Both apps score it the same way.** The Command Ship calc was ported to mobile
(`commandShipValue` / `commandShipBonusFor` / `admiralEffectiveLevel`, same shape
as desktop), because the two apps share the `dfc_fleets` schema and must not
score one fleet two ways. Mobile shows the effective Level on the fleet screen,
the admiral page, the Play Mode group header and the printed sheet. The Play Mode
admiral badge also lost its leftover middot separator on both apps.

Audited while in there, both clean, no change needed: no special-rule description
in any faction file is filler or placeholder text, and no ship special rule is
missing its description.

**Data.** New Mombasa lore said "two light torpedoes"; its profile carries one
Medium Torpedo (Limited-1, Penetrator). Reworded the lore to match the card. A
sweep of every faction for lore that names a weapon count found no others (Rome
Battlecruiser checks out at two Heavy Torpedoes).

### 2026-09-01: Interactive Rules on mobile

The desktop Interactive Rules reference now has a mobile twin, reachable from Settings.
Same scope and sourcing: a Card Breakdown legend from the app's own vocabulary,
a searchable Special Rules list, and rulebook signposts for the rest. Each
keyword row opens the app's existing rule sheet (verbatim text it already
carries), so no rules prose is duplicated. Sticky section pills, live search.

### 2026-09-01: Interactive Rules, a searchable special-rules reference (desktop)

A new "Interactive Rules" tool on the home screen. Deliberately a reference, not a
copy of the rulebook: it surfaces only content the app already owns and shows,
and signposts the rest to the source.

- **Card Breakdown** legend built from the app's own stat/arc/type/tonnage
  vocabulary (`STAT_META` / `ARC_LABELS` / `WEAPON_TYPE_LABELS`).
- **Special Rules** glossary: every keyword in `sharedRules`, verbatim, with its
  rulebook page and a live search box. Same text the keyword tooltips already use.
- The other 13 sections are signposts that link to TTCombat's official rulebook
  (a free download) rather than reproducing it. Mobile port to follow.

### 2026-08-30: Fleet totals pinned to the top of the list

Both apps. The points total lived in a side rail (desktop) or a bottom-sheet
handle (mobile); players asked for the totals and tallies at the top of the
list. The fleet header is now a sticky bar carrying points, Groups used against
the cap, and a per-weight-class group count (Light / Medium / Heavy / Colossal),
Colossal shown against its cap and turning red on any cap breach.

- Desktop: the overview header is `position: sticky` inside the scroll pane.
- Mobile: the fleet header + points bar pin below the app-bar.
- The tallies reuse `countableGroups` / `maxGroupsFor` / `colossalMax` and
  re-render with the list, so they can't disagree with validation.

### 2026-08-29: UCM 260828, PHR 260828, Civilian 260901, Stations 250828

TTCombat republished four sheets. Page-diffing each against the edition it
replaces gives four new cards and one spelling fix, and proves nothing else moved.

- **UCM 260828 p44: Frances Mendoza - Flying Dutchman, 136 pts** - M/40mm heavy
  cruiser, Hero, Vectored, Unique. Cobra Heavy Laser Pair (FN) and two Arowana
  Missile Turrets.
- **PHR 260828 p41: Camilla Felix - Nanomatrix, 146 pts** - M/40mm heavy cruiser,
  Hero, Regenerate-3, Unique. Glaive Lance and Black Nano Drones, plus Repair
  Nanomachines, which is printed on the card but not in the Special column.
- **Civilian 260901 p6: MK Mass Transporter, 41 pts** - Mercenary, so it is in all
  six faction files. Groups of 1-2, Descent and Rare, and the Bulk Lighter ability.
  Boardable is stripped from its Special column like every other civilian hull.
- **Stations 250828 p11: Bioficer Hypershredder (220) and Hypersummoner (200)** -
  the faction's first space stations. Both are Large, Hull 22.
- **UCM Kyiv lore now spells the class "Kyiv"** - the group name and namesake
  already did; the prose said Kiev twice.
- **Resistance 260731 was re-cut in place again** - the only change is Trafalgar's
  Thrust printed as `8″` instead of `8"`. `canon()` in `scripts/ingest_pdf.py` now
  folds the prime characters into the straight quote, so this class of false
  positive cannot come back.
- **`scripts/audit-extra-ships.js` was reading five superseded PDFs** - repointed to
  the canonical editions, which drops its report from 39 unmatched ships to 0. Its
  name heuristic also skipped any ship whose first word is under three letters.
- **`data/fleet-index.json` ship counts were a stale snapshot** - the landing page
  chips read 12 to 18 ships low per faction. They are the real group counts now.
- **New: `scripts/add-260828-content.py`** - the ingest, reusing each faction's own
  wording for shared rules rather than retyping them.

### 2026-08-21: Four Bioficer ships get their second weapon back

- **Binary, Brutal, Carronade and Cacophony each fire twice again** — two Scythe Nodules,
  two Scythe Nodules, two Barb Launchers, two Scythes, all printed twice on their cards.
- **A regression, not an old bug** — `66bbad0` deleted them in July after checking
  `data/fleet-data.json`, a mirror no app code loads.
- **The Binder keeps one of each** — its card wraps oddly; three weapons, not six.
- **The Melter fires both Thermator Cage profiles** — only Long Range was in the data.
- **VX Bomb reads "and any Features"** — TTCombat re-cut the 260731 Resistance PDF in
  place, same name, same date, same `?v=`.
- **`data/fleet-data.json` is generated again** — `scripts/gen-fleet-data.py`; it was
  19 ships and six shared rules behind.
- **The downloads scan is weekly, not monthly** — the docstring was wrong, the cron
  never was.
- **New tripwire: `scripts/audit-cards.py`** — diffs every cost, stat and weapon count
  against the cards each Monday, and sha256s the PDFs so an in-place re-cut cannot hide.
- **New tripwire: the mirror must regenerate clean** — a hand-edit to `fleet-data.json`
  now fails the workflow.

- **Four card-parser bugs fixed, found by reading the cards** — a `*` Lock, a name
  welded to its Arc, a card whose first column says "Type" not "Name", and four
  spellings of the flagship sub-line.
- **The card audit is down to four disagreements, all read and signed off** — Bioficer,
  PHR, Shaltari and UCM are clean; nothing is baselined unread.

### 2026-08-18: Play Mode fixes from table feedback

- **Famous admirals' ships now appear in mobile Play Mode** — their own Group with a
  hull track; damage syncs with desktop. Repair worked too after that, and tonnage-less
  flagships get their Crippled panel back.
- **Flagship costs now count toward their weight class** — mobile's 4.2 tonnage check
  ignored them entirely ("Medium points (0)" with a Catastrophe on the table); desktop's
  composition bar did the same. Both fixed; the Twins of Aaru read as two Medium ships.
- **Full launch-asset stats in Play Mode** — the roster's Fighter/Bomber/Torpedo table
  on every ship card, including bays granted by a loadout or system.
- **Payload Ships no longer activate as Groups** — Genitor Towers and Cells keep a hull
  card but lose the Activate button and Orders, per Payload S/L.
- **Reorder and Collapse in Play Mode** — set your activation order, fold groups down
  to name + Order + Spikes + hulls. Saved per game.
- **Custom Reconquest limits scale the Group cap** — 28 at 3001, +4 per full 1000 above
  (32 at 5000), everywhere the cap is shown or enforced, shared fleets included.
- **Official TTCombat counter art** — Spikes and Crippling Effects are the real tokens,
  extracted as vector by `scripts/extract-tokens.py` (Dropsite Features extracted too,
  not yet wired). The Spike tracker is now one tappable token that fills up.
- **Opp Groups counter and pass-token auto-calc removed** — the calc needs both fleets,
  which the app can't see; the pass-token rules stay behind one button. Header is one
  row now.
- **Punctuation pass** — colons where dashes played colon, en dashes for ranges, middots
  for separators, one true minus sign on every stepper.
- Dropped the "Tap to set · hold for rules" hint; both behaviours unchanged.

### 2026-08-15: Famous-admiral flagships rebuilt as first-class ships

Reported by LeoDrael: "Famous admiral's ship not display in play mode ship list."
The immediate cause was narrow. A famous admiral's flagship is not stored as a
battlegroup — `addFamousAdmiral` pushes an entry onto `fleet.admirals` and the ship
is read back out of the `famous_admirals` DB group whenever it needs drawing. The
builder knows this and renders it as its own overview card; `validateFleet` counts
its cost toward the tonnage limits and its Porter capacity toward the fleet's. Play
Mode was the one screen that only walked `fleet.battleGroups`, so the flagship had
no card, no hull track and no activation, on what is usually the most expensive ship
on the table. Each famous admiral now gets a synthetic one-ship group, ids derived
from `shipKey` (one famous admiral per fleet, so they are unique and stable across
sessions) and seeded in `playState` beside the real groups, counted in the
Activated x/y tally and the pass-token calculation.

Fixing it exposed the real problem, which is a modelling one. The code treated a
famous admiral as "a line ship with a character aboard" — one DB entry blending the
person and the hull, with the *admiral's* name in `name` and the ship class demoted
to `ship_name`. That shape is unlike every other ship, so each renderer needed a
special case, and the ones that forgot produced exactly the bugs below.

The premise was wrong. A flagship is a hero unit with its own profile. Comparing all
24 against the class they are named after: 22 differ in stats, weapons, special
rules, loads or cost. Typhoon Vasquez's "Heavy Cruiser" is 75 pts as a line ship and
113 as hers, with Scan 10" against 6", ES 3+ against 4+, KS 4+ against 5+, and two
rules the line ship has never had. Magellan's Coloniser is 265 → 525 with Thrust
8" against 5". Only Atlas's Catastrophe and Baba Yaga's Daemon are identical, and
Nguen's Olympus has no line ship of that name at all.

So `transformFaction` now has one `buildShip(s, cat)` used for every ship profile in
the game, flagships included. A flagship comes out field-for-field identical to a
line cruiser and the admiral rides alongside as `admiralName`, `admiral_cost`,
`level`, `special_abilities` — never blended into the ship's own fields. They stay
keyed by admiral id under `famous_admirals`, so saved fleets and existing share
links keep resolving with no migration. Play Mode's normalisation shim and the
`dbOverride` parameter it needed are both gone; a flagship is just a ship now.

What this fixed, in rough order of severity:

- **Six flagships were showing their namesake's rules as their own.** `rulesText`
  was inherited from the same-named line ship when the flagship had none, and it
  renders under a "Ship Rules" heading. Agency advertised a +20 pt Torpedo Upgrade,
  Baba Yaga a Cloaking Keel, Mergen a +35 pt Drive Augmentation, Havelock a Laser
  Refit — none of which those hero units can take. Typhoon Vasquez and Magellan were
  told they "must take five/eight options from the Systems list" when their profiles
  offer no systems whatsoever. Only Ascendant has its own `rulesText`, and it still
  shows. Lore, namesake and recorded ships still inherit: that is shared flavour,
  and the hero does use the class's art and aesthetic.
- **No ship in Play Mode had ever shown its special rules.** `renderPlayShip` read
  `db.specialRules`; ships carry `special_rules` and `specialRuleDetails`, and only
  a Space Station has `specialRules`. A 19-group test fleet rendered zero rule chips;
  it now renders 35, all resolving to full text. `playLocalRuleMap` was reading the
  same dead field plus `db.features`, which no ship has ever had, so its whole
  fallback map was always empty. Rules granted by a selected loadout (`gainRules`,
  e.g. a Faust's Cloaking Keel giving Stealth and Cloak-2) now appear too.
- **A flagship could not be repaired.** `playHullChange` resolved hull max by
  scanning `battleGroups`; missing the ship left `hullMax` at 1, and the clamp
  silently pinned any adjustment to 1 Hull.
- **Share links dropped the flagship's loadout** while keeping its price, so
  Havelock arrived with the base drive at the refit's cost. `encodeFleet` carries
  `a.lo` now — an optional key, so older clients ignore it and links stay compatible
  both ways.
- **Print ignored the flagship's loadout too**, printing Havelock's base Thrust 6"
  beside the 9" on screen. It resolves through `effectiveStats` now, as the screen does.
- **13 flagships carry no `tonnage`**, only `shipCategory`. The old default of Medium
  mislabelled the Zenith and Coloniser Dreadnoughts and, worse, denied all 13 a
  crippling tracker, since capital detection reads the same field. `buildShip` gives
  them the weight-class fallback line ships already had.
- **The Twins of Aaru had one damage track for two ships.** Routing flagships
  through `buildShip` started carrying `groupMin`/`groupMax`, which the old literal
  dropped — and that surfaced this. Their G stat is 2 (the app's own `STAT_META`
  defines `g` as "Group size, ships per battle group"), their cost is 200 against
  the line Amber Cruiser's 100, and Hull 9 is per ship. Play Mode drew one card, so
  the second cruiser had nowhere to record hits. `playFlagshipGroups` now emits one
  ship per point of G. Ship 0 keeps the original unsuffixed id, so damage already
  tracked against any flagship survives the change, and a proper flagship name goes
  on the first card only. They are the only G-2 flagship in the game; the other 23
  are unaffected.
- Two dead-code bugs beside it: the Play Mode battlegroup header looked up its
  admiral by `a.groupId`, which nothing writes (`assignAdmiralShip` sets
  `assignedGroupId`), so an admiral assigned to one of your own Capital ships never
  appeared; and it printed `a.rating`, which does not exist — the field is `level`.

Verified in the browser across all 24 famous admirals in all six factions: each
renders in Play Mode with the admiral named on the group header, correct tonnage
badge, correct ship name (proper flagship name plus class where one exists), hull,
weapons, rule chips and crippling tracker. Spot-checked that hero stats beat the
line ship's — Vasquez shows Scan 10"/ES 3+/KS 4+ where her namesake shows 6"/4+/5+,
Magellan Thrust 8" and BS 4+ where the Coloniser shows 5" and 5+. Havelock's Drive
Refit moves Thrust 6" → 9" on the play card, survives a share round-trip
(`loadouts: {0:1}`), and prints. Damage → repair now runs 20 → 15 → 17 instead of
clamping. Checked the admiral picker still names the person, the army-list export
still reads "Typhoon Vasquez [45 pts]" then "Red Baron (Heavy Cruiser) [113 pts]",
and the shared-fleet view and print sheet both show hero stats. Claudia Rhee's
Heracles shows no rule chips, which is correct — it has none in the data.

Mobile has no Play Mode, and it reads `faction.admirals[].flagship` straight from the
JSON rather than going through `transformFaction`, so none of the rebuild applies to
it — checked rather than assumed. It never inherited `rulesText` from a namesake, so
it never had that bug. It did have one half of the share bug: its own `encodeFleet`
and `decodeFleet` carried `sa` and `ag` but not `lo`, so a flagship loadout chosen on
desktop was silently discarded when the link was opened on a phone, and dropped again
if that fleet was re-shared. Mobile cannot pick a flagship loadout itself, but it now
carries one through both ways. Verified by importing a desktop-shaped share payload on
mobile and confirming `loadouts: {0:1}` survives.

### 2026-08-11: Add Admiral moved into the fleet overview

Reported as [#4](https://github.com/Type37/dropfleet-builder/issues/4), "Adrimals not
on app list", from a phone. No admiral data was missing. `#admiral-slot` lived inside
`<aside class="builder-sidebar">`, and under `@media (max-width: 768px)` that whole
rail becomes a fixed bottom sheet at `translateY(calc(100% - 48px))` with
`overflow: hidden`, so everything in it sits behind a 48px handle. Measured on the
live site at 375px with a fleet loaded: viewport 812 tall, admiral slot at y 1267 to
1327, which is 455px past the fold, inside a sheet whose content already overflowed
its own 60vh box, and below the alerts block, so a fleet with warnings pushed it
further still. A phone only reaches that layout with `dfc_force_desktop` set, which
is what the reporter had done.

The slot is now a section of the overview panel, directly above Space Station, so it
scrolls with the page at every width. This finished a migration that was already
half done: `renderOverviewPanel()` has been calling `renderAdmiralSlot()` after
rewriting the overview for some time, and `renderAdmiralSlot` already carried the
comment "slot now lives in the overview, created lazily". Only the markup had never
moved. The rail keeps the fleet header and the alerts, which are glanceable rather
than interactive, so nothing needed to build a list is behind the handle now.

The Battle Groups and Space Station section labels are dropped in the same pass. Both
sat directly above a button that named the same thing, and the label carried the
section's bottom rule, so removing them also removes two horizontal lines. The Battle
Groups head keeps its Add Group button, right-aligned via a new `is-actions-only`
modifier since the label was the flex partner holding it there. Secondary Objectives
keeps its label: it labels a choice, not a button. Dead `.sidebar-admiral` and
`.sidebar-section-label` rules removed.

Mobile is untouched. Admirals have always been on its fleet screen.

### 2026-08-11: Dropzone armies were turning up in your fleet list

The Dropzone Commander builder is a page on the same GitHub Pages origin as this
one, so a browser treats them as one site and hands them one pile of storage.
Both apps were syncing to the same document under the same key: turning sync on
in either turned it on in the other, and the two games merged into a single list,
so armies appeared here as fleets with no ships. Sync carries the list without
ever looking inside it, which is exactly why it could not tell one game from the
other. The Dropzone app now has its own storage keys and its own sync document.
Armies that already reached a fleet list are removed on first open and on the
next sync, so they do not return on other devices. Existing tokens keep working.

### 2026-08-11: My Collection comes to mobile

The Collection tracker, desktop-only since v254, is now on mobile. It shares desktop's `dfc_collection` schema (`{factionKey: {shipKey: count}}`) *and its keys*: desktop's `transformFaction` keys ships by the faction JSON's group id (`groups[cat].ships[g.id]`), which is exactly what mobile uses as `shipKey`, so a collection recorded on either app reads correctly on the other. Verified the storage shape round-trips byte-identically, that zeroing a count deletes the key and prunes an emptied faction, that negative input is clamped, and that the summary maths is right.

The UI is a linear row stack rather than desktop's card grid: on a phone a row gives the ship name room to wrap unclipped beside a 44px stepper, where a grid cell would force truncation. Faction tabs, a summary line (models / distinct / points owned), and per-ship steppers. Reached from Settings → My Collection.

Picker integration mirrors desktop: an opt-in "in collection" chip on ship rows and an In-collection filter chip. Both stay hidden until the feature is used, so anyone who does not track models sees no change. The attribute-filter tests now receive `(ship, group)` rather than just `ship`, since the collection key is the group id. Desktop's over-collection warnings were deliberately **not** ported: desktop removed them as alert-rail noise, and the chip already carries the information.

### 2026-08-11: Mobile catches up: army-list import, backups, model links

Three desktop features ported to mobile, found by diffing the two apps.

**New Recruit army-list import.** `parseArmyListText` and `nrNormalize` are copied verbatim (the parser only reads text, so it is data-model agnostic), but the resolvers are rewritten for mobile's shape: `FACTIONS[key].groups` is a flat array of `{id, category, ship}`, not desktop's category→ships object, and mobile keeps famous and faction admirals together in `FACTIONS[key].admirals` rather than splitting famous into `groups.famous_admirals`. Emitted ship instances are identical to hand-built ones (`{id, shipKey, groupCategory, points, loadouts}`), so imported fleets share and sync normally. Verified by executing the ported parser and resolvers against real list text: multi-line and comma-collapsed forms, `4x` counts, loadout matching (Delhi + "Drive Refit" picks the refit option, an empty hint list defaults correctly), famous admirals (resolves with flagship and combined cost), generic admirals by level, and unmatched names landing in the report rather than being dropped silently.

**Fleet backups.** `exportAllFleets` downloads all fleets as one JSON array, matching desktop's format so a backup taken on either app restores on either. Mobile's importer previously accepted only a single fleet object, so it would have rejected its own backups; it now handles the array too. Restores are additive and never replace existing fleets.

**Model / alternate-sculpt links.** `renderShipModels` and `altSculptLinks` ported into the group detail and ship sheet. 19 ships carry this data (5 UCM with a `models` list, 14 with `altSculpts`); confirmed all 19 render. New CSS uses `--gold-dim` (5.8:1 on paper) and `--fg3` (5.4:1), both AA.

Two items from the same audit turned out to be **already present on mobile** and were not ported: the custom points limit (a "Points limit" field in the create/edit fleet form, writing the same `fleet.pointsLimit` desktop uses) and the launch-asset reference (desktop's `renderLaunchAssetReference` is print-only, and mobile's `buildLaunchTable` already renders full launch statblocks on ship cards and in the modular pickers).

### 2026-08-11: Mobile: Torpedoes and Boarding Pods are separate again

Mobile's `LAUNCH_TYPE_DEFS` was an older 5-bucket version of desktop's 9-type table, and one bucket matched `/torpedo|boarding\s*pod/` under a single "Torpedoes / Boarding Pods" label. Torpedoes attack and are removed after attacking; Boarding Pods board Space Stations and enemy Ships. Running the mobile logic over all six factions, 67 ships with launch chips read wrongly: 18 carry only Boarding Pods (Thebes, Delhi, Ebisu Tackling Cutter, Hiruko Boarding Cutter, Matrix Monitor, Source Battlecruiser, plus the Pungari Thresher Hive Ship and DH-Type Penal Transport in every faction) yet appeared to carry torpedoes, 43 carry only torpedoes and appeared able to board, and 6 Bioficer ships that carry both had them collapsed into one chip. The same bucketing merged Fighters with Bombers and Dropships with Drop Pods and Bulk Landers. Ported desktop's 9-type table across; verified by executing the edited `shipLaunchIcons` against all faction JSON (167 ships with launch chips, 0 merged labels remaining).

Mobile was also missing desktop's `hasBaseLaunches` guard, so a ship with fixed launches picked up launch types from its optional systems list. The Zenith and Zodiac Dreadnoughts therefore claimed a Torpedo launch that only comes from an optional Dreadnought Systems pick.

Icons: Bombardment was a circle with four ticks, near-identical to the "Other launch asset" glyph at 13px, now Phosphor `meteor`; Group size was two dots that read as an ellipsis, now Phosphor `circles-three`; Fire Ships was a teardrop blob, now Phosphor `fire-simple`. Phosphor is MIT and the paths are inlined, not CDN-loaded. Mobile's footer also gained the Dropzone builder link desktop already had.

### 2026-08-02: Fewer ships wrongly offering a Deployable Feature

`isFeatureCarrier()` matched any ship whose rules mentioned "Feature Carrier" or "Deployable Feature" by name, so ships that always carry one fixed feature (the M-Type Barge's Military Outpost, already a Load; the EX-7 Packet Runner's single Hangar Feature) wrongly got a picker offering unrelated faction features (e.g. Bioficer's Gravitational Arc/Ghost Orb Tower). Mobile also had a stray "any Porter S ship" fallback meant for the Genitor Tower that desktop never had, which alone put the picker on every Bioficer Porter S ship (16 of them). Both apps now require the rules to actually say "choose ... Deployable Feature(s)" before showing the picker; verified against every faction's PDF-sourced Feature Carrier text.

### 2026-08-01: Resistance 260731 edition, plus the Nefertem and the M.A.B. 67

The monthly TTCombat downloads scan found four updated files. PHR was already at 260626, so three needed work.

**Resistance, 260327 to 260731.** Ten new ships: Secutor (142) and Retiarius (134) Grand Cruisers; Trafalgar (122), Jutland (144) and Midway (160) Supercruisers; Xerxes (175), Darius (180) and Cyrus (185) Battlecruisers; Actium (180) and Salamis (200) Battle Carriers. Three new Deployable Features (ICBM Silo, Ark Lander, Scanner Dome, the faction's first) and a Bombardment Torpedo launch asset. Existing ships: Phalanx 165 to 185 with its N-31 Hybrid Gun Long Battery split into a Half and a Full Battery; Senator 145 to 155, its Missile Salvo replaced by a Missile Turret Pair plus a smaller Salvo, VX Bomb text now worded around Cities, "Swacs" respelled SWACS; Tribune 210 to 205, which drops Hagen's flagship to 250 (45 + 205); Centurion's N-31 Hybrid Gun Battery becomes a Full Battery (Att 8 to 6, gains Critical-1 and Fusillade-2) and both it and the Gladiator gain a Drive Refit option (+25 pts, +3" Thrust). The Senator and Xerxes Special column reads only Vanguard-3" in the PDF, so SWACS is carried as a named rule rather than in stats.special, correcting the older data.

**List-building enforcement.** The Cyrus is Rare, which `validateFleet` already scales by game size, verified by building two Cyrus groups at Skirmish and confirming "Cyrus Battlecruiser is Rare, max 1 group at Skirmish", then confirming a one-Cyrus list passes. The Actium and Salamis "choose two Deployable Features ... (duplicates are allowed)", which the single-slot picker could not express: `featureSlots` on the ship data now drives one picker per slot in both apps, stored as `feature` and `feature2` so old saves and shared links still load, and carried through share links, group collapsing, the overview, print and the text export. The Centurion's Remnant rule (usable in UCM and PHR fleets, Rare there) was already enforced in the data but its text was never shown; it is now on the ship card in all three factions. Feature launch bays render too, so the ICBM Silo shows Launch 2 Bombardment Torpedo, Limited-6.

**Shaltari, 260327 to 260731.** One addition: Nefertem of the Dawn in the Invisible Night, 81 pts, heavy destroyer, Cloak-2, Hero, Shield-5+, Stealth, Unique, armed with a Microwave Crescent. Modelled as a Hero group ship like Avram Bei, so no Admiral can be assigned to it.

**Civilian Ships & Scenarios, 260701 to 260801.** One addition: the M.A.B. 67 Fuel Transport, 55 pts, Mercenary, so it is available to every fleet. Carries the Fuel Transporter rule (granting the 2AP Fully Fuelled Ability), Ignite Reserves and Vectored. Boardable and Civilian Transport stay stripped per the v344 removal.

Art cut for all twelve new ships, thumbnails and the offline manifest regenerated, and the special-rule and named-rule audits repointed at the new editions and rerun clean.

### 2026-07-31: The Admiral warning waits until a third of the points are spent
"Fleet must contain an Admiral" fired the moment the first ship landed, so an almost empty list opened with a red error you could do nothing useful about yet. Most people pick ships first and settle the admiral once the shape of the list is clear.

The check now waits until the fleet is at or past a third of its points limit (`maxPts / 3`, or a third of the bracket minimum for open-ended Reconquest, where the max is the 99999 sentinel). Same rule in `validateFleet` in both apps, using each one's existing custom-limit-aware total, so a custom cap scales the threshold with it. Nothing else about the check changed: it is still an error, and it still appears well before the list is legal.

### 2026-07-29: Fleet Sync stays in step without polling
A device synced on app start and after its own edits, which left the obvious gap: a phone sitting open while you edit on the desktop had no reason to look again, so it quietly showed a stale list.

Closed with events rather than a timer. Polling would spend the free tier's daily reads doing nothing and keep a phone's radio awake at a table. Three listeners in `fleet-sync.js` cover what actually happens: `visibilitychange` (switching back to the app, the big one on a phone), `focus` (same idea for a background desktop tab), and `online` (signal returning, the games-hall case). All three go through the same `MIN_AUTO_GAP` floor, so flicking between apps cannot become a burst of writes.

Verified end to end: with the app open, the cloud copy was edited from outside, and returning to the app pulled the change and re-rendered the list. Tests now 41, including that ten rapid app switches produce exactly one write and that nothing fires when the user never opted in.

### 2026-07-29: Fleet Sync: two visual bugs found in a real two-device test
Both were invisible to the automated tests, which drove `#confirm-action` programmatically and so never looked at the screen.

- **The confirmation dialog rendered BEHIND the sync modal.** Every `.modal-overlay` shares `--z-overlay`, so stacking fell to DOM order, and `#modal-sync` is declared after `#modal-confirm` in index.html. Pressing Confirm appeared to do nothing. Fixed by giving `#modal-confirm` `--z-overlay + 50`: a confirmation must always sit above whatever asked for it, not just above this one modal.
- **The confirm button said "Delete", in red.** `#modal-confirm` began as the delete confirmer with a hardcoded danger button, so reusing it asked "Combine these fleets?" and offered a red **Delete**. `confirmAction()` now takes `{ label, danger }`; defaults are unchanged so all existing delete callers behave exactly as before.

Verified across two genuinely isolated storages (separate browsers and origins, throwaway data): join merged 2+1=3, the reverse pull worked, and a delete on one device did NOT come back as a zombie on the other. Confirmed the deployed site reaches Firestore, that `/sync` is still not enumerable (403), and that the 22 real fleets on the live site were never touched.

### 2026-07-29: Fleet Sync: opt-in cross-device sync
User-facing: **Sync Fleets Online** (desktop Settings, mobile menu). Opting in mints a six-word **Sync Token**; entering it on another device combines both fleet lists after showing the counts. No account, no password.

- **Backend**: Firebase project `dropfleet-builder`, Firestore only, free Spark plan. `firestore.rules` is in the repo and is the source of truth for what is published.
- **No Firebase SDK.** Plain Firestore REST via `fetch`. The SDK is ~400 KB from a CDN and would fight the offline-first service worker. The fleet list travels as one JSON string in a `payload` field to avoid Firestore's typed-value format for deeply nested objects.
- **The token IS the credential** (a capability, not an account). It doubles as the document ID. 6 words from a 304-word themed list = 49.5 bits; each guess costs an HTTPS round trip.
- **`allow list: if false` is load-bearing.** Without it the whole `/sync` collection could be enumerated without guessing any token. `delete` is allowed to token holders: denying it stopped no attack (a holder can already overwrite the payload) while making it impossible to remove your data.
- **`FleetSync.stampChanged()` is called from `saveFleets()` in both apps.** Desktop had 48 `saveFleets()` call sites and only 4 that set `updatedAt`; since the merge resolves conflicts by `updatedAt`, an unstamped edit could be overwritten by a stale copy. Comparison uses a key-SORTED serialisation, because a false "changed" would let an untouched fleet win a merge it should lose.
- **Merge**: union by fleet id, newest `updatedAt` wins, deletions travel as tombstones so a deleted fleet is not restored by the next pull. `writeLocal()` re-seeds the change baseline after a merge.
- Mobile keeps the "combine these?" confirmation *inside* the modal rather than opening an action sheet over it (stacked sheet + modal on a phone is undismissable).
- `scripts/test-fleet-sync.mjs` runs the real module in a stubbed browser: 35 assertions. Every rule guard was also verified against the live database.
- **App Check: decided against.** It requires the Firebase JS SDK to mint tokens, a reCAPTCHA v3 registration, and Google's reCAPTCHA script on the page. Enforcement would break the REST implementation outright unless all three are added. That means two CDN dependencies in a deliberately dependency-free offline-first app, plus a tracking script on a site that uses GoatCounter precisely to avoid one. What it buys is protection against scripted quota abuse, but Spark has no card attached so no bill is possible: the worst case is sync pausing until the daily quota resets, and rule-denied reads are not charged anyway. Revisit only if abuse actually happens.
- **Automatic syncs are rate limited instead** (`MIN_AUTO_GAP`, 15s). List building is bursty (adding eight ships is eight saves), so without a floor heavy use, or a future bug looping `saveFleets`, could spend the daily write allowance. "Sync now" is explicit and never delayed.

### 2026-07-29: Mobile action-sheet icons; two-column print dropped
- Material Symbols (outlined, 24px) inlined as an `ICON_PATHS` map in `mobile.js` rather than pulled from Google's font CDN, so the sheets still draw icons offline. `showActionSheet` items take an optional `icon` key.
- An icon on any item sets `has-icon` on all of them, so a mixed sheet stays aligned. Labels sit in `.as-label` and wrap rather than truncate.
- Iconed: options menu, fleet menu, battlegroup menu, the offline sub-sheet, and the delete/remove confirm prompts. The starter-fleet list stays iconless (homogeneous faction choices).
- `mobileOfflineSync` now writes to `.as-label` instead of the button's `textContent`, which would have wiped the icon mid-download.
- Removed two-column print from mobile: the `dfc_print2col` read in the PDF export and the `.pr-2col` CSS. Desktop print preview is unaffected and still offers it.

### 2026-07-29: Browser Back dismisses layers instead of leaving the app
- Both apps park a single `pushState` guard entry (`{dfcGuard:1}`) whenever anything dismissible is showing. `popstate` closes the top layer and re-arms; closing by any other means unwinds the entry via `history.back()` behind a `backGuardSelfPop` flag.
- Desktop priority: rule tooltip → game-size popover → print preview → topmost `.modal-overlay.active`. View-to-view Back still runs off the hash router.
- Mobile priority: rule sheet → action sheet → modal → `goBack()` on the screen stack. Back only leaves the app from the fleet list. Note `history` inside `mobile.js` is the local nav stack, so browser calls use `window.history`.
- A document-level click listener re-syncs the guard on a microtask, so tooltips and popovers created ad hoc by click handlers do not need per-call-site wiring.

### 2026-07-21: Download the app for offline use
- **Explicit offline download in both apps** (desktop Settings → "Offline use", mobile menu → "Offline use…"). Fetches every file in `data/offline-manifest.json` (531 files, ~28 MB) into a dedicated `dfc-offline` cache. Before, the service worker only cached pages the user happened to visit, so an unbrowsed faction was missing without signal.
- Auto-refresh only on positively-identified wifi, only for an already-downloaded bundle over a week old. `navigator.connection.type` is Chromium-only, so iOS and Firefox stay manual by design.
- `sw.js`: `dfc-offline` is exempt from the activate-time purge, so a deploy no longer discards the download.
- New `scripts/gen-offline-manifest.py`. **Re-run after adding ship art or a faction JSON**, or new files are silently excluded from offline downloads.
- a11y: added `--success-ink` / `--warn-ink` / `--warn-bg`. The existing `--success` (#3e9945) is 3.2:1 on paper and fails AA as text; `--success-ink` measures 6.1:1 light, 9.0:1 dark.

### 2026-07-19: Report a bug, with a screenshot
- **"Report a bug" link added to both apps** (desktop Settings, mobile settings + fleet menus). Points at a GitHub issue form (`.github/ISSUE_TEMPLATE/bug_report.yml`) so a screenshot can be pasted or dragged straight in, which the `mailto:` feedback link made awkward. The email link is unchanged for general feedback.
- GitHub Issues was already enabled on the repo, so nothing needed turning on.

### 2026-07-19: Clipped-text sweep (both apps)
- **Weapon names no longer truncate.** `.weapon-col-name` (desktop ship card + picker) and `.calc-weapon-name-lbl` (combat calculator) were `overflow:hidden` + `text-overflow:ellipsis`, cutting gameplay text such as the 39-char "UF-4200 Mass Driver Turret Core Battery". Both now wrap.
- **Art-carousel sculpt labels no longer truncate** (`.hero-art-label`, both apps).
- Verified with a live DOM sweep (`scrollWidth > clientWidth` on every clipping leaf node) across builder, ship picker, ship detail and mobile fleet/group screens: **0 clipped elements**.
- Checked and deliberately left alone: `.group-nav-name` (dead code, `#groups-nav` is not in index.html), `.topbar-context` and `.float-label` (app chrome, not gameplay text; the fleet name is shown in full on the page).
- Also confirmed the desktop points counters already update correctly on removal (511 → 429 instantly), so the stale-counter bug was mobile-only.

### 2026-07-19: Mobile: live points counter and long ship names
- **Top-bar points counter no longer goes stale.** It was only refreshed by `updateAppBar()` on navigation, so removing a ship or group left it showing the old total while the in-page fleet total updated. The detail renderers now refresh the app bar in place.
- **Long ship names no longer collide with the points value.** `.list-row-title` was `white-space: nowrap` + `text-overflow: ellipsis` with no right gutter, so long names were both clipped and butted against the points column. Titles now wrap and carry a gutter; `.justify-between` rows gained a minimum gap. Verified at 375px and 320px.

### 2026-07-19: Crippled ships: rules correction
- **Removed some halving damage stuff. I'm sorry.**
- **Crippled no longer halves weapon Attack dice.** Play Mode displayed every weapon's Attack value halved once a Capital Ship became Crippled. That is not a Dropfleet rule and never has been. It was invented, not sourced. Rulebook 7.3.6: a Capital Ship reduced below half its starting Hull rolls 2D6 once on the Crippling Effects table, and nothing else. Weapon profiles are unaffected. Attack values now display unchanged. Both apps.
- **Crippled threshold corrected.** It triggered at exactly half Hull; the rulebook says *below* half. A Hull 8 ship becomes Crippled at 3 remaining, not 4. Odd Hull values were already correct.

### 2026-07-16: Admiral abilities in shared lists
- **Shared fleet links now show admiral abilities.** Each admiral card in the shared view now displays innate abilities (gold-bordered chips) and chosen table picks below the name/level/points row. Generic admirals are unaffected.
- **Copied army list text includes abilities** as sub-bullets under each admiral (innate marked "(innate)", chosen picks listed plain).

### 2026-07-14: Play Mode: weapon Special rules always readable
- **Ship-specific weapon rules are now tappable in Play Mode.** Weapon Special chips already opened their verbatim rules for shared glossary keywords (Burnthrough, Focused, Fusillade…). Now a weapon whose Special names a *ship-specific* rule (Advanced Artillery, Bombardment Spine, Explosive and the like, whose text lives on the ship rather than in the shared glossary) falls back to that ship's own rules, so tapping it shows the rule instead of leaving dead, unreadable text. Both apps.

### 2026-07-09: Play Mode: Crippled toggle + desktop crippling fix
- **Crippling effects behind a "Crippled" toggle.** The On Fire / systems-offline / orbital-decay trackers no longer clutter every healthy Capital Ship: they collapse behind a "Crippled" pill next to the HP control. The pill glows red once the ship is genuinely crippled (≤ half hull) and carries a dot when effects are logged while the panel is closed, so nothing gets forgotten.
- **Fixed: desktop crippling never fired.** Ships whose data has no explicit tonnage stat fall back to the full category word ("Medium") rather than the code ("M"), so `PLAY_CAPITAL` never matched them, so no crippled state and no tonnage colours. Now normalised (`playTonCode`) so both representations resolve correctly. Mobile was already using codes and unaffected.

### 2026-07-09: Play Mode: tap/hold orders, tappable rules, interactive launch
- **Orders: tap to set, hold to read.** Tapping an order chip now just sets it (and applies the weapon greying); the full rules open only on a long-press, so switching orders mid-game no longer spams a rules popup. Built on Pointer Events with a movement-cancel so it doesn't fight scrolling.
- **Launch assets are interactive.** The asset name is tappable for its verbatim activation rules (`LAUNCH_RULES`, ported to desktop for parity), its specials (Limited/Penetrator/Alt) are tappable rule chips, and the whole launch row greys out with a "cannot launch" note under Max Thrust and Damage Control (which forbid launching).
- **Weapon Special column is now tappable**, each named rule (Burnthrough, Focused, Fusillade…) is a chip that opens its rules, matching the ship special rules and the builder.

### 2026-07-09: Play Mode: orders that work, stat/arc symbols, VP tracking
- **Orders now do something.** Selecting an order greys out the weapons a ship cannot fire under it and shows a plain-language note, driven verbatim from rulebook 2.3.1: Silent Running / Max Thrust fire nothing, Weapons Free fires everything, General Quarters fires up to half (rounded up), Course Change fires one, and Damage Control fires one Close Action weapon only (type-C weapons stay lit, the rest grey out).
- **Symbols everywhere.** Stat cells (Thrust, Scan, Sig, and the Energy/Kinetic/Backup save shields) and the weapon table's firing arcs now use the same icon language as the rest of the app, reusing the shared `STAT_ICONS`/`ARC_ICONS`.
- **Hull control fixed.** The pill now reads "HP": − takes a point of damage (red), + repairs a hull point (green). The polarity was previously backwards.
- **VP tracking** (My VP / Opp VP) and an Opp Groups counter that auto-calculates Pass tokens (rulebook 4.3.1). Both desktop and mobile.

### 2026-07-09: Quieter ship class next to named flagships
- A named famous-admiral flagship (e.g. "Fortune's Fancy") now shows its ship class in a smaller, muted inline aside on the same line, "Fortune's Fancy (Tribune Battlecruiser)", instead of the class competing at full size with the flagship's proper name. Both apps; `flagshipLabel()` gained a third `asHtml` param so the plain-text army-list export keeps its unstyled "Name (Class)" output unchanged.

### 2026-07-09: Six Bioficer ships were missing their Class
- Sluice, Source, Syntax, Synthesis, Sierra and Shade showed only a single-word name with no ship Class, unlike every other ship in the roster. Verified byte-for-byte against the canonical Bioficer stats sheet and fixed to Sluice Supercruiser, Source Battlecruiser, Syntax Pocket Battleship, Synthesis Pocket Battleship, Sierra Pocket Battleship and Shade Pocket Battleship.
- Also filled in missing `tonnage`/`groupMin`/`groupMax`/`isRare`/`isUnique` fields for the same six ships (present on every sibling ship but absent here), and fixed Shade's Torpedo load, which was misnamed "Torpedoes", a naming mismatch that silently dropped its Corruptor-2 stat from the launch-asset lookup.
- `audit-special-rules.py` and `audit-group-range.py` both pass clean after the fix.

### 2026-07-09: Admiral initiative wording fix; Bioficer Torpedo Corruptor-2
- Mobile's generic-admiral picker said an Admiral "adds Level for AP & initiative". The AP half is correct, but initiative isn't additive: per rulebook section 6.3, only the single highest-Level Admiral on the table (or all sides if tied for highest) adds a flat +1 to their initiative roll. Corrected the wording to "adds Level for AP; highest-Level Admiral adds +1 to Initiative".
- Fixed the Bioficer Torpedo launch asset, which was missing its Corruptor-2 special rule (present on the official stats sheet). Any ship carrying a Torpedo load, e.g. the Bastion Battleship, now shows it correctly.

### 2026-07-09: Battlegroup reordering rebuilt on Pointer Events
- Drag-to-reorder battlegroups (desktop) was built on native HTML5 drag-and-drop, which iOS Safari never fires for touch at all and Android handles inconsistently, so it silently didn't work on touchscreens and felt fragile with a mouse. Rebuilt on Pointer Events (`setPointerCapture`), which behave identically for mouse, touch and pen. Same-weight-class-only restriction and insertion indicator are unchanged.
- Mobile's battlegroup list now auto-buckets by weight class (Colossal > Heavy > Medium > Light > Payload) with a divider between each, matching desktop's overview panel and the printed/shared sheet. Previously mobile showed groups in raw insertion order on screen, which could look different from what got printed. Added the same Pointer Events drag handle to reorder within a class.
- Found and left in place (harmless, matches the new mechanism if ever revived): desktop's sidebar battlegroup nav list (`#groups-nav`) is dead code from an earlier layout, because the element it targets no longer exists in the current builder, which now uses only the center overview panel.

### 2026-07-08: Namesake pronunciations: 12 more ships, search, admiral bios
- Wrote and added the 12 namesakes that were missing a pronunciation guide: Melusine, Rusalka, Nereid, Fossegrim, Kikimora (desktop + mobile); Scipio, Myrmidon, Vicarius and Aaru (desktop only, shown under a ship's "Also available as" counts-as variant, which mobile doesn't render).
- Ship search (desktop + mobile) now also matches a ship's Namesake text, so searching a mythological/folklore name finds its ship even if that word isn't in the ship's own name.
- For three Shaltari/Resistance famous admirals whose own CHARACTER name is the hard one to say, not their flagship's class (Quetzalcoatl, Mergen the Learned, Nguen), the pronunciation weaves into the first mention of their name in their own Admiral bio (desktop only; mobile has no admiral bio panel).
- Style: pronunciations now read as "A Rusalka (roo-SAL-kuh) is..." rather than leading with the bare linked name, matching common English phrasing.

### 2026-07-08: How do you say it? Namesake pronunciations
- Ships named after hard-to-pronounce people, places and creatures now carry a pronunciation guide in the Lore panel, woven into the Namesake line at the first mention, e.g. "Namesake: Theseus (THEE-syoos) was the legendary king and founding hero of Athens...". Tap the respelling to hear it spoken aloud.
- Covers the trickiest namesakes across every faction (PHR Greek myth, Scourge folklore, Shaltari minerals, plus place and admiral names like Kyiv, Reykjavik and Yi Sun-sin), leaning toward the source-language pronunciation where two are commonly accepted. Data lives in `data/pronunciations.json` (word → respelling / IPA), rendered only on the Namesake line.
- Dark mode readability: fixed the admiral ("generals") panels, which fell back to a light cream background in dark mode (an undefined `--surface` token) and left their text unreadable; also lifted the changelog title colour so it reads on dark.

### 2026-07-08: Scourge missing special rules
- The Bannik Pocket Battleship now has its Oculus Booster rule, which had been dropped when the Scourge fleet was updated to the latest edition. Its Special line reads "Command Ship-1, Oculus Booster" again.
- The Kikimora and Fossegrim Pocket Battleships now carry their Feature Carrier rule (choose a Scourge Deployable Feature at the start of the game), which was likewise missing.
- Added `scripts/audit-special-rules.py`, an automated data check so a ship can no longer silently lose one of the rules printed in its Special column when a fleet is re-ingested from a new edition PDF.

### 2026-07-05: Kalium KNC fixes & launch totals
- Fixed the Kalium KNC-5 Line Cruiser (now 70 pts each, 140 for the minimum group of 2) and the KNC-12 Fleet Carrier (now 115 pts each, 230 for a group of 2). Both had wrongly shown the bare 45 pt Light Cruiser hull, with their loadout never costed in.
- The KNC-12 is a Fleet Carrier, not a Line Cruiser - fixed its name everywhere it appears (it had wrongly copied the KNC-5's class name).
- Both KNC ships now use their correct group size of 2 to 3, and only appear under the "Additional ships" toggle (they are Counts As resin models from the Misc ship stats).
- Launch bays now add up: a ship with two Fighters & Bombers Launch 2 bays reads as Launch 4, rather than "Launch 2 x2". Applies everywhere launch assets are shown, including the printed sheet, where two identical loads previously printed as separate, unmerged lines.
- High Power is no longer listed as a standing special rule just because a weapon can Overcharge. It only matters when a weapon is actually Overcharged, so it now lives inside the Overcharge rule text instead of on every card.
- Corrected the group sizes of three more Additional ships whose printed range disagreed with what the builder allowed: LKS Dredger (1 to 2), T-Type Tugboat (1 to 4) and Argonaut (1 to 2).
- Added a data audit (`scripts/audit-group-range.py`) that flags any ship whose printed group range disagrees with the group size the builder enforces.

### 2026-07-04: Mobile Resistance Fast Play fix
- Brought the mobile Resistance Fast Play sheet to parity with desktop. It now builds the correct modular Cruiser, Strike Carrier and Heavy Frigate hulls with their systems pre-selected and their proper sheet names (VH2A Gun Cruiser, TFCS Hybrid Carrier, L2BR Fast Transport, TL Strike Carrier, CT Attack Frigate), instead of unequipped generic cruisers.

### 2026-07-02: Bastion ship-stats fix
- Fixed the buildable Bioficer Bastion Battleship: it is 225 pts with BS 5+ (it had wrongly carried the Agency flagship Bastion's 245 pts and BS 4+). Its main gun reads Gravitic Hyperlance (Arrest-2) again, and the Torpedo is an optional +20 upgrade. The Agency flagship Bastion is unchanged and remains correct.

### 2026-07-02: Print, reordering & rules fixes
- Battlegroup reordering: each group card now shows a drag handle (whenever its weight class holds two or more groups), so you can drag to reorder groups within a class. The handle previously never rendered.
- Print and Print Preview: a battlegroup heading no longer prints alone at the foot of a page while its ship card flows onto the next.
- Rules text no longer splits mid-sentence across a page break, in both Big mode and the compact Roster layout.
- The Argonaut's "Mind of its Own" is now enforced when building a list: no Admiral can be assigned to it, and its points do not count toward your Medium-tonnage allowance (rulebook 4.2 Light/Heavy limits).

### 2026-07-01: New civilian ships
- Two new ships from the Civilian Ships & Scenarios update: the EX-7 Packet Runner (UCM courier, 57 pts) and the Argonaut (space-dwelling astrofauna, 112 pts). Both can be taken in any fleet, under the Misc Ships filter.

### 2026-06-29: Fleet sorting, abilities table & fixes
- Battlegroups auto-order by weight class (Colossal first, then Heavy, Medium, Light); drag the grip handle to reorder within a class.
- Printed and exported sheets list one consolidated table of every usable Admiral Ability (with AP cost) and follow the builder's group order.
- Print Preview page-break markers now reflect how cards actually stay together, so the page count is accurate.
- Slimmer Settings panel; all print options moved into Print Preview.
- Fixed the buildable Zenith Dreadnought: it no longer comes with preselected hardpoint weapons.

### 2026-06-26: New rules editions + heroes
- Scourge updated to the latest edition: Oculus Beam Array Attack 2→3 (Shadow, Umbra, Banshee, Akuma, Flayer), Shadow & Umbra points changes, reworked Oculus Booster rule.
- Eight new Scourge ships: Nereid, Rusalka, Nixie, Gloam, Kikimora, Bannik, Melusine, Fossegrim.
- Three new Scourge Deployable Features: Skybane Halo, Shrouding Platform, Infestation Bastion.
- New hero ships: Avram Bei (PHR, the Subatomic) and Rhiannon Major (UCM, the Leaden Triad).
- Famous-admiral flagship Porter abilities now count toward your fleet Payload capacity.
- Sharper, higher-resolution ship art thumbnails.

### 2026-06-25: Ship-stats accuracy pass
- Audited every famous-admiral flagship against the official Combined Fleet Stats PDFs and fixed missing or wrong weapons, stats and points.
- Fixed missing Alt-fire weapon modes and several weapon stat errors.
- Restored 14 ships' full lore and corrected scrambled lore order on 16 ships; fixed the UCM Defence Hangar / Munitions Platform art swap.

### 2026-06: Earlier highlights
- New Recruit list import.
- Exact-odds combat damage calculator on ship/weapon cards.
- Collection tracker: record the ships you own and filter the picker to what you can build.
- Print overhaul: per-ship thumbnails, ink-saver and density toggles, page-break preview.
- Name your battlegroups (names persist, share and print).
