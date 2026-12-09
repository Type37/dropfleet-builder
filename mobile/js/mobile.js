/* ═══════════════════════════════════════════════════════════
   DFC Mobile, App Logic
   Hobgoblin-style linear stack navigation.
   Uses the SAME fleet schema as the desktop app (dfc_fleets):
     fleet.battleGroups[].ships[] storing { shipKey, groupCategory, points, loadouts }
     fleet.admirals[], fleet.spaceStation, fleet.gameSize
   so fleets are fully interoperable between desktop and mobile.
   ═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ── State ─────────────────────────────────────────────── */
  // Feedback emails the maker directly, prefilled with guided questions.
  const FEEDBACK_HREF = 'mailto:warlore1@outlook.com?subject=' +
    encodeURIComponent('Dropfleet Builder feedback') + '&body=' +
    encodeURIComponent(
      'Thanks for helping improve the Dropfleet Commander Fleet Builder.\n\n' +
      '1. What were you trying to do, and could you finish it?\n\n' +
      '2. Did anything look wrong (a points cost, a stat, a rule)?\n\n' +
      '3. What would make you use it for your next game?\n\n' +
      '4. How long have you played DFC?\n'
    );
  // Bug reports go to GitHub Issues rather than the mailto, because a screenshot
  // can be pasted or dragged straight into the issue form. Mirrored in app.js.
  const BUG_HREF = 'https://github.com/Type37/dropfleet-builder/issues/new?template=bug_report.yml';
  const FACTIONS = {};         // raw faction JSON keyed by faction key
  let RULES_DB = {};           // shared rules glossary
  let rulesWiki = null;        // verbatim rulebook tree from ../data/rules-wiki.json (lazy)
  let rulesFaq = null;         // TTCombat's current FAQ answers from ../data/rules-faq.json (lazy)
  let SECONDARY_OBJECTIVES = []; // [{name, description}], pick 2 per game
  let EDITION = null; // {month, file}: the newest TTCombat file the data was built from
  let STATION_ARMAMENTS = null;  // universal Fleet Space Station armaments/upgrades
  let fleets = [];
  let activeFleet = null;
  let activeGroupIdx = -1;     // index into activeFleet.battleGroups
  let activeAdmiralIdx = -1;   // index into activeFleet.admirals
  let pickerFilter = 'all';            // tonnage filter, pick ONE (radio)
  let pickerAttrs = new Set();         // attribute filters, multi-select (AND)
  let pickerSort = { key: 'points', dir: 'asc' };  // default: cheapest first
  // Mirrors the desktop "Additional Ships" setting: mercenaries / cross-faction /
  // optional units have no ship art, so they're hidden until this is toggled on.
  let pickerShowExtra = localStorage.getItem('dfc_show_extra') === '1';
  // One-time reset: misc ships default OFF (clears any stale "on" from testing).
  try { if (localStorage.getItem('dfc_misc_off_v1') !== '1') { pickerShowExtra = false; localStorage.setItem('dfc_show_extra', '0'); localStorage.setItem('dfc_misc_off_v1', '1'); } } catch (e) {}

  /* ── Collection (models you own) ──────────────────────────────
   * { factionKey: { shipKey: count } } under 'dfc_collection'. The schema and the
   * ship keys are shared with desktop: both key ships by the faction JSON's group
   * id, so a collection recorded on either app reads correctly on the other.
   * Opt-in, like desktop: the picker chip and filter stay hidden until the user
   * turns the feature on, so nobody who does not track models sees the clutter. */
  let collection = {};
  let collectionFaction = 'ucm';
  let collectionFilterOn = false;   // picker "In collection" filter
  let showCollection = localStorage.getItem('dfc_show_collection') === '1';
  function loadCollection() {
    try { collection = JSON.parse(localStorage.getItem('dfc_collection') || '{}'); }
    catch (e) { collection = {}; }
  }
  function saveCollection() {
    try { localStorage.setItem('dfc_collection', JSON.stringify(collection)); } catch (e) {}
  }
  // Civilian and mercenary ships any fleet can take are one set of models, so
  // they are counted once under `civilian` (the Civilian Ships tab), whichever
  // fleet asks. Same rule and ids as desktop. Palatine and the Kalium KNCs are
  // Resistance ships flagged Misc; they stay with their faction.
  const COLL_FACTION_OWNED_MISC = new Set(['39f3-e983-5400-5b03', '675e-18e1-0e9c-c3f1', '5554-9f7d-880e-8f1f']);
  const isCivilianGroup = g => !!(g && g.ship && g.ship.additional) && !COLL_FACTION_OWNED_MISC.has(g.id);
  const collDb = fk => fk === 'civilian' ? 'ucm' : fk;
  function collectionBucket(faction, key) {
    if (faction === 'civilian') return 'civilian';
    const fac = FACTIONS[faction];
    const g = fac && Array.isArray(fac.groups) && fac.groups.find(x => x.id === key);
    return g && isCivilianGroup(g) ? 'civilian' : faction;
  }
  // A count recorded before the Civilian Ships tab sat under a faction, maybe
  // under several for the same models. The first read moves the largest across.
  function adoptLegacyCivilian(key) {
    if (collection.civilian && collection.civilian[key] != null) return;
    let n = 0;
    Object.keys(FACTION_FILES).forEach(fk => {
      const c = collection[fk];
      if (c && c[key]) { n = Math.max(n, c[key]); delete c[key]; if (!Object.keys(c).length) delete collection[fk]; }
    });
    if (n > 0) { (collection.civilian = collection.civilian || {})[key] = n; saveCollection(); }
  }
  function ownedCount(faction, key) {
    const b = collectionBucket(faction, key);
    if (b === 'civilian') adoptLegacyCivilian(key);
    return (collection[b] && collection[b][key]) || 0;
  }
  function setOwned(faction, key, n) {
    n = Math.max(0, Math.floor(n) || 0);
    const b = collectionBucket(faction, key);
    if (b === 'civilian') adoptLegacyCivilian(key);
    if (!collection[b]) collection[b] = {};
    if (n === 0) delete collection[b][key]; else collection[b][key] = n;
    if (collection[b] && !Object.keys(collection[b]).length) delete collection[b];
    saveCollection();
  }

  // Filled check for selected/active toggle states (replaces the old "✓" text
  // glyph, which rendered as an emoji on some platforms). Inherits colour from
  // the host control via currentColor.
  const CHECK_SVG = '<svg class="check-icon" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5"/></svg>';

  const FACTION_FILES = {
    ucm: '../data/faction-ucm.json',
    phr: '../data/faction-phr.json',
    scourge: '../data/faction-scourge.json',
    shaltari: '../data/faction-shaltari.json',
    resistance: '../data/faction-resistance.json',
    bioficer: '../data/faction-bioficer.json'
  };

  const FACTION_ICONS = {
    ucm: '../assets/factions/ucm.webp',
    phr: '../assets/factions/phr.webp',
    scourge: '../assets/factions/scourge.webp',
    shaltari: '../assets/factions/shaltari.webp',
    resistance: '../assets/factions/resistance.webp',
    bioficer: '../assets/factions/bioficer.webp'
  };

  // One-line beginner descriptors + ordering (beginner-friendly first)
  const FACTION_INFO = {
    ucm:        { name: 'UCM', order: 1 },
    scourge:    { name: 'Scourge', order: 2 },
    phr:        { name: 'PHR', order: 3 },
    shaltari:   { name: 'Shaltari', order: 4 },
    resistance: { name: 'Resistance', order: 5 },
    bioficer:   { name: 'Bioficers', order: 6 }
  };

  const GAME_SIZES = {
    skirmish:   { label: 'Skirmish',   min: 501,  max: 1000,  groups: 16, maxAdmiralLevel: 2, colossalMax: 0, time: '1–1.5 hrs' },
    clash:      { label: 'Clash',      min: 1001, max: 2000,  groups: 20, maxAdmiralLevel: 3, colossalMax: 1, time: '2–3 hrs' },
    battle:     { label: 'Battle',     min: 2001, max: 3000,  groups: 24, maxAdmiralLevel: 4, colossalMax: 2, time: '3–4 hrs' },
    reconquest: { label: 'Reconquest', min: 3001, max: 99999, groups: 28, maxAdmiralLevel: 5, colossalMax: 3, time: '4+ hrs' }
  };

  // Rulebook 4.2: Reconquest is open-ended — 28 Groups at 3001 points, then +4 Groups
  // for every full 1000 points above that (so 32 at 5000). Every other bracket has a
  // fixed cap, and a custom points limit inside one of those does not move it.
  function maxGroupsFor(fleet) {
    const size = GAME_SIZES[fleet && fleet.gameSize] || GAME_SIZES.clash;
    if (size.max < 99999) return size.groups;
    // 99999 is the "no custom limit" sentinel, not a 99999-point game - an
    // open-ended Reconquest keeps the printed baseline of 28.
    const limit = (fleet && fleet.pointsLimit) || size.min;
    if (limit <= size.min || limit >= size.max) return size.groups;
    return size.groups + 4 * Math.floor((limit - size.min) / 1000);
  }

  // Three-line size summary (rulebook 4.2): points range / group caps / admiral range.
  function gameSizeLines(s) {
    const pts = s.max >= 99999 ? `${s.min}+ points` : `${s.min}–${s.max} points`;
    const groups = `≤ ${s.groups} Groups${s.max >= 99999 ? ' (+4 per 1000 over ' + s.min + ')' : ''}${s.colossalMax > 0 ? `, ≤ ${s.colossalMax} Colossal Group${s.colossalMax === 1 ? '' : 's'}` : ''}`;
    return [pts, groups, `Admiral Level 1-${s.maxAdmiralLevel}`];
  }
  const RARE_MAX = { skirmish: 1, clash: 2, battle: 3, reconquest: 4 };

  // Haptics (Android web only; iOS Safari + unsupported browsers no-op silently).
  // Distinct patterns so actions feel different: a confident bump to add, a
  // double-tick to remove, a light tick for tweaks, a warning pulse when you tip
  // over the points limit.
  const HAPTIC = { tick: 8, add: 22, remove: [12, 35, 12], over: [0, 35, 45, 35] };
  function haptic(p) { if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) {} } }
  let _wasOverBudget = false;

  // 4 blocks that fill clockwise (TL, TR, BR, BL) as the game escalates.
  const GAME_SIZE_LEVEL = { skirmish: 1, clash: 2, battle: 3, reconquest: 4 };
  function gameSizeBlocks(key) {
    const lvl = GAME_SIZE_LEVEL[key] || 1;
    const clockwise = [0, 1, 3, 2];
    let html = '';
    for (let p = 0; p < 4; p++) html += `<span class="gs-block${clockwise.indexOf(p) < lvl ? ' filled' : ''}"></span>`;
    return `<span class="gs-grid">${html}</span>`;
  }

  // Starter-box fleets (mirrors desktop fastplaySpecs) — the "I have the starter set" path.
  const STARTER_SPECS = [
    { faction: 'ucm', name: 'UCM Fast Play', size: 'skirmish', groups: [
      ['medium','Bruges',1],['medium','Edmonton',1],['medium','San Francisco',1],
      ['light','Toulon',2],['light','New Orleans',2],['light','Lima',2]] },
    { faction: 'scourge', name: 'Scourge Fast Play', size: 'skirmish', groups: [
      ['medium','Sphinx',1],['medium','Hydra',1],['medium','Chimera',1],
      ['light','Gargoyle',2],['light','Harpy',2]] },
    { faction: 'phr', name: 'PHR Fast Play', size: 'skirmish', groups: [
      ['medium','Theseus',1],['medium','Ikarus',1],['medium','Orpheus',1],
      ['light','Pandora',2],['light','Medea',2]] },
    { faction: 'shaltari', name: 'Shaltari Fast Play', size: 'skirmish', groups: [
      ['medium','Obsidian',1],['medium','Basalt',1],['medium','Emerald',1],
      ['light','Topaz',2],['light','Opal',2],['light','Voidgate',3]] },
    { faction: 'bioficer', name: 'Bioficer Fast Play', size: 'skirmish', groups: [
      ['medium','Comet',1],['medium','Cavern',1],['medium','Catastrophe',1],
      ['payload','Prism Cell',1],['light','Fulcrum',2],['light','Foray',2],
      ['payload','Invasion Cell',2],['payload','Lander Cell',2]] },
    // Resistance fastplay ships are MODULAR (Cruiser/Strike Carrier/Heavy Frigate hulls
    // with chosen systems) and carry flavour names on the official sheet. Each is its own
    // group named for its sheet name, with its starting modules pre-selected (from the
    // Resistance Fastplay Sheet A5 2.3). Object-form entries: {cat, ship, qty, name, systems}.
    { faction: 'resistance', name: 'Resistance Fast Play', size: 'skirmish', groups: [
      { cat:'medium', ship:'Cruiser', qty:1, name:'VH2A Gun Cruiser', systems:['Vent Cannon Turret','N-31 Hybrid Gun Bank','N-31 Hybrid Gun Bank','Ablative Armour'] },
      { cat:'medium', ship:'Cruiser', qty:1, name:'TFCS Hybrid Carrier', systems:['XN-31 Mass Driver Turret','NC-16 Missile Bank','Fighters & Bombers','Scanner Array'] },
      { cat:'medium', ship:'Cruiser', qty:1, name:'L2BR Fast Transport', systems:['N-109 Bombardment Mortar Turret','Bulk Landers & Fire Ships','Bulk Landers & Fire Ships','Drive Refit'] },
      { cat:'light', ship:'Strike Carrier', qty:2, name:'TL Strike Carrier', systems:['N-31 Hybrid Gun Turret'] },
      { cat:'light', ship:'Heavy Frigate', qty:2, name:'CT Attack Frigate', systems:['NC-16 Missile Turret','Light Vent Cannon Turret'] }
    ] }
  ];

  /* ── Ship art ──────────────────────────────────────────── */
  const SHIP_ART = new Set([
    // PHR
    'achilles','agamemnon','agrippa','ajax','amphion','andromeda','antigonus',
    'antony','ariadne','augustus','avram','bellerophon','brutus','cadmus','caesar',
    'calypso','camilla','castor','cato','chrysaor','echo','electra','europa','ganymede',
    'harpocrates','hector','heracles','ikarus','jason','kairos','leonnatus',
    'medea','meleager','memnon','minos','octavius','odysseus','orion','orpheus',
    'otera','ourania','pandora','pegasus','perseus','philonoe','pollux',
    'pompeius','priam','ptolemy','remus','rhadamanthus','romulus','sarpedon',
    'seleucus','sysyphus','teucer','theseus','trajan',
    // UCM
    'babylon','beijing','berlin','boston','bruges','bucharest','busan','byzantium',
    'caracas','carthage','centurion','delhi','detroit','edmonton','frances','geneva',
    'gladiator','glasgow','halsey','hanoi','havana','havelock','istanbul',
    'jakarta','johannesburg','kyiv','lima','london','lysander','madrid',
    'milwaukee','newton','osaka','oslo','perth','reykjavik','rhiannon','rio','rome',
    'rotterdam','santiago','seattle','sheffield','siam','taipei','tayne',
    'thebes','tokyo','toulon','ulaanbaatar','vancouver','venice','vienna',
    'vilnius','warsaw','washington','weaver','yokohama',
    // Scourge
    'akuma','apsasu','bael','banshee','bannik','beelzebub','charybdis','chimera',
    'cthulhu','daemon','devil','djinn','dragon','ebisu','faust','fossegrim','gargoyle',
    'gloam','harpy','hiruko','hydra','ifrit','incubus','kikimora','kulshedra','lamassu','lucifer',
    'melusine','munifex','nephilim','nereid','nickar','nixie','nosferatu','parasite','raiju','raum',
    'revenant','rusalka','samael','scylla','shadow','shenlong','sphinx','strix',
    'succubus','wraith','wyvern','yokai',
    // Shaltari
    'actinium','amber','amethyst','aquamarine','azurite','baleares','basalt',
    'boracite','bronze','caesium','cerium','chromium','citrine','cobalt',
    'copper','diamond','emerald','euclase','gallium','glass','goethite',
    'gold','granite','helium','hematite','iridium','iron','jade','jet',
    'lanthanum','mercury','mesolite','natrolite','obsidian','onyx','opal',
    'painite','platinum','plutonium','ruby','sapphire','scoria','selenium',
    'shedu','silicon','silver','spinel','strontium','thorium','topaz',
    'turquoise','umbra','uranium',
    'nefertem','seti',
    // Resistance
    'aldrin','armstrong','barbarossa','collins','coloniser','drake','explorer',
    'farragut','galileo','guy','iowa','lexington','musashi','nelson','nimitz',
    'pathfinder','phalanx','senator','seneca','vanguard','yamamoto',
    // Resistance 260731 edition
    'actium','cyrus','darius','jutland','midway','retiarius','salamis',
    'secutor','trafalgar','xerxes',
    // Bioficer
    'binder','blackbird','brutal','cache','cacophony','carronade','cataphract',
    'cavern','charger','choral','cipher','combine','comet','conqueror',
    'construct','cosmic','diode','domain','foray','forestall','fresco',
    'fugue','fulcrum','gremlin','logic','mantle','matrix','monarch',
    'sagitarii','sanctum','scion','stature','supercell','tally','tine',
    'torrent','vertex','zenith','zodiac','aeon',
    // Bioficer May-2026 ships + previously art-less hulls/cells (desktop had these; mobile hid them)
    'anode','invasion','lander','prism','shade','sierra','sluice','source',
    'summoner','syntax','synthesis','torpedo'
  ]);
  const SHIP_ART_SPECIAL = {
    'Kronos Barge':'kronos_barge',
    'New York':'new_york','New Cairo':'new_cairo','New Mombasa':'new_mombasa',
    'New Orleans':'new_orleans','New Dubai':'new_dubai','Las Vegas':'las_vegas',
    'San Francisco':'san_francisco','Vilnius':'vilnius','Warsaw':'warsaw',
    'Hong Kong':'hong_kong','Nuuk':'nuuk',
    'Heavy Cruiser':'heavy_cruiser','Heavy Frigate':'heavy_frigate',
    'Light Cruiser':'light_cruiser','Strike Carrier':'strike_carrier',
    // Regular Resistance Cruiser hull — checked after Heavy/Light Cruiser above so
    // those keep their own art (startsWith). Without this it had no art and was
    // hidden whenever the "Additional ships" toggle was off.
    'Cruiser':'cruiser',
    // Civilian / industrial / mercenary ships (cross-faction "Misc Ships") — wire
    // their transparent art so they show with art instead of being hidden/blank.
    'Anode':'anode_the_melter',
    'Argonaut':'argonaut_astrofauna',
    'DH-Type Penal Transport':'dh_type_penal_transport',
    'EX-7 Packet Runner':'ex7_packet_runner',
    'Frigate':'frigate',
    'Hyperyacht Aurorum':'hyperyacht_aurorum',
    'Hyperyacht Somniferum':'hyperyacht_somniferum',
    'Jah':'jahetar_startrader',
    'Kalium KNC-12':'kalium_knc12',
    'Kalium KNC-5':'kalium_knc5',
    'LKS Dredger':'lks_dredger',
    'M-Type Barge':'m_type_barge',
    'OBV-64':'obv_64_oblivion_barge',
    'PRK-91':'prk_91_provenance_ark',
    'Palatine Command Barge':'palatine',
    'Pungari Thresher':'pungari_thresher',
    'SLM-9':'slm_9_resupply_hauler',
    'T-Type Tugboat':'t_type_tugboat',
    'Type-87':'type_87_terminus_harvester',
    'VX-22 Flenser':'vx_22_flenser',
    'The Hated':'the_hated',
    'Summoner Cell':'summoner_cell','Prism Cell':'prism_cell',
    'Torpedo Cell':'torpedo_cell','Lander Cell':'lander_cell',
    'Invasion Cell':'invasion_cell',
    'Yi Sun-sin':'yi-sun-sin','Voidgate':'voidgate',
    'Bastion':'bioficer_battleship_bastion',
    'Binary':'bioficer_battleship_binary',
    'Bishop':'bioficer_battleship_bishop',
    'Callous':'callous','Catastrophe':'catastrophe',
    'Triumvir':'triumvir','Tribune':'tribune','Disciple':'disciple',
    'M.A.B. 67':'mab_67_fuel_transport',
    'MK Mass Transporter':'mk_mass_transporter',
    'PSC Interdictor':'psc_interdictor',
    'M-Type':'m-type','El Paso':'el_paso',
    // TTCombat's CDN serves two cuts of UCM 260828: "Frances" and "Francis" Mendoza.
    'Francis Mendoza':'frances'
  };
  const ADMIRAL_ART = {
    'claudia rhee':'claudia_rhee','gaius chau':'gaius_chau','javelin':'director_javelin',
    'helena of asgard':'helena_of_asgard','halsey':'halsey','havelock':'havelock',
    'weaver':'weaver','tayne':'tayne','ascendant':'ascendant_zenith',
    'agency':'agency_bastion','atom':'atom_scion','atlas':'atlas_catastrophe','genitor':'genitor',
    'nguen':'nguen_olympus'
  };

  function shipArtPath(name) {
    if (!name) return null;
    for (const [prefix, file] of Object.entries(SHIP_ART_SPECIAL)) {
      if (name.startsWith(prefix)) return `../assets/art/${file}.webp`;
    }
    const first = name.split(/\s+/)[0].toLowerCase();
    return SHIP_ART.has(first) ? `../assets/art/${first}.webp` : null;
  }
  // Ships with an alternate resin sculpt at ../assets/art/<slug>_resin.webp — the
  // same ship, a different physical model, offered as alternate hero art.
  const SHIP_ALT = new Set(['rhadamanthus','beelzebub','beijing','bronze','daemon','delhi','devil','diamond','dragon','goethite','gold','hanoi','hematite','heracles','kairos','lucifer','minos','new_york','platinum','sarpedon','silver','tokyo']);
  function shipAltArt(name) {
    if (!name) return [];
    let slug = null;
    for (const [prefix, file] of Object.entries(SHIP_ART_SPECIAL)) {
      if (name.startsWith(prefix)) { slug = file; break; }
    }
    if (!slug) slug = name.split(/\s+/)[0].toLowerCase();
    return SHIP_ALT.has(slug) ? [`../assets/art/${slug}_resin.webp`] : [];
  }
  // Small-display variant of an art URL for picker cards and list-row thumbs
  // (the source art is ~1100-1500px but shown at 52-96px). Heroes and print keep
  // the full image. Thumbs are 200px webps in assets/art/thumb/.
  function thumbUrl(url) { return url ? url.replace('/art/', '/art/thumb/') : url; }
  // Deployable-feature art (a subset have cutouts): assets/art/feat-<slug>.webp.
  const FEATURE_ART = new Set(['aegis-platform', 'comms-platform', 'torpedo-platform']);
  function featureArtPath(name) {
    if (!name) return null;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return FEATURE_ART.has(slug) ? `../assets/art/feat-${slug}.webp` : null;
  }
  // Space-station art. The three generic stations (Small/Medium/Large) share a
  // model, so they reuse one faction image; faction-specific stations match by
  // name. Only high-confidence matches return art — the rest keep the blank
  // thumb rather than show a wrong picture.
  // Faction-specific stations → their transparent renders in assets/art/stations/.
  // Names are unique across factions, so a flat name→file map is unambiguous. The
  // generic Small/Medium/Large Space Stations have no dedicated art (kept blank
  // rather than showing the wrong faction's model). Mirrors desktop js/app.js.
  const STATION_NAME_ART = {
    'Hypershredder': 'bioficer-hypershredder', 'Hypersummoner': 'bioficer-hypersummoner',
    'Defence Halo': 'phr-defence-halo', 'Orbital Picket': 'phr-orbital-picket',
    'Orbital Outpost': 'phr-orbital-outpost', 'Orbital Spire': 'phr-orbital-spire',
    'Grand Station': 'resistance-grand-station', 'Astrobotanical Outpost': 'resistance-astrobotanical-outpost',
    'Ephyra': 'scourge-ephyra', 'Nematocyst': 'scourge-nematocyst',
    'Gatestation': 'shaltari-gatestation', 'Grav Hook': 'shaltari-grav-hook',
    'Anchor': 'shaltari-anchor', 'Shuriken': 'shaltari-shuriken',
    'Defence Hangar': 'ucm-defence-hangar', 'Munitions Platform': 'ucm-munitions-platform',
  };
  function stationArtPath(factionKey, station) {
    if (!station) return null;
    const f = STATION_NAME_ART[station.name];
    return f ? `../assets/art/stations/${f}.webp` : null;
  }
  // Two universal station upgrades have their own art; shown as a small thumb on
  // the upgrade row in the armament picker. Mirrors desktop js/app.js.
  const STATION_UPGRADE_ART = { 'Astrobotanical Lab': 'astrobotanical-lab', 'Defence Grid': 'defence-grid' };
  function stationOptThumb(name) {
    const f = STATION_UPGRADE_ART[name];
    return f ? `<img class="sys-option-art" src="../assets/art/thumb/stations/${f}.webp" alt="" loading="lazy" onerror="this.remove()">` : '';
  }
  function admiralArtPath(name) {
    if (!name) return null;
    const lower = name.toLowerCase();
    for (const [pat, file] of Object.entries(ADMIRAL_ART)) {
      if (lower.includes(pat)) return `../assets/art/${file}.webp`;
    }
    return null;
  }

  // TTCombat store links. Ships sell in boxed sets, so a name search returns
  // cross-faction noise. Honour an explicit ship.storeUrl; else land on the
  // ship's FACTION collection page (always the right faction); else name search.
  const TTC_FACTION_TAG = {
    ucm: 'ucm', phr: 'phr', scourge: 'scourge', shaltari: 'shaltari',
    resistance: 'resistance', bioficer: 'bioficers'
  };
  function shipStoreUrl(name, ship) {
    if (ship && ship.storeUrl) return ship.storeUrl;
    const tag = TTC_FACTION_TAG[activeFleet && activeFleet.faction];
    if (tag) return 'https://ttcombat.com/collections/dropfleet-commander/faction_' + tag;
    return 'https://ttcombat.com/search?q=' + encodeURIComponent((name || '').trim());
  }
  // Wrap a ship <img> in a TTCombat store link (no icon overlay; the art itself
  // is the link). Used only on single-ship hero art (group detail + ship card
  // sheet), not in list/picker thumbnails.
  function shopLinkImg(name, imgTag, ship) {
    if (!imgTag) return '';
    const url = shipStoreUrl(name, ship);
    return `<a class="shop-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Find ${esc(name || 'this ship')} on the TTCombat store" onclick="event.stopPropagation()">${imgTag}</a>`;
  }
  const MODELS_ICON = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4h9v9H2z"/><path d="M5 4V2h9v9h-2"/></svg>';
  // Alternate-sculpt store links (e.g. the PHR Leonidas kit is an alt Agamemnon).
  // A ship's `altSculpts` is [{name, url}]; rendered as a small line in the sheet.
  function altSculptLinks(ship) {
    const alts = ship && Array.isArray(ship.altSculpts) ? ship.altSculpts : [];
    if (!alts.length) return '';
    const links = alts.map(a => `<a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${esc(a.name)}</a>`).join(', ');
    return `<div class="ship-alt-sculpt">${MODELS_ICON} Alternate sculpt: ${links} <span class="ship-alt-sculpt-src">(TTCombat)</span></div>`;
  }
  // Buyable model versions for a ship: ship.models = [{label, url}] (e.g. Plastic /
  // Resin (direct) / Alternate resin: Atlantis). Falls back to the older
  // altSculpts line for ships not yet given a models list.
  function renderShipModels(ship) {
    const models = ship && Array.isArray(ship.models) ? ship.models : [];
    if (!models.length) return altSculptLinks(ship);
    const links = models.map(m =>
      `<a class="ship-model-link" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${esc(m.label)}</a>`
    ).join('');
    return `<div class="ship-models"><span class="ship-models-lead">${MODELS_ICON} Models</span>${links}<span class="ship-models-src">TTCombat</span></div>`;
  }

  // Status glyphs for validation rows — clean line icons, no emoji (a skull read
  // as "your fleet is dead" for what is really "add an admiral"). currentColor
  // inherits the row's state colour (danger / gold / green).
  const STATUS_ICON = {
    error: '<svg class="status-svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="8"/><line x1="10" y1="5.6" x2="10" y2="10.6"/><circle cx="10" cy="13.9" r="0.95" fill="currentColor" stroke="none"/></svg>',
    // eos-icons "organization" (org chart) — a command-hierarchy mark for the
    // admiral-required row (inlined; the app ships with no build step).
    admiral: '<svg class="status-svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.01 10.99h-7v-2h-2v2H3.47v4h2v-2h5.54v2h2v-2h5.5v2h2v-4z"/><circle cx="12.01" cy="4.51" r="2.5"/><circle cx="4.47" cy="19.49" r="2.5"/><circle cx="12.01" cy="19.49" r="2.5"/><circle cx="19.51" cy="19.49" r="2.5"/></svg>',
    warn: '<svg class="status-svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.2 18.2 16.6 1.8 16.6Z"/><line x1="10" y1="8.2" x2="10" y2="11.8"/><circle cx="10" cy="14.4" r="0.9" fill="currentColor" stroke="none"/></svg>',
    ok: '<svg class="status-svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="M6.3 10.3 8.8 12.8 13.7 7.2"/></svg>'
  };

  // Firing-arc diagrams (ported from desktop). Raw arc text like "F/S/R" clips
  // in the narrow mobile weapon column, so render a compact SVG sector instead,
  // with the short code beneath it. Falls back to text for unmapped codes.
  const ARC_LABELS = {
    'B': 'Broadside (Port & Starboard)', 'F': 'Front', 'F/S': 'Front & Side',
    'F/S/R': 'Front, Side & Rear', 'FN': 'Front Narrow', 'Fn': 'Front Narrow',
    'S': 'Side', 'SL': 'Side Left', 'SR': 'Side Right', 'R': 'Rear',
    '*': 'Shuriken Arcs: 5 unique 72° arcs (see Disintegrator Bank)'
  };
  // Firing-arc glyphs, tuned for legibility at ~16px (bow points up): a bolder ring
  // + an edge stroke on each wedge so narrow arcs read. FN/RN are 30deg (the rule's
  // 22deg is an invisible sliver this small); Broadside (B) uses wider fore/aft gaps
  // so it stays distinct from the full F/S/R disc. Kept in sync with desktop app.js.
  const ARC_ICONS = {
    'B': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="#FFFFFF" r="44"/><path d="M50,50L68.6,10.1A44,44 0 0,1 68.6,89.9Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><path d="M50,50L31.4,10.1A44,44 0 0,0 31.4,89.9Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5" stroke="currentColor" stroke-width="1.5"/><polygon fill="currentColor" points="50,2 47,8 53,8"/></svg>',
    'F': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="#FFFFFF" r="44"/><path d="M50,50L18.9,18.9A44,44 0 0,1 81.1,18.9Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5" stroke="currentColor" stroke-width="1.5"/><polygon fill="currentColor" points="50,2 47,8 53,8"/></svg>',
    'F/S': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="#FFFFFF" r="44"/><path d="M50,50L18.9,81.1A44,44 0 1,1 81.1,81.1Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5" stroke="currentColor" stroke-width="1.5"/><polygon fill="currentColor" points="50,2 47,8 53,8"/></svg>',
    'F/S/R': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="currentColor" r="44"/><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5"/><polygon fill="#FFFFFF" points="50,2 47,8 53,8"/></svg>',
    'FN': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="#FFFFFF" r="44"/><path d="M50,50L38.6,7.5A44,44 0 0,1 61.4,7.5Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5" stroke="currentColor" stroke-width="1.5"/><polygon fill="currentColor" points="50,2 47,8 53,8"/></svg>',
    'Fn': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="#FFFFFF" r="44"/><path d="M50,50L38.6,7.5A44,44 0 0,1 61.4,7.5Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5" stroke="currentColor" stroke-width="1.5"/><polygon fill="currentColor" points="50,2 47,8 53,8"/></svg>',
    'S': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="#FFFFFF" r="44"/><path d="M50,50L81.1,18.9A44,44 0 0,1 81.1,81.1Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><path d="M50,50L18.9,81.1A44,44 0 0,1 18.9,18.9Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5" stroke="currentColor" stroke-width="1.5"/><polygon fill="currentColor" points="50,2 47,8 53,8"/></svg>',
    'SL': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="#FFFFFF" r="44"/><path d="M50,50L18.9,81.1A44,44 0 0,1 18.9,18.9Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5" stroke="currentColor" stroke-width="1.5"/><polygon fill="currentColor" points="50,2 47,8 53,8"/></svg>',
    'SR': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="#FFFFFF" r="44"/><path d="M50,50L81.1,18.9A44,44 0 0,1 81.1,81.1Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5" stroke="currentColor" stroke-width="1.5"/><polygon fill="currentColor" points="50,2 47,8 53,8"/></svg>',
    'R': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="#FFFFFF" r="44"/><path d="M50,50L81.1,81.1A44,44 0 0,1 18.9,81.1Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5" stroke="currentColor" stroke-width="1.5"/><polygon fill="currentColor" points="50,2 47,8 53,8"/></svg>',
    '*': '<svg height="16" viewBox="0 0 100 100" width="16"><circle cx="50" cy="50" fill="#FFFFFF" r="44"/><g stroke="currentColor" stroke-width="3"><line x1="50" y1="50" x2="50" y2="6"/><line x1="50" y1="50" x2="91.8" y2="36.4"/><line x1="50" y1="50" x2="75.9" y2="85.6"/><line x1="50" y1="50" x2="24.1" y2="85.6"/><line x1="50" y1="50" x2="8.2" y2="36.4"/></g><circle cx="50" cy="50" fill="none" r="44" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" fill="#FFFFFF" r="5" stroke="currentColor" stroke-width="1.5"/></svg>'
  };
  function arcCell(arc) {
    const a = (arc || '').trim();
    if (!a) return '';
    if (ARC_ICONS[a]) return `<span class="arc-ico" title="${esc(ARC_LABELS[a] || a)}">${ARC_ICONS[a]}<span class="arc-label">${esc(a)}</span></span>`;
    return esc(a);
  }

  // The portrait-thumbnail slot for an admiral row: the ship/admiral portrait
  // when one exists (famous admirals), otherwise the rank insignia fills the
  // whole square (generic/faction admirals have no portrait). `lg` for the
  // larger detail-header box.
  function admiralThumb(factionKey, level, art, lg) {
    const cls = 'ship-thumb' + (lg ? ' ship-thumb-lg' : '');
    if (art) return `<div class="${cls}"><img src="${thumbUrl(art)}" alt="" loading="lazy"></div>`;
    const ins = window.RankInsignia ? RankInsignia(factionKey, level, lg ? 56 : 40) : '';
    return `<div class="${cls} rank-thumb">${ins}</div>`;
  }

  /* ── Rules glossary ────────────────────────────────────── */
  const STAT_META = {
    scan:   { label: 'Scan',   desc: 'Scan range. The distance (in inches) at which this ship detects enemies and uses close-range weapons.' },
    sig:    { label: 'Signature', desc: 'How visible this ship is. Enemies must be within their Scan range of your Signature to target you, a low Signature is harder to hit.' },
    thrust: { label: 'Thrust', desc: 'Movement speed, how far (in inches) this ship moves each activation.' },
    hull:   { label: 'Hull',   desc: 'Hull points. The ship’s structural integrity. It becomes Crippled below half, and is destroyed at zero.' },
    es:     { label: 'Energy Shield', desc: 'Energy Save. When hit by an Energy (E) weapon, roll this number or higher on a d6 to avoid the damage.' },
    ks:     { label: 'Kinetic Shield', desc: 'Kinetic Save. When hit by a Kinetic (K) weapon, roll this number or higher on a d6 to avoid the damage.' },
    bs:     { label: 'Backup Save', desc: 'Backup Save. A last-resort save used when a ship has no relevant shield, or against certain weapons.' },
    pd:     { label: 'Point Defence', desc: 'Point Defence. Dice rolled to shoot down incoming Close Action attacks and bombers.' },
    g:      { label: 'Group size', desc: 'How many of this ship can form one battle group, shown as a range (min–max).' }
  };

  const STAT_ICONS = {
    scan:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M3,12 A9,9 0 0,1 21,12"/><path d="M7,12 A5,5 0 0,1 17,12"/><circle cx="12" cy="12" fill="currentColor" r="1.5" stroke="none"/></svg>',
    sig:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="11"/></svg>',
    thrust: '<svg viewBox="0 0 24 24"><polygon fill="currentColor" points="4,4 20,12 4,20 8,12"/></svg>',
    hull:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="12,2 22,8 22,16 12,22 2,16 2,8"/></svg>',
    es:     '<svg viewBox="0 0 16 22"><path d="M8,0.5 C8,0.5 0.5,3.5 0.5,3.5L0.5,10.5 C0.5,16 8,21.5 8,21.5 C8,21.5 15.5,16 15.5,10.5L15.5,3.5Z" fill="#1C1A17"/><path d="M8.5,4.5 L5,11 L7.5,11 L6,18.5 L12,9.5 L9,9.5 L11,4.5Z" fill="#FAECC8"/></svg>',
    ks:     '<svg viewBox="0 0 16 22"><path d="M5.5,0 L10.5,0 L10.5,3 L5.5,3Z" fill="#1C1A17"/><path d="M3,3 C1,5 0,8 0,11L0,15 L3,15 L3,18 C3,20 5.5,21.5 8,21.5 C10.5,21.5 13,20 13,18L13,15 L16,15 L16,11 C16,8 15,5 13,3Z" fill="#1C1A17"/><rect fill="#D0E4FF" height="2" rx="0.5" width="7" x="4.5" y="10"/><rect fill="#D0E4FF" height="7" rx="0.5" width="2" x="7" y="10"/></svg>',
    bs:     '<svg viewBox="0 0 16 22"><path d="M8,1 C8,1 1,4 1,4L1,11 C1,16.5 8,21 8,21 C8,21 15,16.5 15,11L15,4Z" fill="none" stroke="#1C1A17" stroke-width="1.5"/><line stroke="#1C1A17" stroke-linecap="round" stroke-width="1.2" x1="4" x2="12" y1="11" y2="11"/></svg>'
  };
  function statIcon(key) {
    return STAT_ICONS[key] ? `<span class="stat-icon stat-icon-${key}">${STAT_ICONS[key]}</span>` : '';
  }
  // Shared stat grid, matching the official profile order (and desktop): Thrust on
  // top, saves run KS / ES / BS downward.
  // 2-col grid: Thrust|KS, Scan|ES, Sig|BS, Hull(full). Each save its own cell.
  function statGridMobile(entries, tappable) {
    const byKey = {}; entries.forEach(e => { byKey[e.key] = e; });
    const cell = (k, cls = '') => {
      const e = byKey[k]; if (!e || e.val == null || e.val === '') return '';
      let extra = (k === 'es' || k === 'ks' || k === 'bs') ? 'stat-cell-' + k : '';
      if (k === 'bs' && (e.val === '-' || e.val === '--')) extra = 'stat-cell-none';
      if (e.mod) extra += ' stat-cell-modified';
      const tap = tappable ? ` tappable" onclick="App.openStat('${k}')` : '';
      return `<div class="stat-cell ${extra} ${cls}${tap}">${statIcon(k)}<span class="stat-cell-text"><span class="stat-value">${esc(e.val)}</span><span class="stat-label">${e.label}</span></span></div>`;
    };
    const cells = [
      cell('thrust'), cell('ks'),
      cell('scan'),   cell('es'),
      cell('sig'),    cell('bs'),
      cell('hull', 'stat-cell-wide')
    ].filter(Boolean).join('');
    return `<div class="stat-grid">${cells}</div>`;
  }

  // Adjust the numeric part of a stat value by a signed delta, keeping its suffix
  // (so "8\"" + 3 -> "11\"", a save "4+" - 1 -> "3+", "12" + 2 -> "14").
  function adjustStatVal(v, delta) {
    if (v == null) return v;
    const s = String(v); const m = s.match(/-?\d+/);
    if (!m) return v;
    return s.slice(0, m.index) + (parseInt(m[0], 10) + delta) + s.slice(m.index + m[0].length);
  }
  // Total stat deltas from a built ship's selected loadout options (e.g. a Drive
  // Refit's +3" Thrust) AND selected system/hardpoint options (e.g. Resistance
  // Scanner Array Scan +4"). Returns { key: delta }.
  function loadoutStatMods(ship, inst, factionKey) {
    const mods = {};
    const add = (sm) => { if (sm) Object.entries(sm).forEach(([k, d]) => { mods[k] = (mods[k] || 0) + d; }); };
    (ship.loadoutOptions || []).forEach((lo, i) => {
      // Unset = option 0, the same default the weapon table, launch table and
      // gained rules use, so a default option's stat changes never go missing.
      const sel = inst && inst.loadouts && inst.loadouts[i] != null ? inst.loadouts[i] : 0;
      const opt = lo.options && lo.options[sel];
      if (opt) add(opt.statMods);
    });
    if (factionKey && inst && Array.isArray(inst.systems) && inst.systems.length) {
      const list = systemsListFor(ship, factionKey);
      if (list) inst.systems.forEach(name => { const o = findSystemOption(list, name); if (o) add(o.statMods); });
    }
    return mods;
  }
  // Build the stat-grid entries for a built ship, applying any loadout statMods
  // and tagging changed entries so the grid colours them.
  function shipStatEntries(stats, mods) {
    const sv = k => (mods && mods[k]) ? adjustStatVal(stats[k], mods[k]) : stats[k];
    const list = [
      { key: 'scan', label: 'Scan', val: sv('scan'), mod: mods && mods.scan },
      { key: 'sig', label: 'Sig', val: sv('sig'), mod: mods && mods.sig },
      { key: 'thrust', label: 'Thrust', val: sv('thrust'), mod: mods && mods.thrust },
      { key: 'hull', label: 'Hull', val: sv('hull'), mod: mods && mods.hull },
      { key: 'es', label: 'ES', val: sv('es'), mod: mods && mods.es },
      { key: 'ks', label: 'KS', val: sv('ks'), mod: mods && mods.ks }
    ].filter(s => s.val != null && s.val !== '-' && s.val !== '');
    if (stats.bs && stats.bs !== '-') list.push({ key: 'bs', label: 'BS', val: sv('bs'), mod: mods && mods.bs });
    return list;
  }

  function lookupRule(name) {
    // Single source of truth: the shared rules glossary (RULES_DB, from
    // data/fleet-index.json). Resolve parameterized keywords to their base "-X"
    // entry — numeric suffixes ("Reave 2") and letter/word suffixes alike
    // ("Calibre-H", "Crippling-Fire" -> "Calibre-X"/"Crippling-X").
    if (!name) return { name, description: '', page: '' };
    // Substitute the value (2, H, …) into the resolved "-X" description so
    // "Reave-2" reads "...by 2" instead of "...by X".
    const wrap = (e, val) => {
      let desc = e.description || '';
      if (val && /\bX\b/.test(desc)) desc = desc.replace(/\bX\b/g, val);
      return { name, description: desc, page: e.page || '', section: e.section || '' };
    };
    if (RULES_DB[name]) return wrap(RULES_DB[name]);
    const numM = name.match(/^(.*?)[-\s]?(\d+)$/);
    if (numM) {
      const base = numM[1].trim(), val = numM[2];
      const hit = RULES_DB[base] || RULES_DB[base + '-X'];
      if (hit) return wrap(hit, val);
    }
    const hi = name.lastIndexOf('-');
    if (hi > 0) {
      const pb = name.slice(0, hi).trim(), val = name.slice(hi + 1).trim();
      const hit = RULES_DB[pb] || RULES_DB[pb + '-X'];
      if (hit) return wrap(hit, val);
    }
    return { name, description: '', page: '' };
  }

  // Wrap any known glossary keyword found in prose (e.g. an ability's effect)
  // in a tappable span that opens its rule. Case-sensitive (keywords are Title
  // Case in the text) to avoid linking generic lowercase words.
  let _kwRe = null;
  function keywordRegex() {
    if (_kwRe) return _kwRe;
    const bases = new Set();
    Object.keys(RULES_DB).forEach(k => {
      const b = k.replace(/-X$/, '').trim();
      if (b.length >= 3) bases.add(b);
    });
    const terms = [...bases].sort((a, b) => b.length - a.length)
      .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    _kwRe = new RegExp('\\b(' + terms.join('|') + ')(-\\d+)?\\b', 'g');
    return _kwRe;
  }
  function linkKeywords(text) {
    if (!text) return '';
    return esc(text).replace(keywordRegex(), m =>
      `<span class="kw-link" onclick="event.stopPropagation();App.openRule('${m.replace(/'/g, "\\'")}')">${m}</span>`);
  }

  /* ── Onboarding tip: one-time nudge toward Offline use ────
     `dfc_visit_count` is shared with the desktop app (same localStorage,
     same origin) — a visit counts once per full page load of either app, so
     switching between /mobile/ and "View Desktop" still adds up to one
     running total rather than two separate counters. Fires at most once
     (its own flag), starting from the 3rd visit so it doesn't compete with
     the very first session. */
  const TIP_OFFLINE_SEEN_KEY = 'dfc_tip_offline_seen';
  const TIP_OFFLINE_MIN_VISITS = 3;
  const TIP_OFFLINE_TEXT = 'Heading somewhere with no signal? Tap here to download all the factions, rules and ship art for offline use.';

  function bumpVisitCount() {
    try {
      const n = (parseInt(localStorage.getItem('dfc_visit_count'), 10) || 0) + 1;
      localStorage.setItem('dfc_visit_count', String(n));
      return n;
    } catch { return 0; }
  }

  // Once per device, for someone coming back (not a first visit), and never for
  // anyone already signed in with Discord. Tapping it opens the sync sheet.
  const TIP_DISCORD_SEEN_KEY = 'dfc_tip_discord_seen';
  const TIP_DISCORD_TEXT = 'Did you know? You can now sync your fleets by signing in with Discord.';
  function maybeShowDiscordTip() {
    const anchorEl = document.getElementById('app-bar-menu');
    if (!anchorEl || anchorEl.classList.contains('hidden')) return false;
    if (!window.FleetSync || !FleetSync.discordConfigured() || FleetSync.discordUser()) return false;
    if (localStorage.getItem(TIP_DISCORD_SEEN_KEY) === '1') return false;
    const visits = parseInt(localStorage.getItem('dfc_visit_count'), 10) || 0;
    if (visits < 2) return false;
    showMobileTip(anchorEl, TIP_DISCORD_TEXT, openSyncModal);
    try { localStorage.setItem(TIP_DISCORD_SEEN_KEY, '1'); } catch {}
    return true;
  }

  function maybeShowOfflineTip() {
    const anchorEl = document.getElementById('app-bar-menu');
    if (!anchorEl || anchorEl.classList.contains('hidden')) return;
    if (localStorage.getItem(TIP_OFFLINE_SEEN_KEY) === '1') return;
    const visits = parseInt(localStorage.getItem('dfc_visit_count'), 10) || 0;
    if (visits < TIP_OFFLINE_MIN_VISITS) return;
    showMobileTip(anchorEl, TIP_OFFLINE_TEXT);
    try { localStorage.setItem(TIP_OFFLINE_SEEN_KEY, '1'); } catch {}
  }

  // One-time callout bubble anchored below `anchorEl`, with an arrow pointing
  // up at it. Dismisses on any outside tap.
  function showMobileTip(anchorEl, message, onTap) {
    const existing = document.getElementById('mobile-tip');
    if (existing) existing.remove();

    const tip = document.createElement('div');
    tip.id = 'mobile-tip';
    tip.className = 'mobile-tip';
    tip.innerHTML = `<div class="mobile-tip-body">${esc(message)}</div><button class="mobile-tip-close" aria-label="Dismiss tip">&times;</button>`;
    document.body.appendChild(tip);

    const rect = anchorEl.getBoundingClientRect();
    const tipW = Math.min(280, window.innerWidth - 24);
    tip.style.width = tipW + 'px';
    let left = rect.left + rect.width / 2 - tipW / 2;
    if (left < 8) left = 8;
    if (left + tipW > window.innerWidth - 8) left = window.innerWidth - 8 - tipW;
    tip.style.left = left + 'px';
    tip.style.top = (rect.bottom + 10) + 'px';
    const arrowLeft = Math.min(tipW - 22, Math.max(22, rect.left + rect.width / 2 - left));
    tip.style.setProperty('--tip-arrow-left', arrowLeft + 'px');

    function cleanup() {
      tip.remove();
      document.removeEventListener('click', onDocClick, true);
      window.removeEventListener('resize', cleanup);
    }
    function onDocClick(e) { if (!tip.contains(e.target)) cleanup(); }
    tip.querySelector('.mobile-tip-close').addEventListener('click', cleanup);
    if (onTap) {
      const body = tip.querySelector('.mobile-tip-body');
      body.setAttribute('role', 'button');
      body.addEventListener('click', () => { cleanup(); onTap(); });
    }
    setTimeout(() => document.addEventListener('click', onDocClick, true), 10);
    window.addEventListener('resize', cleanup, { once: true });
  }

  /* ── Bottom sheet ──────────────────────────────────────── */
  function showSheet(title, body, pageRef) {
    document.getElementById('rule-sheet-title').textContent = title;
    document.getElementById('rule-sheet-body').innerHTML = body;
    const pageEl = document.getElementById('rule-sheet-page');
    if (pageRef) { pageEl.textContent = 'Core Rules p.' + pageRef; pageEl.style.display = ''; }
    else { pageEl.style.display = 'none'; }
    document.getElementById('rule-sheet').classList.add('active');
    document.body.classList.add('sheet-open');
    syncBackGuard();
  }
  // Fall back to a ship-specific rule: many weapon specials name a rule whose
  // text lives on the ship (e.g. "Advanced Artillery", "Bombardment Spine",
  // "Explosive") rather than in the shared glossary. Search all loaded factions'
  // ships for a matching specialRule/feature by name (case-insensitive).
  function localRuleLookup(name) {
    if (!name) return null;
    const target = name.toLowerCase();
    let hit = null;
    const scan = arr => (Array.isArray(arr) ? arr : []).forEach(r => {
      if (hit || !r || typeof r === 'string') return;
      if (r.name && r.description && r.name.toLowerCase() === target) {
        hit = { description: r.description, page: r.page || '' };
      }
    });
    const walk = o => {
      if (hit || !o) return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      if (typeof o === 'object') {
        scan(o.specialRules); scan(o.features);
        Object.values(o).forEach(walk);
      }
    };
    Object.values(FACTIONS).forEach(walk);
    return hit;
  }
  function openRule(name) {
    let rule = lookupRule(name);
    if (!rule.description) {
      const loc = localRuleLookup(name);
      if (loc) rule = { name, description: loc.description, page: loc.page };
    }
    const body = rule.description
      ? `<p>${ruleHtml(rule.description)}</p>`
      : `<p class="rule-sheet-unknown">No rules text on file for this keyword yet.</p>`;
    showSheet(name, body, rule.page);
  }
  function openStat(key) {
    const meta = STAT_META[key];
    if (meta) showSheet(meta.label, `<p>${meta.desc}</p>`);
  }
  function closeRuleSheet() {
    document.getElementById('rule-sheet').classList.remove('active');
    document.body.classList.remove('sheet-open');
    syncBackGuard();
  }

  /* ── Interactive Rules (rules reference) ───────────────────────
     A reference, not a copy of the rulebook. Two sections carry content the app
     already owns and shows — the Card Breakdown legend (STAT_META / ARC_LABELS)
     and the Special Rules glossary (RULES_DB, the verbatim keyword text the rule
     sheet already opens). Every other section signposts TTCombat's own free
     rulebook rather than reproducing it. Mirrors desktop's renderRules(). */
  const RULEBOOK_URL = 'https://ttcombat.com/pages/dropfleet-commander-downloads';

  // Token groups, keyed so each can appear inline with the rule that uses it and
  // in the Tokens reference. Mirrors desktop app.js TOKEN_GROUPS (paths ../).
  const TOKEN_GROUPS = [
    {key:'spikes',t:'Spikes',sub:null,i:[{s:'spike-1',l:'1 Spike',r:''},{s:'spike-2',l:'2 Spikes',r:''},{s:'spike-3',l:'3 Spikes',r:''},{s:'spike-4',l:'4 Spikes',r:''}]},
    {key:'crippling',t:'Crippling Effects',sub:'2D6, rulebook 7.3.6',i:[{s:'status-fire',l:'Fire',r:'6'},{s:'status-defence-systems-offline',l:'Defence Systems Offline',r:'7'},{s:'status-scanners-offline',l:'Scanners Offline',r:'8'},{s:'status-weapons-offline',l:'Weapons Offline',r:'9'},{s:'status-navigation-offline',l:'Navigation Offline',r:'10'},{s:'status-orbital-decay',l:'Orbital Decay',r:'11+'}]},
    {key:'atmosphere',t:'Atmosphere',sub:null,i:[{s:'status-in-atmosphere',l:'In Atmosphere',r:''}]},
    {key:'features',t:'Features',sub:null,i:[{s:'dropsite-military-outpost',l:'Military Outpost',r:''},{s:'dropsite-orbital-defence-gun',l:'Orbital Defence Gun',r:''},{s:'dropsite-comms-station',l:'Comms Station',r:''},{s:'dropsite-hangar',l:'Hangar',r:''},{s:'dropsite-power-plant',l:'Power Plant',r:''}]},
    {key:'launch',t:'Launch Assets',sub:'rulebook 7.4',i:[
      {s:'launch-fighters',l:'Fighters',d:'A squadron. Duels enemy Fighter and Bomber Wings in base contact, and can lend re-rolls in defence.'},
      {s:'launch-bombers',l:'Bombers',d:'A squadron. Attacks a Ship or Space Station it is in base contact with.'},
      {s:'launch-fire-ship',l:'Fire Ship',d:'A type of Bomber.'},
      {s:'launch-torpedo',l:'Torpedo',d:'A single craft. Makes one attack in base contact, then is removed.'},
      {s:'launch-mine',l:'Mine',d:'Left in place once launched. Attacks an enemy Ship that moves through its Thrust, then is removed.'},
      {s:'launch-battalion',l:'Battalion',d:'Ground troops. Deployed onto a Dropsite or one of its Features.'},
    ]},
    {key:'turn',t:'Turn Tokens',sub:null,i:[
      {s:'token-activation',l:'Activation',d:'Marks a Group that has activated this phase.'},
      {s:'token-pass',l:'Pass',d:'Used in place of activating a Group. You earn one through Pass Token Generation.'},
    ]},
  ];
  const SECTION_TOKENS = {
    '3.1.2': ['atmosphere'], '3.3': ['spikes'], '7': ['turn'],
    '7.3.6': ['crippling'], '7.4': ['launch'], '11': ['features'],
  };
  const SECTION_TOKEN_ITEMS = {
    '8.1': ['launch-battalion'], '8.3.3': ['launch-fighters'], '8.3.4': ['launch-bombers'],
    '8.3.4.1': ['launch-fire-ship'], '8.3.5': ['launch-torpedo'], '8.3.6': ['launch-mine'],
  };
  const RULES_FIGURES = {
    '2.3.1.1': { src: 'fig-base-contact', alt: 'Base Contact: Fig A ships in base contact; Fig B overlapping, moved back; Fig C moved back into base contact.' },
    '3.2.1.2': { src: 'fig-coherency', alt: 'Coherency: Ships A, B and C within 3 inches are in coherency; Ship D at 6 inches is out.' },
    '3.4':     { src: 'fig-arcs', alt: 'Weapon arcs: Front Narrow, Front, Side, Broadside, Rear and Rear Narrow.' },
    '7.2':     { src: 'fig-move', alt: 'A group moving straight and turning to keep in coherency.' },
    '7.3.7':   { src: 'fig-explosion', alt: 'An exploding ship damages ships in range, which may explode in turn.' },
  };

  function mRenderTokenGroups(groups) {
    return groups.map(g => `<div class="rules-tok-grp">
        <div class="rules-tok-head">${esc(g.t)}${g.sub ? `<span class="rules-tok-sub">${esc(g.sub)}</span>` : ''}</div>
        <ul class="rules-tok-list${g.i.some(k => k.d) ? ' rules-tok-list--wide' : ''}">${g.i.map(k => `<li class="rules-tok${k.d ? ' rules-tok--desc' : ''}">
          <img src="../assets/tokens/${k.s}.svg" alt="" width="40" height="40" loading="lazy">
          <span class="rules-tok-nm">${esc(k.l)}</span>
          ${k.r ? `<span class="rules-tok-roll">${esc(k.r)}</span>` : ''}
          ${k.d ? `<span class="rules-tok-desc">${mLinkify(esc(k.d))}</span>` : ''}
        </li>`).join('')}</ul>
      </div>`).join('');
  }
  function mobileTokensHtml() { return mRenderTokenGroups(TOKEN_GROUPS); }
  function mSectionTokens(number) {
    const groups = (SECTION_TOKENS[number] || []).map(k => TOKEN_GROUPS.find(g => g.key === k)).filter(Boolean);
    const picks = SECTION_TOKEN_ITEMS[number];
    if (picks) {
      const items = [];
      TOKEN_GROUPS.forEach(g => g.i.forEach(k => { if (picks.includes(k.s)) items.push(k); }));
      if (items.length) groups.push({ t: items.length === 1 ? items[0].l : 'Tokens', sub: null, i: items });
    }
    return groups.length ? `<div class="rules-tok-inline">${mRenderTokenGroups(groups)}</div>` : '';
  }

  function mobileLegendHtml() {
    // Functional vocabulary the app already labels, gathered so a new player can
    // read a ship card. Stat rows open the fuller sheet (openStat); arcs, damage
    // types and tonnage are plain label rows.
    const statRows = Object.keys(STAT_META).map(k =>
      `<button class="rules-legend-row" onclick="App.openStat('${k}')"><span class="rules-legend-key">${esc(k.toUpperCase())}</span><span class="rules-legend-val">${esc(STAT_META[k].label)}</span></button>`).join('');
    const arcRows = ['F', 'S', 'R', 'FN', 'F/S', 'F/S/R', 'B'].filter(a => ARC_LABELS[a]).map(a =>
      `<div class="rules-legend-row static"><span class="rules-legend-key">${esc(a)}</span><span class="rules-legend-val">${esc(ARC_LABELS[a])}</span></div>`).join('');
    const typeRows = [['K', 'Kinetic damage'], ['E', 'Energy damage'], ['C', 'Core damage']].map(([k, v]) =>
      `<div class="rules-legend-row static"><span class="rules-legend-key">${esc(k)}</span><span class="rules-legend-val">${esc(v)}</span></div>`).join('');
    const tonRows = [['L', 'Light tonnage'], ['M', 'Medium tonnage'], ['H', 'Heavy tonnage'], ['C', 'Colossal tonnage']].map(([k, v]) =>
      `<div class="rules-legend-row static"><span class="rules-legend-key">${esc(k)}</span><span class="rules-legend-val">${esc(v)}</span></div>`).join('');
    return `
      <div class="rules-legend-head">Ship stats</div>${statRows}
      <div class="rules-legend-head">Weapon arcs</div>${arcRows}
      <div class="rules-legend-head">Damage type</div>${typeRows}
      <div class="rules-legend-head">Tonnage</div>${tonRows}`;
  }

  function mobileGlossaryHtml() {
    // Every keyword in the shared glossary as a tappable row; tapping opens the
    // existing rule sheet with the verbatim text. Base "-X" names shown intact.
    const names = Object.keys(RULES_DB || {}).sort((a, b) => a.localeCompare(b));
    if (!names.length) return '<p class="rules-note">Rules are still loading.</p>';
    return `<input class="rules-search" type="search" placeholder="Search special rules…" oninput="App.filterMobileRules(this.value)" aria-label="Search special rules">
      <div class="rules-kw-list" id="rules-kw-list">` + names.map(name => {
      const r = RULES_DB[name] || {};
      const page = r.page ? `<span class="rules-kw-page">p.${esc(r.page)}</span>` : '';
      return `<button class="rules-kw-row" data-kw="${esc(name.toLowerCase())} ${esc((r.description || '').toLowerCase())}" onclick="App.openRule('${name.replace(/'/g, "\\'")}')">
        <span class="rules-kw-name">${esc(name)}</span>${page}
        <span class="rules-kw-chev">›</span>
      </button>`;
    }).join('') + `</div>`;
  }

  /* ── Wiki rendering (verbatim rulebook from ../data/rules-wiki.json) ─────── */
  const RULES_SKIP = new Set(['1.1', '12.1.1', '12.1.2', '12.1.3', '12.1.4']);  // card+legend; generation tables -> generator link
  const RULES_EXTERNAL = { '12': 'ext:../scenarios/dropfleet/' };
  const RULES_LINK_STOP = new Set(['ships', 'ship', 'the table', 'name', 'type', 'special', 'assets']);
  let _mIdx = null;
  function mSlug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  // Token counters drawn inline in the Feature and Crippling Effect tables.
  const M_TABLE_TOK = {
    'Military Outpost': 'dropsite-military-outpost', 'Orbital Defence Gun': 'dropsite-orbital-defence-gun',
    'Comms Station': 'dropsite-comms-station', 'Hangar': 'dropsite-hangar', 'Power Plant': 'dropsite-power-plant',
    'Fire': 'status-fire', 'Defence Systems Offline': 'status-defence-systems-offline', 'Scanners Offline': 'status-scanners-offline',
    'Weapons Offline': 'status-weapons-offline', 'Navigation Offline': 'status-navigation-offline', 'Orbital Decay': 'status-orbital-decay',
  };
  function mCellTok(cell) {
    const name = (Array.isArray(cell) ? cell.map(r => (r && r.t) || '').join('') : String(cell || '')).split(':')[0].trim();
    const s = M_TABLE_TOK[name];
    return s ? `<img class="rules-tbl-tok" src="../assets/tokens/${s}.svg" alt="" width="24" height="24" loading="lazy">` : '';
  }
  // Dropsite icons (ch.11), restored into the Icon column dropped by the extractor.
  const M_DROPSITE_ICON = {
    'Small Space Station': 'dropsite-small-station', 'Medium Space Station': 'dropsite-medium-station',
    'Large Space Station': 'dropsite-large-station', 'Small City': 'dropsite-small-city',
    'Medium City': 'dropsite-medium-city', 'Large City': 'dropsite-large-city',
  };
  // Editorial NB notes, keyed by section number.
  const M_SECTION_NOTES = { '11': ['Measure to the center of the dropsite.'] };
  function mSectionNote(number) {
    const n = M_SECTION_NOTES[number];
    return n ? n.map(t => `<p class="rules-nb"><b>NB:</b> ${esc(t)}</p>`).join('') : '';
  }
  const M_FLAVOR = ['a lot of space above planets'];

  function mIndex() {
    if (_mIdx) return _mIdx;
    const numbers = new Set(), termMap = {}, kwMap = {}, prio = {};
    const add = (phrase, target, p, isKw) => {
      const key = (phrase || '').toLowerCase().trim();
      if (key.length < 4 || RULES_LINK_STOP.has(key)) return;
      if (key in termMap && prio[key] <= p) return;
      termMap[key] = target; prio[key] = p;
      if (isKw) kwMap[key] = phrase;   // remember the original keyword name for openRule
    };
    (function walk(ns) {
      for (const n of ns) { if (n.number) numbers.add(n.number); if (n.heading) add(n.heading, RULES_EXTERNAL[n.number] || ('sec:' + n.id), n.number ? n.number.split('.').length : 90, false); }
      for (const n of ns) walk(n.children || []);
    })((rulesWiki && rulesWiki.chapters) || []);
    Object.keys(RULES_DB || {}).forEach(name => add(name, 'kw:' + name, 50, true));
    // Core terms the book explains in a section, not the glossary.
    add('Kill Points', 'sec:12.4', 1, false);
    add('Backup Save', 'sec:7.3.4', 1, false);
    add('Backup Saves', 'sec:7.3.4', 1, false);
    add('Core hits', 'sec:7.3.5', 1, false);
    add('Core hit', 'sec:7.3.5', 1, false);
    const phrases = Object.keys(termMap).sort((a, b) => b.length - a.length);
    const alt = phrases.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const re = new RegExp('\\b(?:\\d+(?:\\.\\d+)+' + (alt ? '|' + alt : '') + ')\\b', 'gi');
    _mIdx = { numbers, termMap, kwMap, re };
    return _mIdx;
  }

  function mLinkify(escaped) {
    const idx = mIndex();
    return escaped.replace(idx.re, (m) => {
      let target;
      if (/^\d+(?:\.\d+)+$/.test(m)) { if (!idx.numbers.has(m)) return m; target = 'sec:' + m; }
      else { target = idx.termMap[m.toLowerCase()]; if (!target) return m; }
      if (target.indexOf('ext:') === 0) return `<a class="rules-xref" href="${target.slice(4)}" target="_blank" rel="noopener">${m}</a>`;
      if (target.indexOf('kw:') === 0) return `<span class="rules-xref" onclick="App.openRule('${target.slice(3).replace(/'/g, "\\'")}')">${m}</span>`;
      return `<span class="rules-xref" onclick="App.jumpMobileRules('${target.slice(4)}')">${m}</span>`;
    });
  }

  function mRuns(runs) {
    return (runs || []).map(r => { const h = mLinkify(esc(r.t)); return r.b ? `<strong>${h}</strong>` : h; }).join('');
  }
  function mBody(body) {
    let html = '', i = 0; const items = body || [];
    while (i < items.length) {
      const it = items[i];
      if (it.kind === 'li') { const lis = []; while (i < items.length && items[i].kind === 'li') { lis.push(`<li>${mRuns(items[i].runs)}</li>`); i++; } html += `<ul class="rules-ul">${lis.join('')}</ul>`; continue; }
      if (it.kind === 'table') { html += mTable(it); i++; continue; }
      if (it.kind === 'caption') { i++; continue; }
      const plain = (it.runs || []).map(r => r.t).join('');
      const isEg = /^\s*(e\.g\.|for example\b)/i.test(plain);
      const isFlavor = M_FLAVOR.some(sig => plain.indexOf(sig) !== -1);
      html += `<p class="rules-p${isEg ? ' rules-eg' : ''}${isFlavor ? ' rules-flavor' : ''}">${mRuns(it.runs)}</p>`; i++;
    }
    return html;
  }
  function mTable(t) {
    const dsIcons = !!(t.header && t.header[0] === 'Dropsite');
    const head = t.header ? `<thead><tr>${dsIcons ? '<th>Icon</th>' : ''}${t.header.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>` : '';
    // Each cell carries its column name so a wide table can stack into
    // label/value rows on a narrow phone instead of scrolling sideways.
    const labels = t.header ? t.header.map(h => esc(h)) : [];
    const lab = j => (labels[j] ? ` data-label="${labels[j]}"` : '');
    const rows = (t.rows || []).map(row => {
      let iconTd = '';
      if (dsIcons) {
        const nm = (Array.isArray(row[0]) ? row[0].map(r => (r && r.t) || '').join('') : String(row[0] || '')).trim();
        const s = M_DROPSITE_ICON[nm];
        iconTd = `<td class="rules-td-dsicon" data-label="Icon">${s ? `<img class="rules-dsicon" src="../assets/rules/${s}.png" alt="" loading="lazy">` : ''}</td>`;
      }
      return `<tr>${iconTd}${row.map((c, j) => { const tok = mCellTok(c); return `<td${tok ? ' class="rules-td-tok"' : ''}${lab(j)}>${tok}${mRuns(c)}</td>`; }).join('')}</tr>`;
    }).join('');
    const cols = (t.header ? t.header.length : 0) + (dsIcons ? 1 : 0);
    return `<div class="rules-table-wrap"><table class="rules-table${cols >= 8 ? ' rules-table-stack' : ''}">${head}<tbody>${rows}</tbody></table></div>`;
  }
  function mFigure(number) {
    const f = RULES_FIGURES[number];
    return f ? `<figure class="rules-fig"><img src="../assets/rules/${f.src}.png" alt="${escAttr(f.alt)}" loading="lazy"></figure>` : '';
  }
  function mPlainRuns(runs) { return (runs || []).map(r => r.b ? `<b>${esc(r.t)}</b>` : esc(r.t)).join(''); }
  // The Scenario Generator, in place of the manual generation tables.
  function mSectionCta(number) {
    if (number !== '12.1') return '';
    return `<a class="rules-cta" href="../scenarios/dropfleet/generator/" target="_blank" rel="noopener">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17"/><circle cx="8.3" cy="8.3" r="1.5" fill="currentColor" stroke="none"/><circle cx="15.7" cy="8.3" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="8.3" cy="15.7" r="1.5" fill="currentColor" stroke="none"/><circle cx="15.7" cy="15.7" r="1.5" fill="currentColor" stroke="none"/></svg>
      <span class="rules-cta-tx"><span class="rules-cta-t">Generate a scenario</span><span class="rules-cta-s">Roll every table at once in the Scenario Generator.</span></span></a>`;
  }
  function mSection(node, depth) {
    const lvl = Math.min(depth + 2, 6);
    const num = node.number ? `<span class="rules-h-n">${esc(node.number)}</span>` : '';
    // A Standard Scenario is a big button linking to that scenario in the reference.
    const scnSlug = typeof node.id === 'string' && node.id.indexOf('12.2/') === 0 ? node.id.slice(5) : '';
    if (scnSlug) {
      const seen = new Set();
      const rows = (node.body || []).filter(it => it.kind === 'p').map(it => mPlainRuns(it.runs))
        .filter(t => { const k = t.replace(/<[^>]+>/g, '').trim(); if (!k || seen.has(k)) return false; seen.add(k); return true; })
        .map(t => `<span class="rsb-row">${t}</span>`).join('');
      return `<a class="rules-scn-btn" id="rules-sec-${esc(node.id)}" href="../scenarios/dropfleet/#${esc(scnSlug)}" target="_blank" rel="noopener">
        <span class="rules-scn-btn-nm">${esc(node.heading)}<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg></span>
        <span class="rsb-rows">${rows}</span></a>`;
    }
    let kids = (node.children || []).filter(c => !RULES_SKIP.has(c.number)).map(c => mSection(c, depth + 1)).join('');
    if (node.number === '12.2') kids = `<div class="rules-scn-grid">${kids}</div>`;
    return `<div class="rules-sub rules-sub-d${depth}" id="rules-sec-${esc(node.id)}">
      <h${lvl} class="rules-h">${num}${esc(node.heading)}</h${lvl}>
      ${mBody(node.body)}${mSectionNote(node.number)}${mSectionCta(node.number)}${mFigure(node.number)}${mSectionTokens(node.number)}${kids}
    </div>`;
  }
  function mChapter(ch) {
    const top = ch.number === '1'
      ? `<figure class="rules-cardfig"><img src="../assets/rules/ship-card-example.png" alt="An example Dropfleet ship card: the Lysander, a Stealth Lighter." loading="lazy"></figure>${mobileLegendHtml()}`
      : '';
    const end = ch.number === '14'
      ? `<div class="rules-glossary-block"><h3 class="rules-h rules-h-extra">Special Rules glossary</h3>${mobileGlossaryHtml()}</div>`
      : '';
    return `<section class="rules-chapter" id="rules-sec-${esc(ch.id)}">
      <h2 class="rules-chapter-title"><span class="rules-chapter-n">${esc(ch.number)}</span>${esc(ch.heading)}</h2>
      ${top}${mBody(ch.body)}${mSectionNote(ch.number)}${mSectionTokens(ch.number)}
      ${(ch.children || []).filter(c => !RULES_SKIP.has(c.number)).map(c => mSection(c, 1)).join('')}
      ${end}
    </section>`;
  }

  // TTCombat's FAQ (../data/rules-faq.json), mirroring the desktop faqNode: a
  // group may hold named subgroups (one ship); a node with a body is a question.
  function mFaqNode(node, depth) {
    const lvl = Math.min(depth + 2, 6);
    if ((node.body || []).length) {
      return `<div class="rules-faq-q" id="rules-sec-${esc(node.id)}">
        <h${lvl} class="rules-h rules-faq-h">${esc(node.heading)}</h${lvl}>${mBody(node.body)}</div>`;
    }
    return `<div class="rules-sub rules-sub-d${depth}" id="rules-sec-${esc(node.id)}">
      <h${lvl} class="rules-h">${esc(node.heading)}</h${lvl}>${(node.children || []).map(c => mFaqNode(c, depth + 1)).join('')}</div>`;
  }
  function mFaqChapterHtml() {
    const groups = (rulesFaq && rulesFaq.groups) || [];
    if (!groups.length) return '';
    return `<section class="rules-chapter" id="rules-sec-faq"><h2 class="rules-chapter-title"><span class="rules-chapter-n"></span>FAQ</h2>${groups.map(g => mFaqNode(g, 1)).join('')}</section>`;
  }

  async function renderMobileRules() {
    const el = document.getElementById('rules-container');
    if (!el) return;
    if (!rulesWiki) {
      el.innerHTML = `<p class="rules-note">Loading the rulebook…</p>`;
      try { rulesWiki = await (await fetch('../data/rules-wiki.json')).json(); }
      catch (e) { console.error('rules wiki load failed', e); rulesWiki = { chapters: [], edition: '' }; }
    }
    if (!rulesFaq) {
      try { rulesFaq = await (await fetch('../data/rules-faq.json')).json(); }
      catch (e) { console.error('rules FAQ load failed', e); rulesFaq = { groups: [] }; }
    }
    const chapters = rulesWiki.chapters || [];
    const faqHtml = mFaqChapterHtml();
    const pills = chapters.map(ch =>
      `<button class="rules-pill" onclick="App.jumpMobileRules('${esc(ch.id)}')"><span class="rules-pill-n">${esc(ch.number)}</span>${esc(ch.heading)}</button>`).join('')
      + (faqHtml ? `<button class="rules-pill" onclick="App.jumpMobileRules('faq')"><span class="rules-pill-n"></span>FAQ</button>` : '')
      + `<button class="rules-pill" onclick="App.jumpMobileRules('tokens')"><span class="rules-pill-n"></span>Tokens</button>`;
    const doc = chapters.map(mChapter).join('') + faqHtml
      + `<section class="rules-chapter" id="rules-sec-tokens"><h2 class="rules-chapter-title"><span class="rules-chapter-n"></span>Tokens</h2>${mobileTokensHtml()}</section>`;
    el.innerHTML = `
      <div class="rules-intro">
        <p>The Dropfleet Commander rulebook${rulesWiki.edition ? `, edition ${esc(rulesWiki.edition)}` : ''}, reproduced from TTCombat's free download.</p>
        <a class="btn btn-outline btn-block" href="../assets/rules/game-summary-dfc.pdf" target="_blank" rel="noopener">Game Summary</a>
        <a class="btn btn-outline btn-block" href="${RULEBOOK_URL}" target="_blank" rel="noopener">TTCombat downloads</a>
      </div>
      <div class="rules-pills">${pills}</div>
      ${doc}`;
  }

  function jumpMobileRules(id) {
    const t = document.getElementById('rules-sec-' + id);
    if (t) t.scrollIntoView({ behavior: 'instant', block: 'start' });
  }
  function filterMobileRules(q) {
    const term = (q || '').trim().toLowerCase();
    document.querySelectorAll('#rules-kw-list .rules-kw-row').forEach(row => {
      row.style.display = (!term || (row.dataset.kw || '').includes(term)) ? '' : 'none';
    });
  }

  /* ── Action sheet (overflow menu) ──────────────────────── */
  // An item with note:true renders as static text instead of a button — used to
  // state things the user must read before choosing (e.g. the size of the
  // offline download). It is not focusable and has no action.
  // An item with keepOpen:true runs its action without dismissing the sheet, so
  // a long-running action can report progress in place.
  // Material Symbols (outlined, 24px), inlined rather than pulled from Google's
  // font CDN so the sheets still draw their icons with no signal.
  const ICON_PATHS = {
    download: 'M480-320 280-520l56-58 104 104v-326h80v326l104-104 56 58-200 200ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z',
    refresh: 'M480-160q-134 0-227-93t-93-227q0-134 93-227t227-93q69 0 132 28.5T720-690v-110h80v280H520v-80h168q-32-56-87.5-88T480-720q-100 0-170 70t-70 170q0 100 70 170t170 70q77 0 139-44t87-116h84q-28 106-114 173t-196 67Z',
    new_releases: 'm344-60-76-128-144-32 14-148-98-112 98-112-14-148 144-32 76-128 136 58 136-58 76 128 144 32-14 148 98 112-98 112 14 148-144 32-76 128-136-58-136 58Zm34-102 102-44 104 44 56-96 110-26-10-112 74-84-74-86 10-112-110-24-58-96-102 44-104-44-56 96-110 24 10 112-74 86 74 84-10 114 110 24 58 96Zm102-318Zm-42 142 226-226-56-58-170 170-86-84-56 56 142 142Z',
    mail: 'M160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v480q0 33-23.5 56.5T800-160H160Zm320-280L160-640v400h640v-400L480-440Zm0-80 320-200H160l320 200ZM160-640v-80 480-400Z',
    bug_report: 'M480-200q66 0 113-47t47-113v-160q0-66-47-113t-113-47q-66 0-113 47t-47 113v160q0 66 47 113t113 47Zm-80-120h160v-80H400v80Zm0-160h160v-80H400v80Zm80 40Zm0 320q-65 0-120.5-32T272-240H160v-80h84q-3-20-3.5-40t-.5-40h-80v-80h80q0-20 .5-40t3.5-40h-84v-80h112q14-23 31.5-43t40.5-35l-64-66 56-56 86 86q28-9 57-9t57 9l88-86 56 56-66 66q23 15 41.5 34.5T688-640h112v80h-84q3 20 3.5 40t.5 40h80v80h-80q0 20-.5 40t-3.5 40h84v80H688q-32 56-87.5 88T480-120Z',
    desktop: 'M320-120v-80h80v-80H160q-33 0-56.5-23.5T80-360v-400q0-33 23.5-56.5T160-840h640q33 0 56.5 23.5T880-760v400q0 33-23.5 56.5T800-280H560v80h80v80H320ZM160-360h640v-400H160v400Zm0 0v-400 400Z',
    play: 'M320-200v-560l440 280-440 280Zm80-280Zm0 134 210-134-210-134v268Z',
    copy: 'M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Zm160-240v-480 480Z',
    code: 'M560-160v-80h120q17 0 28.5-11.5T720-280v-80q0-38 22-69t58-44v-14q-36-13-58-44t-22-69v-80q0-17-11.5-28.5T680-720H560v-80h120q50 0 85 35t35 85v80q0 17 11.5 28.5T840-560h40v160h-40q-17 0-28.5 11.5T800-360v80q0 50-35 85t-85 35H560Zm-280 0q-50 0-85-35t-35-85v-80q0-17-11.5-28.5T120-400H80v-160h40q17 0 28.5-11.5T160-600v-80q0-50 35-85t85-35h120v80H280q-17 0-28.5 11.5T240-680v80q0 38-22 69t-58 44v14q36 13 58 44t22 69v80q0 17 11.5 28.5T280-240h120v80H280Z',
    pdf: 'M360-460h40v-80h40q17 0 28.5-11.5T480-580v-40q0-17-11.5-28.5T440-660h-80v200Zm40-120v-40h40v40h-40Zm120 120h80q17 0 28.5-11.5T640-500v-120q0-17-11.5-28.5T600-660h-80v200Zm40-40v-120h40v120h-40Zm120 40h40v-80h40v-40h-40v-40h40v-40h-80v200ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Z',
    edit: 'M200-200h57l391-391-57-57-391 391v57Zm-80 80v-170l528-527q12-11 26.5-17t30.5-6q16 0 31 6t26 18l55 56q12 11 17.5 26t5.5 30q0 16-5.5 30.5T817-647L290-120H120Zm640-584-56-56 56 56Zm-141 85-28-29 57 57-29-28Z',
    share: 'M720-80q-50 0-85-35t-35-85q0-7 1-14.5t3-13.5L322-392q-17 15-38 23.5t-44 8.5q-50 0-85-35t-35-85q0-50 35-85t85-35q23 0 44 8.5t38 23.5l282-164q-2-6-3-13.5t-1-14.5q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35q-23 0-44-8.5T638-672L356-508q2 6 3 13.5t1 14.5q0 7-1 14.5t-3 13.5l282 164q17-15 38-23.5t44-8.5q50 0 85 35t35 85q0 50-35 85t-85 35Zm0-640q17 0 28.5-11.5T760-760q0-17-11.5-28.5T720-800q-17 0-28.5 11.5T680-760q0 17 11.5 28.5T720-720ZM240-440q17 0 28.5-11.5T280-480q0-17-11.5-28.5T240-520q-17 0-28.5 11.5T200-480q0 17 11.5 28.5T240-440Zm480 280q17 0 28.5-11.5T760-200q0-17-11.5-28.5T720-240q-17 0-28.5 11.5T680-200q0 17 11.5 28.5T720-160Zm0-600ZM240-480Zm480 280Z',
    duplicate: 'M760-200H320q-33 0-56.5-23.5T240-280v-560q0-33 23.5-56.5T320-920h280l240 240v400q0 33-23.5 56.5T760-200ZM560-640v-200H320v560h440v-360H560ZM160-40q-33 0-56.5-23.5T80-120v-560h80v560h440v80H160Zm160-800v200-200 560-560Z',
    delete: 'M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z',
    cloud_sync: 'M160-160v-80h109q-51-44-80-106t-29-134q0-112 68-197.5T400-790v84q-70 25-115 86.5T240-480q0 54 21.5 99.5T320-302v-98h80v240H160Zm440 0q-50 0-85-35t-35-85q0-48 33-82.5t81-36.5q17-36 50.5-58.5T720-480q53 0 91.5 34.5T858-360q42 0 72 29t30 70q0 42-29 71.5T860-160H600Zm116-360q-7-41-27-76t-49-62v98h-80v-240h240v80H691q43 38 70.5 89T797-520h-81ZM600-240h260q8 0 14-6t6-14q0-8-6-14t-14-6h-70v-50q0-29-20.5-49.5T720-400q-29 0-49.5 20.5T650-330v10h-50q-17 0-28.5 11.5T560-280q0 17 11.5 28.5T600-240Zm120-80Z',
    check: 'M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z',
    // Material Symbols "grid_view" (Apache 2.0), for the Unit Reference.
    grid_view: 'M120-520v-320h320v320H120Zm0 400v-320h320v320H120Zm400-400v-320h320v320H520Zm0 400v-320h320v320H520ZM200-600h160v-160H200v160Zm400 0h160v-160H600v160Zm0 400h160v-160H600v160Zm-400 0h160v-160H200v160Z',
    menu_book: 'M480-320q54-45 114-67.5T720-410q28 0 54.5 4.5T828-392v-380q-25-12-52.5-18t-55.5-6q-56 0-108.5 21.5T480-708v388Zm0 100q-9 0-17.5-2t-16.5-7q-46-32-98.5-51.5T240-300q-42 0-82.5 11T80-259q-23 12-41.5-1T20-296v-436q0-13 6.5-25t18.5-18q46-24 96-35t102-11q58 0 113.5 15T480-756q51-30 106.5-45T700-816q52 0 102 11t96 35q12 6 18.5 18t6.5 25v436q0 24-18.5 37t-41.5 1q-38-20-78.5-31T720-300q-56 0-108.5 19.5T513-229q-8 5-16.5 7t-16.5 2Zm-40-408Z'
  };
  function sheetIcon(name) {
    const d = ICON_PATHS[name];
    return d ? `<svg class="as-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="${d}"/></svg>` : '';
  }

  function showActionSheet(items) {
    const el = document.getElementById('action-sheet-items');
    // An icon on any item indents them all, so a mixed sheet still lines up.
    const anyIcon = items.some(it => it.icon);
    el.innerHTML = items.map((it, i) => it.note
      ? `<div class="action-sheet-note" ${it.id ? `id="${it.id}"` : ''}>${it.label}</div>`
      : `<button class="action-sheet-item ${it.danger ? 'danger' : ''}${anyIcon ? ' has-icon' : ''}" data-idx="${i}" ${it.disabled ? 'disabled' : ''}>${anyIcon ? (sheetIcon(it.icon) || '<span class="as-icon"></span>') : ''}<span class="as-label">${it.label}</span></button>`
    ).join('');
    el.scrollTop = 0;
    el.querySelectorAll('.action-sheet-item').forEach((btn) => {
      const i = +btn.dataset.idx;
      btn.onclick = () => {
        if (items[i].keepOpen) { items[i].action(); return; }
        closeActionSheet();
        items[i].action();
      };
    });
    document.getElementById('action-sheet').classList.add('active');
    document.body.classList.add('sheet-open');
    syncBackGuard();
  }
  function closeActionSheet() {
    document.getElementById('action-sheet').classList.remove('active');
    if (!document.getElementById('rule-sheet').classList.contains('active')) {
      document.body.classList.remove('sheet-open');
    }
    syncBackGuard();
  }

  // Swipe-down-to-dismiss for bottom sheets. Drag is allowed from the handle/
  // header at any time, and from the scrollable body only when it's scrolled to
  // the top — so a downward swipe always dismisses without fighting body scroll.
  // The sheet follows the finger; releasing past a distance/velocity threshold
  // closes it, otherwise it snaps back.
  // "Scrolled" is read off every element between the finger and the sheet, not
  // one named element: whichever of them actually scrolls (the item list, or the
  // sheet itself for the rule sheet) is the one that has to be at its top.
  function makeSheetSwipeable(sheetEl, closeFn) {
    if (!sheetEl) return;
    let startY = 0, lastY = 0, startT = 0, dragging = false;
    const scrolledBetween = (el) => {
      for (; el && el !== sheetEl.parentNode; el = el.parentNode) {
        if (el.scrollTop > 0) return true;
      }
      return false;
    };
    const onStart = (e) => {
      const t = e.touches[0];
      const onHandle = e.target.closest && e.target.closest('.rule-sheet-handle');
      if (!onHandle && scrolledBetween(e.target)) { dragging = false; return; }
      startY = lastY = t.clientY; startT = Date.now(); dragging = true;
      sheetEl.style.transition = 'none';
    };
    const onMove = (e) => {
      if (!dragging) return;
      const dy = e.touches[0].clientY - startY;
      // A finger moving up is scrolling the list: hand the whole gesture to the
      // browser, so coming back down scrolls back rather than dragging the sheet.
      if (dy < -8) { dragging = false; sheetEl.style.transition = ''; sheetEl.style.transform = ''; return; }
      if (dy <= 0) { sheetEl.style.transform = 'translateY(0)'; lastY = e.touches[0].clientY; return; }
      // Actively pulling the sheet down — suppress body scroll/overscroll.
      if (e.cancelable) e.preventDefault();
      lastY = e.touches[0].clientY;
      sheetEl.style.transform = `translateY(${dy}px)`;
    };
    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      const dy = lastY - startY;
      const velocity = dy / Math.max(Date.now() - startT, 1);
      sheetEl.style.transition = '';
      sheetEl.style.transform = '';
      if (dy > 110 || velocity > 0.5) closeFn();
    };
    sheetEl.addEventListener('touchstart', onStart, { passive: true });
    sheetEl.addEventListener('touchmove', onMove, { passive: false });
    sheetEl.addEventListener('touchend', onEnd);
    sheetEl.addEventListener('touchcancel', onEnd);
  }

  function setupSheetGestures() {
    makeSheetSwipeable(document.getElementById('rule-sheet'), closeRuleSheet);
    makeSheetSwipeable(document.getElementById('action-sheet'), closeActionSheet);
  }

  /* ── Helpers ───────────────────────────────────────────── */
  function uuid() { return 'xxxx-xxxx-xxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)); }
  function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }

  // "How do you say it?" guide for hard namesakes (../data/pronunciations.json).
  // Map of distinctive word -> respelling string or { say, ipa }; matched as a whole
  // word, longest key wins. Shown inline in the lore "Namesake:" line. Desktop-shared.
  let PRON = {}, PRON_KEYS = [];
  const _pronCache = new Map();
  function pronFor(name) {
    if (!name) return null;
    if (_pronCache.has(name)) return _pronCache.get(name);
    let hit = null;
    for (const key of PRON_KEYS) {
      const re = new RegExp('\\b' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
      if (re.test(name)) {
        const e = PRON[key];
        hit = { word: key, say: typeof e === 'string' ? e : (e && e.say) || '', ipa: (e && e.ipa) || '' };
        break;
      }
    }
    _pronCache.set(name, hit);
    return hit;
  }
  function pronSpan(p) {
    const say = esc(p.say), word = esc(p.word);
    const tip = p.ipa ? `IPA /${esc(p.ipa)}/, tap to hear ${word}` : `Tap to hear ${word}`;
    return `(<span class="lore-pron" role="button" tabindex="0" onclick="event.stopPropagation();App.sayName(this)" data-word="${word}" data-say="${say}" title="${tip}">${say}</span>)`;
  }
  function namesakePron(namesakeText, shipName) {
    const html = loreLinks(namesakeText);
    const p = pronFor(shipName || namesakeText);
    if (!p) return html;
    const span = pronSpan(p);
    const w = p.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const linkRe = new RegExp('<a\\b[^>]*>\\s*' + w + '[^<]*<\\/a>', 'i');
    if (linkRe.test(html)) return html.replace(linkRe, m => m + ' ' + span);
    const wordRe = new RegExp('\\b' + w + '\\b', 'i');
    if (wordRe.test(html)) return html.replace(wordRe, m => m + ' ' + span);
    return `<span class="lore-namesake-name">${esc(p.word)}</span> ${span}. ${html}`;
  }
  // Inner HTML for the "Namesake:" line (or '' ). Falls back to a bare
  // "Kikimora (kih-KEE-mor-uh)" when a hard-named ship has no namesake text.
  function namesakeInner(namesakeText, shipName) {
    if (namesakeText) return namesakePron(namesakeText, shipName);
    const p = pronFor(shipName);
    return p ? `<span class="lore-namesake-name">${esc(p.word)}</span> ${pronSpan(p)}` : '';
  }
  function sayName(btn) {
    try {
      const synth = window.speechSynthesis;
      if (!synth) return;
      const word = btn.getAttribute('data-word') || '';
      const say = btn.getAttribute('data-say') || word;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(say.replace(/-/g, ' ').toLowerCase());
      u.rate = 0.9;
      synth.speak(u);
      btn.classList.add('pron-speaking');
      u.onend = () => btn.classList.remove('pron-speaking');
    } catch (e) { /* speech optional */ }
  }
  // Rule/description text: escape everything, then re-allow our own <b> emphasis
  // (rules text stores verbatim bold via <b> tags) and turn newlines into breaks.
  function ruleHtml(s) { return esc(s).replace(/&lt;(\/?)b&gt;/g, '<$1b>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>'); }

  const CATEGORY_ORDER = ['light', 'medium', 'heavy', 'colossal', 'payload'];
  const CATEGORY_LABELS = { light: 'Light', medium: 'Medium', heavy: 'Heavy', colossal: 'Colossal', payload: 'Payload', famous_admirals: 'Famous Admiral' };
  // Battlegroups print heaviest-first (Colossal > Heavy > Medium > Light, payloads
  // last), matching the text export and the desktop sheet. Array.sort is stable.
  const GROUP_CAT_ORDER = { colossal: 0, heavy: 1, medium: 2, light: 3, payload: 4 };
  function sortGroupsByWeight(groups) {
    return [...(groups || [])].sort((a, b) =>
      (GROUP_CAT_ORDER[a.ships[0]?.groupCategory] ?? 9) - (GROUP_CAT_ORDER[b.ships[0]?.groupCategory] ?? 9));
  }
  function groupCatOf(g) { return (g && g.ships && g.ships[0] && g.ships[0].groupCategory) || 'medium'; }
  // Spell out the single-letter tonnage code for display (L = Light, not Large).
  // Stored values stay single-letter — this is display only.
  const TON_WORDS = { L: 'Light', M: 'Medium', H: 'Heavy', C: 'Colossal', P: 'Payload' };
  function tonLabel(t) { return TON_WORDS[t] || t || ''; }

  /* ── Persistence (shared dfc_fleets) ───────────────────── */
  const STORAGE_KEY = 'dfc_fleets';
  function saveFleets() {
    // Stamp updatedAt on whatever actually changed BEFORE writing, so the sync
    // merge can tell a fresh edit from a stale copy. Centralised here rather than
    // at this function's ~34 call sites so none can be missed.
    const changed = window.FleetSync ? FleetSync.stampChanged(fleets) : true;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(fleets)); } catch (e) {}
    if (changed && window.FleetSync) FleetSync.notifyChanged();
  }
  function loadFleets() {
    try { fleets = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
    catch (e) { fleets = []; }
    // Normalize: ensure desktop-shaped fields exist; migrate any legacy mobile fleets.
    let migrated = false;
    fleets.forEach(f => {
      if (!Array.isArray(f.admirals)) { f.admirals = f.admiral ? [f.admiral] : []; delete f.admiral; migrated = true; }
      // Legacy mobile shape used `groups` with embedded `ship` + `qty`. Convert.
      if (!Array.isArray(f.battleGroups)) {
        f.battleGroups = [];
        if (Array.isArray(f.groups)) {
          f.groups.forEach(g => {
            if (!g.ship) return;
            const qty = g.qty || 1;
            const ships = [];
            for (let i = 0; i < qty; i++) {
              ships.push({ id: uuid(), shipKey: g.shipId || g.shipKey, groupCategory: g.category, points: g.ship.cost || 0, loadouts: {} });
            }
            f.battleGroups.push({ id: g.id || uuid(), name: g.ship.name, ships });
          });
          delete f.groups;
        }
        migrated = true;
      }
      if (f.targetPoints && !f.gameSize) { f.gameSize = sizeForPoints(f.targetPoints); migrated = true; }
      if (!f.gameSize) { f.gameSize = 'clash'; migrated = true; }
      if (!f.pointsLimit) { f.pointsLimit = (GAME_SIZES[f.gameSize] || GAME_SIZES.clash).max; }
      // Merge legacy duplicate payload groups (Bioficer Cells) into one group each —
      // older fleets spawned a separate 1-ship group per copy, spamming the list.
      if (Array.isArray(f.battleGroups)) {
        const firstByKey = {}, kept = [];
        f.battleGroups.forEach(g => {
          const s = g.ships && g.ships[0];
          if (s && s.groupCategory === 'payload') {
            if (firstByKey[s.shipKey]) { firstByKey[s.shipKey].ships.push(...g.ships); migrated = true; return; }
            firstByKey[s.shipKey] = g;
          }
          kept.push(g);
        });
        f.battleGroups = kept;
      }
    });
    if (migrated) saveFleets();
  }
  function viewDesktop() {
    localStorage.setItem('dfc_force_desktop', '1');
    location.href = '../';
  }

  /* ── Lookups ───────────────────────────────────────────── */
  function findFaction(key) { return FACTIONS[key] || null; }

  // Lazy faction loading — fetch a faction file only when needed, cache the promise.
  const factionLoading = {};
  function ensureFaction(key) {
    if (!key) return Promise.resolve(null);
    if (FACTIONS[key]) return Promise.resolve(FACTIONS[key]);
    if (factionLoading[key]) return factionLoading[key];
    const url = FACTION_FILES[key];
    if (!url) return Promise.resolve(null);
    factionLoading[key] = fetch(url).then(r => r.json()).then(d => { FACTIONS[key] = d; return d; })
      .catch(e => { console.warn('load faction', key, e); return null; });
    return factionLoading[key];
  }
  function findShip(factionKey, category, shipKey) {
    const f = FACTIONS[factionKey];
    if (!f) return null;
    const g = (f.groups || []).find(g => g.id === shipKey || (g.category === category && g.id === shipKey));
    return g ? g.ship : null;
  }
  function findFamousAdmiral(factionKey, admiralId) {
    const f = FACTIONS[factionKey];
    if (!f) return null;
    return (f.admirals || []).find(a => a.id === admiralId) || null;
  }

  // Resolve a ship group entry by category + name fragment (for starter specs).
  function findGroupByName(factionKey, category, namePart) {
    const f = FACTIONS[factionKey];
    if (!f) return null;
    const lc = namePart.toLowerCase();
    const inCat = (f.groups || []).filter(g => g.category === category);
    let sub = null;
    for (const g of inCat) {
      const sn = (g.ship?.name || '').toLowerCase();
      if (sn === lc || sn === lc + 's') return g;
      if (!sub && (sn.startsWith(lc) || sn.includes(lc))) sub = g;
    }
    return sub;
  }

  async function buildStarterFleet(spec) {
    await ensureFaction(spec.faction);   // starter ships need the faction data loaded
    const size = GAME_SIZES[spec.size] || GAME_SIZES.skirmish;
    const battleGroups = [];
    // A starter group entry is either the legacy [category, name, qty] tuple OR an
    // object {cat, ship, qty, name, systems} — the object form names the group and
    // pre-selects modular systems (Resistance fastplay ships ship WITH modules chosen).
    spec.groups.forEach(entry => {
      const e = Array.isArray(entry)
        ? { cat: entry[0], ship: entry[1], qty: entry[2], name: null, systems: null }
        : { cat: entry.cat, ship: entry.ship, qty: entry.qty || 1, name: entry.name || null, systems: entry.systems || null };
      const g = findGroupByName(spec.faction, e.cat, e.ship);
      if (!g) return;
      const ships = [];
      for (let i = 0; i < e.qty; i++) {
        const inst = makeShipInstance(spec.faction, e.cat, g.id);
        if (e.systems && e.systems.length) {
          inst.systems = e.systems.slice();
          inst.points = recalcShipPoints(spec.faction, g.ship, inst);
        }
        ships.push(inst);
      }
      battleGroups.push({ id: uuid(), name: e.name || g.ship.name, ships });
    });
    if (!battleGroups.length) return;
    const fleet = {
      id: uuid(), name: spec.name, description: '', faction: spec.faction,
      gameSize: spec.size, pointsLimit: size.max, maxGroups: size.groups,
      admirals: [], battleGroups, spaceStation: null,
      createdAt: Date.now(), updatedAt: Date.now()
    };
    fleets.push(fleet);
    saveFleets();
    openFleet(fleets.length - 1);
  }
  function openStarterFleets() {
    showActionSheet(STARTER_SPECS.map(spec => ({
      label: (FACTION_INFO[spec.faction]?.name || spec.faction) + ', Fast Play Sheet',
      action: () => buildStarterFleet(spec)
    })));
  }

  /* ── Deployable Features ───────────────────────────────── */
  function isFeatureCarrier(ship) {
    if (!ship) return false;
    // A ship gets the picker only if its rules actually offer a CHOICE — every
    // real Feature Carrier rule reads "choose ... Deployable Feature(s) ..."
    // (either "from the [Faction] Deployable Features List", or, for Bioficer,
    // "from the Gravitational Arc or Ghost Orb Tower Deployable Feature").
    // Matching on the rule name "Feature Carrier" alone (or on any Porter S ship,
    // for the Genitor Tower) is too broad — the Genitor Tower is a Payload S-1
    // unit in the Payload tab (consumes Porter S capacity), not a per-Porter
    // upgrade, and ships like the M-Type Barge (fixed Military Outpost, already
    // on its Load list) or EX-7 Packet Runner (a single Hangar Feature, not on
    // any faction's Deployable Features List) always carry one specific,
    // non-chosen feature and must not show a picker of unrelated faction features.
    const texts = (ship.specialRules || []).map(r => r.description || '');
    if (ship.rulesText) texts.push(ship.rulesText);
    // 2.4 rewords it "When building your fleet, this Ship must be assigned ...",
    // which is still a choice. The subject has to be "this Ship": the Genitor
    // Tower's own rule reads "This Deployable Feature must be assigned to a Ship
    // with the Porter special rule", and must not give it a picker.
    return texts.some(t => /choose[\s\S]*Deployable Feature|this Ship must be assigned/i.test(t));
  }
  // 2.4: "must be assigned ... paying points" makes the feature part of the list;
  // the older "At the start of the game ... choose" wording stays optional.
  function featureRequired(ship) {
    if (!isFeatureCarrier(ship)) return false;
    const texts = (ship.specialRules || []).map(r => r.description || '');
    if (ship.rulesText) texts.push(ship.rulesText);
    return texts.some(t => /must be assigned/i.test(t));
  }
  function factionFeatures(factionKey) {
    return (FACTIONS[factionKey]?.deployableFeatures) || [];
  }
  function featureCost(factionKey, featureName) {
    if (!featureName) return 0;
    const f = factionFeatures(factionKey).find(x => x.name === featureName);
    return f ? (f.cost || 0) : 0;
  }
  // A Feature Carrier's chosen features, one per slot. Slot 1 stays on the
  // original `feature` field so old saves and shared links still load; slot 2 is
  // `feature2`. Only the Resistance 260731 Battle Carriers (Actium, Salamis)
  // choose two: "choose two Deployable Features ... (duplicates are allowed)".
  const FEATURE_SLOT_KEYS = ['feature', 'feature2'];
  function featureSlotCount(ship) {
    return Math.min(FEATURE_SLOT_KEYS.length, Math.max(1, (ship && ship.featureSlots) || 1));
  }

  /* ── Systems / Hardpoints (Resistance) ─────────────────── */
  // A ship is "fully modular" when it has a Systems selection and NO fixed
  // loadout at all — no base weapons AND no base launch loads. Its armament is
  // built entirely from chosen systems, so the art is just a base-hull
  // placeholder. We desaturate it to signal "blank until configured" (mirrors
  // the desktop ship-img-modular treatment). Ships with a fixed load (e.g. the
  // Strike Carrier's Dropships) are NOT fully modular.
  function isFullyModular(ship) {
    return !!(ship && ship.systemSelection
      && (!ship.weapons || ship.weapons.length === 0)
      && (!ship.loads || ship.loads.length === 0));
  }
  // True if this ship can deliver Battalions to the ground (Bulk Lander / Dropship
  // / Drop Pod loads), directly or via a loadout option. Boarding Pods are for
  // boarding actions, not ground drop, so they don't count.
  function shipHasDrop(ship) {
    const re = /bulk lander|dropship|drop pod/i;
    const has = arr => (arr || []).some(l => re.test((l && l.name) || ''));
    return has(ship && ship.loads) || ((ship && ship.loadoutOptions) || []).some(lo => (lo.options || []).some(o => has(o.loads)));
  }
  function systemsListFor(ship, factionKey) {
    const seln = ship && ship.systemSelection;
    if (!seln) return null;
    const lists = (FACTIONS[factionKey]?.systemsLists) || {};
    const list = lists[seln.listName];
    return (list && Array.isArray(list.options) && list.options.length) ? list : null;
  }
  function findSystemOption(list, name) { return list.options.find(o => o.name === name) || null; }
  function summariseSystems(inst, list, seln) {
    const counts = {};
    (inst.systems || []).forEach(n => { counts[n] = (counts[n] || 0) + 1; });
    const total = (inst.systems || []).length;
    const capUsage = {};
    Object.keys(seln.categoryCaps || {}).forEach(k => { capUsage[k] = 0; });
    // catCounts: exact per-category tallies, drives the per-tier hardpoint model.
    const catCounts = {};
    (inst.systems || []).forEach(n => {
      const o = findSystemOption(list, n);
      if (!o) return;
      Object.keys(capUsage).forEach(k => { if ((o.category || '').startsWith(k)) capUsage[k]++; });
      const cat = o.category || '';
      catCounts[cat] = (catCounts[cat] || 0) + 1;
    });
    return { counts, total, capUsage, catCounts };
  }
  function canAddSystem(inst, ship, factionKey, optName) {
    const seln = ship.systemSelection;
    const list = systemsListFor(ship, factionKey);
    if (!seln || !list) return false;
    const opt = findSystemOption(list, optName);
    if (!opt) return false;
    const { counts, total, capUsage, catCounts } = summariseSystems(inst, list, seln);
    if (opt.oncePerShip && (counts[optName] || 0) >= 1) return false;
    if (seln.categoryReq) {                                  // per-tier: block at this tier's max
      const req = seln.categoryReq[opt.category || ''];
      const max = (req && req.max != null) ? req.max : 0;
      return (catCounts[opt.category || ''] || 0) < max;
    }
    if (total >= seln.totalRequired) return false;
    for (const [k, max] of Object.entries(seln.categoryCaps || {})) {
      if ((opt.category || '').startsWith(k) && capUsage[k] >= max) return false;
    }
    return true;
  }
  function systemsCost(factionKey, ship, inst) {
    const list = systemsListFor(ship, factionKey);
    if (!list || !inst.systems) return 0;
    return inst.systems.reduce((t, n) => t + (findSystemOption(list, n)?.cost || 0), 0);
  }

  function sizeForPoints(pts) {
    for (const [k, s] of Object.entries(GAME_SIZES)) {
      if (pts >= s.min && pts <= s.max) return k;
    }
    return 'clash';
  }

  /* ── Fleet math ────────────────────────────────────────── */
  function shipLoadoutCost(ship, loadouts) {
    if (!ship?.loadoutOptions?.length) return 0;
    let extra = 0;
    ship.loadoutOptions.forEach((lo, i) => {
      const sel = loadouts && loadouts[i] != null ? loadouts[i] : 0;
      extra += lo.options[sel]?.cost || 0;
    });
    return extra;
  }
  // Unified per-ship points: base + loadout options + chosen feature + systems.
  function recalcShipPoints(factionKey, shipDef, inst) {
    return (shipDef?.cost || 0)
      + shipLoadoutCost(shipDef, inst.loadouts)
      + FEATURE_SLOT_KEYS.reduce((t, k) => t + featureCost(factionKey, inst[k]), 0)
      + systemsCost(factionKey, shipDef, inst);
  }
  function groupPoints(fleet, group) {
    return (group.ships || []).reduce((t, s) => t + (s.points || 0), 0);
  }
  function fleetPoints(fleet) {
    let pts = 0;
    (fleet.battleGroups || []).forEach(g => { pts += groupPoints(fleet, g); });
    (fleet.admirals || []).forEach(a => { pts += a.points || 0; });
    if (fleet.spaceStation) pts += fleet.spaceStation.cost || 0;
    return pts;
  }
  function countableGroups(fleet) {
    return (fleet.battleGroups || []).filter(g => g.ships[0]?.groupCategory !== 'payload')
      .concat(flagshipGroups(fleet));
  }

  // A famous admiral's flagship deploys as its own battle group, but it is stored
  // on the admiral rather than in fleet.battleGroups, so every tally that walked
  // battleGroups alone was one group light: a Heavy flagship read as 2 Heavy
  // groups instead of 3, and the fleet looked one group under the cap. These
  // stand in for it wherever groups are counted (play mode builds its own
  // synthetic group for the same reason). Only `cat` and the count are read.
  function flagshipGroups(fleet) {
    if (!fleet) return [];
    return (fleet.admirals || []).map(a => {
      const fs = admiralFlagship(a, fleet);
      if (!fs) return null;
      return { id: 'flagship:' + (a.admiralId || a.shipKey), isFlagship: true, cat: fs.category || 'medium', ships: [] };
    }).filter(Boolean);
  }

  /* ── Validation (subset of desktop rules) ──────────────── */
  function validateFleet(fleet) {
    const w = [];
    if (!fleet) return w;
    const size = GAME_SIZES[fleet.gameSize] || GAME_SIZES.clash;
    const pts = fleetPoints(fleet);
    // Only over-budget is flagged; the live points total already shows progress
    // toward the minimum, so a "below minimum" warning is just constant noise.
    const limit = fleet.pointsLimit || size.max;   // custom cap (shared w/ desktop) overrides bracket
    if (pts > limit && limit !== 99999) w.push({ t: 'error', m: `Over budget: ${pts}/${limit} pts` });

    const gc = countableGroups(fleet).length;
    const gcMax = maxGroupsFor(fleet);
    if (gc > gcMax) w.push({ t: 'error', m: `Too many groups: ${gc}/${gcMax}` });

    // Admiral required. Held back until a third of the points budget is spent:
    // most people pick ships first, so warning on the empty fleet is just noise.
    // (Open-ended Reconquest has no max, so a third of its floor is used.)
    const admBudget = (limit && limit !== 99999) ? limit : size.min;
    if ((!fleet.admirals || fleet.admirals.length === 0) && pts >= admBudget / 3) {
      w.push({ t: 'error', m: 'Fleet must contain an Admiral', fix: 'admiral' });
    }
    // Admiral level cap + un-picked abilities (soft)
    const facAdmirals = (FACTIONS[fleet.faction]?.admirals) || [];
    (fleet.admirals || []).forEach(a => {
      if (a.level && a.level > size.maxAdmiralLevel) {
        w.push({ t: 'error', m: `${a.name} (Lv${a.level}) exceeds max Lv${size.maxAdmiralLevel} for ${size.label}` });
      }
      const def = facAdmirals.find(x => x.id === a.admiralId);
      const picks = def ? (def.abilityPicks || 0) : 0;
      // A saved pick whose ability left the faction's table (2.4 replaced several)
      // no longer counts and is dropped, so the slot opens again.
      const tableNames = new Set(((FACTIONS[fleet.faction] || {}).abilitiesTable || []).map(t => t.name));
      if (tableNames.size && Array.isArray(a.selectedAbilities)) a.selectedAbilities = a.selectedAbilities.filter(n => tableNames.has(n));
      const chosen = (a.selectedAbilities || []).length;
      if (picks > 0 && chosen < picks) {
        w.push({ t: 'warn', m: `${a.name}: choose ${picks} Abilit${picks > 1 ? 'ies' : 'y'} (${chosen}/${picks})` });
      }
    });
    // One famous/named admiral max
    const named = (fleet.admirals || []).filter(a => a.type === 'Famous' || a.admiralId).length;
    if (named > 1) w.push({ t: 'error', m: `Only one named Admiral per fleet (you have ${named})` });

    // Colossal cap
    const colossal = fleet.battleGroups.filter(g => g.ships[0]?.groupCategory === 'colossal');
    if (colossal.length > (size.colossalMax ?? 99)) {
      w.push({ t: 'error', m: `Too many Colossal groups: ${colossal.length}/${size.colossalMax}` });
    }

    // Group size + unique/rare
    const counts = {};
    fleet.battleGroups.forEach(g => {
      if (!g.ships.length) return;
      const s = g.ships[0];
      const db = findShip(fleet.faction, s.groupCategory, s.shipKey);
      if (!db) return;
      // Payloads (Bioficer Cells) have no group size — exempt from min/max.
      const min = db.groupMin || 1, max = s.groupCategory === 'payload' ? Infinity : (db.groupMax || 1);
      if (g.ships.length < min) w.push({ t: 'warn', m: `${db.name}: needs ${min} (has ${g.ships.length})` });
      if (g.ships.length > max) w.push({ t: 'error', m: `${db.name}: max ${max} (has ${g.ships.length})` });
      const key = s.shipKey;
      if (!counts[key]) counts[key] = { n: db.name, c: 0, rare: db.isRare, uniq: db.isUnique };
      counts[key].c++;
    });
    const rareMax = RARE_MAX[fleet.gameSize] || 2;
    const heroGroups = fleet.battleGroups.filter(g => {
      const s = g.ships[0];
      const db = s && findShip(fleet.faction, s.groupCategory, s.shipKey);
      return db && (db.specialRules || []).some(r => r.name === 'Hero');
    }).length;
    if (heroGroups > 2) w.push({ t: 'error', m: `Only two Hero Groups per fleet (you have ${heroGroups})` });
    Object.values(counts).forEach(i => {
      if (i.uniq && i.c > 1) w.push({ t: 'error', m: `${i.n} is Unique, max 1 group` });
      if (i.rare && i.c > rareMax) w.push({ t: 'error', m: `${i.n} is Rare, max ${rareMax} at ${size.label}` });
    });

    // Tonnage restrictions
    let light = 0, medium = 0, heavy = 0, colossalPts = 0;
    fleet.battleGroups.forEach(g => {
      const s0 = g.ships[0];
      const cat = s0?.groupCategory;
      // Argonaut "Mind of its Own": excluded from the 4.2 tonnage-points budget.
      const db0 = s0 ? findShip(fleet.faction, s0.groupCategory, s0.shipKey) : null;
      if (db0 && db0.noTonnageCount) return;
      const p = groupPoints(fleet, g);
      if (cat === 'light') light += p; else if (cat === 'medium') medium += p; else if (cat === 'heavy') heavy += p; else if (cat === 'colossal') colossalPts += p;
    });
    // A famous admiral's flagship is a Ship on the table and rulebook 4.2 makes no
    // exemption for it, so the flagship's own cost counts toward its weight class.
    // The admiral riding it is not a ship and belongs to no class.
    (fleet.admirals || []).forEach(a => {
      const fs = admiralFlagship(a, fleet);
      if (!fs || fs.noTonnageCount) return;
      const p = fs.cost || 0;
      const cat = fs.category || '';
      if (cat === 'light') light += p; else if (cat === 'medium') medium += p; else if (cat === 'heavy') heavy += p; else if (cat === 'colossal') colossalPts += p;
    });
    // 2.4 counts Colossal with Heavy against the Medium cap.
    if (heavy + colossalPts > medium) w.push({ t: 'error', m: `${colossalPts ? 'Heavy and Colossal' : 'Heavy'} points (${heavy + colossalPts}) can’t exceed Medium points (${medium}) (rulebook 4.2)` });
    if (light > medium + heavy) w.push({ t: 'error', m: `Light points (${light}) can’t exceed Medium + Heavy points (${medium + heavy}) (rulebook 4.2)` });

    // Payload capacity — Payload Ships "take up X of a Porter Ship's capacity" and
    // must be assigned to a Porter of the same size letter (S or L). Soft warning
    // when total Payload of a letter exceeds total Porter capacity of that letter.
    const porterCap = {}, payloadDemand = {};
    const tallyPorter = special => {
      let m;
      const pRe = /Porter\s*([SLF])-(\d+)/gi;
      while ((m = pRe.exec(special || ''))) { const L = m[1].toUpperCase(); porterCap[L] = (porterCap[L] || 0) + parseInt(m[2], 10); }
      const dRe = /Payload\s*([SLF])-(\d+)/gi;
      while ((m = dRe.exec(special || ''))) { const L = m[1].toUpperCase(); payloadDemand[L] = (payloadDemand[L] || 0) + parseInt(m[2], 10); }
    };
    fleet.battleGroups.forEach(g => {
      g.ships.forEach(s => {
        const db = findShip(fleet.faction, s.groupCategory, s.shipKey);
        tallyPorter(db && db.stats && db.stats.special);
      });
    });
    // Famous-admiral flagships count too (e.g. Atlas's Catastrophe is Porter S-1).
    (fleet.admirals || []).forEach(a => {
      const fs = admiralFlagship(a, fleet);
      tallyPorter(fs && fs.stats && fs.stats.special);
    });
    ['S', 'L', 'F'].forEach(letter => {
      const demand = payloadDemand[letter] || 0;
      if (demand > (porterCap[letter] || 0)) {
        w.push({ t: 'warn', m: `Payload ${letter}: ${demand} assigned, fleet Porter ${letter} capacity ${porterCap[letter] || 0}` });
      }
    });

    // 2.4: a carrier whose rule says it "must be assigned" a Deployable Feature
    // when building the fleet needs every slot filled. The older game-day
    // wording ("At the start of the game ... choose") is never flagged.
    fleet.battleGroups.forEach(g => g.ships.forEach(s => {
      const db = findShip(fleet.faction, s.groupCategory, s.shipKey);
      if (!db || !featureRequired(db)) return;
      const n = featureSlotCount(db);
      if (FEATURE_SLOT_KEYS.slice(0, n).some(k => !s[k])) {
        w.push({ t: 'warn', m: `${db.name}: choose ${n > 1 ? n + ' Deployable Features' : 'a Deployable Feature'} (Feature Carrier)` });
      }
    }));
    fleet.battleGroups.forEach((g, gi) => {
      const s = g.ships[0];
      if (!s) return;
      const db = findShip(fleet.faction, s.groupCategory, s.shipKey);
      // Systems / Hardpoints validation
      const list = db && systemsListFor(db, fleet.faction);
      const seln = db && db.systemSelection;
      if (list && seln) {
        const { total, capUsage, catCounts } = summariseSystems(s, list, seln);
        if (seln.categoryReq) {
          // Per-tier hardpoint requirements (Bioficer dreadnoughts).
          Object.entries(seln.categoryReq).forEach(([cat, req]) => {
            const c = catCounts[cat] || 0;
            const min = req.min || 0, max = req.max != null ? req.max : Infinity;
            if (c < min) w.push({ t: 'warn', m: `${db.name}: choose ${min === max ? min : min + '+'} from ${cat} (has ${c})` });
            else if (c > max) w.push({ t: 'error', m: `${db.name}: max ${max} from ${cat} (has ${c})` });
          });
        } else if (seln.totalIsExact && total !== seln.totalRequired) {
          w.push({ t: total < seln.totalRequired ? 'warn' : 'error',
            m: `${db.name}: ${total < seln.totalRequired ? 'choose' : 'too many, max'} ${seln.totalRequired} ${seln.listName} (has ${total})` });
        } else if (!seln.totalIsExact && total > seln.totalRequired) {
          w.push({ t: 'error', m: `${db.name}: max ${seln.totalRequired} ${seln.listName} (has ${total})` });
        }
        Object.entries(seln.categoryCaps || {}).forEach(([k, max]) => {
          if (capUsage[k] > max) w.push({ t: 'error', m: `${db.name}: max ${max} from ${k} (has ${capUsage[k]})` });
        });
      }
    });

    // A station that must take Features (Medium, Large, Gatestation, Anchor).
    if (fleet.spaceStation) {
      const spec = stationArmamentSpec(fleet.spaceStation, fleet.faction);
      if (spec && spec.featReq) {
        const { featTotal } = summariseStation(fleet.spaceStation, spec);
        if (featTotal < spec.featReq) {
          w.push({ t: 'warn', m: `${fleet.spaceStation.name}: choose ${spec.featReq} Feature${spec.featReq > 1 ? 's' : ''} (has ${featTotal})`, fix: 'station' });
        }
      }
    }

    return w;
  }

  /* ── Navigation ────────────────────────────────────────── */
  const history = [];
  const RENDERERS = {
    'screen-fleet-list': renderFleetList,
    'screen-fleet-detail': renderFleetDetail,
    'screen-add-group': renderShipPicker,
    'screen-group-detail': renderGroupDetail,
    'screen-admiral': renderAdmiralPicker,
    'screen-admiral-detail': renderAdmiralDetail,
    'screen-station': renderStationPicker,
    'screen-station-detail': renderStationDetail,
    'screen-play': renderMobilePlay,
    'screen-collection': renderCollection,
    'screen-rules': renderMobileRules,
    'screen-units': renderUnitsM,
    'screen-unit-detail': renderUnitDetailM
  };

  function navigate(screenId, opts) {
    const current = document.querySelector('.screen.active');
    if (current && !opts?.replace) history.push({ id: current.id, scroll: window.scrollY });
    if (RENDERERS[screenId]) RENDERERS[screenId]();
    if (current && !opts?.replace) {
      current.classList.remove('active');
      current.classList.add('slide-out-left');
      setTimeout(() => current.classList.remove('slide-out-left'), 220);
    } else if (current) {
      current.classList.remove('active');
    }
    const target = document.getElementById(screenId);
    if (target) {
      target.classList.add('active');
      if (current && !opts?.replace) {
        target.classList.add('slide-in-right');
        setTimeout(() => target.classList.remove('slide-in-right'), 220);
      }
      window.scrollTo(0, 0);
    }
    afterNav(screenId);
  }
  function goBack() {
    if (!history.length) { navigate('screen-fleet-list', { replace: true }); return; }
    const prev = history.pop();
    const current = document.querySelector('.screen.active');
    if (RENDERERS[prev.id]) RENDERERS[prev.id]();
    if (current) {
      current.classList.remove('active');
      current.classList.add('slide-out-right');
      setTimeout(() => current.classList.remove('slide-out-right'), 220);
    }
    const target = document.getElementById(prev.id);
    if (target) {
      target.classList.add('active', 'slide-in-left');
      setTimeout(() => target.classList.remove('slide-in-left'), 220);
    }
    window.scrollTo(0, prev.scroll || 0);
    afterNav(prev.id);
  }
  // ── Browser Back button ──
  // Back (gesture or hardware key) should walk back through the app the same
  // way the app-bar arrow does, not close the tab/PWA. While there's anything
  // to go back to we park one extra browser-history entry; Back consumes it and
  // we dismiss the top layer, then re-arm. `history` here is the local nav
  // stack, so the browser API is always `window.history`.
  let backGuardArmed = false;    // we pushed the entry ourselves (a reload leaves a stale one behind)
  let backGuardSelfPop = false;

  function topDismissible() {
    if (document.getElementById('rule-sheet')?.classList.contains('active')) return closeRuleSheet;
    if (document.getElementById('action-sheet')?.classList.contains('active')) return closeActionSheet;
    const modals = document.querySelectorAll('.modal-overlay.active');
    if (modals.length) {
      const top = modals[modals.length - 1];
      return () => top.classList.remove('active');
    }
    if (history.length) return goBack;
    return null;
  }

  function syncBackGuard() {
    const want = !!topDismissible();
    const have = backGuardArmed && !!(window.history.state && window.history.state.dfcGuard);
    if (want === have) return;
    if (want) {
      backGuardArmed = true;
      window.history.pushState({ dfcGuard: 1 }, '', location.href);
    } else {
      backGuardArmed = false;
      backGuardSelfPop = true;
      window.history.back();
    }
  }

  window.addEventListener('popstate', () => {
    // Our own unwind still needs a re-sync: a close-then-navigate flow can open
    // the next screen while the traversal is still queued.
    if (backGuardSelfPop) { backGuardSelfPop = false; syncBackGuard(); return; }
    const dismiss = topDismissible();
    if (dismiss) dismiss();
    syncBackGuard();
  });

  // Sheets and modals are opened/closed from many call sites, so re-check what's
  // on top after every tap rather than wiring each one.
  document.addEventListener('click', () => queueMicrotask(syncBackGuard));

  function afterNav(screenId) {
    syncBackGuard();
    updateAppBar(screenId);
    const fab = document.getElementById('fab-add-group');
    if (fab) fab.style.display = screenId === 'screen-fleet-detail' ? '' : 'none';
    // Privacy-friendly analytics: count each screen as a virtual pageview.
    if (window.goatcounter && window.goatcounter.count) {
      const p = '/mobile/' + screenId.replace('screen-', '');
      window.goatcounter.count({ path: p, title: screenId, event: false });
    }
  }

  function updateAppBar(screenId) {
    const back = document.getElementById('app-bar-back');
    const title = document.getElementById('app-bar-title');
    const menu = document.getElementById('app-bar-menu');
    const overflow = document.getElementById('app-bar-overflow');
    const ptsEl = document.getElementById('app-bar-pts');
    back.classList.add('hidden'); menu.classList.add('hidden'); overflow.classList.add('hidden');
    ptsEl.classList.add('hidden'); ptsEl.textContent = '';

    const showPts = () => {
      if (!activeFleet) return;
      const pts = fleetPoints(activeFleet);
      const limit = activeFleet.pointsLimit || (GAME_SIZES[activeFleet.gameSize] || GAME_SIZES.clash).max;
      // Match desktop format: "X / limit pts" + "Y left / over" with over-budget styling.
      let txt = `${pts} / ${limit === 99999 ? '∞' : limit} pts`;
      if (limit !== 99999) {
        const rem = limit - pts;
        txt += `, ${rem >= 0 ? rem + ' left' : Math.abs(rem) + ' over'}`;
      }
      ptsEl.textContent = txt;
      const over = limit !== 99999 && pts > limit;
      ptsEl.classList.toggle('pts-over', over);
      ptsEl.classList.remove('hidden');
      // Warning pulse only on the moment you cross into over-budget, not while over.
      if (over && !_wasOverBudget) haptic(HAPTIC.over);
      _wasOverBudget = over;
    };

    switch (screenId) {
      case 'screen-fleet-list': menu.classList.remove('hidden'); title.textContent = 'Fleet Builder'; break;
      case 'screen-fleet-detail': back.classList.remove('hidden'); overflow.classList.remove('hidden'); title.textContent = 'Fleet'; showPts(); break;
      case 'screen-add-group': back.classList.remove('hidden'); title.textContent = 'Add Group'; showPts(); break;
      case 'screen-group-detail': { back.classList.remove('hidden'); overflow.classList.remove('hidden'); const _ag = (activeFleet && activeGroupIdx >= 0) ? activeFleet.battleGroups[activeGroupIdx] : null; title.textContent = (_ag && _ag.name) ? _ag.name : 'Group'; showPts(); break; }
      case 'screen-admiral': back.classList.remove('hidden'); title.textContent = 'Add Admiral'; showPts(); break;
      case 'screen-admiral-detail': back.classList.remove('hidden'); title.textContent = 'Admiral'; showPts(); break;
      case 'screen-station': back.classList.remove('hidden'); title.textContent = 'Space Station'; showPts(); break;
      case 'screen-station-detail': back.classList.remove('hidden'); title.textContent = 'Space Station'; showPts(); break;
      case 'screen-play': back.classList.remove('hidden'); title.textContent = (mPlayFleet ? esc(mPlayFleet.name) + ', Play' : 'Play Mode'); break;
      case 'screen-collection': back.classList.remove('hidden'); title.textContent = 'My Collection'; break;
      case 'screen-rules': back.classList.remove('hidden'); title.textContent = 'Interactive Rules'; break;
      case 'screen-units':
      case 'screen-unit-detail': back.classList.remove('hidden'); overflow.classList.remove('hidden'); title.textContent = 'Unit Reference'; break;
    }
  }

  /* ── Screen: Fleet List ────────────────────────────────── */
  function renderFleetList() {
    const c = document.getElementById('fleet-list-rows');
    if (!fleets.length) {
      c.innerHTML = `<div class="empty-state">
        <div class="empty-state-title">No fleets yet</div>
        <div class="empty-state-sub">New to Dropfleet? Load one of the Fast Play Sheets, or build a fleet from scratch.</div>
        <button class="btn btn-primary" style="margin-top:var(--sp-l)" onclick="App.openStarterFleets()">Load Fast Play Sheets</button>
      </div>`;
      return;
    }
    // Most-recent first
    const order = fleets.map((f, i) => ({ f, i })).sort((a, b) => (b.f.updatedAt || 0) - (a.f.updatedAt || 0));
    c.innerHTML = order.map(({ f, i }) => {
      const pts = fleetPoints(f);
      const limit = f.pointsLimit || (GAME_SIZES[f.gameSize] || GAME_SIZES.clash).max;
      const gc = (f.battleGroups || []).length;
      const icon = FACTION_ICONS[f.faction];
      const info = FACTION_INFO[f.faction];
      const pct = Math.min(100, (pts / limit) * 100);
      const over = pts > limit;
      return `<div class="list-row" onclick="App.openFleet(${i})">
        ${icon ? `<img src="${icon}" alt="" class="faction-icon" loading="lazy">` : ''}
        <div class="list-row-content">
          <div class="list-row-title">${esc(f.name || 'Unnamed Fleet')}</div>
          <div class="list-row-sub">${pts} / ${limit} pts, ${gc} group${gc !== 1 ? 's' : ''}, ${(GAME_SIZES[f.gameSize] || {}).label || ''}</div>
          <div class="fleet-row-bar"><div class="fleet-row-bar-fill ${over ? 'over' : ''}" style="width:${pct}%"></div></div>
        </div>
      </div>`;
    }).join('');
  }

  /* The "guided coach" banner was removed — it editorialised with AI-written
     filler copy and duplicated the legality warnings. The warnings + empty
     states already tell you the next step. */

  /* ── Screen: Fleet Detail ──────────────────────────────── */
  function openFleet(index) {
    activeFleet = fleets[index];
    activeFleet._index = index;
    navigate('screen-fleet-detail');
  }

  // Drop feature picks a ship cannot hold: a non-carrier, or a second slot on a
  // one-slot carrier. Before v531 the Genitor Tower showed the carrier picker,
  // and a pick made there kept adding its points. Needs the faction loaded, so
  // it runs when the fleet opens rather than in loadFleets.
  function dropStrayFeatures(fleet) {
    let changed = false;
    (fleet.battleGroups || []).forEach(g => (g.ships || []).forEach(s => {
      if (!FEATURE_SLOT_KEYS.some(k => s[k])) return;
      const db = findShip(fleet.faction, s.groupCategory, s.shipKey);
      if (!db) return;
      const slots = isFeatureCarrier(db) ? featureSlotCount(db) : 0;
      const stray = FEATURE_SLOT_KEYS.filter((k, i) => i >= slots && s[k]);
      if (!stray.length) return;
      stray.forEach(k => delete s[k]);
      s.points = recalcShipPoints(fleet.faction, db, s);
      changed = true;
    }));
    return changed;
  }

  function renderFleetDetail() {
    const f = activeFleet;
    if (!f) return;
    if (dropStrayFeatures(f)) saveFleets();
    const pts = fleetPoints(f);
    const size = GAME_SIZES[f.gameSize] || GAME_SIZES.clash;
    const limit = f.pointsLimit || size.max;
    const info = FACTION_INFO[f.faction];

    document.getElementById('fleet-detail-name').textContent = f.name || 'Unnamed Fleet';
    document.getElementById('fleet-detail-sub').textContent =
      `${info?.name || f.faction}, ${size.label}, ${(f.battleGroups || []).length} group${(f.battleGroups || []).length !== 1 ? 's' : ''}`;

    const pct = Math.min(100, (pts / limit) * 100);
    const over = pts > limit;
    document.getElementById('fleet-pts-current').textContent = `${pts} / ${limit} pts`;
    // Only surface the over-budget delta (the "X left" was redundant with the
    // "N / max pts" line above).
    document.getElementById('fleet-pts-remaining').textContent = over ? `${pts - limit} over` : '';
    const fill = document.getElementById('fleet-pts-fill');
    fill.style.width = pct + '%';
    fill.classList.toggle('over', over);

    // Tallies row: Groups X/cap plus a per-weight-class group count (Colossal
    // against its cap). Same numbers as validateFleet / the group list, pinned to
    // the top with the points bar so caps are always in view while you scroll.
    const tallyEl = document.getElementById('fleet-tallies');
    if (tallyEl) {
      const totalGroupCap = maxGroupsFor(f);
      const groupTally = countableGroups(f).length;
      const colCap = size.colossalMax ?? 0;
      const classCount = {};
      (f.battleGroups || []).forEach(g => { const c = groupCatOf(g); classCount[c] = (classCount[c] || 0) + 1; });
      // The flagship is a group of its own weight class (see flagshipGroups).
      flagshipGroups(f).forEach(fg => { classCount[fg.cat] = (classCount[fg.cat] || 0) + 1; });
      const chips = ['light', 'medium', 'heavy', 'colossal']
        .filter(c => (classCount[c] || 0) > 0 || (c === 'colossal' && colCap > 0))
        .map(c => {
          const n = classCount[c] || 0;
          const cap = c === 'colossal' ? `/${colCap}` : '';
          const isOver = c === 'colossal' && n > colCap;
          return `<span class="tally-chip tally-${c}${isOver ? ' is-over' : ''}"><span class="tally-dot"></span>${esc(CATEGORY_LABELS[c] || c)} <b>${n}${cap}</b></span>`;
        }).join('');
      tallyEl.innerHTML = `<span class="tally-chip tally-groups${groupTally > totalGroupCap ? ' is-over' : ''}">Groups <b>${groupTally}/${totalGroupCap}</b></span>${chips}`;
    }

    // Warnings — tappable when they have a fix
    const warns = validateFleet(f);
    const warnEl = document.getElementById('fleet-warnings');
    const legal = warns.length === 0;
    // Play-ready status lives up top next to the fleet name: green check when
    // ready, red mark when not. No separate "Legal fleet" line either way.
    // Tapping the red mark reveals the alerts (declutter: no standalone lines).
    const warnTitle = legal ? 'Legal fleet, ready to play' : warns.map(w => w.m).join('\n');
    const tap = legal ? '' : ' onclick="App.toggleWarnings()" role="button" tabindex="0" aria-label="Tap to see why the fleet is not ready"';
    // Illegal mark is a tappable pill (icon + caret) so it clearly invites a tap;
    // iOS won't show the title tooltip on tap, so the caret is the real affordance.
    const markInner = legal ? STATUS_ICON.ok : `${STATUS_ICON.error}<span class="legal-bad-caret">▾</span>`;
    const nm = document.getElementById('fleet-detail-name');
    if (nm) nm.innerHTML = `${esc(f.name || 'Unnamed Fleet')} <span class="fleet-legal-check ${legal ? '' : 'legal-bad'}"${tap} title="${esc(warnTitle)}">${markInner}</span>`;
    if (warns.length) {
      warnEl.classList.add('hidden');   // collapsed; tap the red mark up top to reveal
      warnEl.innerHTML = warns.map(w => {
        const icon = w.fix === 'admiral' ? STATUS_ICON.admiral : (w.t === 'error' ? STATUS_ICON.error : STATUS_ICON.warn);
        const cls = w.t === 'error' ? 'warn-error' : 'warn-soft';
        const onclick = w.fix === 'admiral' ? ` onclick="App.openAdmiral()" style="cursor:pointer"`
          : w.fix === 'station' ? ` onclick="App.openStationDetail()" style="cursor:pointer"`
          : w.fix === 'group' ? ` onclick="App.openGroup(${w.gi})" style="cursor:pointer"` : '';
        const arrow = w.fix ? ' <span class="warn-fix">Fix ›</span>' : '';
        return `<div class="warning-item ${cls}"${onclick}><span class="warning-icon">${icon}</span><span>${esc(w.m)}${arrow}</span></div>`;
      }).join('');
    } else {
      warnEl.classList.add('hidden');
      warnEl.innerHTML = '';
    }

    // Groups
    const groupsEl = document.getElementById('fleet-groups');
    let html = '';
    // Famous admirals fly their own flagship — it's a ship on the table, so it
    // shows here among the groups (sourced from the admiral; its cost is already
    // counted in the admiral's points, so no separate pts here to avoid
    // double-counting). Tapping it opens the admiral.
    const flagshipCards = (f.admirals || []).map((a, ai) => {
      const fs = admiralFlagship(a);
      if (!fs) return '';
      const art = shipArtPath(fs.name);
      const sizeClass = fs.category ? (CATEGORY_LABELS[fs.category] || '') : tonLabel(fs.tonnage);
      return `<div class="list-row flagship-row" onclick="App.openAdmiralDetail(${ai})">
        ${art ? `<div class="ship-thumb"><img src="${thumbUrl(art)}" alt="" loading="lazy"></div>` : '<div class="ship-thumb"></div>'}
        <div class="list-row-content">
          <div class="list-row-title">${flagshipLabel(fs, true, true)}</div>
          <div class="list-row-sub">${sizeClass ? esc(sizeClass) + ', ' : ''}flies with ${esc(a.name)}</div>
        </div>
        <span class="list-chevron">›</span>
      </div>`;
    }).join('');
    // No empty-state block when there are no groups — the section header's
    // "Add Group" button (and the FAB) are the affordance; show nothing.
    if ((f.battleGroups || []).length) {
      // Groups auto-bucket by weight class (heaviest first), matching desktop's
      // overview panel and the print/share output — screen order now always
      // agrees with what gets printed. The underlying array keeps insertion
      // order; only the display is sorted (stable), so every existing handler
      // below still gets the group's REAL index (pair.i), unchanged.
      const catColors = { light: '#5b9bd5', medium: '#3e9945', heavy: '#d98c1f', colossal: '#c43c2f', payload: '#6a4c9c' };
      const paired = f.battleGroups.map((g, i) => ({ g, i }));
      const sortedPairs = [...paired].sort((a, b) => (GROUP_CAT_ORDER[groupCatOf(a.g)] ?? 9) - (GROUP_CAT_ORDER[groupCatOf(b.g)] ?? 9));
      const classCounts = {};
      sortedPairs.forEach(p => { const c = groupCatOf(p.g); classCounts[c] = (classCounts[c] || 0) + 1; });
      let lastCat = null;
      html += sortedPairs.map(({ g, i }) => {
        const s = g.ships[0];
        if (!s) return '';
        const db = findShip(f.faction, s.groupCategory, s.shipKey);
        const qty = g.ships.length;
        const gp = groupPoints(f, g);
        const art = shipArtPath(db?.name);
        const modCls = isFullyModular(db) ? ' ship-img-modular' : '';
        const { gMin, gMax } = groupQtyBounds(db, s.groupCategory);
        const cat = groupCatOf(g);
        const catLabel = CATEGORY_LABELS[cat] || cat;
        // A variable-size group gets an inline ×N stepper so you set the count
        // right here, no panel-hop. Fixed groups (gMin===gMax) just show ×N.
        const canVary = gMax > gMin;
        const titleQty = (!canVary && qty > 1) ? ' ×' + qty : '';
        const stepper = canVary ? `<div class="row-qty" onclick="event.stopPropagation()">
            <button class="counter-btn counter-btn-sm${qty <= gMin ? ' counter-btn-x' : ''}" onclick="event.stopPropagation();App.changeGroupQty(${i},-1)" aria-label="${qty <= gMin ? 'Remove group' : 'Remove one'}">${qty <= gMin ? '×' : '&minus;'}</button>
            <span class="row-qty-num">×${qty}</span>
            <button class="counter-btn counter-btn-sm" onclick="event.stopPropagation();App.changeGroupQty(${i},1)" ${qty >= gMax ? 'disabled' : ''} aria-label="Add one">+</button>
          </div>` : '';
        const divider = cat !== lastCat
          ? `<div class="roster-cat-divider" style="--cat-color:${catColors[cat] || 'var(--navy)'}"><span class="roster-cat-label">${esc(catLabel)}</span></div>`
          : '';
        lastCat = cat;
        const grip = classCounts[cat] > 1
          ? `<span class="group-drag-grip" title="Drag to reorder within ${esc(catLabel)}" aria-label="Drag to reorder ${esc(g.name)} within its weight class" onpointerdown="App.onGripPointerDown(event,'${g.id}')"><svg width="16" height="10" viewBox="0 0 16 10" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.3"/><circle cx="3" cy="7" r="1.3"/><circle cx="8" cy="3" r="1.3"/><circle cx="8" cy="7" r="1.3"/><circle cx="13" cy="3" r="1.3"/><circle cx="13" cy="7" r="1.3"/></svg></span>`
          : '';
        return `${divider}<div class="swipe-row" data-gcat="${cat}" data-gid="${g.id}">
          <button class="swipe-del" onclick="event.stopPropagation();App.swipeDeleteGroup(${i})" aria-label="Remove group">Remove</button>
          <div class="list-row swipe-fg" onclick="App.openGroup(${i})">
            ${grip}
            ${art ? `<div class="ship-thumb${modCls}"><img src="${thumbUrl(art)}" alt="" loading="lazy"></div>` : '<div class="ship-thumb"></div>'}
            <div class="list-row-content">
              <div class="list-row-title">${esc((g.name && g.name !== (db?.name || 'Unknown')) ? g.name : (db?.name || 'Unknown'))}${titleQty}</div>
              <div class="list-row-sub">${gp} pts, ${(g.name && g.name !== (db?.name || 'Unknown')) ? esc(qty + '× ' + (db?.name || 'Unknown')) : (tonLabel(db?.tonnage) || CATEGORY_LABELS[s.groupCategory] || '')}</div>
            </div>
            ${stepper}
            <span class="list-chevron">›</span>
          </div>
        </div>`;
      }).join('');
    }
    html += flagshipCards;

    // Admiral slot(s)
    html += `<div class="section-header">Admiral</div>`;
    const admiralCount = (f.admirals || []).length;
    if (admiralCount) {
      html += f.admirals.map((a, i) => {
        const art = admiralArtPath(a.name);
        return `<div class="list-row" onclick="App.openAdmiralDetail(${i})">
          ${admiralThumb(f.faction, a.level, art)}
          <div class="list-row-content">
            <div class="list-row-title">${esc(a.name)}</div>
            <div class="list-row-sub">${a.points} pts, Level ${admiralEffectiveLevel(f, a) || '?'}${commandShipBonusFor(f, a) ? `, Lv${a.level} +${commandShipBonusFor(f, a)} Command Ship` : ''}${a.shipName ? ', ' + esc(a.shipName) : ''}</div>
          </div>
          <span class="list-chevron">›</span>
        </div>`;
      }).join('');
    }
    // Always allow adding (more) admirals — rules permit any number.
    html += `<div class="add-slot" onclick="App.openAdmiral()">+ Add ${admiralCount ? 'Another ' : ''}Admiral</div>`;

    // Station slot
    html += `<div class="section-header">Space Station</div>`;
    if (f.spaceStation) {
      const stArt = stationArtPath(f.faction, f.spaceStation);
      const stSpec = stationArmamentSpec(f.spaceStation, f.faction);
      const stSub = stSpec && stSpec.featReq ? `${f.spaceStation.cost} pts, ${summariseStation(f.spaceStation, stSpec).featTotal}/${stSpec.featReq} Features` : `${f.spaceStation.cost} pts`;
      html += `<div class="list-row" onclick="App.openStationDetail()">
        ${stArt ? `<div class="ship-thumb"><img src="${thumbUrl(stArt)}" alt="" loading="lazy"></div>` : '<div class="ship-thumb"></div>'}
        <div class="list-row-content">
          <div class="list-row-title">${esc(f.spaceStation.name)}</div>
          <div class="list-row-sub">${stSub}</div>
        </div>
        <span class="list-chevron">›</span>
      </div>`;
    } else {
      html += `<div class="add-slot add-slot-optional" onclick="App.openStation()"><span class="add-slot-opt">(Optional)</span> Add Space Station</div>`;
    }

    // Secondary Objectives — pick 2 for your game (rules data from the BSData
    // game system). Stored on the fleet so they travel with it (and share).
    if (SECONDARY_OBJECTIVES.length) {
      const sel = f.secondaryObjectives || [];
      const chosen = SECONDARY_OBJECTIVES.filter(o => sel.includes(o.name));
      html += `<div class="section-header">Secondary Objectives</div>`;
      if (chosen.length) {
        html += `<div class="list-row" onclick="App.openSecondaryModal()">
          <div class="list-row-content">
            <div class="list-row-title">${chosen.map(o => esc(o.name)).join(', ')}</div>
            <div class="list-row-sub">${sel.length}/2 chosen, tap to edit</div>
          </div>
          <span class="list-chevron">›</span>
        </div>`;
      } else {
        html += `<div class="add-slot" onclick="App.openSecondaryModal()">+ Choose secondary objectives</div>`;
      }
    }

    groupsEl.innerHTML = html;
    setupGroupSwipe();
    // The app-bar points counter is otherwise only refreshed on navigation, so a
    // re-render after an in-place edit (remove ship, change qty) would leave it stale.
    updateAppBar('screen-fleet-detail');
  }

  // Swipe a group row left to reveal a Remove action (the stepper × stays as the
  // visible fallback, per NN/g). Bound once; ignores the qty stepper and art thumb,
  // and only hijacks horizontal drags so vertical scrolling still works.
  function setupGroupSwipe() {
    const c = document.getElementById('fleet-groups');
    if (!c || c._swBound) return;
    c._swBound = true;
    let fg = null, sx = 0, sy = 0, dx = 0, dir = null, openFg = null, swiped = false;
    const closeOpen = () => { if (openFg) { openFg.style.transform = ''; openFg.classList.remove('swipe-open'); openFg = null; } };
    c.addEventListener('pointerdown', e => {
      if (e.target.closest('.row-qty') || e.target.closest('.ship-thumb') || e.target.closest('.swipe-del') || e.target.closest('.group-drag-grip')) return;
      const el = e.target.closest('.swipe-fg');
      if (el !== openFg) closeOpen();
      fg = el; sx = e.clientX; sy = e.clientY; dx = 0; dir = null; swiped = false;
    });
    c.addEventListener('pointermove', e => {
      if (!fg) return;
      const mx = e.clientX - sx, my = e.clientY - sy;
      if (dir === null) {
        if (Math.abs(mx) < 6 && Math.abs(my) < 6) return;
        dir = Math.abs(mx) > Math.abs(my) ? 'h' : 'v';
      }
      if (dir !== 'h') { fg = null; return; }
      e.preventDefault(); swiped = true;
      dx = Math.max(-92, Math.min(0, (fg === openFg ? -88 : 0) + mx));
      fg.style.transform = `translateX(${dx}px)`;
    });
    const end = () => {
      if (!fg) return;
      if (dx < -46) { fg.style.transform = 'translateX(-88px)'; fg.classList.add('swipe-open'); openFg = fg; }
      else { fg.style.transform = ''; fg.classList.remove('swipe-open'); if (openFg === fg) openFg = null; }
      fg = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('click', e => {
      const el = e.target.closest('.swipe-fg');
      // Only a tap ON the row foreground gets swallowed (after a swipe, or to close
      // an open row). A tap on the revealed Remove button must pass through.
      if (el && (swiped || el === openFg)) {
        e.stopPropagation(); e.preventDefault();
        if (el === openFg) closeOpen();
      }
      swiped = false;
    }, true);
  }
  function swipeDeleteGroup(i) {
    const f = activeFleet;
    if (!f || !f.battleGroups[i]) return;
    f.battleGroups.splice(i, 1);
    f.updatedAt = Date.now();
    saveFleets();
    haptic(HAPTIC.remove);
    renderFleetDetail();
  }

  // ── Drag-to-reorder battlegroups (within a weight class only) ──
  // Mirrors desktop: groups auto-bucket by weight class (heaviest first, matching
  // print/share); a grip reorders a group among its same-class siblings only.
  // Pointer Events, not native HTML5 drag-and-drop, so it works with touch.
  let groupDrag = null; // { gid, rowEl, startY, rowTop, rowH, peers, targetGid, after }

  function onGripPointerDown(ev, gid) {
    const f = activeFleet;
    if (!f) return;
    ev.preventDefault();
    ev.stopPropagation();
    const grip = ev.currentTarget;
    const row = grip.closest('.swipe-row');
    const dragged = f.battleGroups.find(g => g.id === gid);
    if (!row || !dragged) return;
    const cat = groupCatOf(dragged);
    const peers = [...document.querySelectorAll('#fleet-groups .swipe-row')]
      .filter(r => r.dataset.gcat === cat)
      .map(r => { const rc = r.getBoundingClientRect(); return { gid: r.dataset.gid, el: r, top: rc.top, height: rc.height }; });
    if (peers.length < 2) return;
    const rowRect = row.getBoundingClientRect();
    groupDrag = { gid, rowEl: row, startY: ev.clientY, rowTop: rowRect.top, rowH: rowRect.height, peers, targetGid: null, after: false };
    row.classList.add('dragging');
    try { grip.setPointerCapture(ev.pointerId); } catch (e) {}
    grip.addEventListener('pointermove', onGripPointerMove);
    grip.addEventListener('pointerup', onGripPointerUp);
    grip.addEventListener('pointercancel', onGripPointerCancel);
    haptic(HAPTIC.tick);
  }

  function onGripPointerMove(ev) {
    if (!groupDrag) return;
    ev.preventDefault();
    const dy = ev.clientY - groupDrag.startY;
    groupDrag.rowEl.style.transform = `translateY(${dy}px)`;
    const centerY = groupDrag.rowTop + groupDrag.rowH / 2 + dy;
    groupDrag.peers.forEach(p => p.el.classList.remove('drag-over-before', 'drag-over-after'));
    let best = null, bestDist = Infinity;
    groupDrag.peers.forEach(p => {
      if (p.gid === groupDrag.gid) return;
      const dist = Math.abs(centerY - (p.top + p.height / 2));
      if (dist < bestDist) { bestDist = dist; best = p; }
    });
    if (best) {
      const after = centerY > (best.top + best.height / 2);
      best.el.classList.add(after ? 'drag-over-after' : 'drag-over-before');
      groupDrag.targetGid = best.gid;
      groupDrag.after = after;
    } else {
      groupDrag.targetGid = null;
    }
  }

  function endGripDrag(grip, commit) {
    grip.removeEventListener('pointermove', onGripPointerMove);
    grip.removeEventListener('pointerup', onGripPointerUp);
    grip.removeEventListener('pointercancel', onGripPointerCancel);
    if (!groupDrag) return;
    const { gid, targetGid, after, rowEl, peers } = groupDrag;
    rowEl.style.transform = '';
    rowEl.classList.remove('dragging');
    peers.forEach(p => p.el.classList.remove('drag-over-before', 'drag-over-after'));
    groupDrag = null;
    if (commit && targetGid) reorderGroupWithinClass(gid, targetGid, after);
  }

  function onGripPointerUp(ev) { endGripDrag(ev.currentTarget, true); }
  function onGripPointerCancel(ev) { endGripDrag(ev.currentTarget, false); }

  function reorderGroupWithinClass(draggedGid, targetGid, placeAfter) {
    const f = activeFleet;
    if (!f || !draggedGid || draggedGid === targetGid) return;
    const groups = f.battleGroups;
    const dragged = groups.find(g => g.id === draggedGid);
    const target = groups.find(g => g.id === targetGid);
    if (!dragged || !target || groupCatOf(dragged) !== groupCatOf(target)) return;
    groups.splice(groups.indexOf(dragged), 1);
    const ti = groups.indexOf(target);
    groups.splice(placeAfter ? ti + 1 : ti, 0, dragged);
    f.updatedAt = Date.now();
    saveFleets();
    haptic(HAPTIC.tick);
    renderFleetDetail();
  }

  function toggleSecondary(idx) {
    const f = activeFleet;
    if (!f) return;
    const obj = SECONDARY_OBJECTIVES[idx];
    if (!obj) return;
    f.secondaryObjectives = f.secondaryObjectives || [];
    const i = f.secondaryObjectives.indexOf(obj.name);
    if (i >= 0) f.secondaryObjectives.splice(i, 1);
    else {
      // Pick up to 2; at two, swap out the oldest instead of forcing a deselect first.
      if (f.secondaryObjectives.length >= 2) f.secondaryObjectives.shift();
      f.secondaryObjectives.push(obj.name);
    }
    f.updatedAt = Date.now();
    saveFleets();
    renderFleetDetail();
    if (document.getElementById('modal-secondary').classList.contains('active')) renderSecondaryModalBody();
  }

  // Secondary objectives picked in a pop-up modal (like the ability picker).
  function renderSecondaryModalBody() {
    const f = activeFleet;
    if (!f) return;
    const sel = f.secondaryObjectives || [];
    const sub = document.getElementById('secondary-modal-sub');
    if (sub) sub.textContent = sel.length >= 2 ? 'Both chosen. Tap another to swap it in, or tap a chosen one to drop it.' : `Pick ${2 - sel.length} more.`;
    const body = document.getElementById('secondary-modal-body');
    if (body) body.innerHTML = `<div class="secondary-list">` + SECONDARY_OBJECTIVES.map((o, i) => {
      const on = sel.includes(o.name);
      const locked = false; // tapping a new one swaps out the oldest, so nothing is locked
      return `<div class="secondary-item${on ? ' selected' : ''}${locked ? ' locked' : ''}" onclick="App.toggleSecondary(${i})">
        <span class="secondary-check">${on ? CHECK_SVG : ''}</span>
        <div class="secondary-body">
          <div class="secondary-name">${esc(o.name)}</div>
          <div class="secondary-desc">${esc(o.description)}</div>
        </div>
      </div>`;
    }).join('') + `</div>`;
  }
  function openSecondaryModal() {
    if (!activeFleet) return;
    renderSecondaryModalBody();
    document.getElementById('modal-secondary').classList.add('active');
    syncBackGuard();
  }
  function closeSecondaryModal() {
    document.getElementById('modal-secondary').classList.remove('active');
    syncBackGuard();
  }

  /* ── Screen: Ship Picker ───────────────────────────────── */
  function openAddGroup() {
    if (!activeFleet) return;
    pickerFilter = 'all';
    pickerAttrs.clear();
    const s = document.getElementById('picker-search');
    if (s) s.value = '';
    navigate('screen-add-group');
  }
  // Launch-capability icons for picker rows, detected from the ship's loads.
  // Distinct launch-asset types (each its own worded chip). Order matters: the
  // more specific patterns (drop pod, boarding pod, bulk lander) are listed before
  // generic ones so e.g. "Drop Pod" never reads as a "Dropship".
  // Torpedoes and Boarding Pods are separate: torpedoes attack, boarding pods board.
  const LAUNCH_TYPE_DEFS = [
    { re: /fighter/i, label: 'Fighters',
      icon: '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1l5.5 13L8 11l-5.5 3z"/></svg>' },
    { re: /bomber/i, label: 'Bombers',
      icon: '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M8 15L2.5 3h11z"/></svg>' },
    { re: /torpedo/i, label: 'Torpedoes',
      icon: '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><rect x="1.5" y="6" width="9" height="4" rx="2"/><path d="M10.5 8l4-2.2v4.4z"/></svg>' },
    { re: /boarding\s*pod/i, label: 'Boarding Pods',
      icon: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="2" width="8" height="12" rx="4"/><circle cx="8" cy="6" r="1.3" fill="currentColor" stroke="none"/></svg>' },
    { re: /bulk\s*lander/i, label: 'Bulk Landers',
      icon: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1.5v8M4.5 6.5L8 10l3.5-3.5M2.5 14h11"/></svg>' },
    { re: /dropship/i, label: 'Dropships',
      icon: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5l5 4 5-4M3 9.5l5 4 5-4"/></svg>' },
    { re: /drop\s*pod/i, label: 'Drop Pods',
      icon: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5" y="1.5" width="6" height="9" rx="3" fill="currentColor" stroke="none"/><path d="M5.5 12.5L8 15l2.5-2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
    { re: /fire\s*ship/i, label: 'Fire Ships',
      // Phosphor "fire-simple" (MIT) — an actual flame silhouette; the old hand-drawn
      // one read as a teardrop blob at this size.
      icon: '<svg width="13" height="13" viewBox="0 0 256 256" fill="currentColor"><path d="M143.38,17.85a8,8,0,0,0-12.63,3.41l-22,60.41L84.59,58.26a8,8,0,0,0-11.93.89C51,87.53,40,116.08,40,144a88,88,0,0,0,176,0C216,84.55,165.21,36,143.38,17.85ZM128,216a72.08,72.08,0,0,1-72-72c0-22,8.09-44.79,24.06-67.84l26.37,25.58a8,8,0,0,0,13.09-3l22.27-61.07C164.21,58.08,200,97.91,200,144A72.08,72.08,0,0,1,128,216Z"/></svg>' },
    { re: /\bmine/i, label: 'Mines',
      icon: '<svg width="13" height="13" viewBox="0 0 16 16"><circle cx="8" cy="8" r="3.4" fill="currentColor"/><g stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M8 1.6v2.3M8 12.1v2.3M1.6 8h2.3M12.1 8h2.3M3.4 3.4l1.6 1.6M11 11l1.6 1.6M12.6 3.4 11 5M5 11l-1.6 1.6"/></g></svg>' },
  ];
  const LAUNCH_TYPE_OTHER = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="3"/><path d="M8 1.6v2M8 12.4v2M1.6 8h2M12.4 8h2" stroke-linecap="round"/></svg>';
  function shipLaunchIcons(ship, factionKey) {
    if (!ship) return '';
    const names = new Set();
    const add = loads => (loads || []).forEach(l => { if (l && l.name) String(l.name).split(/\s*&\s*/).forEach(p => names.add(p.trim().toLowerCase())); });
    add(ship.loads);
    (ship.loadoutOptions || []).forEach(lo => (lo.options || []).forEach(o => add(o.loads)));
    // Only show system-option launch types for fully-modular ships (no base loads);
    // ships with fixed launches (like the Zenith) shouldn't show optional extras here.
    const hasBaseLaunches = (ship.loads && ship.loads.length > 0) ||
      (ship.loadoutOptions || []).some(lo => (lo.options || []).some(o => o.loads && o.loads.length > 0));
    if (!hasBaseLaunches) {
      const list = systemsListFor(ship, factionKey);
      if (list) (list.options || []).forEach(o => add(o.loads));
    }
    if (!names.size) return '';
    const arr = [...names];
    const icons = [];
    LAUNCH_TYPE_DEFS.forEach(t => { if (arr.some(n => t.re.test(n))) icons.push(`<span class="launch-type-chip">${t.icon}<span>${esc(t.label)}</span></span>`); });
    if (arr.some(n => !LAUNCH_TYPE_DEFS.some(t => t.re.test(n)))) icons.push(`<span class="launch-type-chip">${LAUNCH_TYPE_OTHER}<span>Other launch asset</span></span>`);
    return icons.length ? `<div class="ship-card-launch"><span class="launch-cap-lead">Launches</span>${icons.join('')}</div>` : '';
  }

  function renderShipPicker() {
    const f = activeFleet;
    if (!f) return;
    const faction = FACTIONS[f.faction];
    if (!faction) return;
    const groups = faction.groups || [];

    // Attribute filters — multi-select toggles (AND). Only the ones that exist
    // in this faction are shown.
    const attrDefs = [
      { key: 'launch',  label: 'Launch',  test: s => (s.loads && s.loads.length) || (s.loadoutOptions || []).some(lo => (lo.options || []).some(o => o.loads && o.loads.length)) },
      // "Drop" = can deliver Battalions to the ground (Bulk Lander / Dropship / Drop Pod).
      { key: 'drop',    label: 'Drop',    test: s => shipHasDrop(s) },
      { key: 'feature', label: 'Feature Carrier', test: s => (s.specialRules || []).some(r => /^Feature Carrier/.test(r.name || '')) },
      { key: 'modular', label: 'Modular', test: s => isFullyModular(s) },
      { key: 'rare',    label: 'Rare',    test: s => s.isRare },
      { key: 'unique',  label: 'Unique',  test: s => s.isUnique },
      { key: 'famous',  label: 'Famous',  test: s => !!s._famous },
      // Only ships you have recorded in My Collection. Needs the group (for its id,
      // which is the collection key), so tests take (ship, group).
      { key: 'owned',   label: 'In collection', test: (s, g) => g && !g._famous && ownedCount(activeFleet.faction, g.id) > 0 }
    ];
    const _hasFamous = (faction.admirals || []).some(a => a.isFamous && a.flagship);
    const presentAttrs = attrDefs.filter(a =>
      a.key === 'famous' ? _hasFamous
        : a.key === 'owned' ? showCollection
          : groups.some(g => a.test(g.ship || {}, g)));

    // Famous admirals fly a flagship that's a ship on the table — surface them in
    // the picker too (not just the Admiral screen, where they sit below the fold).
    // Picking one adds the admiral + flagship. Modelled as pseudo-groups sorted by
    // the flagship's tonnage; they always show (never hidden by the Misc toggle).
    const famousPseudo = famousPseudoGroups(faction);

    // Apply all filters first so the live count is accurate.
    const search = (document.getElementById('picker-search')?.value || '').toLowerCase();
    let list = groups.concat(famousPseudo).filter(g => {
      const s = g.ship || {};
      // Misc Ships is its own list: ON = only additional ships; OFF = core ships
      // (additional hidden). Famous admirals always show.
      if (!g._famous) {
        if (pickerShowExtra) { if (!s.additional) return false; }
        else if (s.additional) return false;
      }
      if (pickerFilter !== 'all' && g.category !== pickerFilter) return false;
      if (search) {
        const hay = ((s.name || g.name) + ' ' + (s.namesake || '')).toLowerCase();
        if (!hay.includes(search)) return false;
      }
      for (const k of pickerAttrs) { const d = attrDefs.find(a => a.key === k); if (d && !d.test(s, g)) return false; }
      return true;
    });

    // Filter chips: Tonnage = pick ONE (radio); attributes = multi-select.
    const cats = [...new Set(groups.map(g => g.category))].sort((a, b) => CATEGORY_ORDER.indexOf(a) - CATEGORY_ORDER.indexOf(b));
    const anyActive = pickerFilter !== 'all' || pickerAttrs.size > 0;
    document.getElementById('picker-chips').innerHTML = `
      <div class="filter-row">
        <span class="filter-label">Tonnage</span>
        <button class="chip ${pickerFilter === 'all' ? 'active' : ''}" onclick="App.filterShips('all')">All</button>
        ${cats.map(c => `<button class="chip ${pickerFilter === c ? 'active' : ''}" onclick="App.filterShips('${c}')">${CATEGORY_LABELS[c] || c}</button>`).join('')}
      </div>
      <div class="filter-row">
        <span class="filter-label"></span>
        ${presentAttrs.map(a => `<button class="chip chip-toggle ${pickerAttrs.has(a.key) ? 'active' : ''}" onclick="App.toggleAttr('${a.key}')">${pickerAttrs.has(a.key) ? CHECK_SVG : ''}${a.label}</button>`).join('')}
        <button class="chip chip-toggle ${pickerShowExtra ? 'active' : ''}" onclick="App.toggleExtra()" title="Mercenaries, cross-faction and other optional ships">${pickerShowExtra ? CHECK_SVG : ''}Misc Ships</button>
      </div>`;

    // Sort chips — tap to sort, tap the active one to flip direction. The live
    // ship count + Clear ride on the right of this row (no separate count line).
    const sortKeys = [['points', 'Points'], ['name', 'Name'], ['tonnage', 'Tonnage']];
    document.getElementById('picker-sort').innerHTML =
      `<span class="sort-label">Sort</span>` +
      sortKeys.map(([k, lbl]) => {
        const on = pickerSort.key === k;
        const arrow = on ? `<span class="sort-arrow">${pickerSort.dir === 'asc' ? '↑' : '↓'}</span>` : '';
        return `<button class="sort-chip ${on ? 'active' : ''}" onclick="App.setSort('${k}')">${lbl}${arrow}</button>`;
      }).join('') +
      `<span class="picker-meta"><span class="filter-count">${list.length} ship${list.length !== 1 ? 's' : ''}</span>${anyActive ? `<button class="filter-clear" onclick="App.clearFilters()">Clear ×</button>` : ''}</span>`;

    const cmp = {
      points:  (a, b) => (a.ship?.cost || 0) - (b.ship?.cost || 0),
      name:    (a, b) => (a.ship?.name || '').localeCompare(b.ship?.name || ''),
      tonnage: (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)
                         || (a.ship?.cost || 0) - (b.ship?.cost || 0),
    }[pickerSort.key];
    list = list.slice().sort(cmp);
    if (pickerSort.dir === 'desc') list.reverse();

    document.getElementById('picker-list').innerHTML = list.map(g => pickerRowHtml(g, f.faction)).join('');
    setupPickerLongPress();
  }

  // One ship picker row. `ref` = { slug } draws it for the Unit Reference: no
  // fleet checks, no collection count, and a tap opens the ship card instead of
  // adding the ship.
  function pickerRowHtml(g, factionKey, ref) {
    const sizeSel = ref ? GAME_SIZES.clash : (GAME_SIZES[activeFleet.gameSize] || GAME_SIZES.clash);
    const namedTaken = !ref && (activeFleet.admirals || []).some(a => a.type === 'Famous' || a.type === 'Faction' || a.admiralId);
      const ship = g.ship || {};
      const cost = ship.cost || 0;
      const gMin = ship.groupMin || 1, gMax = ship.groupMax || gMin;
      const tonnage = tonLabel(ship.tonnage) || CATEGORY_LABELS[g.category] || g.category;
      const modCls = isFullyModular(ship) ? ' ship-img-modular' : '';
      if (g._famous) {
        const blocked = !ref && (namedTaken || (g._level && g._level > (sizeSel.maxAdmiralLevel || 4)));
        const reason = namedTaken ? 'One named Admiral per fleet' : (g._level > (sizeSel.maxAdmiralLevel || 4) ? `Exceeds ${sizeSel.label} cap` : '');
        return `<div class="list-row${blocked ? ' row-disabled' : ''}" onclick="${ref ? `App.openUnitM('${esc(ref.slug)}')` : blocked ? '' : `App.addAdmiral('${g.id}')`}">
          ${g._art ? `<div class="ship-thumb ship-thumb-lg"><img src="${thumbUrl(g._art)}" alt="" loading="lazy"></div>` : '<div class="ship-thumb ship-thumb-lg"></div>'}
          <div class="list-row-content">
            <div class="flex justify-between items-center">
              <span class="list-row-title">${esc(ship.name)} <span class="ship-tag">Admiral</span></span>
              <span class="list-row-pts">${cost}<span class="pts-unit">pts</span></span>
            </div>
            <div class="list-row-sub">${tonnageBadge(g.category)}Flies ${esc(g._flagship || 'flagship')}${blocked && reason ? `, ${esc(reason)}` : ''}</div>
          </div>
        </div>`;
      }
      const art = shipArtPath(ship.name);
      const tags = [];
      if (ship.isUnique) tags.push('<span class="ship-tag">Unique</span>');
      if (ship.isRare) tags.push('<span class="ship-tag">Rare</span>');
      if (isFullyModular(ship)) tags.push('<span class="ship-tag">Modular</span>');
      // (No Launch/Drop tag next to the name — it reads from the launch filter
      // chip and the ship's loads/launch table; an inline tag is just noise.)
      return `<div class="list-row" data-gid="${g.id}" onclick="${ref ? `App.openUnitM('${esc(ref.slug)}')` : `App.addShip('${g.id}','${g.category}')`}">
        ${art ? `<div class="ship-thumb ship-thumb-lg${modCls}"><img src="${thumbUrl(art)}" alt="" loading="lazy"></div>` : '<div class="ship-thumb ship-thumb-lg"></div>'}
        <div class="list-row-content">
          <div class="flex justify-between items-center">
            <span class="list-row-title">${esc(ship.name)} ${tags.join('')}</span>
            <span class="list-row-pts">${gMin > 1 ? cost * gMin : cost}<span class="pts-unit">pts</span></span>
          </div>
          <div class="list-row-sub">${tonnageBadge(g.category)}${esc(tonnage)}, Group ${gMin}${gMax > gMin ? '–' + gMax : ''}${gMin > 1 ? `, ${gMin}× ${cost}` : ''}</div>
          ${(() => { const rs = (ship.specialRules || []).map(r => r.name).filter(Boolean).join(', '); return rs ? `<div class="list-row-rules">${renderSpecialChips(rs)}</div>` : ''; })()}
          ${shipLaunchIcons(ship, factionKey)}
          ${(() => {
            // Collection chip — opt-in, matching desktop. Just the owned count; no
            // fleet-relative maths (desktop dropped that as noise).
            if (ref || !showCollection) return '';
            const owned = ownedCount(factionKey, g.id);
            return `<div class="coll-badge ${owned > 0 ? 'coll-badge-ok' : 'coll-badge-none'}">${owned > 0 ? `${owned} in collection` : 'not in collection'}</div>`;
          })()}
        </div>
      </div>`;
  }

  // Long-press a ship row to preview its ship card (without adding it). Reuses
  // the rule bottom-sheet. Bound once via delegation on the persistent list.
  function setupPickerLongPress() {
    const list = document.getElementById('picker-list');
    if (!list || list._lpBound) return;
    list._lpBound = true;
    let timer = null, fired = false, sx = 0, sy = 0, row = null;
    const cancel = () => { clearTimeout(timer); timer = null; };
    list.addEventListener('pointerdown', e => {
      row = e.target.closest('.list-row');
      if (!row) return;
      fired = false; sx = e.clientX; sy = e.clientY;
      timer = setTimeout(() => {
        fired = true;
        if (navigator.vibrate) navigator.vibrate(15);  // Android only; iOS web no-ops
        const fac = activeFleet && FACTIONS[activeFleet.faction];
        const g = ((fac && fac.groups) || []).find(x => x.id === row.dataset.gid);
        if (g && g.ship) showShipSheet(g.ship);
      }, 450);
    });
    list.addEventListener('pointermove', e => { if (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10) cancel(); });
    list.addEventListener('pointerup', cancel);
    list.addEventListener('pointercancel', cancel);
    // Swallow the click (add) that a long-press would otherwise trigger.
    list.addEventListener('click', e => { if (fired) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
  }

  // Compact ship ship card rendered into the rule bottom sheet.
  function showShipSheet(ship) {
    const s = ship.stats || {};
    const stat = [['SCAN', s.scan], ['SIG', s.sig], ['THR', s.thrust], ['HULL', s.hull], ['ES', s.es], ['KS', s.ks], ['BS', s.bs]]
      .filter(([, v]) => v != null && v !== '-' && v !== '')
      .map(([l, v]) => `<span class="ss-stat"><b>${esc(String(v))}</b> ${l}</span>`).join('');
    const weapons = (ship.weapons || []).map(w => `<div class="ss-weapon">
      <div class="ss-wname">${esc(w.name)}</div>
      <div class="ss-wline">${w.arc ? arcCell(w.arc) + ' ' : ''}Lock ${esc(String(w.lock || '-'))}, ${esc(String(w.attack || '-'))} Att, ${esc(String(w.damage || '-'))}${w.type ? ' ' + esc(w.type) : ''}</div>
      ${renderSpecialChips(w.special)}
    </div>`).join('');
    const ruleNames = (ship.specialRules || []).map(r => r.name).filter(Boolean).join(', ');
    const rules = ruleNames ? `<div class="ss-rules">${renderSpecialChips(ruleNames)}</div>` : '';
    showSheet(ship.name, `<div class="ss-stats">${stat}</div>${weapons}${rules}${renderShipModels(ship)}`);
  }

  function filterShips(cat) { pickerFilter = cat; renderShipPicker(); }
  function toggleAttr(key) { if (pickerAttrs.has(key)) pickerAttrs.delete(key); else pickerAttrs.add(key); renderShipPicker(); }
  // Persisted preference (mirrors desktop's "Additional Ships" setting), so it is
  // deliberately NOT reset by Clear.
  function toggleExtra() { pickerShowExtra = !pickerShowExtra; localStorage.setItem('dfc_show_extra', pickerShowExtra ? '1' : '0'); renderShipPicker(); }
  function clearFilters() { pickerFilter = 'all'; pickerAttrs.clear(); renderShipPicker(); }
  function setSort(key) {
    if (pickerSort.key === key) pickerSort.dir = pickerSort.dir === 'asc' ? 'desc' : 'asc';
    else pickerSort = { key, dir: 'asc' };
    renderShipPicker();
  }
  function tonnageBadge(category) {
    const letter = { light: 'L', medium: 'M', heavy: 'H', colossal: 'C', payload: 'P' }[category] || '?';
    return `<span class="ton-badge ton-${category}">${letter}</span>`;
  }

  function makeShipInstance(factionKey, category, shipKey) {
    const ship = findShip(factionKey, category, shipKey);
    const loadouts = {};
    (ship?.loadoutOptions || []).forEach((lo, i) => { loadouts[i] = 0; });
    const inst = { id: uuid(), shipKey, groupCategory: category, points: 0, loadouts };
    inst.points = recalcShipPoints(factionKey, ship, inst);
    return inst;
  }
  // A group is "×N of one identically-equipped ship", so a new copy must inherit
  // the existing ship's loadouts/systems/feature/points, not reset to base.
  function cloneShipInstance(src) {
    const c = { ...src, id: uuid(), loadouts: { ...(src.loadouts || {}) } };
    if (src.systems) c.systems = [...src.systems];
    return c;
  }
  function addShip(shipKey, category) {
    if (!activeFleet) return;
    const ship = findShip(activeFleet.faction, category, shipKey);
    activeFleet.battleGroups = activeFleet.battleGroups || [];
    // Payloads (Bioficer Cells) have no group size — fold a repeat add into the
    // existing payload group of the same ship so the list isn't spammed with
    // identical 1-ship groups.
    if (category === 'payload') {
      const existing = activeFleet.battleGroups.find(g =>
        g.ships.length > 0 && g.ships[0].groupCategory === 'payload' && g.ships[0].shipKey === shipKey);
      if (existing) {
        existing.ships.push(makeShipInstance(activeFleet.faction, category, shipKey));
        activeFleet.updatedAt = Date.now();
        saveFleets();
        haptic(HAPTIC.add);
        goBack();
        return;
      }
    }
    const minQty = ship?.groupMin || 1;
    const ships = [];
    for (let i = 0; i < minQty; i++) ships.push(makeShipInstance(activeFleet.faction, category, shipKey));
    activeFleet.battleGroups.push({ id: uuid(), name: ship?.name || 'Group', ships });
    activeFleet.updatedAt = Date.now();
    saveFleets();
    haptic(HAPTIC.add);
    goBack();
  }

  /* ── Screen: Group Detail ──────────────────────────────── */
  // Tap the red status mark to reveal/hide the alert list (kept collapsed so the
  // fleet stays uncluttered; the warnings retain their tap-to-fix shortcuts).
  function toggleWarnings() {
    const el = document.getElementById('fleet-warnings');
    if (el) el.classList.toggle('hidden');
  }

  function openGroup(index) { activeGroupIdx = index; navigate('screen-group-detail'); }

  // Hero art carousel (primary + resin sculpt + counts-as variant art). Tap the
  // arrows/dots or swipe the image to switch; state resets when the screen renders.
  let heroArtsM = [];
  let heroIdxM = 0;
  function setHeroArt(i) {
    if (heroArtsM.length < 2) return;
    heroIdxM = (i + heroArtsM.length) % heroArtsM.length;
    const cur = heroArtsM[heroIdxM];
    const wrap = document.querySelector('#group-detail-content .ship-art-hero');
    if (!wrap) return;
    const img = wrap.querySelector('img'); if (img) { img.src = cur.src; img.alt = cur.label; }
    const label = wrap.querySelector('.hero-art-label'); if (label) label.textContent = cur.label;
    wrap.querySelectorAll('.hero-art-dot').forEach((d, j) => d.classList.toggle('active', j === heroIdxM));
    // Persist the chosen sculpt on the group's ships so it sticks (shared schema
    // with desktop's ship.artIdx).
    if (activeFleet && activeGroupIdx >= 0) {
      const g = activeFleet.battleGroups[activeGroupIdx];
      if (g) { g.ships.forEach(s => s.artIdx = heroIdxM); saveFleets(); }
    }
  }
  function cycleShipArt(delta) { setHeroArt(heroIdxM + delta); }
  function bindHeroSwipe() {
    const wrap = document.querySelector('#group-detail-content .ship-art-hero');
    if (!wrap || wrap._swipeBound || heroArtsM.length < 2) return;
    wrap._swipeBound = true;
    let x0 = null;
    wrap.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    wrap.addEventListener('touchend', e => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 40) cycleShipArt(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  function renderGroupDetail() {
    const f = activeFleet;
    if (!f || activeGroupIdx < 0) return;
    const group = f.battleGroups[activeGroupIdx];
    if (!group || !group.ships.length) return;
    const inst = group.ships[0];
    const ship = findShip(f.faction, inst.groupCategory, inst.shipKey);
    if (!ship) return;
    const stats = ship.stats || {};
    const qty = group.ships.length;
    const gp = groupPoints(f, group);

    // G-stat range
    let gMin = ship.groupMin || 1, gMax = ship.groupMax || 1;
    const gStat = stats.g || '';
    if (gStat.includes('-')) { const p = gStat.split('-'); gMin = parseInt(p[0]) || gMin; gMax = parseInt(p[1]) || gMax; }
    // Payloads (Bioficer Cells) have no group size — take as many as you like.
    const isPayloadGrp = inst.groupCategory === 'payload';
    if (isPayloadGrp) gMax = Infinity;

    const statEntries = shipStatEntries(stats, loadoutStatMods(ship, inst, f.faction));

    const weapons = ship.weapons || [];
    const loadoutOptions = ship.loadoutOptions || [];
    // Weapon table = base weapons + the currently selected loadout option weapons,
    // so swap options (Laser Refit) and ships whose entire armament is a loadout
    // (the New York) read right. Each option's ship card shows only on UNSELECTED
    // cards below (a preview), so nothing is ever listed twice.
    const displayWeapons = [...weapons];
    loadoutOptions.forEach((lo, i) => {
      const sel = inst.loadouts && inst.loadouts[i] != null ? inst.loadouts[i] : 0;
      const opt = lo.options && lo.options[sel];
      if (opt && Array.isArray(opt.weapons)) displayWeapons.push(...opt.weapons);
    });
    // Show every ship special rule as a full text card (incl. Rare/Unique — the
    // user wants the rule spelled out, not just a chip). The compact Rare/Unique
    // tag by the name still carries the at-a-glance flag.
    // Rules granted by a selected loadout option (e.g. a Cloaking Crest grants Cloak-2
    // + Stealth), resolved to full text from the shared glossary so they read as real
    // rules, not just a line in the option name.
    const gainedRules = [];
    loadoutOptions.forEach((lo, i) => {
      const sel = inst.loadouts && inst.loadouts[i] != null ? inst.loadouts[i] : 0;
      const opt = lo.options && lo.options[sel];
      if (opt && Array.isArray(opt.gainRules)) opt.gainRules.forEach(nm => {
        const r = lookupRule(nm);
        if (r && r.description) gainedRules.push({ name: nm, description: r.description });
      });
    });
    const rules = [...(ship.specialRules || []), ...gainedRules];
    const ruleNames = new Set(rules.map(r => (r.name || '').toLowerCase()));
    // The special-stat chip row must not repeat anything already shown as a full
    // card below (e.g. "Rare" lives in both stats.special and specialRules).
    const specialText = (stats.special && stats.special !== '-' ? stats.special : '')
      .split(',').map(s => s.trim()).filter(t => t && !ruleNames.has(t.toLowerCase())).join(', ');
    const artSrc = shipArtPath(ship.name);
    const carrier = isFeatureCarrier(ship);
    const featReq = carrier && featureRequired(ship);
    const features = carrier ? factionFeatures(f.faction) : [];
    const featSlots = featureSlotCount(ship);
    const sysList = systemsListFor(ship, f.faction);
    const sysSel = ship.systemSelection;

    // High Power is intentionally NOT auto-listed from Overcharge. Overcharge's own rule
    // text explains the weapon becomes High Power when Overcharged, so tapping the
    // Overcharge chip is enough — no standalone rule card unless the ship natively has it.

    // Hero art carousel: primary + resin sculpt + counts-as variant art.
    heroArtsM = [];
    if (artSrc) heroArtsM.push({ src: artSrc, label: 'Standard sculpt' });
    shipAltArt(ship.name).forEach(a => heroArtsM.push({ src: a, label: 'Resin sculpt' }));
    (ship.variants || []).forEach(v => { if (v.image) heroArtsM.push({ src: v.image.startsWith('assets/') ? '../' + v.image : v.image, label: v.name }); });
    // Restore the previously chosen sculpt (persisted on the ship) so it sticks.
    heroIdxM = heroArtsM.length ? Math.min(Math.max(inst.artIdx || 0, 0), heroArtsM.length - 1) : 0;
    const multiArtM = heroArtsM.length > 1;
    const heroSrcM = heroArtsM.length ? heroArtsM[heroIdxM].src : artSrc;

    document.getElementById('group-detail-content').innerHTML = `
      ${artSrc ? `<div class="ship-art-hero${isFullyModular(ship) ? ' ship-img-modular' : ''}${multiArtM ? ' has-alts' : ''}">${isFullyModular(ship) ? '<div class="modular-art-note">Base hull shown, your ship’s look depends on the systems you choose</div>' : ''}${shopLinkImg(ship.name, `<img src="${heroSrcM}" alt="${esc(ship.name)}" loading="lazy">`, ship)}${multiArtM ? `<button class="hero-art-arrow hero-art-prev" onclick="event.preventDefault();event.stopPropagation();App.cycleShipArt(-1)" aria-label="Previous sculpt">‹</button><button class="hero-art-arrow hero-art-next" onclick="event.preventDefault();event.stopPropagation();App.cycleShipArt(1)" aria-label="Next sculpt">›</button><div class="hero-art-meta"><span class="hero-art-label">${esc(heroArtsM[heroIdxM].label)}</span><span class="hero-art-dots">${heroArtsM.map((_, i) => `<span class="hero-art-dot${i === heroIdxM ? ' active' : ''}"></span>`).join('')}</span></div>` : ''}</div>` : ''}
      <div class="detail-header">
        <div>
          <div class="detail-name detail-name-editable" onclick="App.editGroupName()" title="Rename battlegroup">${esc((group.name && group.name !== ship.name) ? group.name : ship.name)}${ship.isUnique ? ' <span class="ship-tag ship-tag-unique">Unique</span>' : ship.isRare ? ' <span class="ship-tag ship-tag-rare">Rare</span>' : ''}</div>
          <div class="detail-type">${(group.name && group.name !== ship.name) ? esc(ship.name) + ', ' : ''}${tonLabel(ship.tonnage) || CATEGORY_LABELS[inst.groupCategory] || ''}</div>
        </div>
        <div class="pts-badge-lg"><div class="pts-badge-value">${gp}</div><div class="pts-badge-label">Points</div></div>
      </div>
      ${renderShipModels(ship)}

      <div class="group-counter">
        <div>
          <div class="group-counter-label">Group size</div>
          ${isPayloadGrp ? `<div class="group-counter-range">No limit</div>` : (gMax > gMin ? `<div class="group-counter-range">${gMin}–${gMax} allowed</div>` : `<div class="group-counter-range">Fixed at ${gMin}</div>`)}
        </div>
        ${gMax > gMin ? `<div class="group-counter-controls">
          <button class="counter-btn${qty <= gMin ? ' counter-btn-x' : ''}" onclick="App.changeQty(-1)" aria-label="${qty <= gMin ? 'Remove group' : 'Remove one'}">${qty <= gMin ? '×' : '&minus;'}</button>
          <div class="group-counter-value">${qty}</div>
          <button class="counter-btn" onclick="App.changeQty(1)" ${qty >= gMax ? 'disabled' : ''}>+</button>
        </div>` : (qty > 1 ? `<div class="group-counter-value group-counter-value-static">×${qty}</div>` : '')}
      </div>

      ${statGridMobile(statEntries, true)}

      ${displayWeapons.length ? `<div class="weapon-table">
        <div class="weapon-row weapon-row-header">
          <div class="weapon-name">Weapon</div><div class="weapon-val">Lk</div><div class="weapon-val">At</div><div class="weapon-val">Dm</div><div class="weapon-val">Arc</div>
        </div>
        ${displayWeapons.map(w => {
          const t = (w.type || '').toUpperCase();
          const tc = t === 'K' ? 'weapon-type-k' : t === 'E' ? 'weapon-type-e' : t === 'C' ? 'weapon-type-c' : '';
          const dmg = `${w.damage || ''}${t ? `<span class="${tc}" style="margin-left:2px;font-size: 12px">${t}</span>` : ''}`;
          return `<div class="weapon-row ${tc}">
            <div class="weapon-name">${esc(w.name)}</div><div class="weapon-val">${esc(w.lock || '')}</div>
            <div class="weapon-val">${esc(w.attack || '')}</div><div class="weapon-val">${dmg}</div><div class="weapon-val weapon-arc">${arcCell(w.arc)}</div>
          </div>${w.special && w.special !== '-' ? `<div class="weapon-special">${renderSpecialChips(w.special)}</div>` : ''}`;
        }).join('')}
      </div>` : ''}

      ${renderLaunchTable(f.faction, ship, inst)}

      ${loadoutOptions.length ? `<div class="loadout-section">
        <div class="section-header" style="padding:0 0 var(--sp-s)">Loadout</div>
        ${loadoutOptions.map((lo, loIdx) => `
          <div class="loadout-group-label">${esc(lo.name || 'Option')}</div>
          ${lo.options.map((opt, oi) => {
            const sel = inst.loadouts && inst.loadouts[loIdx] != null ? inst.loadouts[loIdx] : 0;
            const on = oi === sel;
            // Show BOTH options' ship cards so the two guns can be compared under
            // their radios (matches desktop), not just the unselected preview.
            const sheet = loadoutOptionSheet(opt, f.faction);
            // Don't repeat the option name when its ship card already shows it.
            const redundant = opt.weapons?.length && opt.weapons.every(w => w.name === opt.name);
            return `<div class="loadout-option loadout-radio-opt ${on ? 'selected' : ''}" onclick="App.selectLoadout(${loIdx}, ${oi})">
              <div class="loadout-radio-row">
                <span class="loadout-radio-dot"></span>
                <span class="loadout-option-name">${redundant ? '' : esc(opt.name)}</span>
                <span class="loadout-option-cost">${opt.cost ? '+' + opt.cost + 'pts' : 'Free'}</span>
              </div>
              ${sheet}
            </div>`;
          }).join('')}
        `).join('')}
      </div>` : ''}

      ${sysList && sysSel ? renderSystemsPicker(f.faction, ship, inst, sysList, sysSel) : ''}

      ${carrier && features.length ? Array.from({ length: featSlots }, (_, slot) => {
        const chosenFeature = inst[FEATURE_SLOT_KEYS[slot]] || '';
        const state = featReq ? (chosenFeature ? '' : ', required') : ', optional';
        const heading = featSlots > 1
          ? `Deployable Feature ${slot + 1} of ${featSlots}${state}`
          : `Deployable Feature${state}`;
        return `<div class="loadout-section">
        <div class="section-header" style="padding:0 0 var(--sp-s)">
          ${heading}
        </div>
        <div class="loadout-option loadout-radio-opt ${!chosenFeature ? 'selected' : ''}" onclick="App.selectFeature('',${slot})">
          <div class="loadout-radio-row">
            <span class="loadout-radio-dot"></span>
            <span class="loadout-option-name">${featReq ? 'None (choose one)' : 'No feature'}</span>
            <span class="loadout-option-cost loadout-req-flag">${featReq && !chosenFeature ? STATUS_ICON.warn : ''}</span>
          </div>
        </div>
        ${features.map(ft => featureOptionHtml(ft, slot, ft.name === chosenFeature)).join('')}
      </div>`;
      }).join('') : ''}

      ${specialText ? `<div class="rule-card">
        <div class="rule-card-name" style="margin-bottom:var(--sp-s)">Special Rules</div>
        <div class="weapon-special" style="margin:0">${renderSpecialChips(specialText)}</div>
      </div>` : ''}

      ${rules.map(r => `<div class="rule-card">
        <div class="rule-card-name">${esc(r.name)}</div>
        ${r.description ? `<div class="rule-card-text">${ruleHtml(r.description)}</div>` : ''}
      </div>`).join('')}

      ${renderLore(ship)}

      <div style="padding:var(--sp-l)">
        <button class="btn btn-ghost btn-block" onclick="App.copyGroup()" style="margin-bottom:var(--sp-m)"><svg width="16" height="16" viewBox="0 0 16 16" style="vertical-align:-3px;margin-right:6px"><g fill="currentColor"><path d="M4 9a3 3 0 0 0 3 3h4v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1z"/><path d="M13 1a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2zM9 5H7v2h2v2h2V7h2V5h-2V3H9z"/></g></svg>Duplicate Group</button>
        <button class="btn btn-ghost btn-block" onclick="App.removeGroup()" style="color:var(--danger);border-color:var(--danger)">Remove Group</button>
      </div>
    `;
    bindHeroSwipe();
    updateAppBar('screen-group-detail');
  }

  // Lore/namesake text may carry markdown links: [label](https://...). Convert to
  // safe new-tab links; everything else escaped (only http(s) URLs become links).
  function loreLinks(text) {
    if (!text) return '';
    // URL may contain one level of balanced parens (e.g. .../Memnon_(mythology)),
    // so match either a non-paren char or a whole (...) group, not just [^)].
    const re = /\[([^\]]+)\]\((https?:\/\/(?:[^()\s]|\([^()\s]*\))*)\)/g;
    let out = '', last = 0, m;
    while ((m = re.exec(text)) !== null) {
      out += esc(text.slice(last, m.index));
      out += `<a href="${esc(m[2])}" target="_blank" rel="noopener" class="lore-link">${esc(m[1])}</a>`;
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }

  // Flavour lore — kept visually + structurally separate from rules (Cardo serif).
  // Recorded ships list. Entries may carry a trailing sub-faction tag like
  // "Equatorial (Independents)" / "Purgatory (Kalium)"; when present the tag marks
  // the end of that run, so the list splits into separate underlined columns.
  // A trailing "(label)" only opens a sub-faction column when the label is an actual
  // faction/operator; a descriptive note like "(Manticore class)" or a markdown link's
  // "(url)" stays inline. Kept in sync with desktop FAMOUS_COL_TAG.
  const FAMOUS_COL_TAG = /^(UCM|PHR|Scourge|Shaltari|Resistance|Bioficers?|Independents?|Kalium|Vega Scrapfleet)$/i;

  function renderFamousShips(prefix, famousShips) {
    if (typeof famousShips === 'string') famousShips = famousShips ? famousShips.split(', ') : [];
    if (!famousShips || !famousShips.length) return '';
    const groups = [];
    let cur = [], tagged = false;
    famousShips.forEach(s => {
      const txt = String(s).trim();
      const m = txt.match(/^(.*?)\s*\(([^)]+)\)$/);
      if (m && FAMOUS_COL_TAG.test(m[2].trim())) {
        tagged = true;
        if (m[1].trim()) cur.push(m[1].trim());
        groups.push({ label: m[2].trim(), ships: cur });
        cur = [];
      } else if (txt) {
        cur.push(txt);
      }
    });
    if (cur.length) groups.push({ label: '', ships: cur });
    const head = `<span class="lore-famous-label">${esc(prefix || 'Known ships of the class:')}</span>`;
    if (!tagged || groups.length < 2) {
      const flat = groups.length ? groups.flatMap(g => g.ships) : famousShips.map(String);
      return `<div class="lore-famous">${head}<ul>${flat.map(s => `<li>${loreLinks(s)}</li>`).join('')}</ul></div>`;
    }
    const cols = groups.map(g =>
      `<div class="lore-famous-col">${g.label ? `<span class="lore-famous-subhead">${esc(g.label)}</span>` : ''}<ul>${g.ships.map(s => `<li>${loreLinks(s)}</li>`).join('')}</ul></div>`
    ).join('');
    return `<div class="lore-famous">${head}<div class="lore-famous-cols">${cols}</div></div>`;
  }

  function renderLore(ship) {
    const lore = (ship.lore || '').trim();
    const namesake = (ship.namesake || '').trim();
    const famous = ship.famousShips || [];
    const nsInner = namesakeInner(namesake, ship.name);
    if (!lore && !nsInner && !famous.length) return '';
    const paras = lore ? lore.split(/\n\n+/).map(p => `<p>${loreLinks(p.trim())}</p>`).join('') : '';
    // Order matches desktop: lore → famous ships (bold header, italic bullets) → Namesake.
    const famousList = renderFamousShips(ship.famousShipsPrefix, famous);
    const namesakeLine = nsInner ? `<div class="lore-namesake"><span class="lore-namesake-label">Namesake:</span> ${nsInner}</div>` : '';
    const sp = ship.specs || {};
    const specLines = [['Length', sp.length], ['Beam', sp.beam], ['Height', sp.height], ['Displacement', sp.displacement]].filter(r => r[1])
      .map(([k, v]) => `<div class="lore-namesake lore-spec"><span class="lore-namesake-label">${k}:</span> ${esc(v)}</div>`).join('');
    const crew = ship.crew || [];
    const crewLine = crew.length ? `<div class="lore-namesake lore-spec"><span class="lore-namesake-label">Permanent UCMF crew:</span>${crew.map(c => `<br>${esc(c)}`).join('')}</div>` : '';
    return `<div class="lore-card">
      <div class="lore-label">Lore</div>
      <div class="lore-body">${paras}</div>
      ${famousList}
      ${namesakeLine}
      ${specLines}
      ${crewLine}
    </div>`;
  }

  // Non-weapon detail line (launch loads / passive effect). Weapon options get
  // the full ship card via optionWeaponSheet instead.
  function systemOptionDetail(opt) {
    if (opt.loads && opt.loads.length) return `Launch ${esc(opt.loads[0].launch || '')}`;
    if (opt.effect) return esc(opt.effect);
    return '';
  }
  // Full mini weapon-ship card for a hardpoint option that bears weapons — the
  // same table the ship's own weapons use, so an option reads like a real
  // ship card (arc diagram, Lock, Attack, Damage, tappable special rules).
  function optionWeaponSheet(weapons, omitName) {
    if (!weapons || !weapons.length) return '';
    const rows = weapons.map(w => {
      const t = (w.type || '').toUpperCase();
      const tc = t === 'K' ? 'weapon-type-k' : t === 'E' ? 'weapon-type-e' : t === 'C' ? 'weapon-type-c' : '';
      const dmg = `${w.damage || ''}${t ? `<span class="${tc}" style="margin-left:2px;font-size: 12px">${t}</span>` : ''}`;
      return `<div class="weapon-row ${tc}">
        ${omitName ? '' : `<div class="weapon-name">${esc(w.name)}</div>`}<div class="weapon-val">${esc(w.lock || '')}</div>
        <div class="weapon-val">${esc(w.attack || '')}</div><div class="weapon-val">${dmg}</div><div class="weapon-val weapon-arc">${arcCell(w.arc)}</div>
      </div>${w.special && w.special !== '-' ? `<div class="weapon-special">${renderSpecialChips(w.special)}</div>` : ''}`;
    }).join('');
    return `<div class="weapon-table opt-weapon-table${omitName ? ' weapon-table-noname' : ''}">
      <div class="weapon-row weapon-row-header">
        ${omitName ? '' : '<div class="weapon-name">Weapon</div>'}<div class="weapon-val">Lk</div><div class="weapon-val">At</div><div class="weapon-val">Dm</div><div class="weapon-val">Arc</div>
      </div>${rows}</div>`;
  }
  // `readOnly` lists every option with its price and full table for the Unit
  // Reference: no counters, no running total.
  function renderSystemsPicker(factionKey, ship, inst, list, seln, readOnly) {
    const { counts, total, capUsage, catCounts } = summariseSystems(inst, list, seln);
    const required = seln.totalRequired;
    const req = seln.categoryReq;
    const sumMin = req ? Object.values(req).reduce((a, r) => a + (r.min || 0), 0) : 0;
    const sumMax = req ? Object.values(req).reduce((a, r) => a + (r.max != null ? r.max : 0), 0) : 0;
    const complete = req
      ? Object.entries(req).every(([cat, r]) => { const c = catCounts[cat] || 0; return c >= (r.min || 0) && c <= (r.max != null ? r.max : Infinity); })
      : (seln.totalIsExact ? total === required : total <= required);
    // Category requirement / cap chips
    const capChips = readOnly ? '' : req
      ? Object.entries(req).map(([cat, r]) => {
          const c = catCounts[cat] || 0;
          const lo = r.min || 0, hi = r.max != null ? r.max : Infinity;
          const need = lo === hi ? `${hi}` : `${lo}-${hi === Infinity ? '∞' : hi}`;
          const ok = c >= lo && c <= hi;
          return `<span class="sys-cap-chip ${ok ? 'full' : ''}">${esc(cat)} ${c}/${need}</span>`;
        }).join('')
      : Object.entries(seln.categoryCaps || {})
          .map(([k, max]) => `<span class="sys-cap-chip ${capUsage[k] >= max ? 'full' : ''}">${esc(k)} ${capUsage[k]}/${max}</span>`).join('');
    // Group options by category
    const byCat = {};
    list.options.forEach(o => { (byCat[o.category] = byCat[o.category] || []).push(o); });
    const optsHtml = Object.entries(byCat).map(([cat, opts]) => `
      <div class="sys-cat-label">${esc(cat)}</div>
      ${opts.map(o => {
        const c = counts[o.name] || 0;
        const canAdd = canAddSystem(inst, ship, factionKey, o.name);
        const isLaunch = o.loads && o.loads.length;
        const sheet = (o.weapons && o.weapons.length)
          ? optionWeaponSheet(o.weapons, o.weapons.length === 1)
          : isLaunch ? buildLaunchTable(factionKey, o.loads)
          : (o.effect ? `<div class="loadout-option-desc">${esc(o.effect)}</div>` : '');
        return `<div class="sys-option ${c > 0 ? 'selected' : ''}">
          <div class="sys-option-row">
            <div class="sys-option-main">
              <div class="flex justify-between items-center">
                <span class="loadout-option-name">${esc(o.name)}${o.oncePerShip ? ' <span class="ship-tag">1×</span>' : ''}</span>
                <span class="loadout-option-cost">${o.cost ? '+' + o.cost : '0'} pts</span>
              </div>
            </div>
            ${readOnly ? '' : `<div class="sys-option-controls">
              <button class="counter-btn" onclick="App.removeSystem('${o.name.replace(/'/g, "\\'")}')" ${c <= 0 ? 'disabled' : ''}>&minus;</button>
              <span class="sys-option-count">${c}</span>
              <button class="counter-btn" onclick="App.addSystem('${o.name.replace(/'/g, "\\'")}')" ${canAdd ? '' : 'disabled'}>+</button>
            </div>`}
          </div>
          ${sheet}
        </div>`;
      }).join('')}
    `).join('');
    return `<div class="loadout-section">
      <div class="section-header" style="padding:0 0 var(--sp-xs)">
        ${esc(seln.listName)}, ${req ? 'choose ' + (sumMin === sumMax ? sumMax : sumMin + '-' + sumMax) : (seln.totalIsExact ? 'choose ' + required : 'up to ' + required)}
        ${readOnly ? '' : `<span class="sys-total ${complete ? 'ok' : 'incomplete'}">${total}/${req ? (sumMin === sumMax ? sumMax : sumMin + '-' + sumMax) : required}</span>`}
      </div>
      ${capChips ? `<div class="sys-cap-row">${capChips}</div>` : ''}
      ${optsHtml}
    </div>`;
  }

  function renderSpecialChips(specialStr) {
    if (!specialStr || specialStr === '-') return '';
    return specialStr.split(',').map(s => {
      const t = s.trim();
      if (!t) return '';
      const rule = lookupRule(t);
      return rule.description
        ? `<span class="weapon-special-chip tappable" onclick="event.stopPropagation();App.openRule('${t.replace(/'/g, "\\'")}')">${esc(t)}</span>`
        : `<span class="weapon-special-chip">${esc(t)}</span>`;
    }).join(' ');
  }

  // Deployment range for Battalion/Feature-deploying Assets. Not in the ship
  // data — these are fixed rulebook constants (Rulebook 2.3.1 §7.4). Combat
  // assets (torpedoes, bombers, mines, fighters) use the universal 6" launch
  // placement and so are not listed here. Some ships carry a special rule that
  // overrides these (e.g. UCM "launch Dropships/Drop Pods at 6\"").
  // Battalion-deploying Assets and their listed deploy ranges (Rulebook §7.4.1).
  // Everything NOT in this map is a standard Asset that uses the general 6" rule.
  const DEPLOY_RANGE = {
    'bulk landers': '6"', 'bulk lander': '6"',
    'dropships': '3"', 'dropship': '3"',
    'boarding pods': '3"', 'boarding pod': '3"',
    'drop pods': '3"', 'drop pod': '3"'
  };
  // Verbatim launch-placement rules behind the launch table's Range column. Standard
  // Assets use the general 6" rule; battalion-deployers have their own targets/ranges.
  const RANGE_TIPS = {
    launch: { title: 'Launch Range', text: 'When you launch Assets, place those Assets up to their Launch Value within 6" of their Carrier (measured from the stem of the carrier to the center of the token) divided up as you wish. This placement counts as moving through scenery when placed through or onto scenery.' },
    battalion: { title: 'Battalion Deployment', text: 'Battalions are deployed by launching their associated Asset. Each of these have different targets for their Battalions. These resolve immediately so do not need tokens—place 1 Battalion on their target for each Asset being launched at it. These Assets may only be launched at targets within their range, measured from the launching Carrier\'s stem to the center of the targeted site.\n\nWhen you deploy Battalions to Dropsites, you may instead deploy them to a specific Feature on that Dropsite, dividing the total Battalions deployed as you choose between Dropsite and Feature.' }
  };
  function openRangeTip(kind) {
    const t = RANGE_TIPS[kind];
    if (t) showSheet(t.title, `<p>${ruleHtml(t.text)}</p>`);
  }
  // Verbatim activation rules (Rulebook §8.3.x) behind each launch asset's NAME.
  // Tap the Load name to read these; <b> marks the book's bold. Fire Ships are
  // Bombers, so they reproduce the Bomber activation after their own note.
  const _BOMBER_ACTIVATION = 'When a player activates Bombers, follow these steps in order\nA. Form Wings\nB. Bomber Movement\nC. Bomber Attacks\nD. Remove Attackers\n\nAssets perform each step simultaneously; form all Wings before moving and move all Wings before attacking.\n\n<b>Form Wings</b>\nDuring this step, you may form your Bombers into Wings and divide into Wings.\n\n<b>Bomber Movement</b>\nFor each of your Bomber Wings, move them in a straight line up to their Thrust value in any direction.\n\n<b>Bomber Attacks</b>\nBombers in base contact with a Ship or Space Station may be used to attack that Ship or Space Station. Bombers cannot attack a Space Station with friendly Battalions or friendly Ships. Only Bombers with the Bombardment special rule may attack Descent Groups in Atmosphere or Cities, treating its template as a base. When you attack with a Wing, All Bombers in that Wing contribute to the attack. Declare the use of all Bombers you wish to attack with before proceeding.\n\nDeclare all Bomber attacks before rolling any dice.\n\nBombers attack as if they were a weapon with the stats in their profile, following the attack sequence from 7.3.3 Roll to Hit onwards. <b>Each type of Bomber attacking the same target combines into a single roll for that type of Bomber</b>, counting as a separate Weapon System.\n\nDamage from a Wing is only allocated to the Ship it attacked. Any excess damage from the attack is lost.\n\n<b>Remove Attackers</b>\nAfter completing an attack with Bombers, remove the attacking Bombers from play.';
  const LAUNCH_RULES = {
    fighters: { title: 'Activating Fighters', text: 'When a player activates Fighters, follow these steps in order:\nA. Form Wings\nB. Fighter Movement\nC. Fighter Attacks\n\nAssets perform each step simultaneously; form all Wings before moving and move all Wings before attacking.\n\n<b>Form Wings</b>\nDuring this step, you may form your Fighters into Wings and divide into Wings.\n\n<b>Fighter Movement</b>\nFor each of your Fighter Wings, move them in a straight line up to their Thrust value in any direction.\n\n<b>Fighter Attacks</b>\nFighters in base contact with an enemy Fighter or Bomber Wing may attack one of those Wings. Declare the use of all Fighters you wish to attack with before proceeding.\n\nIf attacking a Bomber Wing, remove the attacking Fighters and defending Bombers equally until only one of those Wings remains.\n\nIf attacking a Fighter Wing, remove all the Fighters in the smaller Wing and the same number of Fighters in the larger.\n\nOnce all their attacks have been resolved, the Fighter’s activation is over. Any remaining Fighters can activate again in the next round' },
    bombers: { title: 'Activating Bombers', text: _BOMBER_ACTIVATION },
    fireships: { title: 'Fire Ships', text: 'Fire Ships are a type of Bomber and follow the above rules for Activating Bombers.\n\n' + _BOMBER_ACTIVATION },
    torpedoes: { title: 'Activating Torpedoes', text: 'First, move your Torpedoes in a straight line in any direction up to their Thrust.\n\nThey may then attack any Ship or Space Station they are in base contact with. <b>Only Torpedoes with the Bombardment special rule may attack Cities or attack Descent Groups in Atmosphere</b>. Torpedoes attack as if they were a Weapon with the stats in their profile. <b>Torpedoes can only damage the attacked Ship</b>. Declare the use of all Torpedoes you wish to attack with before proceeding.\n\n<b>When a Torpedo attacks, remove the attacking Torpedo from play after completing the attack.</b>' },
    mines: { title: 'Mines', text: '<b>Mines cannot move or be moved once launched</b>. Instead, whenever an enemy Ship in Orbit moves through a Mine’s Thrust, you may have that Mine attack that Ship.\n\nMines attack as if they were a weapon with the stats in their profile. Every Mine attacking the same target combines into one roll. Remove a Mine after completing an attack with it. Roll for this attack when the Ship completes its movement, choosing a point within the Mine’s Thrust as the enemy Ship’s position and Orbital Layer for this attack, even if it ends its movement out of range and on a different Orbital Layer. Use this point for any explosion effects due to this attack. <b>Mines can only damage the attacked Ship.</b>\n\nMines may be used against torpedoes that move through the Mines’ Thrust. Mines used this way ignore the penalties for attacking Torpedoes.' },
    bulklanders: { title: 'Bulk Landers', text: '<b>Target:</b> Dropsites on any orbital layer. If that Dropsite or its Features have enemy Battalions on them, 2 Bulk Landers are needed to place 1 Battalion.' },
    dropships: { title: 'Dropships', text: '<b>Target:</b> Dropsites on the same orbital layer.' },
    boardingpods: { title: 'Boarding Pods', text: '<b>Target:</b> Space Stations and enemy Ships in the same Orbital Layer.' },
    droppods: { title: 'Drop Pods', text: '<b>Target:</b> Cities.' }
  };
  function launchRuleKey(name) {
    const n = (name || '').toLowerCase();
    if (n.includes('fire ship')) return 'fireships';
    if (n.includes('fighter')) return 'fighters';
    if (n.includes('bomber')) return 'bombers';
    if (n.includes('torpedo')) return 'torpedoes';
    if (n.includes('mine')) return 'mines';
    if (n.includes('bulk lander')) return 'bulklanders';
    if (n.includes('dropship')) return 'dropships';
    if (n.includes('boarding pod')) return 'boardingpods';
    if (n.includes('drop pod')) return 'droppods';
    return null;
  }
  function openLaunchRule(key) {
    const r = LAUNCH_RULES[key];
    if (r) showSheet(r.title, `<p>${ruleHtml(r.text)}</p>`);
  }
  // Shared 7-column grid for the launch table (Launch | Load | Rng | Thr | At | Lk | Dm).
  const LT_GRID = '46px 1fr 38px 36px 28px 28px 36px';

  function getLaunchAssetMap(factionKey) {
    const f = FACTIONS[factionKey];
    if (!f) return {};
    const map = {};
    (f.launchAssets || []).forEach(grp => (grp.assets || []).forEach(a => { map[a.name.toLowerCase()] = a; }));
    return map;
  }
  // Build a launch-asset stat table from a list of loads. Reused by the ship launch
  // table AND by the modular pickers so every launch option shows its full statblock.
  function buildLaunchTable(factionKey, loads) {
    if (!loads || !loads.length) return '';
    const map = getLaunchAssetMap(factionKey);
    // Launch capacity adds up: two "Fighters & Bombers" Launch 2 bays read as a single
    // "Launch 4", never two rows or "×2". Merge identical loads (name+special) and sum
    // their numeric launch values; non-numeric launches stay as separate rows.
    const grouped = [];
    const byKey = new Map();
    loads.forEach(load => {
      if (!load.name) return;
      const n = parseInt(load.launch, 10);
      const key = Number.isFinite(n) ? `${load.name}|${load.special ?? ''}` : null;
      if (key && byKey.has(key)) { const g = byKey.get(key); g._n += n; g.launch = String(g._n); }
      else { const g = { ...load, _n: Number.isFinite(n) ? n : null }; if (key) byKey.set(key, g); grouped.push(g); }
    });
    let rows = '';
    grouped.forEach(load => {
      if (!load.name) return;
      const parts = load.name.split(/\s*&\s*/).map(p => p.trim()).filter(Boolean);
      const ls = (load.special && load.special !== '-') ? ` <span style="color:var(--fg3);font-size:var(--text-caption2)">${esc(load.special)}</span>` : '';
      parts.forEach((part, i) => {
        const a = map[part.toLowerCase()] || { name: part };
        const has = a.attack != null;
        const t = (a.type || '').toUpperCase();
        const tc = t === 'K' ? 'weapon-type-k' : t === 'E' ? 'weapon-type-e' : t === 'C' ? 'weapon-type-c' : '';
        const dmg = has ? `${a.damage || '-'}${t ? `<span class="${tc}" style="margin-left:2px">${t}</span>` : ''}` : '-';
        const special = (a.special && a.special !== '-') ? renderSpecialChips(a.special)
          : a.ksReroll != null ? `<span class="weapon-special-chip tappable" onclick="event.stopPropagation();App.openRule('Close Protection')">Close Protection (re-roll ${a.ksReroll})</span>`
          : '-';
        const isBattalion = DEPLOY_RANGE[part.toLowerCase()] !== undefined;
        const range = isBattalion ? DEPLOY_RANGE[part.toLowerCase()] : '6"';
        const rangeKind = isBattalion ? 'battalion' : 'launch';
        const lrKey = launchRuleKey(part);
        const nameCell = lrKey
          ? `<div class="weapon-name"><span class="tappable" style="text-decoration:underline dotted;cursor:pointer" onclick="event.stopPropagation();App.openLaunchRule('${lrKey}')">${esc(part)}</span></div>`
          : `<div class="weapon-name">${esc(part)}</div>`;
        rows += `<div class="weapon-row ${tc}" style="grid-template-columns:${LT_GRID}">
          ${i === 0 ? `<div class="weapon-val" style="font-weight:700">${esc(load.launch || '-')}${ls}</div>` : '<div></div>'}
          ${nameCell}
          <div class="weapon-val"><span class="tappable" style="cursor:pointer;text-decoration:underline dotted" onclick="event.stopPropagation();App.openRangeTip('${rangeKind}')">${esc(range)}</span></div>
          <div class="weapon-val">${esc(a.thrust || '-')}</div>
          <div class="weapon-val">${has ? esc(a.attack) : '-'}</div>
          <div class="weapon-val">${has ? esc(a.lock) : '-'}</div>
          <div class="weapon-val">${dmg}</div>
        </div>${special !== '-' ? `<div class="weapon-special">${special}</div>` : ''}`;
      });
    });
    return `<div class="weapon-table">
      <div class="weapon-row weapon-row-header" style="grid-template-columns:${LT_GRID}">
        <div class="weapon-val">Launch</div><div class="weapon-name" style="color:var(--fg3)">Load</div>
        <div class="weapon-val">Rng</div><div class="weapon-val">Thr</div><div class="weapon-val">At</div><div class="weapon-val">Lk</div><div class="weapon-val">Dm</div>
      </div>${rows}</div>`;
  }

  function renderLaunchTable(factionKey, ship, inst) {
    // Selected loadout options and systems/hardpoints can grant launch (Resistance
    // modular ships build their launch entirely from chosen options).
    return buildLaunchTable(factionKey, shipLoadsFor(ship, inst, factionKey));
  }

  // A group is "×N of one ship". Resolve the allowed N range (groupMin/Max,
  // overridable by the 'g' stat range like "1-3").
  function groupQtyBounds(ship, category) {
    let gMin = ship?.groupMin || 1, gMax = ship?.groupMax || 1;
    const gStat = ship?.stats?.g || '';
    if (gStat.includes('-')) { const p = gStat.split('-'); gMin = parseInt(p[0]) || gMin; gMax = parseInt(p[1]) || gMax; }
    // Payloads (Bioficer Cells) have no group size — take as many as you like.
    if (category === 'payload') gMax = Infinity;
    return { gMin, gMax };
  }

  // Add/remove one ship from a group, honouring its size range. Used by both
  // the group-detail stepper and the inline stepper on the fleet-list rows.
  function stepGroupQty(group, delta) {
    if (!group) return false;
    const f = activeFleet;
    const inst = group.ships[0];
    const ship = findShip(f.faction, inst.groupCategory, inst.shipKey);
    const { gMin, gMax } = groupQtyBounds(ship, inst.groupCategory);
    const newQty = group.ships.length + delta;
    if (newQty < gMin || newQty > gMax) return false;
    if (delta > 0) group.ships.push(cloneShipInstance(inst));
    else group.ships.pop();
    f.updatedAt = Date.now();
    saveFleets();
    haptic(HAPTIC.tick);
    return true;
  }

  // True when the group is already at its minimum size — the next − removes it.
  function isAtGroupMin(group) {
    if (!group || !group.ships.length) return false;
    const inst = group.ships[0];
    const ship = findShip(activeFleet.faction, inst.groupCategory, inst.shipKey);
    return group.ships.length <= groupQtyBounds(ship, inst.groupCategory).gMin;
  }

  function changeQty(delta) {
    const f = activeFleet;
    if (!f || activeGroupIdx < 0) return;
    const group = f.battleGroups[activeGroupIdx];
    // Pressing − at the minimum removes the whole group (and returns to fleet).
    if (delta < 0 && isAtGroupMin(group)) { removeGroup(); return; }
    if (!stepGroupQty(group, delta)) return;
    renderGroupDetail();
    updateAppBar('screen-group-detail');
  }

  // Inline stepper on the fleet-list group rows — set "how many of this ship"
  // without opening the group-detail panel (the #1 post-add edit).
  function changeGroupQty(groupIdx, delta) {
    const f = activeFleet;
    if (!f) return;
    const group = f.battleGroups[groupIdx];
    if (delta < 0 && isAtGroupMin(group)) {
      f.battleGroups.splice(groupIdx, 1);
      f.updatedAt = Date.now();
      saveFleets();
      haptic(HAPTIC.remove);
      renderFleetDetail();
      return;
    }
    if (!stepGroupQty(group, delta)) return;
    renderFleetDetail();
  }

  function selectLoadout(loIdx, optIdx) {
    const f = activeFleet;
    if (!f || activeGroupIdx < 0) return;
    const group = f.battleGroups[activeGroupIdx];
    const inst = group.ships[0];
    const ship = findShip(f.faction, inst.groupCategory, inst.shipKey);
    // Apply to every ship in the group (same profile + loadout per rules)
    group.ships.forEach(s => {
      s.loadouts = s.loadouts || {};
      s.loadouts[loIdx] = optIdx;
      s.points = recalcShipPoints(f.faction, ship, s);
    });
    f.updatedAt = Date.now();
    saveFleets();
    haptic(HAPTIC.tick);
    renderGroupDetail();
    updateAppBar('screen-group-detail');
  }

  function selectFeature(featureName, slot) {
    const f = activeFleet;
    if (!f || activeGroupIdx < 0) return;
    const group = f.battleGroups[activeGroupIdx];
    const inst0 = group.ships[0];
    const ship = findShip(f.faction, inst0.groupCategory, inst0.shipKey);
    const key = FEATURE_SLOT_KEYS[slot || 0] || FEATURE_SLOT_KEYS[0];
    group.ships.forEach(s => {
      s[key] = featureName || undefined;
      s.points = recalcShipPoints(f.faction, ship, s);
    });
    f.updatedAt = Date.now();
    saveFleets();
    haptic(HAPTIC.tick);
    renderGroupDetail();
    updateAppBar('screen-group-detail');
  }

  function addSystem(optName) {
    const f = activeFleet;
    if (!f || activeGroupIdx < 0) return;
    const group = f.battleGroups[activeGroupIdx];
    const inst0 = group.ships[0];
    const ship = findShip(f.faction, inst0.groupCategory, inst0.shipKey);
    if (!canAddSystem(inst0, ship, f.faction, optName)) return;
    group.ships.forEach(s => {
      if (!s.systems) s.systems = [];
      s.systems.push(optName);
      s.points = recalcShipPoints(f.faction, ship, s);
    });
    f.updatedAt = Date.now();
    saveFleets();
    haptic(HAPTIC.tick);
    renderGroupDetail();
    updateAppBar('screen-group-detail');
  }
  function removeSystem(optName) {
    const f = activeFleet;
    if (!f || activeGroupIdx < 0) return;
    const group = f.battleGroups[activeGroupIdx];
    const inst0 = group.ships[0];
    const ship = findShip(f.faction, inst0.groupCategory, inst0.shipKey);
    group.ships.forEach(s => {
      if (!s.systems) return;
      const i = s.systems.lastIndexOf(optName);
      if (i >= 0) s.systems.splice(i, 1);
      s.points = recalcShipPoints(f.faction, ship, s);
    });
    f.updatedAt = Date.now();
    saveFleets();
    haptic(HAPTIC.tick);
    renderGroupDetail();
    updateAppBar('screen-group-detail');
  }

  function removeGroup() {
    const f = activeFleet;
    if (!f || activeGroupIdx < 0) return;
    f.battleGroups.splice(activeGroupIdx, 1);
    activeGroupIdx = -1;
    f.updatedAt = Date.now();
    saveFleets();
    haptic(HAPTIC.remove);
    goBack();
  }

  // Duplicate the whole group — ships, loadouts, systems, features and quantity —
  // right after the original. Permissive like add (Unique/Rare/group-count limits
  // surface as fleet warnings rather than blocking the copy).
  function copyGroup() {
    const f = activeFleet;
    if (!f || activeGroupIdx < 0) return;
    const g = f.battleGroups[activeGroupIdx];
    if (!g || !g.ships.length) return;
    const clone = JSON.parse(JSON.stringify(g));
    clone.id = uuid();
    clone.ships = clone.ships.map(sh => ({ ...sh, id: uuid() }));
    clone.name = `${g.name} (copy)`;
    f.battleGroups.splice(activeGroupIdx + 1, 0, clone);
    activeGroupIdx += 1;
    f.updatedAt = Date.now();
    saveFleets();
    haptic(HAPTIC.add);
    renderGroupDetail();
    updateAppBar('screen-group-detail');
  }

  function groupOverflow() {
    showActionSheet([
      { icon: 'edit', label: 'Rename battlegroup', action: editGroupName },
      { icon: 'delete', label: 'Remove this group', danger: true, action: removeGroup }
    ]);
  }

  // Inline-rename the active battlegroup: swap the detail-name for an input,
  // commit to group.name and re-render. Mirrors the desktop feature; group.name
  // already round-trips through save, share and print.
  function editGroupName() {
    const f = activeFleet;
    if (!f || activeGroupIdx < 0) return;
    const group = f.battleGroups[activeGroupIdx];
    if (!group) return;
    const el = document.querySelector('#group-detail-content .detail-name');
    if (!el) return;
    const current = group.name || '';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = current;
    input.maxLength = 40;
    input.className = 'gname-input';
    input.setAttribute('aria-label', 'Battlegroup name');
    el.innerHTML = '';
    el.appendChild(input);
    input.focus();
    input.select();
    let handled = false;
    const finish = (save) => {
      if (handled) return;
      handled = true;
      const val = input.value.trim();
      if (save && val && val !== current) { group.name = val; saveFleets(); }
      renderGroupDetail();
      updateAppBar('screen-group-detail');
    };
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
  }

  /* ── Screen: Admiral Picker ────────────────────────────── */
  // Generic admirals are bought purely by level (no faction/abilities) — mirrors
  // the desktop GENERIC_ADMIRAL_LEVELS so both apps offer the same options.
  const GENERIC_ADMIRAL_LEVELS = [
    { level: 2, cost: 20 },
    { level: 3, cost: 40 },
    { level: 4, cost: 60 }
  ];
  function openAdmiral() { if (activeFleet) navigate('screen-admiral'); }
  function renderAdmiralPicker() {
    const f = activeFleet;
    if (!f) return;
    const faction = FACTIONS[f.faction];
    if (!faction) return;
    const size = GAME_SIZES[f.gameSize] || GAME_SIZES.clash;
    const maxLevel = size.maxAdmiralLevel || 4;

    // Generic admirals — the rulebook's L2/L3/L4 table (any number; no special
    // abilities, so we DON'T list an abilities line). Not fabricated.
    const genericRows = GENERIC_ADMIRAL_LEVELS.filter(l => l.level <= maxLevel).map(l =>
      `<div class="list-row" onclick="App.addGenericAdmiral(${l.level}, ${l.cost})">
        ${admiralThumb(f.faction, l.level, null)}
        <div class="list-row-content">
          <div class="flex justify-between items-center">
            <span class="list-row-title">Level ${l.level} Admiral</span>
            <span class="list-row-pts">${l.cost} pts</span>
          </div>
          <div class="list-row-sub">Take any number, adds Level for AP on top of the 1 AP you generate anyway (6.1); highest-Level Admiral adds +1 to Initiative</div>
        </div>
      </div>`).join('');

    // One row for a Faction or Famous admiral, showing innate abilities (#2),
    // how many extra they pick from the faction table (#3), and — for famous —
    // their flagship's name + size class (#4).
    const admRow = (a) => {
      const fs = a.flagship;
      const total = fs ? (a.cost + fs.cost) : a.cost;
      const art = admiralArtPath(a.name) || (fs ? shipArtPath(fs.name) : null);
      const overLevel = a.level > size.maxAdmiralLevel;
      const sizeClass = (fs && fs.category) ? (CATEGORY_LABELS[fs.category] || '') : '';
      const flagshipStr = fs ? `, ${esc(fs.name)}${sizeClass ? ', ' + sizeClass : ''}` : '';
      const innate = (a.abilities || []).map(x => x.name).filter(Boolean);
      const picks = a.abilityPicks || 0;
      const sub = `Level ${a.level}${a.isFamous ? ' Famous' : ''}${flagshipStr}${overLevel ? `, exceeds ${size.label} cap` : ''}`;
      return `<div class="list-row ${overLevel ? 'row-disabled' : ''}" onclick="${overLevel ? '' : `App.addAdmiral('${a.id}')`}">
        ${admiralThumb(f.faction, a.level, art)}
        <div class="list-row-content">
          <div class="flex justify-between items-center">
            <span class="list-row-title">${esc(a.name)}</span>
            <span class="list-row-pts">${total} pts</span>
          </div>
          <div class="list-row-sub">${sub}</div>
          ${innate.length ? `<div class="list-row-abilities">${innate.map(n => `<span class="ability-tag">${esc(n)}</span>`).join('')}</div>` : ''}
          ${picks > 0 ? `<div class="list-row-picks">+ ${picks} ability pick${picks > 1 ? 's' : ''} from the ${esc(faction.name || 'faction')} table</div>` : ''}
        </div>
      </div>`;
    };

    const sorted = (faction.admirals || []).slice().sort((a, b) => (a.level || 0) - (b.level || 0));
    const factionRows = sorted.filter(a => !a.isFamous).map(admRow).join('');
    const famousRows = sorted.filter(a => a.isFamous).map(admRow).join('');

    document.getElementById('admiral-list').innerHTML =
      `<div class="section-header">Generic admirals</div>${genericRows}` +
      (factionRows ? `<div class="section-header">Faction admirals, choose one Faction or Famous</div>${factionRows}` : '') +
      (famousRows ? `<div class="section-header">Famous admirals, choose one Faction or Famous</div>${famousRows}` : '');
  }
  function addGenericAdmiral(level, cost) {
    const f = activeFleet;
    if (!f) return;
    f.admirals = f.admirals || [];
    f.admirals.push({
      name: `Level ${level} Admiral`,
      points: cost,
      admiralId: null,
      level,
      type: 'Generic',
      shipName: null,
      selectedAbilities: [],
      assignedGroupId: null
    });
    f.updatedAt = Date.now();
    saveFleets();
    goBack();
  }
  function addAdmiral(admiralId) {
    const f = activeFleet;
    const faction = FACTIONS[f.faction];
    const a = (faction.admirals || []).find(x => x.id === admiralId);
    if (!a) return;
    const fs = a.flagship;
    f.admirals = f.admirals || [];
    f.admirals.push({
      name: a.name,
      points: fs ? (a.cost + fs.cost) : a.cost,
      admiralId: a.id,
      level: a.level,
      type: a.isFamous ? 'Famous' : 'Faction',
      shipName: fs ? fs.name : null,
      selectedAbilities: [],
      assignedGroupId: null
    });
    f.updatedAt = Date.now();
    saveFleets();
    // If this admiral picks abilities from the faction table, return to the
    // fleet and pop the ability picker modal so the choice isn't missed.
    goBack();
    if ((a.abilityPicks || 0) > 0) {
      setTimeout(() => openAbilityModal(f.admirals.length - 1), 180);
    }
  }
  function removeAdmiralPrompt(i) {
    const a = activeFleet.admirals[i];
    showActionSheet([{ icon: 'delete', label: `Remove ${a.name}`, danger: true, action: () => {
      activeFleet.admirals.splice(i, 1);
      activeFleet.updatedAt = Date.now();
      saveFleets();
      renderFleetDetail();
      updateAppBar('screen-fleet-detail');
    } }]);
  }

  /* ── Admiral detail (abilities + assignment) ───────────── */
  // `fk` defaults to the open fleet; Play mode and print pass the fleet's own.
  function getAdmiralInfo(a, fk) {
    const faction = FACTIONS[fk || (activeFleet && activeFleet.faction)];
    if (!faction) return null;
    const def = (faction.admirals || []).find(x => x.id === (a.admiralId || a.shipKey));
    if (!def) return null;
    return { innate: def.abilities || [], table: faction.abilitiesTable || [], picks: def.abilityPicks || 0 };
  }
  function capitalShipGroups() {
    return (activeFleet.battleGroups || []).filter(g => {
      const cat = g.ships[0]?.groupCategory;
      if (!(cat === 'medium' || cat === 'heavy' || cat === 'colossal')) return false;
      // A ship whose rules forbid an Admiral (e.g. Argonaut "Mind of its Own") is
      // never a valid host, even though it is Capital tonnage.
      const db = findShip(activeFleet.faction, g.ships[0].groupCategory, g.ships[0].shipKey);
      // Hero: "You cannot assign an Admiral to this Ship".
      return !(db && (db.noAdmiral || (db.specialRules || []).some(r => r.name === 'Hero')));
    }).map(g => {
      const s = g.ships[0];
      const db = findShip(activeFleet.faction, s.groupCategory, s.shipKey);
      return { id: g.id, name: db?.name || g.name };
    });
  }
  // Command Ship-X (rulebook p.36): "Increase the Level of any Admiral assigned to
  // this Ship by X." The bonus belongs to the one admiral aboard that hull, so it
  // is read from the group they are assigned to; a Famous admiral is aboard their
  // own flagship, which is not one of the fleet's battlegroups. Kept identical to
  // the desktop app (js/app.js) so the shared fleet data can never be scored two
  // different ways on the two screens.
  function commandShipValue(db) {
    const sp = (db && (db.special || (db.stats && db.stats.special))) || '';
    const m = String(sp).match(/Command Ship-(\d+)/i);
    return m ? parseInt(m[1], 10) : 0;
  }

  function commandShipBonusFor(fleet, a) {
    const f = fleet || activeFleet;
    if (!f || !a) return 0;
    const fs = admiralFlagship(a, f);
    if (fs) return commandShipValue(fs);
    if (!a.assignedGroupId) return 0;
    const g = (f.battleGroups || []).find(x => x.id === a.assignedGroupId);
    const inst = g && g.ships && g.ships[0];
    if (!inst) return 0;
    return commandShipValue(findShip(f.faction, inst.groupCategory, inst.shipKey));
  }

  // An admiral's Level after the Command Ship they are aboard, which is the Level
  // the game actually uses (AP per turn, and the Level printed on the sheet).
  function admiralEffectiveLevel(fleet, a) {
    return (a.level || 0) + commandShipBonusFor(fleet, a);
  }

  // Famous admirals fly a named flagship; fetch its ship card from the faction def.
  function admiralFlagship(a, fleet) {
    const f = fleet || activeFleet;
    if (!a || !f) return null;
    const key = a.admiralId || a.shipKey;
    if (!key) return null;
    const faction = FACTIONS[f.faction];
    const def = (faction && faction.admirals || []).find(x => x.id === key);
    if (!(def && def.isFamous && def.flagship)) return null;
    // Some famous admirals have a pre-named flagship (e.g. "Fortune's Fancy"); the
    // proper name lives on the admiral def, the class name on the flagship ship.
    return def.flagshipName ? Object.assign({}, def.flagship, { flagshipName: def.flagshipName }) : def.flagship;
  }
  // A named flagship reads "Fortune's Fancy (Tribune Battlecruiser)"; an unnamed one
  // just shows its class. `withClass` appends the class in parentheses.
  // asHtml=true wraps the "(Class)" part in a smaller, muted inline span so a
  // named flagship's proper name reads as the primary text and its class as a
  // quieter aside — stays on the same line. Matches desktop.
  function flagshipLabel(fs, withClass, asHtml) {
    if (!fs) return '';
    const cls = fs.name || '';
    if (fs.flagshipName) {
      if (!(withClass && cls)) return asHtml ? esc(fs.flagshipName) : fs.flagshipName;
      return asHtml
        ? `${esc(fs.flagshipName)} <span class="flagship-class-inline">(${esc(cls)})</span>`
        : `${fs.flagshipName} (${cls})`;
    }
    return asHtml ? esc(cls) : cls;
  }
  // Render a flagship's full ship card (stat grid + weapons + rules), reusing the
  // same components as the group ship detail so it matches desktop parity.
  // Also the Unit Reference's ship card for any ship: `factionKey` when there is
  // no open fleet, `extraHead` appended to the title line, `extraBody` (loadouts,
  // hardpoints, features, Ship Rules) placed before the lore.
  function flagshipShipCard(fs, factionKey, extraHead, extraBody) {
    if (!fs) return '';
    // Flagship data carries namesake but not lore — pull the flagship ship's lore
    // (and recorded ships) from the matching regular ship by name so it shows.
    const _fac = FACTIONS[factionKey || activeFleet.faction];
    const _loreSrc = (_fac && (_fac.groups || []).map(g => g.ship).find(s => s && s.name === fs.name)) || {};
    const loreShip = {
      lore: fs.lore || _loreSrc.lore || '',
      namesake: fs.namesake || _loreSrc.namesake || '',
      famousShips: fs.famousShips || _loreSrc.famousShips || [],
      famousShipsPrefix: fs.famousShipsPrefix || _loreSrc.famousShipsPrefix || ''
    };
    const stats = fs.stats || {};
    const statEntries = [
      { key: 'scan', label: 'Scan', val: stats.scan },
      { key: 'sig', label: 'Sig', val: stats.sig },
      { key: 'thrust', label: 'Thrust', val: stats.thrust },
      { key: 'hull', label: 'Hull', val: stats.hull },
      { key: 'es', label: 'ES', val: stats.es },
      { key: 'ks', label: 'KS', val: stats.ks }
    ].filter(s => s.val != null && s.val !== '-' && s.val !== '');
    if (stats.bs && stats.bs !== '-') statEntries.push({ key: 'bs', label: 'BS', val: stats.bs });
    const weapons = fs.weapons || [];
    const rules = fs.specialRules || [];
    // Don't list a special twice: as a bare chip from stats.special AND as a full
    // rule card below (e.g. a flagship's Porter S-1 lives in both).
    const ruleNames = new Set(rules.map(r => (r.name || r || '').toLowerCase()));
    const specialText = (stats.special && stats.special !== '-' ? stats.special : '')
      .split(',').map(s => s.trim()).filter(t => t && !ruleNames.has(t.toLowerCase())).join(', ');
    const artSrc = shipArtPath(fs.name);
    const sizeClass = fs.category ? (CATEGORY_LABELS[fs.category] || '') : '';
    return `<div class="section-header">${flagshipLabel(fs, true, true)}${sizeClass ? ', ' + esc(sizeClass) : ''}${fs.cost ? `, ${fs.cost} pts` : ''}${extraHead || ''}</div>
      ${artSrc ? `<div class="ship-art-hero">${shopLinkImg(fs.name, `<img src="${artSrc}" alt="${esc(fs.name)}" loading="lazy">`, fs)}</div>` : ''}
      ${statGridMobile(statEntries, false)}
      ${weapons.length ? `<div class="weapon-table">
        <div class="weapon-row weapon-row-header">
          <div class="weapon-name">Weapon</div><div class="weapon-val">Lk</div><div class="weapon-val">At</div><div class="weapon-val">Dm</div><div class="weapon-val">Arc</div>
        </div>
        ${weapons.map(w => {
          const t = (w.type || '').toUpperCase();
          const tc = t === 'K' ? 'weapon-type-k' : t === 'E' ? 'weapon-type-e' : t === 'C' ? 'weapon-type-c' : '';
          const dmg = `${w.damage || ''}${t ? `<span class="${tc}" style="margin-left:2px;font-size: 12px">${t}</span>` : ''}`;
          return `<div class="weapon-row ${tc}">
            <div class="weapon-name">${esc(w.name)}</div><div class="weapon-val">${esc(w.lock || '')}</div>
            <div class="weapon-val">${esc(w.attack || '')}</div><div class="weapon-val">${dmg}</div><div class="weapon-val weapon-arc">${arcCell(w.arc)}</div>
          </div>${w.special && w.special !== '-' ? `<div class="weapon-special">${renderSpecialChips(w.special)}</div>` : ''}`;
        }).join('')}
      </div>` : ''}
      ${fs.loads && fs.loads.length ? buildLaunchTable(factionKey || activeFleet.faction, fs.loads) : ''}
      ${specialText ? `<div class="rule-card"><div class="rule-card-text">${esc(specialText)}</div></div>` : ''}
      ${rules.length ? rules.map(r => `<div class="rule-card"><div class="rule-card-name">${esc(r.name || r)}</div>${r.description ? `<div class="rule-card-text">${ruleHtml(r.description)}</div>` : ''}</div>`).join('') : ''}
      ${extraBody || ''}
      ${renderLore(loreShip)}`;
  }
  function openAdmiralDetail(i) { activeAdmiralIdx = i; navigate('screen-admiral-detail'); }
  function renderAdmiralDetail() {
    const f = activeFleet;
    if (!f || activeAdmiralIdx < 0) return;
    const a = f.admirals[activeAdmiralIdx];
    if (!a) return;
    const info = getAdmiralInfo(a);
    const art = admiralArtPath(a.name);
    const sel = Array.isArray(a.selectedAbilities) ? a.selectedAbilities : [];

    const abilityInfo = abilityCardHtml;

    let abilitiesHtml = '';
    if (info && info.innate.length) {
      abilitiesHtml += `<div class="section-header">Ability</div>` + info.innate.map(abilityInfo).join('');
    }
    if (info && info.table.length && info.picks > 0) {
      const remaining = info.picks - sel.length;
      abilitiesHtml += `<div class="section-header">Abilities Table, choose ${info.picks} ${remaining > 0 ? `(${remaining} left)` : '(full)'}</div>`;
      // Choose-1 is a radio group (tap any to switch); choose-many stays a
      // multi-select checklist that locks once full.
      const single = info.picks === 1;
      abilitiesHtml += info.table.map(ab => {
        const on = sel.includes(ab.name);
        const locked = !single && !on && remaining <= 0;
        const click = locked ? '' : `App.toggleAdmiralAbility('${ab.name.replace(/'/g, "\\'")}')`;
        const head = single
          ? `<div class="loadout-radio-row"><span class="loadout-radio-dot"></span><span class="loadout-option-name">${esc(ab.name)}</span>${ab.cost ? `<span class="loadout-option-cost">${esc(ab.cost)}</span>` : ''}</div>`
          : `<div class="flex justify-between items-center"><span class="loadout-option-name">${on ? '✓ ' : ''}${esc(ab.name)}</span>${ab.cost ? `<span class="loadout-option-cost">${esc(ab.cost)}</span>` : ''}</div>`;
        return `<div class="loadout-option ${single ? 'loadout-radio-opt' : ''} ${on ? 'selected' : ''} ${locked ? 'row-disabled' : ''}" onclick="${click}">
          ${head}
          ${ab.effect ? `<div class="loadout-option-desc">${linkKeywords(ab.effect)}</div>` : ''}
        </div>`;
      }).join('');
    }

    // Famous admirals fly their own flagship (shown as a ship card); Generic and
    // Faction admirals instead lead from one of the fleet's Capital ships.
    const fs = admiralFlagship(a);
    let assignHtml;
    if (fs) {
      assignHtml = flagshipShipCard(fs);
    } else {
      const caps = capitalShipGroups();
      assignHtml = `<div class="section-header">Assigned to</div>`;
      if (caps.length) {
        assignHtml += `<div class="loadout-section">` +
          `<div class="loadout-option loadout-radio-opt ${!a.assignedGroupId ? 'selected' : ''}" onclick="App.assignAdmiral('')">
            <div class="loadout-radio-row"><span class="loadout-radio-dot"></span><span class="loadout-option-name">Unassigned</span></div></div>` +
          caps.map(c => `<div class="loadout-option loadout-radio-opt ${a.assignedGroupId === c.id ? 'selected' : ''}" onclick="App.assignAdmiral('${c.id}')">
            <div class="loadout-radio-row"><span class="loadout-radio-dot"></span><span class="loadout-option-name">${esc(c.name)}</span></div></div>`).join('') +
          `</div>`;
      } else {
        assignHtml += `<div class="empty-state-sm">No Capital ships (Medium+) to assign to yet.</div>`;
      }
    }

    document.getElementById('admiral-detail-content').innerHTML = `
      <div class="detail-header">
        ${admiralThumb(f.faction, a.level, art, true)}
        <div style="flex:1;margin-left:var(--sp-m)">
          <div class="detail-name">${esc(a.name)}</div>
          <div class="detail-type">Level ${admiralEffectiveLevel(activeFleet, a) || '?'}${commandShipBonusFor(activeFleet, a) ? `, Lv${a.level} +${commandShipBonusFor(activeFleet, a)} Command Ship` : ''}${a.shipName ? ', ' + esc(a.shipName) : ''}</div>
        </div>
        <div class="pts-badge-lg"><div class="pts-badge-value">${a.points}</div><div class="pts-badge-label">Points</div></div>
      </div>
      ${assignHtml}
      ${abilitiesHtml}
      <div style="padding:var(--sp-l)">
        <button class="btn btn-ghost btn-block" onclick="App.removeActiveAdmiral()" style="color:var(--danger);border-color:var(--danger)">Remove Admiral</button>
      </div>
    `;
    updateAppBar('screen-admiral-detail');
  }
  function toggleAdmiralAbility(name) {
    const a = activeFleet.admirals[activeAdmiralIdx];
    const info = getAdmiralInfo(a);
    if (!info) return;
    if (!Array.isArray(a.selectedAbilities)) a.selectedAbilities = [];
    const pos = a.selectedAbilities.indexOf(name);
    if (pos >= 0) a.selectedAbilities.splice(pos, 1);   // tap a checked one to uncheck
    else if (info.picks === 1) a.selectedAbilities = [name];   // tap switches
    else if (a.selectedAbilities.length >= info.picks) { a.selectedAbilities.shift(); a.selectedAbilities.push(name); } // swap oldest at cap
    else a.selectedAbilities.push(name);
    activeFleet.updatedAt = Date.now();
    saveFleets();
    // Re-render whichever surface is showing the picker.
    if (document.getElementById('modal-abilities').classList.contains('active')) renderAbilityModalBody(activeAdmiralIdx);
    else renderAdmiralDetail();
  }

  // Ability picker that pops up when you add an admiral (mirrors desktop).
  function renderAbilityModalBody(idx) {
    const a = activeFleet.admirals[idx];
    if (!a) return;
    const info = getAdmiralInfo(a);
    if (!info) return;
    const sel = Array.isArray(a.selectedAbilities) ? a.selectedAbilities : [];
    const remaining = info.picks - sel.length;
    document.getElementById('abilities-modal-title').textContent = `${a.name}, choose ${info.picks}`;
    const head = (ab, extra) => `<div class="ability-pick-head"><span class="ability-pick-name">${esc(ab.name)}</span>${extra}${ab.cost ? `<span class="ability-pick-cost">${esc(ab.cost)}</span>` : ''}</div>`;
    let html = '';
    // Innate abilities — always on, so no radio; an "Always" tag instead.
    if (info.innate && info.innate.length) {
      html += info.innate.map(ab => `<div class="ability-row ability-row-innate">
        ${head(ab, '<span class="ability-always">Always</span>')}
        ${ab.effect ? `<div class="ability-pick-effect">${linkKeywords(ab.effect)}</div>` : ''}
      </div>`).join('');
    }
    // The choosable table — radio-style rows. Keywords in the effect are tappable.
    html += info.table.map(ab => {
      const on = sel.includes(ab.name);
      return `<div class="ability-row ability-pick ${on ? 'selected' : ''}" onclick="App.toggleAdmiralAbility('${ab.name.replace(/'/g, "\\'")}')">
        <span class="ability-check">${on ? CHECK_SVG : ''}</span>
        <div class="ability-pick-body">
          ${head(ab, '')}
          ${ab.effect ? `<div class="ability-pick-effect">${linkKeywords(ab.effect)}</div>` : ''}
        </div>
      </div>`;
    }).join('');
    document.getElementById('abilities-modal-body').innerHTML = html;
  }
  function openAbilityModal(idx) {
    activeAdmiralIdx = idx;
    renderAbilityModalBody(idx);
    document.getElementById('modal-abilities').classList.add('active');
    syncBackGuard();
  }
  function closeAbilityModal() {
    document.getElementById('modal-abilities').classList.remove('active');
    syncBackGuard();
  }
  function assignAdmiral(groupId) {
    const a = activeFleet.admirals[activeAdmiralIdx];
    a.assignedGroupId = groupId || null;
    activeFleet.updatedAt = Date.now();
    saveFleets();
    renderAdmiralDetail();
  }
  function removeActiveAdmiral() {
    activeFleet.admirals.splice(activeAdmiralIdx, 1);
    activeAdmiralIdx = -1;
    activeFleet.updatedAt = Date.now();
    saveFleets();
    goBack();
  }

  /* ── Screen: Station Picker ────────────────────────────── */
  function openStation() { if (activeFleet) navigate('screen-station'); }
  function renderStationPicker() {
    const f = activeFleet;
    const faction = FACTIONS[f.faction];
    const stations = faction.spaceStations || [];
    const el = document.getElementById('station-list');
    if (!stations.length) {
      el.innerHTML = `<div class="empty-state-sm">No space stations available for this faction.</div>`;
      return;
    }
    el.innerHTML = stations.map(s => stationRowHtml(s, f.faction, `App.addStation('${s.id}')`)).join('');
  }
  // One station row (the station picker's, reused by the Unit Reference).
  function stationRowHtml(s, factionKey, onclick) {
      const st = s.stats || {};
      const art = stationArtPath(factionKey, s);
      return `<div class="list-row" onclick="${onclick}">
        ${art ? `<div class="ship-thumb"><img src="${thumbUrl(art)}" alt="" loading="lazy"></div>` : '<div class="ship-thumb"></div>'}
        <div class="list-row-content">
          <div class="flex justify-between items-center">
            <span class="list-row-title">${esc(s.name)}</span>
            <span class="list-row-pts">${s.cost} pts</span>
          </div>
          <div class="list-row-sub">Hull ${st.hull || '?'}, ES ${st.es || '-'}, KS ${st.ks || '-'}</div>
        </div>
      </div>`;
  }
  function addStation(stationId) {
    const f = activeFleet;
    const faction = FACTIONS[f.faction];
    const s = (faction.spaceStations || []).find(x => x.id === stationId);
    if (!s) return;
    f.spaceStation = { name: s.name, baseCost: s.cost, cost: s.cost, stationKey: s.id, systems: [] };
    f.updatedAt = Date.now();
    saveFleets();
    navigate('screen-station-detail');
  }
  function openStationDetail() { if (activeFleet && activeFleet.spaceStation) navigate('screen-station-detail'); }
  function removeStationPrompt() {
    showActionSheet([{ icon: 'delete', label: `Remove ${activeFleet.spaceStation.name}`, danger: true, action: () => {
      activeFleet.spaceStation = null;
      activeFleet.updatedAt = Date.now();
      saveFleets();
      goBack();
      renderFleetDetail();
      updateAppBar('screen-fleet-detail');
    } }]);
  }

  /* ── Station hardpoints (Fleet_Space_Stations_261104) ───────
     STATION_ARMAMENTS comes from fleet-index. Generic Small/Medium/Large:
     armaments up to 1/2/3, Features they must take 0/3/4, upgrades 1/1/2 where
     an upgrade may be one more Feature. Faction stations buy Features per their
     featurePicks {required, optional}; with none they are fixed. */
  function findStationDef(factionKey, station) {
    const fac = FACTIONS[factionKey];
    if (!fac) return null;
    return (fac.spaceStations || []).find(x => x.id === station.stationKey || x.name === station.name) || null;
  }
  function stationArmamentSpec(station, factionKey) {
    const SA = STATION_ARMAMENTS;
    if (!SA || !station) return null;
    const all = SA.options || [];
    const armMax = (SA.armamentMaxBySize || {})[station.name];
    if (armMax != null) {
      return { generic: true, armMax, featReq: (SA.featuresRequiredBySize || {})[station.name] || 0, featOpt: 0,
        upgradeCap: (SA.upgradeCapBySize || {})[station.name] || 0, options: all };
    }
    const fk = factionKey || (activeFleet && activeFleet.faction);
    const fp = station.featurePicks || ((fk && findStationDef(fk, station)) || {}).featurePicks;
    if (!fp || !(fp.required || fp.optional)) return null;   // fixed, no picker
    return { generic: false, armMax: 0, featReq: fp.required || 0, featOpt: fp.optional || 0, upgradeCap: 0,
      options: all.filter(o => o.category === 'Features') };
  }
  function stationOpt(name) { return (STATION_ARMAMENTS && STATION_ARMAMENTS.options || []).find(o => o.name === name) || null; }
  function recalcStation(factionKey, station) {
    const def = findStationDef(factionKey, station);
    const base = def ? def.cost : (station.baseCost != null ? station.baseCost : station.cost || 0);
    station.baseCost = base;
    station.cost = base + (station.systems || []).reduce((t, n) => t + (stationOpt(n)?.cost || 0), 0);
  }
  // Features past the station's own picks spend an upgrade slot (generic stations).
  function summariseStation(station, spec) {
    const counts = {}; let armTotal = 0, upgTotal = 0, featTotal = 0, structs = 0, exclusive = false;
    (station.systems || []).forEach(n => {
      counts[n] = (counts[n] || 0) + 1;
      const o = stationOpt(n);
      if (!o) return;
      if (o.category === 'Upgrades') upgTotal++;
      else if (o.category === 'Features') featTotal++;
      else { armTotal++; if (o.category === 'Structures') { structs++; if (o.exclusiveStructure) exclusive = true; } }
    });
    const extraFeat = spec ? Math.max(0, featTotal - spec.featReq - spec.featOpt) : 0;
    return { counts, armTotal, upgTotal, featTotal, structs, exclusive, upgUsed: upgTotal + extraFeat };
  }
  function canAddStationOption(station, opt, spec) {
    const s = summariseStation(station, spec);
    if (opt.category === 'Upgrades') return s.upgUsed < spec.upgradeCap;
    if (opt.category === 'Features') return s.featTotal < spec.featReq + spec.featOpt || s.upgUsed < spec.upgradeCap;
    if (opt.oncePerStation && (s.counts[opt.name] || 0) >= 1) return false;
    if (opt.category === 'Structures' && (s.exclusive || (opt.exclusiveStructure && s.structs > 0))) return false;
    return s.armTotal < spec.armMax;
  }
  // What a station's picks stand at: Features 2 / 3, Armaments 1 / 2, Upgrades 0 / 1.
  // readOnly gives the limits alone: Features 3, Armaments up to 2.
  function stationPickLine(station, spec, readOnly) {
    const s = summariseStation(readOnly ? { systems: [] } : station, spec);
    const parts = [];
    const featCap = spec.featReq + spec.featOpt;
    const featLimit = spec.featReq ? spec.featReq + (spec.featOpt ? ` plus up to ${spec.featOpt}` : '') : `up to ${spec.featOpt}`;
    if (featCap) parts.push(['Features', Math.min(s.featTotal, featCap), featCap, featLimit]);
    if (spec.armMax) parts.push(['Armaments', s.armTotal, spec.armMax, `up to ${spec.armMax}`]);
    if (spec.upgradeCap) parts.push(['Upgrades', s.upgUsed, spec.upgradeCap, `up to ${spec.upgradeCap}`]);
    return parts.map(([label, have, of, limit]) => readOnly ? `${label} ${limit}` : `${label} ${have} / ${of}`).join(', ');
  }
  function addStationSystem(name) {
    const f = activeFleet; const st = f && f.spaceStation; if (!st) return;
    const spec = stationArmamentSpec(st); const opt = stationOpt(name);
    if (!spec || !opt || !canAddStationOption(st, opt, spec)) return;
    st.systems = st.systems || []; st.systems.push(name);
    recalcStation(f.faction, st);
    f.updatedAt = Date.now(); saveFleets(); haptic(HAPTIC.tick);
    renderStationDetail(); updateAppBar('screen-station-detail');
  }
  function removeStationSystem(name) {
    const f = activeFleet; const st = f && f.spaceStation; if (!st || !st.systems) return;
    const i = st.systems.lastIndexOf(name); if (i < 0) return;
    st.systems.splice(i, 1);
    recalcStation(f.faction, st);
    f.updatedAt = Date.now(); saveFleets(); haptic(HAPTIC.tick);
    renderStationDetail(); updateAppBar('screen-station-detail');
  }

  // `readOnly` = { faction } lists the armaments for the Unit Reference.
  function renderStationArmamentPicker(station, spec, readOnly) {
    const { counts, featTotal } = summariseStation(readOnly ? { systems: [] } : station, spec);
    const complete = featTotal >= spec.featReq;
    const byCat = {};
    spec.options.forEach(o => { (byCat[o.category] = byCat[o.category] || []).push(o); });
    const cats = Object.keys(byCat);
    const stationStepper = (o, c, canAdd) => readOnly ? '' : `<div class="sys-option-controls">
              <button class="counter-btn" onclick="App.removeStationSystem('${o.name.replace(/'/g, "\\'")}')" ${c <= 0 ? 'disabled' : ''}>&minus;</button>
              <span class="sys-option-count">${c}</span>
              <button class="counter-btn" onclick="App.addStationSystem('${o.name.replace(/'/g, "\\'")}')" ${canAdd ? '' : 'disabled'}>+</button>
            </div>`;
    const optsHtml = cats.map(cat => {
      const opts = byCat[cat];
      // Weapon armaments share ONE table (single header), each weapon a row with
      // its stats, then a compact cost + stepper line — mirrors desktop, no
      // repeated per-weapon ship card per option.
      const isWeaponCat = opts.every(o => o.weapons && o.weapons.length);
      if (isWeaponCat) {
        const rows = opts.map(o => {
          const c = counts[o.name] || 0;
          const canAdd = canAddStationOption(station, o, spec);
          const w = o.weapons[0];
          const t = (w.type || '').toUpperCase();
          const tc = t === 'K' ? 'weapon-type-k' : t === 'E' ? 'weapon-type-e' : t === 'C' ? 'weapon-type-c' : '';
          const dmg = `${w.damage || ''}${t ? `<span class="${tc}" style="margin-left:2px;font-size:12px">${t}</span>` : ''}`;
          const star = o.oncePerStation ? ' <span class="ship-tag">1×</span>' : '';
          return `<div class="weapon-row station-arm-row ${c > 0 ? 'selected' : ''}">
            <div class="weapon-name">${esc(o.name)}${star}</div>
            <div class="weapon-val">${esc(w.lock || '')}</div>
            <div class="weapon-val">${esc(w.attack || '')}</div>
            <div class="weapon-val">${dmg}</div>
            <div class="weapon-val weapon-arc">${arcCell(w.arc)}</div>
          </div>
          <div class="station-arm-ctrl">
            <span class="station-arm-special">${w.special && w.special !== '-' ? renderSpecialChips(w.special) : ''}</span>
            <span class="loadout-option-cost">${o.cost ? '+' + o.cost : '0'} pts</span>
            ${stationStepper(o, c, canAdd)}
          </div>`;
        }).join('');
        return `<div class="sys-cat-label">${esc(cat)}</div>
          <div class="weapon-table station-arm-table">
            <div class="weapon-row weapon-row-header">
              <div class="weapon-name">Weapon</div><div class="weapon-val">Lk</div><div class="weapon-val">At</div><div class="weapon-val">Dm</div><div class="weapon-val">Arc</div>
            </div>
            ${rows}
          </div>`;
      }
      // Non-weapon categories (launch modules, structures): keep the per-option
      // card with its launch table or effect line.
      return `
      <div class="sys-cat-label">${esc(cat)}</div>
      ${opts.map(o => {
        const c = counts[o.name] || 0;
        const canAdd = canAddStationOption(station, o, spec);
        // A mixed category (e.g. Upgrades) can still hold a weapon-bearing option
        // like Defence Grid — keep showing its ship card here.
        const sheet = (o.weapons && o.weapons.length) ? optionWeaponSheet(o.weapons)
          : (o.loads && o.loads.length) ? buildLaunchTable(readOnly ? readOnly.faction : activeFleet.faction, o.loads)
          : (o.effect ? `<div class="loadout-option-desc">${linkKeywords(o.effect)}</div>` : '');
        return `<div class="sys-option ${c > 0 ? 'selected' : ''}">
          <div class="sys-option-row">
            ${stationOptThumb(o.name)}
            <div class="sys-option-main">
              <div class="flex justify-between items-center">
                <span class="loadout-option-name">${esc(o.name)}${o.oncePerStation ? ' <span class="ship-tag">1×</span>' : ''}</span>
                <span class="loadout-option-cost">${o.cost ? '+' + o.cost : '0'} pts</span>
              </div>
            </div>
            ${stationStepper(o, c, canAdd)}
          </div>
          ${sheet}
        </div>`;
      }).join('')}
    `;
    }).join('');
    return `<div class="loadout-section">
      <div class="section-header" style="padding:0 0 var(--sp-xs)">
        Modules
        <span class="sys-total ${readOnly || complete ? 'ok' : 'incomplete'}">${stationPickLine(station, spec, readOnly)}</span>
      </div>
      ${optsHtml}
    </div>`;
  }

  function renderStationDetail() {
    const f = activeFleet; const st = f && f.spaceStation;
    const el = document.getElementById('station-detail-content');
    if (!el) return;
    if (!st) { el.innerHTML = ''; return; }
    recalcStation(f.faction, st);
    el.innerHTML = stationBodyHtml(f.faction, st, findStationDef(f.faction, st)) + `
      <button class="btn btn-ghost btn-block" onclick="App.removeStationPrompt()" style="color:var(--danger);border-color:var(--danger);margin-top:var(--sp-m)">Remove Station</button>`;
  }

  // A station's ship card: stats, weapons (its own and its chosen upgrades'),
  // launch, station rules and armaments. `readOnly` = { faction } for the Unit
  // Reference, which also spells out the station's special rules.
  function stationBodyHtml(fk, st, def, readOnly) {
    const stats = (def && def.stats) || {};
    const art = stationArtPath(fk, st);
    const spec = stationArmamentSpec(st, fk);

    const statDefs = [
      { key: 'scan', label: 'Scan', val: stats.scan },
      { key: 'sig', label: 'Sig', val: stats.sig },
      { key: 'hull', label: 'Hull', val: stats.hull },
      { key: 'es', label: 'ES', val: stats.es },
      { key: 'ks', label: 'KS', val: stats.ks }
    ].filter(s => s.val != null && s.val !== '-' && s.val !== '');
    const statGrid = statDefs.length ? statGridMobile(statDefs, false) : '';

    const weapons = (def && def.weapons) || [];
    const weaponSheet = weapons.length ? optionWeaponSheet(weapons) : '';
    // Weapons added by the selected upgrade (e.g. Defence Grid).
    let upgradeWeaponSheet = '';
    if (spec && st.systems) {
      const upgradeWpns = [];
      st.systems.forEach(name => {
        const opt = spec.options.find(o => o.name === name);
        if (opt && opt.weapons && opt.weapons.length) upgradeWpns.push(...opt.weapons);
      });
      if (upgradeWpns.length) upgradeWeaponSheet = optionWeaponSheet(upgradeWpns);
    }
    // Launch assets as the full ship-style table (parity with desktop + ships).
    const loadsHtml = def ? renderLaunchTable(fk, def) : '';
    const rules = (def && def.stationRules) || [];
    const rulesHtml = rules.length ? `<div class="loadout-section"><div class="section-header" style="padding:0 0 var(--sp-xs)">Station Rules</div>${rules.map(r => `<div class="rule-card"><div class="rule-card-name">${esc(r.name)}</div><div class="rule-card-text">${linkKeywords(r.effect || '')}</div></div>`).join('')}</div>` : '';
    const picker = spec ? renderStationArmamentPicker(st, spec, readOnly) : '';
    const special = readOnly ? ((def && def.specialRules) || []).filter(r => r && r.name).map(r => {
      const d = r.description || lookupRule(r.name).description;
      return `<div class="rule-card"><div class="rule-card-name">${esc(r.name)}</div>${d ? `<div class="rule-card-text">${ruleHtml(d)}</div>` : ''}</div>`;
    }).join('') : '';

    return `
      <div class="section-header">${esc(st.name)}, ${st.cost} pts</div>
      ${art ? `<div class="ship-art-hero">${shopLinkImg(st.name, `<img src="${art}" alt="${esc(st.name)}" loading="lazy">`, def)}</div>` : ''}
      ${statGrid}
      ${weaponSheet}
      ${upgradeWeaponSheet}
      ${loadsHtml}
      ${special}
      ${rulesHtml}
      ${picker}`;
  }

  /* ── Shared row / card pieces ──────────────────────────── */
  // Famous admirals as picker pseudo-groups (their flagship sorted by its class).
  function famousPseudoGroups(faction) {
    return ((faction && faction.admirals) || []).filter(a => a.isFamous && a.flagship).map(a => ({
      id: a.id, category: a.flagship.category || 'medium', _famous: true,
      _art: admiralArtPath(a.name) || shipArtPath(a.flagship.name),
      _flagship: a.flagship.name, _level: a.level,
      ship: Object.assign({}, a.flagship, { name: a.name, cost: a.cost + a.flagship.cost, _famous: true })
    }));
  }
  // One admiral Ability as a rule card (admiral screen and Unit Reference).
  function abilityCardHtml(ab) {
    return `<div class="rule-card">
      <div class="flex justify-between items-center">
        <div class="rule-card-name">${esc(ab.name)}</div>
        ${ab.cost ? `<span class="loadout-option-cost">${esc(ab.cost)}</span>` : ''}
      </div>
      ${ab.effect ? `<div class="rule-card-text">${linkKeywords(ab.effect)}</div>` : ''}
    </div>`;
  }
  // A loadout option's own weapon or launch table.
  function loadoutOptionSheet(opt, factionKey) {
    return opt.weapons?.length ? optionWeaponSheet(opt.weapons)
      : (opt.loads?.length ? buildLaunchTable(factionKey, opt.loads) : '');
  }
  // One Deployable Feature with its stats, weapons, launch and full rules. A
  // radio row in the group screen; `readOnly` drops the radio for the Unit Reference.
  function featureOptionHtml(ft, slot, sel, readOnly) {
    const stat = (ft.features && ft.features[0]) ? ft.features[0] : null;
    const detail = stat ? `ES ${stat.es || '-'}, KS ${stat.ks || '-'}${stat.hull ? ', Hull ' + stat.hull : ''}${stat.special && stat.special !== '-' ? ', ' + stat.special : ''}` : '';
    // Show every option's full rules inline so they can be compared before picking.
    const rulesHtml = (ft.rules || []).map(r =>
      `<div class="feature-rule">${r.description ? `<b>${esc(r.name)}:</b> ${ruleHtml(r.description)}` : `<b>${esc(r.name)}</b>`}</div>`
    ).join('');
    // Feature weapons (e.g. Skybane Halo's Skybane Oculus Array) fire by Scan, not Arc.
    const weaponsHtml = (ft.weapons || []).map(w =>
      `<div class="feature-rule">${esc(w.name)}: ${w.scan ? `Scan ${esc(w.scan)}, ` : ''}Att ${esc(w.attack)}, Lock ${esc(w.lock)}, Dmg ${esc(w.damage)} ${esc(w.type || '')}${w.special && w.special !== '-' ? ' ' + renderSpecialChips(w.special) : ''}</div>`
    ).join('');
    // A feature can also carry a launch bay (the Resistance ICBM Silo
    // launches Bombardment Torpedoes, Launch 2, Limited-6).
    const loadsHtml = (ft.loads || []).map(l =>
      `<div class="feature-rule">Launch ${esc(String(l.launch))} ${esc(String(l.name))}${l.special && l.special !== '-' ? ' ' + renderSpecialChips(l.special) : ''}</div>`
    ).join('');
    const art = featureArtPath(ft.name);
    return `<div class="loadout-option${readOnly ? '' : ` loadout-radio-opt ${sel ? 'selected' : ''}`}"${readOnly ? '' : ` onclick="App.selectFeature('${ft.name.replace(/'/g, "\\'")}',${slot})"`}>
      <div class="loadout-radio-row">
        ${readOnly ? '' : '<span class="loadout-radio-dot"></span>'}
        ${art ? `<img class="feature-opt-art" src="${art}" alt="" loading="lazy" onerror="this.remove()">` : ''}
        <span class="loadout-option-name" style="flex:1">${esc(ft.name)}</span>
        <span class="loadout-option-cost">${ft.cost ? '+' + ft.cost + 'pts' : 'Free'}</span>
      </div>
      ${detail ? `<div class="loadout-option-desc">${esc(detail)}</div>` : ''}
      ${weaponsHtml}
      ${loadsHtml}
      ${rulesHtml}
    </div>`;
  }

  /* ── Unit Reference ────────────────────────────────────── */
  // The desktop #units screen on a phone: every ship a faction fields, without a
  // fleet. Rows are the ship picker's rows, a ship opens flagshipShipCard (the
  // read-only ship card the admiral screen already uses) with every option it
  // could take, and the PDF is built from the fleet sheet's print tables. Slugs
  // are made in the same order as desktop, so a #units/<faction>/<ship> link
  // opens the same ship on either.
  let unitsM = { faction: 'ucm', search: '', cat: 'all' };
  let unitM = null;   // { faction, slug } of the open ship card
  const UNIT_SCREENS = new Set(['screen-units', 'screen-unit-detail']);
  const UNIT_CAT_ORDER_M = [...CATEGORY_ORDER, 'station'];
  const unitSlugM = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const unitCatLabelM = c => c === 'station' ? 'Space Stations' : (CATEGORY_LABELS[c] || c);

  function unitEntriesM(fk) {
    const f = FACTIONS[fk];
    if (!f) return [];
    const out = [], used = new Set();
    const slugFor = (name, alt) => {
      let s = unitSlugM(name);
      if (used.has(s)) s = unitSlugM(name + ' ' + alt);
      const base = s;
      for (let n = 2; used.has(s); n++) s = `${base}-${n}`;
      used.add(s);
      return s;
    };
    CATEGORY_ORDER.forEach(cat => (f.groups || []).filter(g => (g.category || 'medium') === cat)
      .forEach(g => out.push({ kind: 'ship', g, category: cat, slug: slugFor(g.ship.name, 'ship') })));
    famousPseudoGroups(f).forEach(g => out.push({ kind: 'famous', g, category: g.category, slug: slugFor(g.ship.name, 'flagship') }));
    (f.spaceStations || []).forEach(s => out.push({ kind: 'station', s, category: 'station', slug: slugFor(s.name, 'station') }));
    return out;
  }
  const unitPtsM = e => e.kind === 'station' ? (e.s.cost || 0) : (e.g.ship.cost || 0);
  function unitHayM(e) {
    const d = e.kind === 'station' ? e.s : e.g.ship;
    const bits = [d.name, e.g && e.g._flagship, d.namesake, (d.stats || {}).special,
      ...(d.specialRules || []).map(r => r.name), ...(d.stationRules || []).map(r => r.name)];
    const wpn = w => bits.push(w.name, w.special);
    (d.weapons || []).forEach(wpn);
    (d.loads || []).forEach(l => bits.push(l.name, l.special));
    (d.loadoutOptions || []).forEach(lo => {
      bits.push(lo.name);
      (lo.options || []).forEach(o => { bits.push(o.name, ...(o.gainRules || [])); (o.weapons || []).forEach(wpn); });
    });
    return bits.filter(Boolean).join(' ').toLowerCase();
  }
  function unitsFilteredM(fk) {
    const q = unitsM.search.trim().toLowerCase();
    const name = e => (e.kind === 'station' ? e.s.name : e.g.ship.name) || '';
    return unitEntriesM(fk)
      .filter(e => (unitsM.cat === 'all' || e.category === unitsM.cat) && (!q || unitHayM(e).includes(q)))
      .sort((a, b) => UNIT_CAT_ORDER_M.indexOf(a.category) - UNIT_CAT_ORDER_M.indexOf(b.category)
        || unitPtsM(a) - unitPtsM(b) || name(a).localeCompare(name(b)));
  }

  async function renderUnitsM() {
    const fk = unitsM.faction;
    const chips = document.getElementById('units-chips');
    const listEl = document.getElementById('units-list');
    if (!chips || !listEl) return;
    if (!FACTIONS[fk]) {
      await ensureFaction(fk);
      if (unitsM.faction !== fk) return;
    }
    const all = unitEntriesM(fk);
    const cats = UNIT_CAT_ORDER_M.filter(c => all.some(e => e.category === c));
    const order = Object.keys(FACTION_FILES).sort((a, b) => (FACTION_INFO[a]?.order || 99) - (FACTION_INFO[b]?.order || 99));
    chips.innerHTML = `
      <div class="filter-row">${order.map(k => `<button class="chip ${k === fk ? 'active' : ''}" aria-pressed="${k === fk}" onclick="App.unitsFactionM('${k}')">${FACTION_ICONS[k] ? `<img src="${FACTION_ICONS[k]}" alt="">` : ''}${esc(FACTION_INFO[k]?.name || k)}</button>`).join('')}</div>
      <div class="filter-row">${['all', ...cats].map(c => `<button class="chip ${unitsM.cat === c ? 'active' : ''}" aria-pressed="${unitsM.cat === c}" onclick="App.unitsCatM('${c}')">${c === 'all' ? 'All' : esc(unitCatLabelM(c))}</button>`).join('')}</div>`;
    const list = unitsFilteredM(fk);
    const html = cats.map(cat => {
      const inCat = list.filter(e => e.category === cat);
      if (!inCat.length) return '';
      return `<div class="section-header">${esc(unitCatLabelM(cat))}</div>` + inCat.map(e => e.kind === 'station'
        ? stationRowHtml(e.s, fk, `App.openUnitM('${esc(e.slug)}')`)
        : pickerRowHtml(e.g, fk, { slug: e.slug })).join('');
    }).join('');
    listEl.innerHTML = html || `<div class="empty-state-sm">No ships match “${esc(unitsM.search)}”.</div>`;
    const input = document.getElementById('units-search');
    if (input && input.value !== unitsM.search) input.value = unitsM.search;
  }

  function openUnitM(slug) {
    unitM = { faction: unitsM.faction, slug };
    navigate('screen-unit-detail');
  }

  function renderUnitDetailM() {
    const el = document.getElementById('unit-detail-content');
    if (!el || !unitM) return;
    const fk = unitM.faction;
    const e = unitEntriesM(fk).find(x => x.slug === unitM.slug);
    if (!e) { el.innerHTML = ''; return; }
    if (e.kind === 'station') {
      el.innerHTML = stationBodyHtml(fk, e.s, e.s, { faction: fk });
      return;
    }
    // A flagship is its admiral's own profile, never the line ship of its class.
    const admiral = e.kind === 'famous' ? findFamousAdmiral(fk, e.g.id) : null;
    const ship = Object.assign({}, admiral ? admiral.flagship : e.g.ship, { category: e.category });
    const st = ship.stats || {};
    const tags = [ship.isUnique ? 'Unique' : ship.isRare ? 'Rare' : '', ship.additional ? 'Misc' : ''].filter(Boolean)
      .map(t => ` <span class="ship-tag">${t}</span>`).join('');
    const head = `${!admiral && st.g ? `, Group ${esc(st.g)}` : ''}${tags}`;
    const adm = admiral ? `<div class="detail-header">
        ${admiralThumb(fk, admiral.level, admiralArtPath(admiral.name), true)}
        <div style="flex:1;margin-left:var(--sp-m)">
          <div class="detail-name">${esc(admiral.name)}</div>
          <div class="detail-type">Level ${esc(admiral.level)}</div>
        </div>
        <div class="pts-badge-lg"><div class="pts-badge-value">${(admiral.cost || 0) + (admiral.flagship.cost || 0)}</div><div class="pts-badge-label">Points</div></div>
      </div>
      ${(admiral.abilities || []).length ? `<div class="section-header">Ability</div>${admiral.abilities.map(abilityCardHtml).join('')}` : ''}
      ${admiral.abilityPicks ? `<div class="section-header">Abilities Table, choose ${esc(admiral.abilityPicks)}</div>` : ''}` : '';
    const loadouts = (ship.loadoutOptions || []).length ? `<div class="loadout-section">
        <div class="section-header" style="padding:0 0 var(--sp-s)">Loadout</div>
        ${ship.loadoutOptions.map(lo => `<div class="loadout-group-label">${esc(lo.name || 'Option')}</div>
          ${(lo.options || []).map(opt => {
            const redundant = opt.weapons?.length && opt.weapons.every(w => w.name === opt.name);
            return `<div class="loadout-option">
              <div class="loadout-radio-row">
                <span class="loadout-option-name">${redundant ? '' : esc(opt.name)}</span>
                <span class="loadout-option-cost">${opt.cost ? '+' + opt.cost + 'pts' : 'Free'}</span>
              </div>
              ${loadoutOptionSheet(opt, fk)}
              ${opt.gainRules?.length ? `<div class="weapon-special">${renderSpecialChips(opt.gainRules.join(', '))}</div>` : ''}
            </div>`;
          }).join('')}`).join('')}
      </div>` : '';
    const sysList = systemsListFor(ship, fk);
    const systems = sysList && ship.systemSelection ? renderSystemsPicker(fk, ship, { systems: [] }, sysList, ship.systemSelection, true) : '';
    const features = isFeatureCarrier(ship) && factionFeatures(fk).length
      ? `<div class="loadout-section"><div class="section-header" style="padding:0 0 var(--sp-s)">Deployable Features</div>${factionFeatures(fk).map(ft => featureOptionHtml(ft, 0, false, true)).join('')}</div>`
      : '';
    const shipRules = ship.rulesText ? `<div class="rule-card"><div class="rule-card-name">Ship Rules</div><div class="rule-card-text">${esc(ship.rulesText)}</div></div>` : '';
    el.innerHTML = adm + flagshipShipCard(ship, fk, head, `${loadouts}${systems}${features}${shipRules}${renderShipModels(ship)}`);
  }

  function unitsFactionM(k) { unitsM = { faction: k, search: '', cat: 'all' }; renderUnitsM(); }
  function unitsCatM(c) { unitsM.cat = c; renderUnitsM(); }
  function unitsSearchM(v) { unitsM.search = v || ''; renderUnitsM(); }

  // The whole faction as a PDF, from the fleet sheet's print tables (the desktop
  // Unit Reference prints the same content). What is on screen is what prints.
  function buildUnitsPrintSheet() {
    const fk = unitsM.faction;
    const f = FACTIONS[fk];
    const root = document.getElementById('print-root');
    if (!f || !root) { clearPrintSheet(); return; }
    const usedRules = new Map();
    const collectRule = name => {
      if (!name || usedRules.has(name)) return;
      const r = lookupRule(name);
      if (r.description) usedRules.set(name, r.description);
    };
    const addRuleText = (name, description) => { if (name && description && !usedRules.has(name)) usedRules.set(name, description); };
    const ruleSecHtml = name => { const sec = lookupRule(name).section; return sec ? ` <span class="pr-rule-sec">${esc(sec)}</span>` : ''; };
    const collectSpecial = s => String(s || '').split(',').map(t => t.trim()).filter(t => t && t !== '-').forEach(collectRule);
    const laMap = getLaunchAssetMap(fk);
    const cost = c => c > 0 ? `+${c} pts` : c < 0 ? `${c} pts` : 'free';
    const loadText = l => `Launch ${l.name} (${l.launch}${l.special && l.special !== '-' ? ', ' + l.special : ''})`;
    const statCells = st => [['Scan', 'scan'], ['Sig', 'sig'], ['Thrust', 'thrust'], ['Hull', 'hull'], ['ES', 'es'], ['KS', 'ks'], ['BS', 'bs'], ['Group', 'g']]
      .filter(([, k]) => st[k] != null && st[k] !== '-' && st[k] !== '')
      .map(([lab, k]) => `<span class="pr-stat"><b>${lab}</b> ${esc(st[k])}</span>`).join('');
    const lists = new Set();
    let carriers = false, generic = false;

    const card = e => {
      if (e.kind === 'station') {
        const s = e.s;
        const spec = stationArmamentSpec(s);
        if (spec) generic = true;
        (s.specialRules || []).forEach(r => addRuleText(r.name, r.description || lookupRule(r.name).description));
        (s.stationRules || []).forEach(r => addRuleText(r.name, r.effect));
        const names = [...(s.specialRules || []), ...(s.stationRules || [])].map(r => r.name).filter(Boolean);
        return `<div class="pr-group">
          <div class="pr-group-head"><span class="pr-group-name">${esc(s.name)} <span class="pr-ton">Space Station</span></span><span class="pr-group-pts">${esc(s.cost || 0)} pts</span></div>
          <div class="pr-stats">${statCells(s.stats || {})}</div>
          ${printWeaponTable((s.weapons || []).map(w => ({ ...w })), collectRule)}
          ${printLaunchTable(laMap, s.loads || [], collectRule)}
          ${names.length ? `<div class="pr-rules-line"><b>Special:</b> ${names.map(esc).join(', ')}</div>` : ''}
          ${spec ? `<div class="pr-opts"><b>Modules:</b> ${esc(stationPickLine(s, spec, true))}</div>` : ''}
        </div>`;
      }
      const admiral = e.kind === 'famous' ? findFamousAdmiral(fk, e.g.id) : null;
      const db = admiral ? admiral.flagship : e.g.ship;
      const st = db.stats || {};
      const wlist = (db.weapons || []).map(w => ({ ...w }));
      const lines = (db.loadoutOptions || []).map(lo => {
        const parts = (lo.options || []).map(o => {
          (o.weapons || []).forEach(w => wlist.push({ ...w, name: `${w.name} (${lo.name}, ${cost(o.cost)})` }));
          (o.gainRules || []).forEach(collectRule);
          (o.loads || []).forEach(l => collectSpecial(l.special));
          const extra = [...(o.gainRules || []), ...(o.loads || []).map(loadText)];
          return esc(`${o.name} (${cost(o.cost)})${extra.length ? ': ' + extra.join(', ') : ''}`);
        });
        return `<div class="pr-opts"><b>${esc(lo.name)}:</b> ${parts.join('; ')}</div>`;
      }).join('');
      const names = [], seen = new Set();
      const addName = n => { n = String(n || '').trim(); const k = n.toLowerCase(); if (!n || n === '-' || seen.has(k) || /^(rare|unique)$/.test(k)) return false; seen.add(k); names.push(n); return true; };
      (db.specialRules || []).forEach(r => { if (r && r.name) { addRuleText(r.name, r.description); addName(r.name); } });
      String(st.special || '').split(',').forEach(t => { if (addName(t)) collectRule(t.trim()); });
      if (db.systemSelection) lists.add(db.systemSelection.listName);
      if (isFeatureCarrier(db)) carriers = true;
      const ton = tonLabel(db.tonnage || st.tonnage) || CATEGORY_LABELS[e.category] || '';
      const tags = `${ton ? ` <span class="pr-ton">${esc(ton)}</span>` : ''}${db.isUnique ? ' <span class="pr-badge">Unique</span>' : db.isRare ? ' <span class="pr-badge">Rare</span>' : ''}${db.additional ? ' <span class="pr-badge">Misc</span>' : ''}`;
      const label = admiral
        ? `${flagshipLabel(db, true, true)} <span class="pr-group-class">(${esc(admiral.name)}, Level ${esc(admiral.level)})</span>`
        : esc(db.name);
      const pts = admiral ? (admiral.cost || 0) + (db.cost || 0) : (db.cost || 0);
      const abil = admiral
        ? (admiral.abilities || []).map(ab => `<div class="pr-gloss pr-inline-rule"><b>${esc(ab.name)}${ab.cost ? ' (' + esc(ab.cost) + ')' : ''}</b>: ${ruleHtml(ab.effect || '')}</div>`).join('')
          + (admiral.abilityPicks ? `<div class="pr-opts"><b>Abilities Table, choose ${esc(admiral.abilityPicks)}</b></div>` : '')
        : '';
      return `<div class="pr-group${admiral ? ' pr-flagship' : ''}">
        <div class="pr-group-head"><span class="pr-group-name">${label}${tags}</span><span class="pr-group-pts">${esc(pts)} pts</span></div>
        <div class="pr-stats">${statCells(st)}</div>
        ${printWeaponTable(wlist, collectRule)}
        ${printLaunchTable(laMap, db.loads || [], collectRule)}
        ${names.length ? `<div class="pr-rules-line"><b>Special:</b> ${names.map(esc).join(', ')}</div>` : ''}
        ${lines}
        ${db.rulesText ? `<div class="pr-opts">${esc(db.rulesText)}</div>` : ''}
        ${abil}
      </div>`;
    };
    const cards = unitsFilteredM(fk).map(card).join('');

    // Option lists several ships share print once, after the cards.
    const optionSection = (title, options, onceKey) => {
      const wl = [], ls = [];
      (options || []).forEach(o => {
        const tag = `${o.category ? o.category + ', ' : ''}${cost(o.cost)}${o[onceKey] ? ', max one' : ''}`;
        if (o.weapons && o.weapons.length) {
          o.weapons.forEach(w => wl.push({ ...w, name: `${w.name || o.name} (${tag})` }));
          return;
        }
        (o.loads || []).forEach(l => collectSpecial(l.special));
        ls.push(`<div class="pr-gloss"><b>${esc(o.name)}</b> (${esc(tag)})${o.loads && o.loads.length ? ': ' + esc(o.loads.map(loadText).join(', ')) : o.effect ? ': ' + ruleHtml(o.effect) : ''}</div>`);
      });
      return `<div class="pr-section-title">${esc(title)}</div>${printWeaponTable(wl, collectRule)}${ls.length ? `<div class="pr-glossary">${ls.join('')}</div>` : ''}`;
    };
    let sections = '';
    lists.forEach(ln => { const list = (f.systemsLists || {})[ln]; if (list) sections += optionSection(ln, list.options, 'oncePerShip'); });
    if (carriers && factionFeatures(fk).length) {
      sections += `<div class="pr-section-title">Deployable Features</div><div class="pr-glossary">${factionFeatures(fk).map(ft => {
        const bits = (ft.features || []).map(x => { collectSpecial(x.special); return `${x.name}${x.es ? ` ES ${x.es}` : ''}${x.ks ? ` KS ${x.ks}` : ''}${x.hull ? ` Hull ${x.hull}` : ''}${x.special && x.special !== '-' ? `, ${x.special}` : ''}`; });
        (ft.weapons || []).forEach(w => { collectSpecial(w.special); bits.push(`${w.name}: ${w.scan ? `Scan ${w.scan}, ` : ''}Att ${w.attack}, Lock ${w.lock}, Dmg ${w.damage}${w.type || ''}${w.special && w.special !== '-' ? ', ' + w.special : ''}`); });
        (ft.loads || []).forEach(l => { collectSpecial(l.special); bits.push(loadText(l)); });
        return `<div class="pr-gloss"><b>${esc(ft.name)}</b> (${esc(cost(ft.cost))})${bits.length ? ': ' + esc(bits.join('; ')) : ''}</div>`
          + (ft.rules || []).map(r => `<div class="pr-gloss pr-inline-rule"><b>${esc(r.name)}</b>${r.description ? ': ' + ruleHtml(r.description) : ''}</div>`).join('');
      }).join('')}</div>`;
    }
    if (generic && STATION_ARMAMENTS) sections += optionSection('Space Station Armaments', STATION_ARMAMENTS.options, 'oncePerStation');

    const glossary = [...usedRules.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([n, d]) => `<div class="pr-gloss"><b>${esc(n)}</b>: ${ruleHtml(d)}${ruleSecHtml(n)}</div>`).join('');
    const meta = ['Unit Reference', unitsM.cat !== 'all' ? unitCatLabelM(unitsM.cat) : '',
      unitsM.search.trim() ? `“${unitsM.search.trim()}”` : ''].filter(Boolean).join(', ');
    root.innerHTML = `
      <div class="pr-header">
        <div class="pr-title">${esc(f.name || FACTION_INFO[fk]?.name || fk)}</div>
        <div class="pr-sub">${esc(meta)}</div>
      </div>
      <div class="pr-units">${cards}</div>
      ${sections}
      ${glossary ? `<div class="pr-section-title">Rules Glossary</div><div class="pr-glossary">${glossary}</div>` : ''}
      <div class="pr-foot">type37.github.io/dropfleet-builder</div>
    `;
    document.body.classList.add('has-print-sheet');
  }
  function exportUnitsPdf() {
    buildUnitsPrintSheet();
    window.print();
  }

  /* ── Play Mode ─────────────────────────────────────────── */
  const M_PLAY_ORDERS = ['General Quarters', 'Silent Running', 'Weapons Free', 'Course Change', 'Max Thrust', 'Damage Control'];
  const M_PLAY_ORDER_RULES = {
    'General Quarters':  'Remove two Spikes from the Group at the beginning of its activation. The Group may turn up to 45 degrees and then must move between half and full Thrust. Each Ship may attack with up to half of its listed Weapons rounded up (a Ship with three Weapons could fire two of them). Each Ship may launch Assets at the end of its Group\'s activation.',
    'Silent Running':    'Remove all Spikes from the Group at the beginning of its activation. The Group may not turn and must move between half and full Thrust. The Group cannot attack with any Weapons. Each Ship may launch Assets at the end of its Group\'s activation. If it does not, reduce its Signature to 0" until its next activation.',
    'Weapons Free':      'The Group cannot turn and must move between half and full Thrust. Each Ship may attack with any number of its Weapon Systems. Each Ship may then launch Assets, then the Group gains two Spikes at the end of its activation.',
    'Course Change':     'The Group may turn up to 45 degrees, must move up to half its Thrust, then make an additional turn up to 45 degrees. Each Ship may only attack with a single Weapon. The Group may forgo one of its allowed turns (either the first or second) to launch Assets at the end of its activation. The Group gains a Spike at the end of its activation.',
    'Max Thrust':        'The Group may not turn and must move between full and twice its Thrust. The Group cannot attack with any Weapons. The Group gains two Spikes at the end of its activation and cannot launch Assets.',
    'Damage Control':    'Each Ship recovers 1 lost Hull Point. Ships of H and C tonnage recover D3 lost Hull Points instead. The Group may turn up to 45 degrees, then must move up to half its Thrust. Each Ship may only attack with a single Close Action Weapon. The Group may not Launch Assets. At the end of this Group\'s activation, it rolls to repair as if it was the Repair step of the End Phase, then attempts to repel boarders. Roll either a Backup save or a roll of a 6+ for each enemy Battalion aboard each Ship in the Group and remove an enemy Battalion from that Ship for each successful dice',
  };
  const M_PLAY_CAPITAL = new Set(['M', 'H', 'C']);
  // Official token art, cut from TTCombat's downloadable token sheet by
  // scripts/extract-tokens.py. Deliberately full colour rather than a themed glyph:
  // these are the counters sitting on the table, so recognising one should not
  // require reading its label.
  function tokenImg(name, cls) {
    return `<img class="tok${cls ? ' ' + cls : ''}" src="../assets/tokens/${name}.svg" alt="" loading="lazy">`;
  }

  const M_CRIP_EFFECTS = [
    { key: 'fire',        label: 'On Fire',           stackable: true,
      icon: tokenImg('status-fire'),
      color: 'err', title: '1 damage per token at start of End Phase. Repairable on 3+.' },
    { key: 'defSysOff',   label: 'Def. Sys. Offline',  stackable: false,
      icon: tokenImg('status-defence-systems-offline'),
      color: 'warn', title: 'All saves -1. Can be targeted as Focused ignoring Formation. Repairable 4+.' },
    { key: 'scannersOff', label: 'Scanners Offline',   stackable: false,
      icon: tokenImg('status-scanners-offline'),
      color: 'warn', title: 'Scan reduced to 1". Repairable on 4+.' },
    { key: 'weaponsOff',  label: 'Weapons Offline',    stackable: false,
      icon: tokenImg('status-weapons-offline'),
      color: 'warn', title: 'Cannot use Weapons or launch Assets. Repairable on 4+.' },
    { key: 'navOff',      label: 'Nav. Offline',       stackable: false,
      icon: tokenImg('status-navigation-offline'),
      color: 'warn', title: 'Movement capped at 2". Cannot turn or change Orbital Layer. Repairable on 4+.' },
    { key: 'orbDecay',    label: 'Orbital Decay',      stackable: false,
      icon: tokenImg('status-orbital-decay'),
      color: 'err', title: 'Falls into Atmosphere. Cannot return to Orbit. Repairable on 5+.' },
  ];
  let mPlayFleet = null;
  let mPlayState = null;

  function escAttr(s) { return esc(s).replace(/"/g, '&quot;'); }

  function mLoadPlayState(fleetId) {
    try { const r = localStorage.getItem('dfc_play_' + fleetId); return r ? JSON.parse(r) : null; } catch { return null; }
  }
  function mSavePlayState() {
    if (!mPlayFleet || !mPlayState) return;
    try { localStorage.setItem('dfc_play_' + mPlayFleet.id, JSON.stringify(mPlayState)); } catch {}
  }
  // Category -> tonnage code. A famous admiral's flagship profile carries a category
  // but sometimes an empty `tonnage`, so the badge falls back to this.
  const M_CAT_TON = { light: 'L', medium: 'M', heavy: 'H', colossal: 'C', payload: 'P' };

  // A famous admiral's flagship IS a Ship on the table, but it lives on the admiral
  // entry rather than in fleet.battleGroups - so Play Mode walked straight past it and
  // people had to re-add the hull by hand mid-game. Wrap each famous admiral in a
  // synthetic Group. Its ships carry the flagship profile inline as `_db`, because
  // findShip() only resolves faction `groups` entries and a flagship is not one. Ids
  // derive from the admiral id (one famous admiral per fleet) so hull damage survives
  // a reload. G is the group size: the Twins of Aaru are a G-2 pair of Amber Cruisers,
  // and a single card would leave the second hull nowhere to record damage.
  function mPlayFlagshipGroups(fleet) {
    const faction = FACTIONS[fleet.faction];
    if (!faction) return [];
    return (fleet.admirals || []).map(a => {
      const key = a.admiralId || a.shipKey;
      if (!key) return null;
      const def = (faction.admirals || []).find(x => x.id === key);
      if (!(def && def.isFamous && def.flagship)) return null;
      const fs = def.flagship;
      const count = Math.max(1, parseInt(fs.stats && fs.stats.g, 10) || 1);
      return {
        id: 'flagship-' + key,
        name: def.flagshipName || fs.name,
        isFlagship: true,
        flagshipName: def.flagshipName || null,
        admiral: a,
        db: fs,
        ships: Array.from({ length: count }, (_, i) => ({
          id: 'flagship-ship-' + key + (i ? '-' + i : ''),
          shipKey: key,
          groupCategory: fs.category || 'medium',
          loadouts: a.loadouts || {},
          systems: [],
          _db: fs
        }))
      };
    }).filter(Boolean);
  }

  // Every Group on the table, in the order the fleet lists them: battlegroups first,
  // then famous-admiral flagships.
  function mPlayAllGroups(fleet) {
    return [...(fleet.battleGroups || []), ...mPlayFlagshipGroups(fleet)];
  }

  // Resolve a play-mode ship's profile. A flagship carries its own inline.
  function mPlayShipDB(inst, factionKey) {
    return inst._db || findShip(factionKey || (mPlayFleet && mPlayFleet.faction), inst.groupCategory, inst.shipKey);
  }

  // Payload Ships (Bioficer Cells, Genitor Towers) are not a Group that activates:
  // they may not activate until detached, and once detached they activate as part of
  // their Porter's activation and always follow General Quarters. So they keep a card
  // for hull tracking but lose the Activate button and the Orders row, and they stay
  // out of both the activation tally and the Pass-token maths.
  function mPlayIsPayload(bg) {
    return !!(bg.ships && bg.ships[0] && bg.ships[0].groupCategory === 'payload');
  }

  function mInitPlayState(fleet) {
    const ex = mLoadPlayState(fleet.id) || {};
    mPlayState = { round: ex.round || 1, vp: ex.vp || 0, oppVp: ex.oppVp || 0, battlegroups: ex.battlegroups || {}, ships: ex.ships || {}, order: ex.order || [] };
    for (const bg of mPlayAllGroups(fleet)) {
      if (!mPlayState.battlegroups[bg.id]) mPlayState.battlegroups[bg.id] = { order: 'Standard', activated: false, spikes: 0 };
      else if (mPlayState.battlegroups[bg.id].spikes === undefined) mPlayState.battlegroups[bg.id].spikes = 0;
      for (const inst of (bg.ships || [])) {
        const db = mPlayShipDB(inst, fleet.faction);
        const mods = db ? loadoutStatMods(db, inst, fleet.faction) : {};
        const rawHull = db && db.stats && db.stats.hull;
        const hull = db ? (parseInt(mods.hull ? adjustStatVal(rawHull, mods.hull) : rawHull) || 1) : 1;
        if (!mPlayState.ships[inst.id]) {
          mPlayState.ships[inst.id] = { cur: hull, fire: 0, defSysOff: false, scannersOff: false, weaponsOff: false, navOff: false, orbDecay: false };
        } else {
          const ss = mPlayState.ships[inst.id];
          if (ss.onFire !== undefined) { if (!ss.fire) ss.fire = ss.onFire ? 1 : 0; delete ss.onFire; }
          if (ss.powerOut !== undefined) { if (ss.weaponsOff === undefined) ss.weaponsOff = ss.powerOut; delete ss.powerOut; }
          M_CRIP_EFFECTS.forEach(e => { if (!e.stackable && ss[e.key] === undefined) ss[e.key] = false; });
          if (ss.fire === undefined) ss.fire = 0;
        }
      }
    }
    mSavePlayState();
  }
  function openMobilePlay() {
    if (!activeFleet) return;
    mPlayFleet = activeFleet;
    ensureFaction(mPlayFleet.faction).then(() => {
      mInitPlayState(mPlayFleet);
      navigate('screen-play');
    });
  }
  // Every Ability this fleet can use (fleetAbilityGroups, the same list the
  // printed sheet carries), so the admirals' Abilities are at hand mid-game.
  function mShowPlayAbilities() {
    if (!mPlayFleet) return;
    const html = fleetAbilityGroups(mPlayFleet).map(g => `<section class="play-abil-group">
      <h3 class="play-abil-label">${esc(g.label)}</h3>
      ${g.rows.map(r => `<div class="play-abil-row">
        <div class="ability-pick-head"><span class="ability-pick-name">${esc(r.name)}</span>${r.cost ? `<span class="ability-pick-cost">${esc(r.cost)}</span>` : ''}</div>
        ${r.effect ? `<div class="ability-pick-effect">${ruleHtml(r.effect)}</div>` : ''}
      </div>`).join('')}
    </section>`).join('');
    showSheet('Abilities', html);
  }
  function mShowPlayPassInfo() {
    showSheet('Pass Tokens', '<p>Determine how many Groups each player has on the table, plus any the Scenario states may deploy this turn. If a player has two fewer Groups than the player with the most, they generate a Pass token. For each additional Group fewer, they generate another Pass token.</p><p>Pass tokens do not persist after the Activation Phase.</p>');
  }
  // The two Secondary Objectives chosen in the builder, in view during the game
  // (issue #12). Names stay on show when folded; the fold is remembered per device.
  let _mPlayObjFolded = false;
  try { _mPlayObjFolded = localStorage.getItem('dfc_play_obj_folded') === '1'; } catch (e) {}
  function mPlayObjectivesHtml() {
    const sel = (mPlayFleet && mPlayFleet.secondaryObjectives) || [];
    const chosen = SECONDARY_OBJECTIVES.filter(o => sel.includes(o.name));
    if (!chosen.length) return '';
    return `<details class="play-objectives"${_mPlayObjFolded ? '' : ' open'} ontoggle="App.mPlayObjFold(!this.open)">
      <summary class="play-obj-summary"><span class="play-obj-label">Secondary Objectives</span>${chosen.map(o => `<span class="play-obj-chip">${esc(o.name)}</span>`).join('')}</summary>
      <div class="play-obj-list">${chosen.map(o => `<div class="play-obj-item"><div class="play-obj-name">${esc(o.name)}</div><div class="play-obj-desc">${esc(o.description)}</div></div>`).join('')}</div>
    </details>`;
  }
  function mPlayObjFold(folded) {
    _mPlayObjFolded = !!folded;
    try { localStorage.setItem('dfc_play_obj_folded', folded ? '1' : '0'); } catch (e) {}
  }
  function renderMobilePlay() {
    const el = document.getElementById('play-content');
    if (!mPlayFleet || !mPlayState) { el.innerHTML = '<div class="play-empty">No fleet loaded.</div>'; return; }

    const allBgs = mPlayOrderedGroups(mPlayFleet);
    const actBgs = allBgs.filter(bg => !mPlayIsPayload(bg));
    const myGroups = actBgs.length;
    // Pass tokens are worked out at the table from BOTH fleets, which the app cannot
    // see — the old auto-calc needed an "Opp Groups" counter nobody set. Just the
    // rules, behind one info button.
    const passInfoBtn = `<button class="play-pass-info-btn" onclick="App.mShowPlayPassInfo()" title="Pass token rules">Pass tokens &#9432;</button>`;
    const vp = mPlayState.vp || 0;
    const oppVp = mPlayState.oppVp || 0;
    const activatedCount = actBgs.filter(bg => mPlayState.battlegroups[bg.id]?.activated).length;
    const bgCards = allBgs.map((bg, i) => renderMobilePlayBg(bg, i, allBgs.length)).join('');
    const anyOpen = allBgs.some(bg => !(mPlayState.battlegroups[bg.id] || {}).collapsed);
    const toolbar = `<div class="play-toolbar">
      <button class="play-tool-btn${_mPlayReorder ? ' play-tool-on' : ''}" onclick="App.mPlayToggleReorder()">${_mPlayReorder ? 'Done reordering' : 'Reorder'}</button>
      <button class="play-tool-btn" onclick="App.mPlayCollapseAll()">${anyOpen ? 'Collapse all' : 'Expand all'}</button>
    </div>`;
    el.innerHTML = `
      <div class="play-header">
        <div class="play-header-top">
          <div class="play-round-ctrl">
            <button class="play-round-btn" onclick="App.mPlayChangeRound(-1)" aria-label="Previous round">&minus;</button>
            <div class="play-round-block">
              <span class="play-round-label">Round</span>
              <span class="play-round-num">${mPlayState.round}<span class="play-round-of">/6</span></span>
            </div>
            <button class="play-round-btn" onclick="App.mPlayChangeRound(1)" aria-label="Next round">+</button>
          </div>
          <div class="play-act-count" title="Battlegroups activated this round">
            <span class="play-round-label">Activated</span>
            <span class="play-act-num">${activatedCount}/${myGroups}</span>
          </div>
          <div class="play-score-ctrl">
            <span class="play-score-label">My VP</span>
            <button class="play-score-btn" onclick="App.mPlayChangeVP(-1)">&minus;</button>
            <span class="play-score-num">${vp}</span>
            <button class="play-score-btn" onclick="App.mPlayChangeVP(1)">+</button>
          </div>
          <div class="play-score-ctrl">
            <span class="play-score-label">Opp VP</span>
            <button class="play-score-btn" onclick="App.mPlayChangeOppVP(-1)">&minus;</button>
            <span class="play-score-num">${oppVp}</span>
            <button class="play-score-btn" onclick="App.mPlayChangeOppVP(1)">+</button>
          </div>
          ${passInfoBtn}
          <button class="play-pass-info-btn" onclick="App.mShowPlayAbilities()">Abilities</button>
          <div class="play-header-spacer"></div>
          <button class="play-end-round-btn" onclick="App.mPlayEndRound()">End Round</button>
        </div>
      </div>
      ${mPlayObjectivesHtml()}
      ${toolbar}
      <div class="play-bgs" style="padding:var(--sp-m);padding-bottom:88px">${bgCards}</div>`;
  }

  // Play-mode running order. Held as a list of Group ids in playState, so it is a
  // per-game arrangement and the fleet's own list order is never touched. A group the
  // order has no entry for (added after the order was set) falls in at the end.
  function mPlayOrderedGroups(fleet) {
    const all = mPlayAllGroups(fleet);
    const order = (mPlayState && mPlayState.order) || [];
    if (!order.length) return all;
    const rank = new Map(order.map((id, i) => [id, i]));
    return all
      .map((bg, i) => ({ bg, r: rank.has(bg.id) ? rank.get(bg.id) : order.length + i }))
      .sort((a, b) => a.r - b.r)
      .map(x => x.bg);
  }
  // Reorder is a transient editing mode, not part of the saved game state.
  let _mPlayReorder = false;
  function mPlayToggleReorder() { _mPlayReorder = !_mPlayReorder; renderMobilePlay(); }
  function mPlayMoveGroup(bgId, delta) {
    if (!mPlayState || !mPlayFleet) return;
    const ids = mPlayOrderedGroups(mPlayFleet).map(bg => bg.id);
    const i = ids.indexOf(bgId), j = i + delta;
    if (i < 0 || j < 0 || j >= ids.length) return;
    ids.splice(j, 0, ids.splice(i, 1)[0]);
    mPlayState.order = ids;
    haptic(HAPTIC.tick);
    mSavePlayState(); renderMobilePlay();
  }
  function mPlayBgState(bgId) {
    return mPlayState.battlegroups[bgId] || (mPlayState.battlegroups[bgId] = { order: 'Standard', activated: false, spikes: 0 });
  }
  function mPlayToggleCollapse(bgId) {
    if (!mPlayState) return;
    const b = mPlayBgState(bgId);
    b.collapsed = !b.collapsed;
    mSavePlayState(); renderMobilePlay();
  }
  function mPlayCollapseAll() {
    if (!mPlayState || !mPlayFleet) return;
    const groups = mPlayAllGroups(mPlayFleet);
    const collapse = groups.some(bg => !(mPlayState.battlegroups[bg.id] || {}).collapsed);
    groups.forEach(bg => { mPlayBgState(bg.id).collapsed = collapse; });
    mSavePlayState(); renderMobilePlay();
  }
  function renderMobilePlayBg(bg, idx, total) {
    const bgs = mPlayState.battlegroups[bg.id] || { order: 'Standard', activated: false, spikes: 0 };
    const spikes = bgs.spikes || 0;
    const isPayload = mPlayIsPayload(bg);
    const db0 = (bg.ships && bg.ships.length) ? mPlayShipDB(bg.ships[0]) : null;
    const tonCode = (db0 && db0.tonnage) || M_CAT_TON[bg.ships && bg.ships[0] && bg.ships[0].groupCategory] || 'M';
    const tonLabels = { L: 'Light', M: 'Medium', H: 'Heavy', C: 'Super-Heavy', P: 'Payload' };
    let admiralStr = '';
    // A famous admiral rides the synthetic flagship group; a Generic/Faction admiral is
    // attached to one of the fleet's own groups through assignedGroupId.
    const bgAdmiral = bg.isFlagship ? bg.admiral : (mPlayFleet.admirals || []).find(a => a.assignedGroupId === bg.id);
    if (bgAdmiral) {
      const _lvl = admiralEffectiveLevel(mPlayFleet, bgAdmiral);
      const _boost = _lvl - (bgAdmiral.level || 0);
      admiralStr = ` <button class="play-bg-admiral" onclick="event.stopPropagation();App.mShowPlayAbilities()">${esc(bgAdmiral.name || 'Admiral')} (L${_lvl}${_boost > 0 ? `, Lv${bgAdmiral.level || 0} +${_boost} Command Ship` : ''})</button>`;
    }
    const spikeCtrl = mPlaySpikeCtrl(bg.id, spikes);
    const orderChips = M_PLAY_ORDERS.map(o => {
      const isActive = bgs.order === o;
      const bid = escAttr(bg.id), oo = escAttr(o);
      return `<button class="play-order-chip${isActive ? ' play-order-sel' : ''}" oncontextmenu="return false" onpointerdown="App.mPlayOrderDown(event,'${bid}','${oo}')" onpointermove="App.mPlayOrderMove(event)" onpointerup="App.mPlayOrderUp(event,'${bid}','${oo}')" onpointercancel="App.mPlayOrderCancel()" onpointerleave="App.mPlayOrderCancel()">${esc(o)}</button>`;
    }).join('');
    // A flagship's proper name (e.g. "Fortune's Fancy") belongs to the one vessel, so on
    // a G-2 pair only the first card takes it.
    const shipsHtml = (bg.ships || []).map((inst, i) =>
      renderMobilePlayShip(inst, (bg.isFlagship && i === 0) ? bg.flagshipName : null, isPayload ? 'General Quarters' : bgs.order)
    ).join('');
    const actDone = bgs.activated;
    const collapsed = !!bgs.collapsed;

    // A collapsed card still carries everything needed to pick the next activation --
    // the Order, the Spike count and every hull track. Only the controls fold away.
    let miniHtml = '';
    if (collapsed) {
      const hulls = (bg.ships || []).map(inst => {
        const db = mPlayShipDB(inst);
        if (!db) return '';
        const ss = mPlayState.ships[inst.id] || {};
        const mods = loadoutStatMods(db, inst, mPlayFleet.faction);
        const rawH = db.stats && db.stats.hull;
        const hullMax = parseInt(mods.hull ? adjustStatVal(rawH, mods.hull) : rawH) || 1;
        const cur = Math.max(0, Math.min(hullMax, ss.cur == null ? hullMax : ss.cur));
        const cls = cur === 0 ? ' play-mini-dead' : (cur <= Math.ceil(hullMax / 2) - 1 ? ' play-mini-crip' : '');
        return `<span class="play-mini-hull${cls}">${esc(db.name)} <b>${cur}/${hullMax}</b></span>`;
      }).join('');
      miniHtml = `<div class="play-bg-mini">
        <span class="play-mini-order">${isPayload ? 'Payload' : esc(bgs.order || 'Standard')}</span>
        ${spikes ? `<span class="play-mini-spikes">${spikes} Spike${spikes === 1 ? '' : 's'}</span>` : ''}
        ${hulls}
      </div>`;
    }

    const reorderHtml = _mPlayReorder
      ? `<div class="play-reorder">
          <button class="play-reorder-btn" onclick="App.mPlayMoveGroup('${escAttr(bg.id)}',-1)"${idx === 0 ? ' disabled' : ''} aria-label="Move up">&#9650;</button>
          <button class="play-reorder-btn" onclick="App.mPlayMoveGroup('${escAttr(bg.id)}',1)"${idx === total - 1 ? ' disabled' : ''} aria-label="Move down">&#9660;</button>
        </div>` : '';

    const actHtml = isPayload
      ? '<span class="play-payload-tag">With Porter</span>'
      : `<button class="play-act-btn${actDone ? ' play-done' : ''}" onclick="App.mPlayToggleActivation('${escAttr(bg.id)}')">${actDone ? '&#10003; Activated' : 'Activate'}</button>`;

    const bodyHtml = collapsed ? miniHtml : `
      <div class="play-spike-row">
        <span class="play-spike-label">Spikes</span>
        <span class="play-spike-sig">${spikes ? `+${spikes * 3}" Sig` : ''}</span>
        ${spikeCtrl}
      </div>
      ${isPayload
        ? '<div class="play-payload-note">Payload Ships do not activate on their own. They detach and activate as part of their Porter\'s activation, and always follow General Quarters.</div>'
        : `<div class="play-orders-row">${orderChips}</div>`}
      <div class="play-ships">${shipsHtml}</div>`;

    return `<div class="play-bg-card play-ton-card-${tonCode}${actDone ? ' play-activated' : ''}${collapsed ? ' play-bg-collapsed' : ''}${isPayload ? ' play-bg-payload' : ''}">
      <div class="play-bg-header">
        ${reorderHtml}
        <button class="play-collapse-btn" onclick="App.mPlayToggleCollapse('${escAttr(bg.id)}')" aria-expanded="${!collapsed}" aria-label="${collapsed ? 'Expand' : 'Collapse'} group">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="transform:rotate(${collapsed ? -90 : 0}deg)"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        <span class="play-ton-badge play-ton-${tonCode}">${tonLabels[tonCode] || tonCode}</span>
        <span class="play-bg-name">${esc(bg.name || 'Unnamed battlegroup')}${admiralStr}</span>
        ${actHtml}
      </div>
      ${bodyHtml}
    </div>`;
  }
  // What an active Order lets a ship fire this activation (rulebook 2.3.1).
  function mPlayOrderWeaponRule(order, n) {
    switch (order) {
      case 'Weapons Free':     return { note: 'Weapons Free: every weapon may fire', tone: 'go',   canFire: () => true };
      case 'General Quarters': return { note: `General Quarters: fire up to ${Math.ceil(n / 2)} of ${n} weapons`, tone: 'half', canFire: () => true };
      case 'Course Change':    return { note: 'Course Change: fire 1 weapon only', tone: 'half', canFire: () => true };
      case 'Silent Running':   return { note: 'Silent Running: no weapons fire', tone: 'stop', canFire: () => false };
      case 'Max Thrust':       return { note: 'Max Thrust: no weapons fire', tone: 'stop', canFire: () => false };
      case 'Damage Control':   return { note: 'Damage Control: repair, then fire 1 Close Action weapon only', tone: 'half', canFire: w => /Close Action|Point Blank/i.test(w.special || w.s || '') };
      default: return null;
    }
  }
  function renderMobilePlayShip(inst, flagshipName, order) {
    const db = mPlayShipDB(inst);
    if (!db) return '';
    const mods = loadoutStatMods(db, inst, mPlayFleet.faction);
    const getS = k => { const v = db.stats && db.stats[k]; return mods[k] ? adjustStatVal(v, mods[k]) : v; };
    // Some famous-admiral flagships carry an empty `tonnage` but a real category, and a
    // Dreadnought that never counted as a Capital Ship got no Crippling Effects panel.
    const isCapital = M_PLAY_CAPITAL.has(db.tonnage || M_CAT_TON[inst.groupCategory] || 'M');
    const ss = mPlayState.ships[inst.id] || { cur: parseInt(getS('hull')) || 1, fire: 0 };
    const hullMax = parseInt(getS('hull')) || 1;
    const cur = Math.max(0, Math.min(hullMax, ss.cur));
    const dmgTaken = hullMax - cur;
    // Rulebook 7.3.6: crippled when damage reduces a Capital Ship to BELOW half its
    // starting Hull. cripThresh is the highest Hull value that still counts as crippled
    // (Hull 8 -> 3, Hull 9 -> 4). Being crippled triggers one 2D6 Crippling Effect roll;
    // it does NOT modify the ship's weapon profiles.
    const cripThresh = Math.ceil(hullMax / 2) - 1;
    const isCrippled = isCapital && cur > 0 && cur <= cripThresh;
    const isDestroyed = cur === 0;

    // Ship name: flagship override shows famous admiral ship name, then class muted.
    const nameHtml = flagshipName
      ? `${esc(flagshipName)} <span class="play-ship-class">${esc(db.name)}</span>`
      : esc(db.name);

    // Hull pips: empty = healthy, filled orange/red = hit. Fill left→right as damage taken.
    let hullPipHtml = '';
    if (hullMax <= 20) {
      hullPipHtml = Array.from({ length: hullMax }, (_, i) => {
        const isDmg = i < dmgTaken;
        const pastCrip = isCapital && i >= cripThresh;
        const atThresh = isCapital && i === cripThresh;
        return `<span class="play-pip${isDmg ? (pastCrip ? ' play-pip-crip' : ' play-pip-dmg') : ''}${atThresh ? ' play-pip-thresh' : ''}"></span>`;
      }).join('');
    }
    const hullNumCls = isDestroyed ? ' play-hull-dead' : isCrippled ? ' play-hull-crippled' : '';
    const hullNum = `<span class="play-hull-num${hullNumCls}">${cur}/${hullMax}</span>`;

    const statCells = [
      { k: 'thrust', l: 'Thrust' }, { k: 'scan', l: 'Scan' }, { k: 'sig', l: 'Sig' },
      { k: 'es', l: 'ES' }, { k: 'ks', l: 'KS' }, { k: 'bs', l: 'BS' }
    ].filter(c => { const v = getS(c.k); return v && v !== '-' && v !== '--'; }).map(c => {
      const meta = STAT_META[c.k] || {};
      return `<div class="play-stat" title="${escAttr(meta.label || c.l)}">${statIcon(c.k)}<span class="play-stat-val">${esc(String(getS(c.k)))}</span><span class="play-stat-lbl">${c.l}</span></div>`;
    }).join('');
    const wpns = Array.isArray(db.weapons) ? [...db.weapons] : [];
    (Array.isArray(db.loadoutOptions) ? db.loadoutOptions : []).forEach((lo, i) => {
      const sel = (inst.loadouts && inst.loadouts[i] !== undefined) ? inst.loadouts[i] : 0;
      const opt = lo.options && lo.options[sel];
      if (opt && Array.isArray(opt.weapons)) wpns.push(...opt.weapons);
    });
    let weaponsHtml = '';
    if (wpns.length) {
      const fireRule = isDestroyed ? null : mPlayOrderWeaponRule(order, wpns.length);
      const rows = wpns.map(w => {
        const canFire = !fireRule || fireRule.canFire(w);
        const attRaw = parseInt(w.attack || w.att || 0);
        const attDisplay = attRaw || '-';
        const dmgType = w.type || w.t || '';
        const dmg = w.damage || w.dmg || '-';
        return `<tr class="${canFire ? '' : 'play-wt-off'}">
          <td class="play-wt-name">${esc(w.name)}</td>
          <td class="play-wt-arc">${arcCell(w.arc)}</td>
          <td class="play-wt-num">${attDisplay}</td>
          <td class="play-wt-num">${esc(w.lock || w.lk || '-')}</td>
          <td class="play-wt-num play-dmg-${dmgType}">${esc(String(dmg))}${dmgType ? `<span style="font-size:9px;opacity:.7">${dmgType}</span>` : ''}</td>
          <td class="play-wt-special">${mPlaySpecialChips(w.special || w.sp)}</td>
        </tr>`;
      }).join('');
      const noteHtml = fireRule ? `<div class="play-order-note play-order-note-${fireRule.tone}">${esc(fireRule.note)}</div>` : '';
      weaponsHtml = `${noteHtml}<div class="play-weapons-wrap"><table class="play-weapons">
        <thead><tr><th>Weapon</th><th>Arc</th><th>Att</th><th>Lk</th><th>Dmg</th><th>Sp</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
    }
    // Launch assets, as the same full stat table the roster shows (Launch / Load / Rng /
    // Thr / At / Lk / Dm) -- the old inline row gave only a name and a launch value, so
    // fighter, bomber and torpedo profiles meant leaving the game sheet to look them up.
    // renderLaunchTable also picks up bays granted by the selected loadout and systems,
    // which that row missed entirely. Max Thrust and Damage Control forbid launching, so
    // the block greys out with a note under those Orders.
    const launchTable = renderLaunchTable(mPlayFleet.faction, db, inst);
    let launchHtml = '';
    if (launchTable) {
      const canLaunch = !isDestroyed && order !== 'Max Thrust' && order !== 'Damage Control';
      const offNote = canLaunch ? '' : `<div class="play-launch-off-note">Cannot launch (${esc(order)})</div>`;
      launchHtml = `<div class="play-launch-block${canLaunch ? '' : ' play-launch-off'}">${offNote}${launchTable}</div>`;
    }
    const rules = (db.specialRules || []).map(r => (typeof r === 'string' ? r : r.name)).filter(Boolean);
    let rulesHtml = '';
    if (rules.length) {
      const chips = rules.map(rname => {
        return `<span class="play-rule-chip" onclick="App.openRule('${escAttr(rname)}')">${esc(rname)}</span>`;
      }).join('');
      rulesHtml = `<div class="play-status-tokens">${chips}</div>`;
    }
    // Crippling effects — Capital Ships only, tucked behind a "Crippled" toggle
    // next to the HP pill so a healthy ship isn't cluttered with trackers. The
    // toggle glows red once crippled, and carries a dot when effects are tracked
    // while the panel is collapsed (so nothing is forgotten).
    const cripOpen = !!ss.cripOpen;
    const hasActiveCrip = isCapital && M_CRIP_EFFECTS.some(e => e.stackable ? (ss[e.key] || 0) > 0 : !!ss[e.key]);
    let cripToggle = '';
    if (isCapital && !isDestroyed) {
      cripToggle = `<button class="play-crip-toggle${isCrippled ? ' play-crip-toggle-crip' : ''}${cripOpen ? ' play-crip-toggle-open' : ''}" onclick="App.mPlayToggleCripPanel('${escAttr(inst.id)}')" aria-expanded="${cripOpen}">Crippled${hasActiveCrip && !cripOpen ? '<span class="play-crip-toggle-dot"></span>' : ''}</button>`;
    }
    let cripHtml = '';
    if (isCapital && cripOpen) {
      const effs = M_CRIP_EFFECTS.map(ef => {
        if (ef.stackable) {
          const count = ss[ef.key] || 0;
          return `<div class="play-crip-counter${count ? ' play-crip-on play-crip-' + ef.color : ''}">
            <button class="play-crip-adj" onclick="App.mPlayCripChange('${escAttr(inst.id)}','${ef.key}',-1)">&minus;</button>
            <span class="play-crip-icon">${ef.icon}</span>
            <span class="play-crip-badge-lbl">${esc(ef.label)}</span>
            <span class="play-crip-count">${count}</span>
            <button class="play-crip-adj" onclick="App.mPlayCripChange('${escAttr(inst.id)}','${ef.key}',1)">+</button>
          </div>`;
        }
        const on = !!ss[ef.key];
        return `<button class="play-crip-tok${on ? ' play-crip-on play-crip-' + ef.color : ''}" onclick="App.mPlayCripToggle('${escAttr(inst.id)}','${ef.key}')" title="${escAttr(ef.title)}">
          <span class="play-crip-icon">${ef.icon}</span>
          <span class="play-crip-badge-lbl">${esc(ef.label)}</span>
        </button>`;
      }).join('');
      cripHtml = `<div class="play-crip-row">${effs}</div>`;
    }
    const hasCorruptor = rules.some(r => /corruptor/i.test(r)) || /corruptor/i.test((db.stats && db.stats.special) || '');
    let corruptorHtml = '';
    if (hasCorruptor) {
      const cc = ss.corruptor || 0;
      corruptorHtml = `<div class="play-status-tokens"><div class="play-corruptor-ctrl">
        <button class="play-corruptor-btn" onclick="App.mPlayCorruptorChange('${escAttr(inst.id)}',-1)">&minus;</button>
        <span class="play-corruptor-label">Corruptor &times;${cc}</span>
        <button class="play-corruptor-btn" onclick="App.mPlayCorruptorChange('${escAttr(inst.id)}',1)">+</button>
      </div></div>`;
    }
    return `<div class="play-ship${isDestroyed ? ' play-ship-destroyed' : ''}">
      <div class="play-ship-nameline">
        <span class="play-ship-name">${nameHtml}</span>
      </div>
      <div class="play-hull-row">
        <div class="play-hull-pips">${hullPipHtml}${hullNum}</div>
        <div class="play-hull-dmg">
          <button class="play-hull-minus" onclick="App.mPlayHullChange('${escAttr(inst.id)}',-1)" title="Take 1 damage">&minus;</button>
          <span class="play-hull-dmg-lbl">HP</span>
          <button class="play-hull-plus" onclick="App.mPlayHullChange('${escAttr(inst.id)}',1)" title="Repair 1 hull">+</button>
        </div>
        ${cripToggle}
      </div>
      <div class="play-statline">${statCells}</div>
      ${weaponsHtml}
      ${launchHtml}
      ${rulesHtml}
      ${cripHtml}
      ${corruptorHtml}
    </div>`;
  }
  function mPlayChangeRound(delta) {
    if (!mPlayState) return;
    mPlayState.round = Math.max(1, Math.min(6, mPlayState.round + delta));
    mSavePlayState(); renderMobilePlay();
  }
  // End Round closes the round: every Group may activate again and the counter
  // moves on (issue #11: it used to clear activations and leave the round where it was).
  // Round 6 is the last, so it stays there.
  function mPlayEndRound() {
    if (!mPlayState) return;
    Object.values(mPlayState.battlegroups).forEach(b => { b.activated = false; });
    mPlayState.round = Math.min(6, (mPlayState.round || 1) + 1);
    mSavePlayState(); renderMobilePlay();
  }
  function mPlayChangeVP(delta) {
    if (!mPlayState) return;
    mPlayState.vp = Math.max(0, (mPlayState.vp || 0) + delta);
    mSavePlayState(); renderMobilePlay();
  }
  function mPlayChangeOppVP(delta) {
    if (!mPlayState) return;
    mPlayState.oppVp = Math.max(0, (mPlayState.oppVp || 0) + delta);
    mSavePlayState(); renderMobilePlay();
  }
  function mPlaySetOrderAndShow(event, bgId, order) {
    mPlaySetOrder(bgId, order);
    showSheet(order, `<p>${ruleHtml(M_PLAY_ORDER_RULES[order] || '')}</p>`);
  }
  // Split a weapon/launch "special" string into individually tappable rule chips.
  function mPlaySpecialChips(str) {
    const parts = String(str || '').split(',').map(x => x.trim()).filter(x => x && x !== '-');
    if (!parts.length) return '<span class="play-wt-rule-none">-</span>';
    return parts.map(p => `<span class="play-wt-rule" onclick="App.openRule('${escAttr(p)}')">${esc(p)}</span>`).join(' ');
  }
  // Order chips: tap to set the order, hold (~400ms) to preview its rules without
  // changing the selection. Pointer events so touch + mouse share one path; a move
  // past 10px cancels (it was a scroll).
  let _mOrderPress = null;
  function mPlayOrderDown(ev, bgId, order) {
    _mOrderPress = { bgId, order, held: false, x: ev.clientX, y: ev.clientY };
    _mOrderPress.timer = setTimeout(() => {
      if (!_mOrderPress) return;
      _mOrderPress.held = true;
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) {} }
      showSheet(order, `<p>${ruleHtml(M_PLAY_ORDER_RULES[order] || '')}</p>`);
    }, 400);
  }
  function mPlayOrderMove(ev) {
    if (!_mOrderPress) return;
    if (Math.abs(ev.clientX - _mOrderPress.x) > 10 || Math.abs(ev.clientY - _mOrderPress.y) > 10) {
      clearTimeout(_mOrderPress.timer); _mOrderPress = null;
    }
  }
  function mPlayOrderUp(ev, bgId, order) {
    if (!_mOrderPress) return;
    clearTimeout(_mOrderPress.timer);
    const held = _mOrderPress.held;
    _mOrderPress = null;
    if (held) return;           // long-press already showed the rules; don't set
    mPlaySetOrder(bgId, order); // tap: set the order and re-render
  }
  function mPlayOrderCancel() {
    if (_mOrderPress) { clearTimeout(_mOrderPress.timer); _mOrderPress = null; }
  }
  // The Spike counter is one token that fills from the bottom, a band per Spike,
  // matching the physical counter. Tap the token to add a Spike, the minus to take
  // one back; 4 is the app's ceiling, so the + greys out there.
  function mPlaySpikeCtrl(bgId, spikes) {
    const id = escAttr(bgId);
    const art = tokenImg('spike-' + Math.max(1, Math.min(4, spikes)), 'play-spike-art');
    return `<div class="play-spike-ctrl">
      <button class="play-spike-btn" onclick="App.mPlaySpikeChange('${id}',-1)"${spikes ? '' : ' disabled'} aria-label="Remove a Spike">&minus;</button>
      <button class="play-spike-token${spikes ? '' : ' play-spike-none'}" onclick="App.mPlaySpikeChange('${id}',1)" aria-label="${spikes} Spike${spikes === 1 ? '' : 's'}, tap to add one">
        ${art}<span class="play-spike-count">${spikes}</span>
      </button>
      <button class="play-spike-btn" onclick="App.mPlaySpikeChange('${id}',1)"${spikes >= 4 ? ' disabled' : ''} aria-label="Add a Spike">+</button>
    </div>`;
  }
  function mPlaySpikeChange(bgId, delta) {
    if (!mPlayState) return;
    const bg = mPlayState.battlegroups[bgId] || (mPlayState.battlegroups[bgId] = { order: 'Standard', activated: false, spikes: 0 });
    bg.spikes = Math.max(0, Math.min(4, (bg.spikes || 0) + delta));
    mSavePlayState(); renderMobilePlay();
  }
  function mPlaySetOrder(bgId, order) {
    if (!mPlayState) return;
    if (!mPlayState.battlegroups[bgId]) mPlayState.battlegroups[bgId] = { order: 'Standard', activated: false, spikes: 0 };
    mPlayState.battlegroups[bgId].order = order;
    mSavePlayState(); renderMobilePlay();
  }
  function mPlayToggleActivation(bgId) {
    if (!mPlayState) return;
    if (!mPlayState.battlegroups[bgId]) mPlayState.battlegroups[bgId] = { order: 'Standard', activated: false, spikes: 0 };
    mPlayState.battlegroups[bgId].activated = !mPlayState.battlegroups[bgId].activated;
    mSavePlayState(); renderMobilePlay();
  }
  function mPlayHullChange(shipId, delta) {
    if (!mPlayState) return;
    const ss = mPlayState.ships[shipId];
    if (!ss) return;
    let hullMax = 1;
    if (mPlayFleet) {
      outer: for (const bg of mPlayAllGroups(mPlayFleet)) {
        for (const inst of (bg.ships || [])) {
          if (inst.id === shipId) {
            const db = mPlayShipDB(inst);
            if (db) {
              const mods = loadoutStatMods(db, inst, mPlayFleet.faction);
              const rawH = db.stats && db.stats.hull;
              hullMax = parseInt(mods.hull ? adjustStatVal(rawH, mods.hull) : rawH) || 1;
            }
            break outer;
          }
        }
      }
    }
    ss.cur = Math.max(0, Math.min(hullMax, ss.cur + delta));
    mSavePlayState(); renderMobilePlay();
  }
  function mPlayCripChange(shipId, key, delta) {
    if (!mPlayState || !mPlayState.ships[shipId]) return;
    const ss = mPlayState.ships[shipId];
    ss[key] = Math.max(0, (ss[key] || 0) + delta);
    mSavePlayState(); renderMobilePlay();
  }
  function mPlayCripToggle(shipId, key) {
    if (!mPlayState || !mPlayState.ships[shipId]) return;
    mPlayState.ships[shipId][key] = !mPlayState.ships[shipId][key];
    mSavePlayState(); renderMobilePlay();
  }
  function mPlayToggleCripPanel(shipId) {
    if (!mPlayState || !mPlayState.ships[shipId]) return;
    mPlayState.ships[shipId].cripOpen = !mPlayState.ships[shipId].cripOpen;
    mSavePlayState(); renderMobilePlay();
  }
  function mPlayCorruptorChange(shipId, delta) {
    if (!mPlayState || !mPlayState.ships[shipId]) return;
    const ss = mPlayState.ships[shipId];
    ss.corruptor = Math.max(0, (ss.corruptor || 0) + delta);
    mSavePlayState(); renderMobilePlay();
  }

  /* ── Overflow dispatcher (app-bar ⋯ button) ──────────── */
  function overflow() {
    const active = document.querySelector('.screen.active')?.id;
    if (active === 'screen-group-detail') groupOverflow();
    else if (UNIT_SCREENS.has(active)) showActionSheet([{ icon: 'pdf', label: 'Export PDF', action: exportUnitsPdf }]);
    else fleetOverflow();
  }


  /* ── Fleet overflow (delete / duplicate / share) ───────── */
  // Settings/options sheet (the gear in the app bar) — mobile equivalent of the
  // desktop Settings modal: the Additional-ships toggle, feedback, desktop switch.
  // Tapping the toggle re-opens the sheet so its new on/off state is visible.
  // What's New — TTCombat publishes no official changelog, so this is the
  // maintainer's interpretation. Mirrors the desktop changelog.
  const CHANGELOG = [
    { date: '2026-12-09', title: 'Fewer lines', items: [
      'Play mode cards drop the lines under the name, Spikes and orders, and the box around the weapons and launch tables.',
      'The phone ship screen and Interactive Rules section headings lose their extra underlines; space separates them now.'
    ] },
    { date: '2026-12-09', title: 'TTCombat FAQ in Interactive Rules', items: [
      'Interactive Rules: a new FAQ section after chapter 14 holds the 21 answers TTCombat added in FAQ v1.4 that the rulebook and cards don’t already give.',
      'Left out: answers from earlier FAQ editions, ones TTCombat has struck through, 12 the rulebook or a card already gives, and 7 the 2.4.1 rulebook now contradicts.'
    ] },
    { date: '2026-12-09', title: 'End Round and objectives in Play mode', items: [
      'Play mode: End Round moves the round counter on, up to 6. It used to clear the activations and leave the round where it was.',
      'Play mode: your two Secondary Objectives sit above the Groups, in full. Tap the bar to fold them down to their names.'
    ] },
    { date: '2026-12-09', title: 'Civilian Ships update', items: [
      'New ship: A.R.V. Kepler 9, 135 pts (any fleet). Its Hubble Observation Craft launch assets and the Civilian Ship picker are included.'
    ] },
    { date: '2026-11-24', title: 'New Orleans crew', items: [
      'Lore: the New Orleans Strike Carrier lists its permanent UCMF crew, 200 in all: Admiralty Staff, Colonial Marines, Fleet Air Arm aircrew and the rest of the ship\u2019s company.'
    ] },
    { date: '2026-11-24', title: 'Hull specs for most of the fleet', items: [
      'Lore: length, beam, height and displacement for 122 ships and sculpts, up from 13, taken from TTCombat\u2019s UCM, Scourge, Resistance and PHR compendiums. Frigates and smaller list length and displacement only, as the books do.',
      'Lore: counts-as sculpts such as the Atlantis, Basilisk and Trident show their own figures in the desktop builder.'
    ] },
    { date: '2026-11-22', title: 'Glaive presets in the calculator', items: [
      'Calculator: the PHR presets are Energy Glaives (Pulse), Energy Glaives (Beam) and Glaive Lance (Pulse) and (Beam), with their 2.4 stats. Energy Glaives (Beam, Cutting Power) is Gaius Chau’s Romulus when its Pulse Glaives hold fire. The old single Energy Glaives, Glaive Lance and Energy Glaive Battery presets are gone.',
      'Rules: Escort ends with a full stop, as 2.4.1 prints it. The Civilian Ship cards use the new Buckling wording too.'
    ] },
    { date: '2026-11-21', title: 'TTCombat 2.4.1', items: [
      'Rules: Buckling hits a non-Descent Ship in Atmosphere immediately after it ends its activation. A Capital Ship that drops below half Hull is Crippled for the rest of the game, even if it is repaired back above half.',
      'Rules: Dropsites activate one at a time in the Asset Phase. In initiative order, each player picks a Dropsite, resolves any Battalion Combat there and then activates it. You can destroy a Feature with your Battalions even if there is no other combat on its Dropsite.',
      'Rules: when a Dropsite or Feature loses Hull to an attack, each player removes one Battalion per Hull lost, from the attacked Features first, then other Features, then the Dropsite.',
      'Rules: a Ship whose only Weapon is High Power can fire it only on Weapons Free. An Anti Wing weapon assigned to a Torpedo or Mine reduces its Lock by 1, and its hits can remove Torpedoes and Mines within 3" of the target.',
      'UCM: Mass Driver Volley on a 2+ Lock weapon now lowers the roll needed for a critical by 1.',
      'PHR: Gaius Chau’s Romulus swaps its three Energy Glaive Batteries for three Energy Glaives (Pulse) and (Beam) pairs. Cutting Power: if none of its Pulse Glaives attack, its Beam Glaives swap Reave-2 for Burnthrough-2. Weapons Hack names Abilities as in rulebook 4.2.1.1.',
      'Resistance: the Xerxes NL-9 Laser Turret Pair is Flash-1 and Fusillade-1. Big Guns a’ Blazing checks Damage before any special rules.',
      'Bioficer: Esoteric Ammunition adds 1 to Bloom, Flash or Critical on a Barb weapon that already has it.',
      'Space stations: Medium and Large stations come with a Weapons Control Feature as well as Life Support. Deployed Features still work after a station loses all its Launch or Weapons Control.'
    ] },
    { date: '2026-11-15', title: 'Civilian Ships in My Collection', items: [
      'My Collection has a Civilian Ships tab for the mercenary and civilian ships any fleet can take, so you count them once instead of under every faction. Counts you already recorded move across.',
      'The Nephilim and Raum lore no longer start with the tail of their ship names.'
    ] },
    { date: '2026-11-08', title: 'Admiral abilities in Play mode, and photos of your models', items: [
      'AP per turn counts only your highest-level Admiral (rulebook 4.2.1). With two Admirals it added their Levels together. Thanks to RidelasTyren for spotting it.',
      'Play mode has an Abilities button with every Ability your fleet can use: your Admirals’ own and their picks, then ship rules and the Core Abilities. Tapping an Admiral’s name on a group opens it too. Thanks to RazorWing for asking.',
      'Add a photo of your own model to any ship in Collection with the camera button. It replaces the ship art there and on the desktop site’s printed sheet, so the sheet lines up with the models on the table. Photos stay on the device you add them on.'
    ] },
    { date: '2026-11-05', title: "Space stations buy Features", items: [
      "Stations can buy Features in the modules picker: Medium must take 3 and Large 4, the Shaltari Gatestation 1 and the Anchor 2 (plus 1 more). The PHR Defence Halo and Orbital Spire, Shaltari Shuriken, Resistance Grand Station and Astrobotanical Outpost, and Bioficer Hypershredder and Hypersummoner may take 1.",
      "Small, Medium and Large stations follow the 2.4 sheet: Medium is 45 pts and Large 65. Armaments are optional now, up to 1, 2 or 3. An upgrade slot can hold one Feature instead of an Astrobotanical Lab or Defence Grid.",
      "New Structures: Defensive Garrison and Forward Operating Base, free, and each rules out other Structures. The Astrobotanical Lab's Bloom ignores two Spikes if every Ship in the Group is Hidden."
    ]},
    { date: '2026-11-05', title: "TTCombat's 5 November corrections", items: [
      "Rules: 7.4.5 Recall Launch is gone. Escort is optional now: you may assign the Group. A Group with a shields token gains a Spike only if at least one attack dice hits. The AP Re-roll note at the end of 6.3 Initiative is gone. Hangars have Hull 5.",
      "UCM: the Istanbul's guns are the UF-B-9000s Mass Driver (Anti-Ship) and (Bombardment). The Havelock's Tip of the Spear counts from a chosen deployment zone only, no board edge.",
      "PHR: the Heracles, Minos, Rhadamanthus and Octavius Heavy Calibre Broadsides are Calibre-H/C, Claudia Rhee's Heracles included. The Antigonus has Holo Interference Field, the same rule as the Agrippa.",
      "Resistance: if you control a Dropsite through the Ark Lander, you may also attack with all its Scenario Feature weapons and launch all its assets.",
      "Bioficer: the Fugue's Lightvice is back to Attack 4. The Cosmic's Barb Stinger is Reave-1. The Binary and Brutal Scythe Nodules are Fusillade-2.",
      "Space stations: Shaltari stations have Signature 2\" and list their Hardpoints. The Shuriken, Grand Station, Astrobotanical Outpost and Hypershredder come with two Weapons Control Features.",
      "Space stations: each built-in Feature (Life Support, Launch Control, Weapons Control, Reactor Core, Supercontrol Node) shows its saves, Hull and rule.",
      "Rearm reads \"can only be affected by Rearm once\". The calculator's Fugue Lightvice and battleship Scythe Nodule presets match the new cards."
    ]},
    { date: '2026-11-04', title: 'Genitor Tower no longer asks for a feature', items: [
      'The Genitor Tower is a Deployable Feature itself, carried by a Porter. Since the 2.4 update it showed the Feature Carrier picker and flagged the list until you chose a Gravitational Arc or Ghost Orb Tower for it. The picker is gone.',
      'A feature already picked on a Genitor Tower charged its points (12 or 16). Opening the list removes the pick and its points.'
    ] },
    { date: '2026-11-04', title: 'Copied lists paste cleanly into Discord', items: [
      'A copied list marks abilities, refits and features with the same • as the ships, so Discord no longer indents each line deeper than the last.',
      'Pasting a copied list back in keeps its single ships and its admiral.'
    ] },
    { date: '2026-11-04', title: 'Deployable Features print in full', items: [
      'A feature’s torpedoes print in their own launch asset table under the feature, with full stats.',
      'Features with their own guns, such as the Ghost Orb Tower, Skybane Halo, Electrosurge Torus and Heavy Calibre Orbital Gun, print those guns’ stats.',
      'Thanks to Padomay for asking.'
    ] },
    { date: '2026-11-04', title: 'Dropfleet Commander 2.4', items: [
      'Dropfleet Commander 2.4 is out, with TTCombat’s 4 November ship sheets and the v1.4 Ship Updates. Ship stats, admirals and refits follow them.',
      'The rules reference is the 2.4 rulebook, and ship rules such as Aegis, Escort and Vectored carry the 2.4 wording.',
      'Fleet building: Heavy and Colossal points together cannot exceed Medium points (rule 4.2).',
      'Hero: two Groups per fleet, and a Hero cannot take an Admiral.',
      'AP Dice Bonus replaces AP Re-roll, and Brace for Impact costs 1AP.',
      'A Feature Carrier that must be assigned a Deployable Feature now needs one before the fleet is valid. Deployable Features show their Hull.',
      'Ability picks that 2.4 removed from a faction’s table stop counting in saved fleets.',
      'Damage Control, repair rolls, and Fighter, Bomber, Torpedo and Mine activation follow 2.4.',
      'Calculator: Saturation Fire, Shields and Air to Air follow 2.4, and the weapon presets carry the new card stats.',
      'Faction reference pages follow the 2.4 data.',
      'Civilian and Misc ships follow TTCombat’s 4 November sheets: new costs (Type-87 Terminus Harvester 200, VX-22 Flenser 45, PRK-91 Provenance Ark 400, Jah’tar Startrader 108 and more), Mercenary (All), Hero on the Hyperyacht Somniferum, and Rare on the EX-7 and SLM-9.',
      'The Kalium KNC-5 is 66 pts and the KNC-12 113 pts, following the 2.4 Vent Cannon Turret price.',
      'Fighters and Bombers form Wings before they move, and the last Bomber step is Remove Attackers, in Interactive Rules and Play Mode.',
      'More fixes from the final cards: Cavern Minelayer +4 pts, Weaver’s Perth Viper at 9 attacks, Thebes Critical-2, London Turret Battery, Lysander Surgical Strike, and the Shaltari Feature Carriers.',
      'Bioficer: Catastrophe: weapons changed.',
      'Bioficer: Vertex: 30 to 33 pts, weapons changed.',
      'Bioficer: Fugue: weapons changed.',
      'Bioficer: Forestall: 38 to 35 pts, weapons changed.',
      'Bioficer: Fulcrum: 37 to 34 pts, weapons changed.',
      'Bioficer: Mantle: 65 to 68 pts.',
      'Bioficer: Monarch: 85 to 92 pts.',
      'Bioficer: Torrent: weapons changed.',
      'Bioficer: Tine: 52 to 50 pts, weapons changed.',
      'Bioficer: Tally: 85 to 77 pts.',
      'Bioficer: Domain: 65 to 63 pts, weapons changed.',
      'Bioficer: Diode: 75 to 73 pts.',
      'Bioficer: Cache: weapons changed.',
      'Bioficer: Cipher: 70 to 68 pts, weapons changed.',
      'Bioficer: Charger: 75 to 72 pts, weapons changed.',
      'Bioficer: Callous: 80 to 78 pts, weapons changed.',
      'Bioficer: Construct: 96 to 92 pts, weapons changed.',
      'Bioficer: Conqueror: weapons changed.',
      'Bioficer: Choral: 80 to 78 pts, weapons changed.',
      'Bioficer: Comet: weapons changed.',
      'Bioficer: Cosmic: weapons changed.',
      'Bioficer: Combine: weapons changed.',
      'Bioficer: Cataphract: weapons changed.',
      'Bioficer: Cacophony: 132 to 126 pts, weapons changed.',
      'Bioficer: Carronade: 120 to 112 pts, weapons changed.',
      'Bioficer: Sluice: "Feature Carrier" reworded.',
      'Bioficer: Sanctum: 185 to 180 pts.',
      'Bioficer: Stature: weapons changed.',
      'Bioficer: Syntax: 175 to 165 pts, weapons changed, "Feature Carrier" reworded.',
      'Bioficer: Synthesis: 230 to 205 pts, "Feature Carrier" reworded.',
      'Bioficer: Sierra: 185 to 170 pts, weapons changed, "Feature Carrier" reworded.',
      'Bioficer: Shade: 225 to 210 pts, "Feature Carrier" reworded.',
      'New mercenary: Kronos Barge, 57 pts, for UCM, PHR and Resistance fleets.',
      'Civilian Ships: Argonaut: weapons changed, "Thermal Lash" reworded.',
      'PHR: Achilles: weapons changed.',
      'PHR: Heracles: weapons changed.',
      'PHR: Romulus: ES 2+ to 3+, weapons changed.',
      'PHR: Echo: 28 to 25 pts, ES 4+ to 5+, KS 6+ to 5+, weapons changed.',
      'PHR: Europa: weapons changed.',
      'PHR: Calypso: "Advanced ECM Suite" reworded.',
      'PHR: Andromeda: launch assets changed.',
      'PHR: Medea: ES 3+ to 4+.',
      'PHR: Castor: 55 to 52 pts.',
      'PHR: Pollux: 65 to 61 pts, weapons changed.',
      'PHR: Philonoe: 65 to 70 pts.',
      'PHR: Pegasus: weapons changed.',
      'PHR: Electra: 50 to 53 pts, weapons changed.',
      'PHR: Ariadne: 60 to 57 pts, weapons changed.',
      'PHR: Cadmus: weapons changed.',
      'PHR: Jason: weapons changed.',
      'PHR: Meleager: weapons changed.',
      'PHR: Otera: 80 to 88 pts, weapons changed.',
      'PHR: Ajax: 114 to 110 pts, weapons changed.',
      'PHR: Perseus: weapons changed.',
      'PHR: Orion: 105 to 110 pts.',
      'PHR: Teucer: 130 to 122 pts, weapons changed.',
      'PHR: Hector: 134 to 130 pts.',
      'PHR: Sysyphus: weapons changed.',
      'PHR: Orpheus: 170 to 166 pts, weapons changed.',
      'PHR: Camilla Felix - Nanomatrix: weapons changed.',
      'PHR: Ptolemy: 174 to 168 pts, weapons changed, "Feature Carrier" reworded.',
      'PHR: Seleucus: 200 to 176 pts, weapons changed, "Feature Carrier" reworded.',
      'PHR: Leonnatus: 190 to 178 pts, weapons changed.',
      'PHR: Agamemnon: weapons changed.',
      'PHR: Priam: weapons changed.',
      'PHR: Agrippa: launch assets changed, "Holo Interference Field" reworded.',
      'PHR: Brutus: 210 to 205 pts, weapons changed.',
      'PHR: Cato: weapons changed.',
      'PHR: Antony: 200 to 195 pts, weapons changed, "Feature Carrier" reworded.',
      'PHR: Minos: weapons changed.',
      'PHR: Kairos: 210 to 200 pts.',
      'PHR: Rhadamanthus: 220 to 205 pts, weapons changed.',
      'PHR: Amphion: 230 to 250 pts, weapons changed.',
      'PHR: Augustus: 245 to 260 pts, weapons changed.',
      'PHR: Caesar: 270 to 295 pts, weapons changed.',
      'PHR: Octavius: 300 to 315 pts, weapons changed.',
      'PHR: Remus: ES 2+ to 3+, weapons changed.',
      'Resistance: Heavy Cruiser: 75 to 68 pts, weapons changed.',
      'Resistance: Tribune: 205 to 200 pts.',
      'Resistance: Coloniser: 265 to 255 pts.',
      'Resistance: Munifex: KS 6+ to 5+.',
      'Resistance: Seneca: ES 4+ to 5+, KS 6+ to 5+, "Explosive" reworded.',
      'Resistance: Newton: weapons changed.',
      'Resistance: Baleares: 55 to 52 pts, launch assets changed.',
      'Resistance: Armstrong: 65 to 70 pts.',
      'Resistance: Aldrin: ES 4+ to 5+, KS 6+ to 5+.',
      'Resistance: Guy Fawkes - Parliament: Thrust 9" to 11", weapons changed, "Explosive Detonation" reworded.',
      'Resistance: Strike Carrier: 35 to 32 pts, weapons changed.',
      'Resistance: Frigate: weapons changed.',
      'Resistance: Light Cruiser: weapons changed.',
      'Resistance: Cruiser: weapons changed.',
      'Resistance: Trafalgar: 122 to 116 pts, "Feature Carrier" reworded.',
      'Resistance: Jutland: 144 to 138 pts, "Feature Carrier" reworded.',
      'Resistance: Midway: 160 to 154 pts, "Feature Carrier" reworded.',
      'Resistance: Triumvir: 175 to 180 pts, "Repair Bay" reworded, "Box Of Scraps" reworded.',
      'Resistance: Phalanx: 185 to 190 pts.',
      'Resistance: Cyrus: "Repair Bay" reworded, "Box Of Scraps" reworded.',
      'Resistance: Actium: 180 to 175 pts, "Feature Carrier" reworded.',
      'Resistance: Salamis: 200 to 195 pts, "Feature Carrier" reworded.',
      'Resistance: Musashi: 175 to 160 pts, Thrust 7" to 5", Scan 6" to 4", Hull 15 to 18.',
      'Resistance: Lexington: 190 to 155 pts, Thrust 7" to 5", Scan 6" to 4", Hull 15 to 18.',
      'Resistance: Iowa: 175 to 155 pts, Thrust 7" to 5", Scan 6" to 4", Hull 15 to 18.',
      'Resistance: Vanguard: 230 to 220 pts, Thrust 7" to 5", Scan 6" to 4", Hull 15 to 18.',
      'Resistance: Pathfinder: 190 to 180 pts.',
      'Resistance: Explorer: 210 to 200 pts.',
      'Scourge: Raiju: 125 to 120 pts.',
      'Scourge: Shadow: weapons changed.',
      'Scourge: Nickar: weapons changed.',
      'Scourge: Hiruko: G 1-3 to 1-4, weapons changed.',
      'Scourge: Ebisu: G 1-3 to 1-4, weapons changed.',
      'Scourge: Harpy: 40 to 37 pts.',
      'Scourge: Apsasu: 60 to 68 pts.',
      'Scourge: Wraith: weapons changed.',
      'Scourge: Incubus: weapons changed.',
      'Scourge: Succubus: weapons changed.',
      'Scourge: Revenant: 66 to 61 pts, launch assets changed.',
      'Scourge: The Hated - Little Chaos: 90 to 83 pts.',
      'Scourge: Wyvern: 85 to 88 pts.',
      'Scourge: Shenlong: 135 to 132 pts.',
      'Scourge: Nereid: 190 to 180 pts, weapons changed.',
      'Scourge: Rusalka: weapons changed.',
      'Scourge: Nixie: 145 to 140 pts, weapons changed, "Feature Carrier" reworded.',
      'Scourge: Akuma: weapons changed.',
      'Scourge: Banshee: weapons changed.',
      'Scourge: Umbra: 235 to 225 pts, weapons changed, "Oculus Booster" reworded.',
      'Scourge: Gloam: weapons changed.',
      'Scourge: Kikimora: 230 to 215 pts, weapons changed, "Feature Carrier" reworded.',
      'Scourge: Melusine: weapons changed.',
      'Scourge: Fossegrim: 195 to 190 pts, weapons changed, "Feature Carrier" reworded.',
      'Scourge: Raum: weapons changed.',
      'Scourge: Nephilim: weapons changed.',
      'Scourge: Bael: 305 to 295 pts.',
      'Scourge: Samael: 285 to 275 pts.',
      'Scourge: Faust: 265 to 255 pts, weapons changed.',
      'Shaltari: Sapphire: Sig 6" to 3", weapons changed.',
      'Shaltari: Helium: G 1-3 to 1-4, weapons changed, "Void Skip" reworded.',
      'Shaltari: Topaz: 43 to 38 pts, Sig 4" to 3".',
      'Shaltari: Jade: 50 to 45 pts, Sig 4" to 3".',
      'Shaltari: Opal: 45 to 49 pts, Sig 4" to 3", "Shield Booster" reworded.',
      'Shaltari: Amethyst: 43 to 39 pts, Sig 4" to 3".',
      'Shaltari: Silicon: Thrust 6" to 8", Sig 6" to 2", weapons changed, launch assets changed.',
      'Shaltari: Selenium: 55 to 51 pts, Thrust 6" to 8", Sig 6" to 2".',
      'Shaltari: Strontium: 58 to 54 pts, Thrust 6" to 8", Sig 6" to 2".',
      'Shaltari: Gallium: 60 to 55 pts, Sig 6" to 3".',
      'Shaltari: Chromium: Sig 6" to 3", weapons changed.',
      'Shaltari: Iridium: 60 to 63 pts, Sig 6" to 3", weapons changed.',
      'Shaltari: Cobalt: 56 to 52 pts, Sig 6" to 3", weapons changed.',
      'Shaltari: Aquamarine: Sig 6" to 3", weapons changed.',
      'Shaltari: Amber: 100 to 96 pts, Sig 6" to 3".',
      'Shaltari: Granite: 115 to 110 pts, Sig 6" to 3", weapons changed.',
      'Shaltari: Turquoise: Sig 6" to 3", weapons changed.',
      'Shaltari: Emerald: 115 to 106 pts, Sig 6" to 3".',
      'Shaltari: Jet: Sig 6" to 3", weapons changed.',
      'Shaltari: Obsidian: 135 to 130 pts, Sig 6" to 3", weapons changed.',
      'Shaltari: Onyx: Sig 6" to 3".',
      'Shaltari: Scoria: 175 to 160 pts, Sig 6" to 3", weapons changed.',
      'Shaltari: Seti the Kinslayer - Spear of Anubis: Sig 6" to 3".',
      'Shaltari: Mesolite: 180 to 166 pts, Sig 6" to 3", "Feature Carrier" reworded.',
      'Shaltari: Natrolite: 184 to 172 pts, Sig 6" to 3", "Feature Carrier" reworded.',
      'Shaltari: Ruby: Sig 6" to 3", weapons changed.',
      'Shaltari: Hematite: 175 to 165 pts, Sig 6" to 3".',
      'Shaltari: Goethite: 210 to 195 pts, Sig 6" to 3".',
      'Shaltari: Spinel: 225 to 215 pts, Sig 6" to 4", weapons changed, "Feature Carrier" reworded.',
      'Shaltari: Painite: Sig 6" to 4", weapons changed, "Feature Carrier" reworded.',
      'Shaltari: Euclase: Sig 6" to 4", "Feature Carrier" reworded.',
      'Shaltari: Boracite: 200 to 190 pts, Sig 6" to 4", "Feature Carrier" reworded.',
      'Shaltari: Actinium: Sig 8" to 4", weapons changed.',
      'Shaltari: Lanthanum: 265 to 285 pts, Sig 8" to 6", weapons changed.',
      'Shaltari: Cerium: Sig 8" to 6", weapons changed.',
      'Shaltari: Thorium: Sig 8" to 6", weapons changed, launch assets changed.',
      'Shaltari: Plutonium: Sig 12" to 8".',
      'UCM: Warsaw: weapons changed.',
      'UCM: Perth: weapons changed.',
      'UCM: Washington: weapons changed, launch assets changed.',
      'UCM: Santiago: 20 to 23 pts, KS 6+ to 5+.',
      'UCM: Taipei: 40 to 37 pts.',
      'UCM: Jakarta: weapons changed.',
      'UCM: New Orleans: 45 to 42 pts, KS 3+ to 4+.',
      'UCM: Sheffield: G 1-2 to 1-4, weapons changed.',
      'UCM: Detroit: G 1-2 to 1-4.',
      'UCM: Istanbul: 50 to 57 pts, Scan 6" to 10", weapons changed.',
      'UCM: Vienna: 66 to 60 pts.',
      'UCM: Reykjavik: weapons changed.',
      'UCM: Nuuk: weapons changed.',
      'UCM: Vancouver: launch assets changed.',
      'UCM: Kyiv: weapons changed.',
      'UCM: Rhiannon Major - Leaden Triad: weapons changed.',
      'UCM: Osaka: weapons changed.',
      'UCM: New Cairo: weapons changed.',
      'UCM: Rio: weapons changed.',
      'UCM: Berlin: 80 to 78 pts, weapons changed.',
      'UCM: Bruges: 84 to 80 pts, weapons changed.',
      'UCM: Bucharest: weapons changed.',
      'UCM: Geneva: lore.',
      'UCM: San Francisco: 100 to 95 pts.',
      'UCM: Vilnius: weapons changed.',
      'UCM: Edmonton: 135 to 130 pts, weapons changed.',
      'UCM: Las Vegas: 145 to 155 pts, weapons changed.',
      'UCM: Francis Mendoza - Flying Dutchman: weapons changed, known ships.',
      'UCM: Yokohama: 160 to 148 pts, weapons changed, lore.',
      'UCM: Busan: 166 to 156 pts, lore.',
      'UCM: Johannesburg: weapons changed.',
      'UCM: Siam: 180 to 175 pts.',
      'UCM: Hong Kong: 185 to 175 pts, weapons changed, lore.',
      'UCM: New Dubai: 215 to 205 pts, lore.',
      'UCM: Rotterdam: 195 to 185 pts, weapons changed, lore.',
      'UCM: Milwaukee: 225 to 215 pts, lore.',
    ]},
    { date: '2026-10-24', title: 'New mercenary: PSC Interdictor', items: [
      'The PSC Interdictor, from TTCombat’s 1 October Civilian Ships sheet, can join any fleet: 48 pts, groups of 2 to 4, Rare. Rapid Drop, Vectored, Boarding Pods, and Interdiction Mass Drivers with Arrest-4 and Scald-1 that also cripple Navigation on Weapons Free.',
      'Civilian Ship scenarios can use the Interdictor as their Civilian Ship.',
      'The Scenario Only liners and barges show sharper pictures, taken from the new sheet.',
    ]},
    { date: '2026-09-28', title: 'UCM: Francis Mendoza', items: [
      'The Flying Dutchman captain is Francis Mendoza again. TTCombat\'s download server hands out two copies of the UCM stats PDF, and the newer one (built 1 September) says Francis. The 25 September change back to Frances came from the older copy.',
      'The ship keeps its art under either spelling.',
    ]},
    { date: '2026-09-25', title: 'Sign in with Discord', items: [
      'Sync Fleets Online now has a Sign in with Discord button. Your fleets save to your Discord account and appear on any device you sign in on, with no Sync Token to type. Sync Tokens still work as before.',
      'Signing in with Discord on a device that already used a Sync Token keeps that token in step too, so devices still on the token and devices on Discord share one list.',
      'Returning visitors see a one-time tip about it under the menu button. Tapping the tip opens Sync Fleets Online.',
    ]},
    { date: '2026-09-25', title: 'New heroes: Seti the Kinslayer and Aeon', items: [
      'Shaltari: Seti the Kinslayer joins in the Spear of Anubis, 170 pts. A Shield-4+ heavy cruiser with an Ancient Thermal Lance Cannon, Dropships and Torpedoes, and Seti Alpha Strike.',
      'Bioficer: Aeon - The Ring Ship, 175 pts. A heavy cruiser with Genitor Bomblets, Launch 5 Fighters & Bombers, and Summoning.',
      'UCM: TTCombat changed the Flying Dutchman captain back to Frances Mendoza. The ship shows its art again.',
      'Phone: Sluice, Source, Syntax, Synthesis, Sierra, Shade and other Bioficer ships now show their art and appear in the ship list.',
    ]},
    { date: '2026-09-21', title: 'Phone menu scrolls', items: [
      'On a short phone screen the Settings menu ran off the top, and dragging it to reach Sync Fleets Online closed it or snapped it back. The menu fits the screen now and scrolls, so every item can be reached.',
    ]},
    { date: '2026-09-19', title: 'Copied list shows group points', items: [
      'A multi-ship line in the copied text list now shows what the whole group costs, so two Kyivs read 120 pts, not 60. Thanks to devil dodge for spotting it.',
    ]},
    { date: '2026-09-14', title: 'Shaltari battlecruiser models', items: [
      'The Sapphire, Ruby, Goethite and Hematite link to both TTCombat kits, the plastic Battlecruisers and the resin Battlecruisers (direct only).',
      'The Goethite and Hematite show their resin sculpt too, a different model from the plastic one.',
    ]},
    { date: '2026-09-14', title: 'Feature Carrier filter', items: [
      'Add Group has a Feature Carrier filter, for every ship that carries a Deployable Feature. Thanks to Lou Branch for asking.',
    ]},
    { date: '2026-09-14', title: 'Famous admirals: group count and AP', items: [
      'A famous admiral’s flagship counts as a group, so Helena of Asgard’s Pompeius is your third Heavy group and counts against the game size.',
      'AP per turn is one plus your Admiral’s Level (rulebook 6.1). It had left out the one.',
    ]},
    { date: '2026-09-13', title: 'No WarLore footer on phones', items: [
      'The fleet list no longer ends with the big WarLore footer. The small credits footer stays.',
    ]},
    { date: '2026-09-13', title: 'Unit Reference card preview', items: [
      'The Unit Reference card on the home screen fades in a picture of the reference on hover, like the other cards.',
    ]},
    { date: '2026-09-13', title: 'Scenario Generator: Location', items: [
      'A rolled scenario can say where the battle is fought: one of 37 orbital places from the Commander Universe lore, each with a short account of what happened there. Pick any place from the list, or turn Location off; it prints and travels in the Share Link.',
    ]},
    { date: '2026-09-13', title: 'Scenarios: printouts match the screen', items: [
      'Printed scenarios use the same type as the screen: Roboto Slab titles and headings, named rules on the gold highlighter (red and blue for each side) and 9pt body text, with labels in black and nothing that looks like a button.',
      'A rolled scenario from the Scenario Generator prints at an 8pt body so a typical roll stays on one page; a long one continues on a second page with its sections, tables and map whole.',
    ]},
    { date: '2026-09-13', title: 'Unit Reference', items: [
      'Unit Reference, in Settings under Interactive Rules: every ship each faction fields, grouped Light, Medium, Heavy, Colossal (and Payload for the Bioficers), with the famous admirals’ flagships, the Misc ships and the space stations. Search finds ships by name, weapon or rule.',
      'Tap a ship for its full ship card: points, stats, weapons, launch, every loadout option, the hardpoint list, the Deployable Features a carrier can take, the Ship Rules and every rule. The ⋯ menu exports the whole faction as a PDF.',
      'A desktop Unit Reference link (#units/ucm/new-york) opens the same ship on a phone.',
    ]},
    { date: '2026-09-13', title: 'Desktop app: print a whole faction', items: [
      'The desktop Unit Reference prints a whole faction: every ship card, the hardpoint lists, Deployable Features, station armaments and every rule in full.',
    ]},
    { date: '2026-09-13', title: 'Desktop app: Unit Reference', items: [
      'The desktop app has a new Unit Reference on its home screen: every ship each faction fields, grouped by weight class, with flagships, Misc ships and space stations, and each ship’s full ship card and rules.',
    ]},
    { date: '2026-09-13', title: 'Scenario refs laid out like the Dropzone page', items: [
      'The game sizes sit two by two under the Players selector, each size with its points on one line.',
      'A Variant’s weapons in a narrow window wrap by word, with their special rules on their own line, so nothing is cut off.',
      'The scenario pages end with the WarLore footer, as the Dropzone scenario page does.',
      'The small credits footer stays at the bottom of the screen until you reach the WarLore footer.',
    ]},
    { date: '2026-09-13', title: 'Game size switch on Staggered scenarios', items: [
      'Scenarios that use Staggered Deployment get the game size switch, now with Reconquest. Staggered shows how many Groups X is for the size you pick.',
    ]},
    { date: '2026-09-13', title: 'Imminent, Backline and Staggered as round-by-round steps', items: [
      'On the scenario pages, Imminent, Backline and Staggered Deployment read as Round 1, Round 2+ and Round 3+ steps instead of a paragraph.',
    ]},
    { date: '2026-09-13', title: 'Civilian Ship scenarios: pick any Civilian Ship', items: [
      'Scenarios with a Civilian Ship show the Princess Liner, with its stats, rules, known ships and lore. Pick any of the 20 Civilian Ships from the book instead; the page remembers your pick.',
    ]},
    { date: '2026-09-13', title: 'Scenario Generator: Print and Share buttons', items: [
      'Print and Share Link to This Scenario have big icons with their words.',
      'Print Features Reference, next to Print, leaves the Features and Dropsite tables off the printout. On by default.',
    ]},
    { date: '2026-09-13', title: 'Scenario Generator: Share Link', items: [
      'The Scenario Generator has a Share Link button. The link opens the same scenario, with the same player count.',
    ]},
    { date: '2026-09-13', title: 'Game Summary from the rules', items: [
      'The top of Interactive Rules links to Andrew Yep’s Game Summary.',
    ]},
    { date: '2026-09-13', title: 'Scenario score sheets: VP you can see go up', items: [
      'Scenario score sheets: when a player’s VP goes up, their total pops and +VP rises from the button you pressed.',
    ]},
    { date: '2026-09-13', title: 'Rules Reference is now Interactive Rules', items: [
      'The searchable, linked rulebook in Settings is now called Interactive Rules. A link to it opens straight onto the rules on a phone too.',
    ]},
    { date: '2026-09-13', title: 'Desktop app: print preview ability names wrap', items: [
      'On a narrow window the desktop print preview’s Abilities table keeps its rows, so each name wraps beside its AP cost instead of being cut off.',
    ]},
    { date: '2026-09-13', title: 'Desktop app: nothing scrolls sideways on a narrow window', items: [
      'The desktop builder, print preview, Interactive Rules, the scenario list and the faction quick references all fit a narrow screen instead of scrolling sideways.',
    ]},
    { date: '2026-09-13', title: 'Nothing scrolls sideways', items: [
      'The ship picker filters and the Collection faction tabs wrap onto more lines, and Interactive Rules tables fit the screen, so no part of the phone app scrolls sideways.',
    ]},
    { date: '2026-09-13', title: 'Credits stay in view on the fleet list', items: [
      'The credits line rides just above the Create Fleet bar as you scroll the fleet list, and settles above the WarLore footer when you reach it.',
    ]},
    { date: '2026-09-13', title: 'WarLore footer on the phone app', items: [
      'The fleet list ends with the WarLore footer, linking the other WarLore tools and channels. It does not appear on any other screen.',
    ]},
    { date: '2026-09-13', title: 'Rulebook section numbers on the printed sheet', items: [
      'Rules on the printed sheet end with their rulebook section number in small grey type (Aegis-X 14.1.1, Penetrator 14.2.24). Rules that are only in a faction’s stats have no rulebook section and show none.',
    ]},
    { date: '2026-09-13', title: 'Printed Abilities table: group names down the side', items: [
      'Each group in the printed Abilities table (your admiral’s, Core Abilities) is named down the left edge beside its own rows, with a rule between groups, instead of a grey heading row. The table no longer has an Abilities title above it.',
    ]},
    { date: '2026-09-13', title: 'Crit values on every printed sheet', items: [
      'The crit value (2 over Lock, for weapons whose rules use criticals) now prints in the Table layout too. It was only on Cards and Big cards.',
      'Launch assets show their crit value, on screen and on the sheet, when the asset or its bay has a rule that uses criticals, such as Penetrator torpedoes.',
      'Printing from the phone app now shows crit values on weapons and launch assets.',
    ]},
    { date: '2026-09-14', title: 'Famous admirals: their flagship counts', items: [
      'A famous admiral’s flagship counts toward the group tally and its weight class, the way it does on the table. A Heavy flagship read as two Heavy groups instead of three, and the fleet looked one group under the cap.',
      'The admiral picker says the Ability Point you generate anyway is on top of your Admiral’s Level (rulebook 6.1).',
    ]},
    { date: '2026-09-13', title: 'Scenarios: 1st edition scenarios converted', items: [
      'Eleven 1st edition scenarios are converted to the current rules, with redrawn maps: The Ancient Relic with the Automated Dreadnought, the three Advent scenarios, and seven of the Core Scenarios. Each is marked From 1st edition. A Skirmish, Clash or Battle switch shows the Dropsites that game size uses. Moonshot, the Princess Liner scenarios and the Tournament Pack are gone: TTCombat’s current versions are already on the page.',
    ]},
    { date: '2026-09-12', title: 'UCM: Francis Mendoza', items: [
      'TTCombat corrected the Flying Dutchman captain’s name in the UCM stats PDF, from Frances to Francis. The ship, its lore and the printed sheet now match.',
    ]},
    { date: '2026-09-12', title: 'Scenarios: Dragonslayer and the Ether Drake', items: [
      'The Scenario Reference has Dragonslayer, with its map, and the Ether Drake’s stats, weapons, rules and lore under it.',
      'Dragonslayer was an older-edition scenario, so it now uses current rules: both players Close from opposite edges, Micrometeor Clouds and Dense Debris Fields, Standard Scoring with Medium Space Stations, and the Drake activating in the End Phase.',
      'The Ether Drake has current stats: ES 3+, KS 3+, BS 5+, Energy Dragon’s Breath with Flash-1 and Scald-1.',
    ]},
    { date: '2026-09-12', title: 'Lore: hull length and displacement', items: [
      'The Armstrong Destroyer, Aldrin Colony Ship, Collins Support Carrier, Helium Voidflyer, Harpocrates Guerrilla Lighter, Hiruko Boarding Cutter, Seneca Detonator, Newton Kill-Sat, Galileo Orbital Telescope and Pungari Thresher Hive Ship show their Length and Displacement under their lore, and the Pungari its Beam and Height too.',
    ]},
    { date: '2026-09-12', title: 'Interactive Rules: four tables put back together', items: [
      'Four rulebook tables that had come through as loose lines are proper tables again: the Tonnage restrictions, the core Ability costs, the Game Round phases, and the Battalion deployment targets. Same words as the book, in their grid.',
    ]},
    { date: '2026-09-12', title: 'Export PDF: cleaner sheet', items: [
      'Stat numbers are bigger, all text is black, and the divider lines are gone.',
      'The hull number shows once, beside its boxes, and a single ship no longer reads “1×”.',
    ]},
    { date: '2026-09-12', title: 'Export PDF: every Ability you can use', items: [
      'The Abilities table lists everything your fleet can use: each admiral’s own Abilities and chosen picks, Command Abilities from ships like the Rotterdam and Venice, ship Abilities like Fully Fuelled and Battalion Support, and the Core Abilities.',
      'While an admiral still has picks to make, the rest of its Abilities Table prints with tick boxes.',
      'Core Abilities print even without an admiral, and their text now matches the rulebook word for word.',
      'Five Famous Admiral bonuses missing from the ship cards were added from the official stats: Cull the Weak (Helena of Asgard), Doomed (Enslaver), Death Mistress (Baba Yaga), Godray Lightvice (Atom) and Twins (Twins of Aaru).',
    ]},
    { date: '2026-09-12', title: 'Export PDF: the full sheet', items: [
      'Space stations print their stats, hull boxes, weapons, chosen armaments and upgrades, and every rule in full.',
      'Admiral abilities print as a table with AP cost and effect, including each admiral’s own ability and the Core Abilities.',
      'Launch assets include bays from refits and systems, and rules granted by refits and system effects are printed.',
      'Every secondary objective prints as a checklist, with your picks ticked.',
      'Hull tick boxes, per-ship points, tonnage and the fleet description are on the sheet.',
      'Printing from the fleet list no longer prints the last fleet you opened.',
      'A shared fleet link can no longer put markup or script onto the sheet, and its points are recalculated from the ship data.',
    ]},
    { date: '2026-09-11', title: 'Interactive Rules: the Dropsite icons', items: [
      'The Dropsites table shows each type’s icon, the S, M and L station discs and the city blocks, lifted from the rulebook page.',
    ]},
    { date: '2026-09-11', title: 'Scenarios: every published scenario, and a separate generator', items: [
      'A Scenarios page lists every published Dropfleet scenario by book. Open one to see its map with every rule it names explained word for word, and keep score with the round and VP tracker.',
      'Tap a station, city, Feature, Large Object or named Civilian ship on a scenario map to see its stats. The rulebook’s six small maps are redrawn crisp.',
      'The Scenario Generator moved here from Neocities and now only rolls. Its map uses the real Feature tokens, the Features and Dropsite Reference are tables, and the type is easier to read.',
      'Mandatory Festivities reads Raze, where the book misprints Raise.',
      'A switch in the header takes you to the Dropzone Commander scenarios.',
      'The scenario list puts commas between the deployments and scoring it names.',
      'A scenario page names its deployment and scoring rules in bold at the start of their paragraphs, the way the Dropzone pages do, instead of in dark labels.',
      'A generated scenario no longer carries credit or copyright lines under it; the footer already has them.',
      'The Dropzone Scenarios card is off the landing page; the scenario pages link across to Dropzone from their header.',
      'A generated scenario shows only the deployment line for your player count, and changing the count redraws the same scenario. The Deployment Type text is now the rulebook’s own: Encirclement’s note had been reworded, and bold the book does not print had been added.',
      'A Game Summary card on the home page opens Andrew Yep’s three-page summary of the round sequence, core abilities, Dropsites and ship special rules.',
      'Scenario pages and the generator have a score sheet in place of the round and VP bar: tick or count each scoring rule, with its VP from the rule itself, choose the round, and switch between players for a running total.',
      'Generator Variants follow the book more closely: Gridlocked only arms the Medium Cities it turns into Stations, Secure Comms Array falls back to Small Cities when there is no Medium City, and the Variant text is word for word. Scenario pages read in a clearer order: the objective first, then the Standard Scoring it uses, under a middle heading step; Roboto Slab is kept for titles and headings.',
      'The generator is calmer: rolls show as die faces beside each heading instead of "(result: N)", option tiles lose their borders and number boxes, Random sits beside each section name, and the info circle, coloured labels and gold diamonds are gone. Labels no longer print pale.',
      'Tap a Micrometeor Cloud, Dense Debris Field, Planetary Ring or Large Object, on a map or in the scenery text, to read its rules. That text is now the rulebook’s own, word for word: Large Objects had been reworded, and bold the book does not print had been added.',
      'Orbital Support’s map shows the Medium Space Station with its Military Outposts. Turn its Variant on and they become Hangars on the map, stats included.',
    ]},
    { date: '2026-09-11', title: 'Interactive Rules: the whole rulebook', items: [
      'Interactive Rules now carries the entire Dropfleet Commander rulebook, verbatim, the same as the desktop app. Every chapter, section and table is there to read.',
      'The example ship card and the legend open chapter 1; the book’s diagrams (Base Contact, Coherency, weapon Arcs, Move, the Explosion chain) sit with the rule they show; the searchable Special Rules glossary lives under chapter 14.',
      'It cross-links: tap a section number, a rule name or a keyword to jump to where it is defined. Tap Scenarios to open the full Scenario Reference.',
      'The token counters appear inline with the rule that uses them (Atmosphere, Spikes, Crippling Effects, Launch assets, Dropsite features, Battalion, Activation and Pass), plus the full Tokens reference at the end.',
    ]},
    { date: '2026-09-09', title: 'Interactive Rules: the tokens, as they look on the table', items: [
      'Interactive Rules has a new Tokens section showing every counter off the official downloadable token sheet: Spikes, the six Crippling Effects, the Atmosphere marker, and the Dropsite Features and City.',
      'Each Crippling Effect shows the 2D6 result that causes it, so you can read the whole table off the pictures.',
      'They are the real tokens, traced as vector from the official sheet, so they are the same shapes sitting in front of you.',
    ]},
    { date: '2026-09-01', title: 'Interactive Rules: a searchable special-rules reference', items: [
      'Settings now has Interactive Rules. It opens a Card Breakdown legend, what every stat, arc, damage type and tonnage letter on a ship card means, and a searchable list of every special rule. Tap any rule to read it.',
      'Type in the search box to filter the rules instantly, or use the numbered section jumps at the top.',
      'For the full rules, each section links straight to the official Dropfleet Commander rulebook, a free download from TTCombat.',
    ]},
    { date: '2026-09-01', title: 'Sign in with Google', items: [
      'You can now sign in with Google instead of carrying a six-word Sync Token between devices. Sign in here and on your computer with the same account, and your fleets are on both.',
      'The Sync Token stays, under the sign-in button, for anyone who wants sync without an account. Every token already in use keeps working.',
      'If you had a token before signing in, the sheet offers to bring those fleets into your account, combining the two lists rather than replacing either.',
    ]},
    { date: '2026-08-31', title: 'Printing, and a flagship on the printed sheet', items: [
      'A famous admiral\'s ship is now on the printed sheet, with its stats, weapons, launch assets and rules like any other group. It showed on the fleet screen and in Play Mode but the printout listed only the admiral\'s name, so a Resistance list with Magellan printed without the Coloniser.',
      'Printing from the browser rather than Export PDF used to send a blank page: the print stylesheet hides everything except a sheet that had not been built yet. It is built now for whoever starts the print, and cleared afterwards so a later print can never send a fleet you have since left.',
      'The field you paste a Sync Token into is labelled "Enter a Sync Token from another device" rather than "Already have one?".',
      'Command Ship-X now raises the Level of the admiral aboard that hull here too, matching the desktop app: "Increase the Level of any Admiral assigned to this Ship by X." The fleet screen, the admiral page, Play Mode and the printed sheet all show the raised Level and where it came from.',
      'New Mombasa lore said two light torpedoes; its ship card carries one Medium Torpedo. The lore now matches the card.',
    ]},
    { date: '2026-08-30', title: 'Fleet totals pinned to the top of the list', items: [
      'The points total, Groups used against the cap, and a per-weight-class count (Light, Medium, Heavy, Colossal) now sit in a bar pinned below the header, so they stay in view as you scroll through your groups.',
      'Colossal shows against its limit and the tally turns red if you go over a cap.',
      'The numbers match the ones the app already uses to validate the fleet, so nothing drifts between them.',
    ]},
    { date: '2026-08-29', title: 'Two hero cruisers, a civilian hauler and the first Bioficer stations', items: [
      'UCM: Frances Mendoza and the Flying Dutchman, 136 pts. A Vectored heavy cruiser with a Cobra Heavy Laser Pair and two Arowana Missile Turrets.',
      'PHR: Camilla Felix and the Nanomatrix, 146 pts. Regenerate-3, a Glaive Lance, and Repair Nanomachines, which helps friendly ships within 6" repair crippling effects and recover hull.',
      'Any fleet can hire the MK Mass Transporter, 41 pts. Its Bulk Lighter ability adds a Battalion to a nearby drop, or two if they come down in Bulk Landers.',
      'Bioficers get their first two space stations: the Hypershredder at 220 pts, whose Dimensional Hypershredder picks Energy or Kinetic as it fires, and the Hypersummoner at 200 pts, which places Wings anywhere within 18".',
    ]},
    { date: '2026-08-21', title: 'Four Bioficer ships get their second weapon back', items: [
      'The Binary and Brutal Battleships each show two Scythe Nodules again, the Carronade two Barb Launchers, and the Cacophony two Scythes — all four are printed twice on their stat cards.',
      'These were removed in July as a suspected double-firepower bug. The check used a data file the app does not load, which still held the collapsed values an earlier audit had already fixed against the PDFs.',
      'The Melter now fires both its Thermator Cage profiles; only the Long Range one was listed.',
      'The Resistance VX Bomb rule matches the wording TTCombat now uses. They re-issued the stats PDF without changing its name, date or version, so the monthly downloads check could not see it.',
    ]},
    { date: '2026-08-18', title: 'Play Mode fixes from table feedback', items: [
      'Famous admirals\' ships now appear in mobile Play Mode, with their own hull track — damage syncs between phone and desktop.',
      'Flagship costs now count toward their weight-class totals and the composition bar (mobile read “Medium points (0)” with a Catastrophe on the table).',
      'Play Mode shows full Fighter/Bomber/Torpedo stats on every ship, including launch granted by a loadout or system.',
      'Genitor Towers and Bioficer Cells no longer activate as Groups — they keep a hull card, per the Payload rules.',
      'Reorder your Groups and collapse them in Play Mode; collapsed cards keep Order, Spikes and hulls visible.',
      'Official TTCombat token art for Spikes and Crippling Effects. The Spike tracker is one tappable token that fills up.',
      'The Opp Groups counter and pass-token auto-calc are gone — the rules stay behind the Pass tokens button, and the header fits one row.',
      'A custom Reconquest points limit now raises the Group cap: +4 per full 1000 over 3001, so 5000 pts allows 32.',
    ]},
    { date: '2026-08-11', title: 'Add Admiral moved into the fleet overview (desktop)', items: [
      'On the desktop site the Admiral slot lived on the left rail, which folds into a bottom sheet on a narrow window and hid Add Admiral below the fold. It now sits in the middle panel above Space Station. This app was never affected: admirals have always been on the fleet screen here.',
    ]},
    { date: '2026-08-11', title: 'My Collection', items: [
      'Settings now has My Collection: record how many of each ship you own, faction by faction, with a running total of models and points owned. The ship picker gains an "in collection" chip and an In-collection filter so you can build only from what is on your shelf.',
      'It reads and writes the same saved collection as the desktop app, so anything you already recorded there shows up here.',
    ]},
    { date: '2026-08-11', title: 'Army-list import, fleet backups and model links', items: [
      'You can now import a New Recruit army list. Paste one into Import and it resolves the faction by ship names, matches loadouts to the weapons listed, and reports anything it could not map rather than importing silently.',
      'Settings gained "Back up all fleets", which downloads every fleet as one JSON file. Pasting that file back into Import restores them, adding to what you already have rather than replacing it.',
      'Ship cards now show their buyable model versions and alternate sculpts, linked to the TTCombat store, on the 19 ships that have them.',
    ]},
    { date: '2026-08-11', title: 'Torpedoes and Boarding Pods are separate again', items: [
      'A ship card showed one merged "Torpedoes / Boarding Pods" chip. Those are different things: torpedoes attack, boarding pods board. 67 ships read wrongly because of it, including 18 that carry only Boarding Pods yet looked like they could throw torpedoes, and 43 the other way round. Each launch type now gets its own chip, matching desktop.',
      'Fighters were also merged with Bombers, and Dropships with Drop Pods and Bulk Landers. Those are split too, so the Thebes now correctly reads Boarding Pods, Bulk Landers and Drop Pods.',
      'The Zenith and Zodiac Dreadnoughts claimed a Torpedo launch they only get from an optional system. Ships with fixed launches no longer advertise optional extras.',
      'New icons for Bombardment, Group size and Fire Ships. The old Bombardment glyph was near-identical to the "Other launch asset" one, and Group size was two dots that read as an ellipsis.',
      'The footer now links to the Dropzone builder, as desktop\'s does.',
    ]},
    { date: '2026-08-02', title: 'Fewer ships wrongly offering a Deployable Feature', items: [
      'Some ships that always carry one fixed feature, like the M-Type Barge\'s Military Outpost or the EX-7 Packet Runner\'s Hangar Feature, were being offered a picker of unrelated faction features instead. The picker now only appears on ships whose rules genuinely let you choose.',
      'Mobile also had every Bioficer Porter S ship (16 of them) wrongly showing that picker; that fallback is gone.',
    ]},
    { date: '2026-08-01', title: 'New Resistance edition, plus two new ships elsewhere', items: [
      'The Resistance now follow the 31 July stats. Ten new ships join them: the Secutor and Retiarius Grand Cruisers, the Trafalgar, Jutland and Midway Supercruisers, the Xerxes, Darius and Cyrus Battlecruisers, and the Actium and Salamis Battle Carriers.',
      'Three new Resistance Deployable Features, the ICBM Silo, the Ark Lander and the Scanner Dome, and a new Bombardment Torpedo launch asset.',
      'The Actium and Salamis choose two Deployable Features each, and may take the same one twice. Both apps now offer a picker per slot instead of one.',
      'The Cyrus is Rare, so the usual one per Skirmish, two per Clash, three per Battle and four per Reconquest limit is enforced on it.',
      'Resistance price and gun changes: the Phalanx is 185 pts and its Long Battery splits into a Half and a Full Battery; the Senator is 155 pts and gains a Missile Turret Pair alongside a smaller Salvo; the Tribune is 205 pts, which also drops Hagen to 250. The Centurion and Gladiator can both take a Drive Refit for +25 pts and 3 inches of Thrust, and the Centurion Full Battery now hits with Critical-1 and Fusillade-2.',
      'Shaltari: Nefertem of the Dawn joins in the Invisible Light, a cloaked heavy destroyer with a Microwave Crescent.',
      'Every fleet can now hire the M.A.B. 67 Fuel Transport. Its Fuel Transporter rule gives a Group nearby extra movement, and Ignite Reserves lets it go out in a fireball.',
    ]},
    { date: '2026-07-31', title: 'The Admiral warning waits its turn', items: [
      'Adding your first ship no longer immediately flags "Fleet must contain an Admiral". The warning now holds off until you have spent a third of your points limit, by which point picking an admiral is a real decision rather than a nag on an almost empty list.',
    ]},
    { date: '2026-07-29', title: 'Sync your fleets across devices', items: [
      'New Sync Fleets Online option (Settings on desktop, the menu on mobile). Opting in gives you a Sync Token, a six-word phrase. Put that phrase into any other device and your fleets load there and stay in step.',
      'There is no account and no password. The token is the only key, so anyone you give it to can read and change your fleets. The app says so before you opt in.',
      'Entering a token combines both sets of fleets rather than replacing either, and it tells you the counts first. Nothing is overwritten and nothing is lost.',
      'Deleting a fleet on one device deletes it everywhere instead of reappearing on the next sync. You can stop syncing on one device and keep your fleets, or delete the online copy outright.',
      'The Sync Token stays on the device once you enter it, so a phone keeps syncing on its own. It refreshes when you open the app, when you switch back to it, when a lost signal comes back, and after any change you make.',
    ]},
    { date: '2026-07-29', title: 'Mobile: icons in the menus', items: [
      'Every button in the options menu, the fleet menu and the battlegroup menu now has an icon, so you can find the one you want without reading every line.',
      'Removed Two-column print. At phone export sizes the two columns were too cramped to read. Print preview on desktop still offers it.',
    ]},
    { date: '2026-07-29', title: 'Back button closes what is open', items: [
      'The phone back gesture (or hardware back key) used to leave the app entirely when a ship card or picker was open. It now closes the top panel, then steps back through the screens you came from, and only leaves once you are at your fleet list.',
    ]},
    { date: '2026-07-21', title: 'Download the app for offline use', items: [
      'The menu now has Offline use... One button downloads every faction, rule and ship image, about 28 MB, so the app works at a table with no signal. Before, only pages you had already opened were saved.',
      'It refreshes itself on wifi once it is over a week old. Delete downloaded data frees the space; saved fleets are never affected.',
    ]},
    { date: '2026-07-19', title: 'Report a bug, with a screenshot', items: [
      'Added a "Report a bug" link (Settings on desktop, the menu on mobile). It opens a short form on GitHub where you can paste or drag a screenshot straight into the report, which the existing email link made awkward.',
      'The email feedback link is unchanged and still there for general thoughts.',
    ]},
    { date: '2026-07-19', title: 'Clipped text sweep', items: [
      'Audited both apps for text being cut off. Weapon names could be truncated with an ellipsis in the ship picker and the combat calculator, which meant a name like "UF-4200 Mass Driver Turret Core Battery" could not be read in full. Weapon names now wrap instead of being cut off.',
      'Sculpt labels on the ship art carousel no longer truncate either.',
    ]},
    { date: '2026-07-19', title: 'Mobile: live points counter and long ship names', items: [
      'The points counter in the top bar went stale after removing a ship or group. It only refreshed when you moved between screens, so it disagreed with the fleet total on the page. It now updates the moment anything changes.',
      'Long ship names no longer run into the points value on the right, and they are never cut off with an ellipsis. Names that do not fit on one line wrap onto a second line instead.',
    ]},
    { date: '2026-07-19', title: 'Crippled ships: rules correction', items: [
      'Removed some halving damage stuff. I\'m sorry.',
      'Play Mode used to show every weapon\'s Attack dice halved once a Capital Ship was Crippled. That is not a Dropfleet rule and never has been. Rulebook 7.3.6 says a Capital Ship reduced below half its starting Hull rolls 2D6 once on the Crippling Effects table, and nothing more. Weapon profiles are unaffected. Attack values now display unchanged.',
      'Crippled threshold corrected. It triggered at exactly half Hull; the rulebook says below half. A Hull 8 ship now becomes Crippled at 3 remaining, not 4. Odd Hull values were already correct.',
    ]},
    { date: '2026-07-16', title: 'Admiral abilities in shared lists', items: [
      'Shared fleet links now show admiral abilities alongside the admiral card. Innate abilities (gold border) and chosen table picks are both visible.',
      'Shared army list text includes abilities as sub-bullets under each admiral line.',
    ]},
    { date: '2026-07-15', title: 'Atlas + activation counter', items: [
      'Bioficer admiral Atlas now shows his passive One Upsmanship rule alongside Emergency Reattachment Protocol.',
      'Play Mode: "Activated X/Y" counter in the header shows how many of your battlegroups have activated this round.',
    ]},
    { date: '2026-07-14', title: 'Play Mode: weapon rules always readable', items: [
      'Tapping a weapon Special in Play Mode now shows its rules even when the rule is ship-specific (Advanced Artillery, Bombardment Spine, Explosive...) rather than a shared keyword, instead of reporting no rules on file.',
    ]},
    { date: '2026-07-09', title: 'Play Mode improvements', items: [
      'Crippling effects (On Fire, systems offline, orbital decay) are now tucked behind a "Crippled" toggle next to the HP pill, so a healthy ship is not cluttered with trackers. The toggle glows red once the ship is actually crippled, and shows a dot if you have effects logged while the panel is collapsed.',
      'Orders: tap a chip to set it (instant), hold it to read the full rules without changing your pick. No more rules sheet on every tap.',
      'Launch assets are now interactive: tap an asset name (Fighters & Bombers, Torpedo, etc.) for its verbatim activation rules, and its specials (Limited, Penetrator, Alt) are tappable too. Under Max Thrust and Damage Control the launch row greys out with a "cannot launch" note, since those orders forbid launching.',
      'Every weapon in the Special column is now a tappable rule chip (Burnthrough, Focused, Fusillade...), matching the ship rules and the builder.',
      'Orders now DO something: picking an order greys out the weapons that cannot fire under it and shows a note (Silent Running / Max Thrust = no weapons; Weapons Free = all; General Quarters = up to half; Course Change = 1; Damage Control = 1 Close Action weapon only).',
      'Stat symbols added: Thrust, Scan, Sig and the Energy/Kinetic/Backup save shields now show their icons, matching the rest of the app.',
      'Firing-arc glyphs added to the weapon table (the little arc-on-a-disc diagrams), so you can read an arc at a glance instead of decoding "F/S".',
      'Hull control fixed: the buttons now read as HP. − takes a point of damage (red), + repairs a hull point (green). No more backwards polarity.',
      'VP tracking: My VP and Opp VP counters in the play header. Opp Groups counter auto-calculates your Pass tokens (rulebook 4.3.1).',
      'Orders now correct per rulebook 2.3.1: General Quarters, Silent Running, Weapons Free, Course Change, Max Thrust, Damage Control. Tap any order chip to set it AND read its full verbatim rules.',
      'Battlegroup cards get a coloured left-border accent by tonnage class.',
      'Weapon table now scrolls horizontally on narrow screens instead of spilling off the edge.',
      'Hull tracker: Hit/Fix buttons replaced with compact -DMG+ pill. - removes damage, + adds it.',
      'Hull tracker: pips fill left-to-right as damage accumulates (orange = below cripple, red = past it).',
      'Crippled badge now correctly appears for Colossal/Super-Heavy ships.',
      'Activate button now says "Activated" once tapped.',
      'Pass token button now opens full pass-token rules on tap.',
      'Launch assets (drop/assault) shown on ships that carry them.',
      'Famous-admiral flagship names shown as primary; ship class in muted parentheses.',
      'Spike Sig text always reserves its width -- no more layout jump when spikes change.',
      'Special rules chips now correctly appear for all ships.',
    ] },
    { date: '2026-07-09', title: 'Play Mode', items: [
      'New: tap the ... menu on a fleet and choose "Play mode" to open an in-game companion for your fleet.',
      'Per-ship hull pips (filled/empty dots) for instant damage readout, plus numeric tracker. Crippled only triggers on Capital ships (M/H/C tonnage, rulebook 7.3.6) -- Light frigates are never crippled.',
      'When a Capital Ship drops below half hull, a cripple threshold marker appears on the pips.',
      'Spike tracker per battlegroup: 4 diamond pips, each showing +3" Sig penalty.',
      'Full crippling effects panel per Capital Ship: On Fire (stackable counter), Defence Systems Offline, Scanners Offline, Weapons Offline, Navigation Offline, Orbital Decay -- each with icon and rules summary.',
      'Special rules as tappable chips that open the full rule description.',
      'Orders picker, Activate button that dims the battlegroup card once tapped.',
      'Round counter (1/6 to 6/6), Pass token pips with tap-for-rules button, End Round resets activations and pass tokens.',
      'Bioficer ships get a Corruptor counter.',
      'All state persists in localStorage -- shared with the desktop app for the same fleet.',
    ] },
    { date: '2026-07-09', title: 'Quieter ship class next to named flagships', items: [
      'A named famous-admiral flagship (e.g. "Fortune\'s Fancy") now shows its ship class in a smaller, muted aside on the same line, e.g. Fortune\'s Fancy (Tribune Battlecruiser), rather than the class competing at full size with the flagship\'s proper name.',
    ] },
    { date: '2026-07-09', title: 'Six Bioficer ships were missing their Class', items: [
      'Sluice, Source, Syntax, Synthesis, Sierra and Shade showed only a single-word name with no ship Class, unlike every other ship in the roster. Fixed to Sluice Supercruiser, Source Battlecruiser, Syntax Pocket Battleship, Synthesis Pocket Battleship, Sierra Pocket Battleship and Shade Pocket Battleship, matching the official stats sheet.',
      'Also filled in missing tonnage codes and group-size fields for the same six ships, and fixed Shade\'s Torpedo load (was misnamed "Torpedoes", which meant it silently missed its Corruptor-2 stat).',
    ] },
    { date: '2026-07-09', title: 'Corrected admiral initiative text; Bioficer Torpedo fix', items: [
      'The generic-admiral picker said an Admiral "adds Level for AP & initiative" — the AP half is right, but initiative isn\'t additive: per the rulebook (6.3), only the single highest-Level Admiral on the table adds a flat +1 to their side\'s initiative roll (or all sides if tied for highest). Corrected the wording.',
      'The Bioficer Torpedo launch asset was missing its Corruptor-2 special rule, so any ship carrying a Torpedo load (e.g. the Bastion Battleship) showed it without that stat. Fixed to match the official stats sheet.',
    ] },
    { date: '2026-07-09', title: 'Battlegroups now sort by weight class + drag to reorder', items: [
      'The battlegroup list now auto-buckets by weight class (Colossal > Heavy > Medium > Light > Payload), with a divider between each, exactly matching desktop and the printed/shared sheet. Previously mobile showed groups in whatever order you added them, which could look different from what got printed or shared.',
      'Added a drag handle to reorder a group among its same-weight-class siblings (built with Pointer Events, so it works reliably with touch).',
    ] },
    { date: '2026-07-08', title: 'Namesake pronunciations: 5 more ships, search', items: [
      'Wrote and added namesakes for 5 ships that were missing a pronunciation guide: Melusine, Rusalka, Nereid, Fossegrim and Kikimora Pocket Battleship/Supercruiser.',
      'Ship search now also matches a ship\'s Namesake text, so searching a mythological or folklore name finds its ship even if that word isn\'t in the ship\'s own name.',
    ] },
    { date: '2026-07-08', title: 'How do you say it? Namesake pronunciations', items: [
      'Ships named after hard-to-pronounce people, places and creatures now carry a pronunciation guide in the Lore panel, woven into the Namesake line at the first mention, e.g. "Namesake: Theseus (THEE-syoos) was the legendary king...".',
      'Tap the respelling to hear it spoken aloud.',
      'Covers the trickiest namesakes across every faction (PHR Greek myth, Scourge folklore, Shaltari minerals, plus place and admiral names like Kyiv, Reykjavik and Yi Sun-sin).',
    ] },
    { date: '2026-07-08', title: 'Scourge missing special rules', items: [
      'The Bannik Pocket Battleship now has its Oculus Booster rule, which had been dropped when the Scourge fleet was updated to the latest edition. Its Special line reads "Command Ship-1, Oculus Booster" again.',
      'The Kikimora and Fossegrim Pocket Battleships now carry their Feature Carrier rule (choose a Scourge Deployable Feature at the start of the game), which was likewise missing.',
      'Added an automated data check so a ship can no longer silently lose one of the rules printed in its Special column when a fleet is re-ingested from a new edition PDF.',
    ] },
    { date: '2026-07-05', title: 'Kalium KNC fixes & launch totals', items: [
      'Fixed the Kalium KNC-5 Line Cruiser (now 70 pts each, 140 for the minimum group of 2) and the KNC-12 Fleet Carrier (now 115 pts each, 230 for a group of 2). Both had wrongly shown the bare 45 pt Light Cruiser hull, with their loadout never costed in.',
      'The KNC-12 is a Fleet Carrier, not a Line Cruiser - fixed its name everywhere it appears (it had wrongly copied the KNC-5\'s class name).',
      'Both KNC ships now use their correct group size of 2 to 3, and only appear under the "Additional ships" toggle (they are Counts As resin models from the Misc ship stats).',
      'Launch bays now add up: a ship with two Fighters & Bombers Launch 2 bays reads as Launch 4, rather than two "Launch 2" rows.',
      'High Power is no longer listed as a standing special rule just because a weapon can Overcharge. It only matters when a weapon is actually Overcharged (tap the Overcharge chip to read how).',
      'Corrected the group sizes of three more Additional ships whose printed range disagreed with what the builder allowed: LKS Dredger (1 to 2), T-Type Tugboat (1 to 4) and Argonaut (1 to 2).',
    ] },
    { date: '2026-07-04', title: 'Mobile Resistance Fast Play fix', items: [
      'The mobile Resistance Fast Play sheet now matches desktop: it builds the correct modular Cruiser, Strike Carrier and Heavy Frigate hulls with their systems pre-selected and their proper sheet names (VH2A Gun Cruiser, TFCS Hybrid Carrier, L2BR Fast Transport, TL Strike Carrier, CT Attack Frigate), instead of unequipped generic cruisers.',
    ] },
    { date: '2026-07-02', title: 'Bastion ship-stats fix', items: [
      'Fixed the buildable Bioficer Bastion Battleship: 225 pts, BS 5+, Gravitic Hyperlance (it had wrongly carried the Agency flagship\'s 245 pts / BS 4+). The Agency flagship Bastion is unchanged.',
    ] },
    { date: '2026-07-02', title: 'Print, reordering & rules fixes', items: [
      'Desktop: group cards now show a drag handle to reorder battlegroups within a weight class, and print sheets keep headings with their ships and no longer split rules mid-sentence across a page.',
      'The Argonaut\'s "Mind of its Own" is now enforced when building a list: no Admiral can be assigned to it, and its points do not count toward your Medium-tonnage allowance (rulebook 4.2).',
    ] },
    { date: '2026-07-01', title: 'New civilian ships', items: [
      'Two new ships from the Civilian Ships & Scenarios update: the EX-7 Packet Runner (UCM courier, 57 pts) and the Argonaut (space-dwelling astrofauna, 112 pts). Both can be taken in any fleet, under the Misc Ships filter.',
    ] },
    { date: '2026-06-26', title: 'New rules editions + heroes', items: [
      'Scourge updated to the latest edition: Oculus Beam Array Attack 2→3 (Shadow, Umbra, Banshee, Akuma, Flayer), Shadow & Umbra points changes, reworked Oculus Booster rule.',
      'Eight new Scourge ships: Nereid, Rusalka, Nixie, Gloam, Kikimora, Bannik, Melusine, Fossegrim.',
      'Three new Scourge Deployable Features: Skybane Halo, Shrouding Platform, Infestation Bastion.',
      'New hero ships: Avram Bei (PHR) and Rhiannon Major (UCM).',
      'Famous-admiral flagship Porter abilities now count toward Payload capacity.',
      'Sharper, higher-resolution ship art thumbnails.',
    ] },
    { date: '2026-06-25', title: 'Ship-stats accuracy pass', items: [
      'Audited every famous-admiral flagship against the official PDFs and fixed wrong weapons, stats and points.',
      'Fixed missing Alt-fire weapon modes; restored and reordered ship lore; fixed a UCM station art swap.',
    ] },
    { date: '2026-06', title: 'Earlier highlights', items: [
      'New Recruit list import; combat damage calculator; collection tracker; print overhaul; battlegroup naming.',
    ] },
  ];
  function openChangelog() {
    const body = `<p style="font-style:italic;color:var(--fg3);background:var(--bg2);border-left:3px solid var(--accent,#b8902b);padding:8px 10px;border-radius:4px;margin:0 0 12px">TTCombat has not kept the changelog updated or made it public, so this is my interpretation. No promises!</p>`
      + CHANGELOG.map(e => `<div style="margin-bottom:12px"><div style="font-weight:600;text-transform:uppercase;letter-spacing:.03em;font-size:.85em;border-bottom:1px solid rgba(0,0,0,.12);padding-bottom:2px;margin-bottom:4px">${esc(e.date)}: ${esc(e.title)}</div><ul style="margin:0;padding-left:1.1em">${e.items.map(i => `<li style="margin-bottom:3px">${esc(i)}</li>`).join('')}</ul></div>`).join('');
    showSheet("What's New", body);
  }
  /* ── Collection screen ──────────────────────────────────────
   * A linear stack of rows (not desktop's card grid): on a phone a row gives the
   * name room to sit unclipped next to a 44px stepper, which a grid cell does not. */
  function openCollection() {
    if (!showCollection) {
      showCollection = true;
      try { localStorage.setItem('dfc_show_collection', '1'); } catch (e) {}
    }
    navigate('screen-collection');
  }
  function collectionSelectFaction(fk) { collectionFaction = fk; renderCollection(); }
  function collectionAdjust(faction, key, delta) {
    setOwned(faction, key, ownedCount(faction, key) + delta);
    const row = document.querySelector(`.coll-row[data-key="${key}"]`);
    if (row) {
      const n = ownedCount(faction, key);
      const c = row.querySelector('.coll-count');
      if (c) c.textContent = n;
      row.classList.toggle('owned', n > 0);
      const minus = row.querySelector('.coll-btn-minus');
      if (minus) minus.disabled = n === 0;
    }
    updateCollectionSummary();
    haptic(HAPTIC.tick);
  }
  function renderCollection() {
    const container = document.getElementById('collection-container');
    if (!container) return;
    const tabs = [...Object.keys(FACTION_FILES), 'civilian'].map(fk => {
      const lbl = fk === 'civilian' ? 'Civilian Ships'
        : (FACTIONS[fk] && (FACTIONS[fk].shortName || FACTIONS[fk].name)) || fk.toUpperCase();
      return `<button class="coll-fac-tab${fk === collectionFaction ? ' active' : ''}" onclick="App.collectionSelectFaction('${fk}')">${esc(lbl)}</button>`;
    }).join('');
    container.innerHTML =
      `<div class="coll-fac-tabs">${tabs}</div>
       <div class="coll-summary" id="coll-summary"></div>
       <div class="coll-list" id="coll-list"><div class="coll-loading">Loading…</div></div>`;
    ensureFaction(collDb(collectionFaction)).then(renderCollectionList);
  }
  // A photo of your own model (ShipPhotos, kept in this browser) stands in for
  // the ship art. Desktop's printed sheet uses it too.
  const CAMERA_SVG = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5.5h2.5L6 3.5h4l1.5 2H14v7.5H2z"/><circle cx="8" cy="9" r="2.4"/></svg>';
  function collectionArtHtml(fk, key, s) {
    const photo = window.ShipPhotos ? (ShipPhotos.get(fk, key) || ShipPhotos.get('civilian', key)) : null;
    const art = photo || thumbUrl(shipArtPath(s.name));
    const img = art
      ? `<img class="coll-art${photo ? ' coll-art-photo' : ''}" src="${esc(art)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
      : '<div class="coll-art"></div>';
    const k = escAttr(key);
    return `<div class="coll-art-wrap">
      ${img}
      <button class="coll-photo-btn" aria-label="${photo ? 'Replace your photo of' : 'Add a photo of your'} ${esc(s.name)}" onclick="App.collectionPhoto('${fk}','${k}')">${CAMERA_SVG}</button>
      ${photo ? `<button class="coll-photo-del" aria-label="Remove your photo of ${esc(s.name)}" onclick="App.collectionPhotoRemove('${fk}','${k}')">&times;</button>` : ''}
    </div>`;
  }
  function refreshCollectionArt(fk, key) {
    const row = document.querySelector(`.coll-row[data-key="${CSS.escape(key)}"]`);
    const wrap = row && row.querySelector('.coll-art-wrap');
    const fac = FACTIONS[collDb(fk)];
    const g = fac && Array.isArray(fac.groups) && fac.groups.find(x => x.id === key);
    if (wrap && g && g.ship) wrap.outerHTML = collectionArtHtml(fk, key, g.ship);
  }
  function collectionPhoto(fk, key) {
    if (!window.ShipPhotos) return;
    ShipPhotos.pick(fk, key)
      .then(url => { if (url) refreshCollectionArt(fk, key); })
      .catch(err => showSheet('Photo not saved', `<p>${esc(err && err.message ? err.message : String(err))}</p>`));
  }
  function collectionPhotoRemove(fk, key) {
    if (!window.ShipPhotos) return;
    ShipPhotos.remove(fk, key)
      .then(() => refreshCollectionArt(fk, key))
      .catch(err => showSheet('Photo not removed', `<p>${esc(err && err.message ? err.message : String(err))}</p>`));
  }
  function renderCollectionList() {
    const list = document.getElementById('coll-list');
    if (!list) return;
    const fk = collectionFaction;
    const fac = FACTIONS[collDb(fk)];
    if (!fac || !Array.isArray(fac.groups)) { list.innerHTML = '<div class="coll-empty">No ships.</div>'; return; }
    const civ = fk === 'civilian';
    fac.groups.forEach(g => { if (isCivilianGroup(g)) adoptLegacyCivilian(g.id); });
    let html = '';
    CATEGORY_ORDER.forEach(cat => {
      const inCat = fac.groups.filter(g => g.category === cat && g.ship && isCivilianGroup(g) === civ);
      if (!inCat.length) return;
      html += `<div class="coll-cat">${esc(CATEGORY_LABELS[cat] || cat)}</div>`;
      inCat.forEach(g => {
        const s = g.ship;
        const n = ownedCount(fk, g.id);
        html += `<div class="coll-row${n > 0 ? ' owned' : ''}" data-key="${esc(g.id)}">
          ${collectionArtHtml(fk, g.id, s)}
          <div class="coll-info"><div class="coll-name">${esc(s.name)}</div><div class="coll-pts">${s.cost || 0} pts</div></div>
          <div class="coll-step">
            <button class="coll-btn coll-btn-minus" ${n === 0 ? 'disabled' : ''} aria-label="Remove one ${esc(s.name)}" onclick="App.collectionAdjust('${fk}','${esc(g.id)}',-1)">&minus;</button>
            <span class="coll-count">${n}</span>
            <button class="coll-btn" aria-label="Add one ${esc(s.name)}" onclick="App.collectionAdjust('${fk}','${esc(g.id)}',1)">+</button>
          </div>
        </div>`;
      });
    });
    list.innerHTML = html || '<div class="coll-empty">No ships.</div>';
    updateCollectionSummary();
  }
  function shipCostByKey(faction, key) {
    const fac = FACTIONS[faction];
    if (!fac || !Array.isArray(fac.groups)) return 0;
    const g = fac.groups.find(x => x.id === key);
    return (g && g.ship && g.ship.cost) || 0;
  }
  function updateCollectionSummary() {
    const el = document.getElementById('coll-summary');
    if (!el) return;
    const fk = collectionFaction;
    const c = collection[fk] || {};
    let total = 0, distinct = 0, pts = 0;
    Object.entries(c).forEach(([key, n]) => { if (n > 0) { distinct++; total += n; pts += shipCostByKey(collDb(fk), key) * n; } });
    el.textContent = total
      ? `${total} model${total !== 1 ? 's' : ''}, ${distinct} distinct, ${pts} pts of ships owned`
      : 'Nothing recorded yet. Punch in what you own below.';
  }

  function openSettingsSheet() {
    showActionSheet([
      // Misc Ships is a picker filter chip now (its own list), not a global setting.
      // Two-column print was dropped from mobile: the columns are unreadable at
      // phone-export sizes. Desktop print preview still offers it.
      { icon: 'cloud_sync', label: window.FleetSync && FleetSync.enabled() ? 'Sync Fleets Online  ✓ On' : 'Sync Fleets Online', action: openSyncModal },
      { icon: 'download', label: 'Offline use…', action: openOfflineSheet },
      { icon: 'copy', label: `Back up all fleets (${fleets.length})`, action: exportAllFleets, disabled: !fleets.length },
      { icon: 'edit', label: 'Restore or import a fleet…', action: importFleetPrompt },
      { icon: 'duplicate', label: 'My Collection', action: openCollection },
      { icon: 'menu_book', label: 'Interactive Rules', action: () => navigate('screen-rules') },
      { icon: 'grid_view', label: 'Unit Reference', action: () => navigate('screen-units') },
      { icon: 'new_releases', label: EDITION ? `Updated ${EDITION.month} with ${EDITION.file}` : "What's New", action: openChangelog },
      { icon: 'mail', label: 'Send feedback', action: () => { window.location.href = FEEDBACK_HREF; } },
      { icon: 'bug_report', label: 'Report a bug (with screenshot)', action: () => { window.open(BUG_HREF, '_blank', 'noopener'); } },
      { icon: 'desktop', label: 'Switch to desktop view', action: viewDesktop }
    ]);
  }

  /* ── Sync fleets online ──────────────────────────────────────
   * Opt-in cross-device sync. Engine and merge rules live in ../js/fleet-sync.js,
   * shared with the desktop app so the two can never disagree about a merge.
   *
   * Unlike desktop this keeps the "combine these?" confirmation INSIDE the modal
   * as its own state, rather than opening an action sheet on top of it. Stacking
   * a sheet over a modal on a phone is how you end up unable to dismiss either. */
  function openSyncModal() {
    renderSyncBody();
    document.getElementById('modal-sync').classList.add('active');
    syncBackGuard();
  }
  function closeSyncModal() {
    document.getElementById('modal-sync').classList.remove('active');
    syncBackGuard();
  }

  function syncSetBusy(on, label) {
    const el = document.getElementById('m-sync-busy');
    if (el) { el.textContent = on ? (label || 'Working…') : ''; el.hidden = !on; }
    document.querySelectorAll('#sync-body button, #sync-body input').forEach(b => { b.disabled = !!on; });
  }
  function syncSetError(msg) {
    const el = document.getElementById('m-sync-error');
    if (el) { el.textContent = msg || ''; el.hidden = !msg; }
  }

  // The NOTE is never softened: a shared token is a shared, editable fleet list.
  const SYNC_NOTE = `<p class="m-sync-note"><strong>NOTE:</strong> This is not an account, there is no password.
    The token is the only key. Anyone you give it to can read and change your fleets.</p>`;

  /* Mobile has no toast helper (it reports things with sheets, which would stack
   * over this modal), so success messages are shown inline and consumed by the
   * next render. */
  let syncFlash = '';
  function renderSyncBody(state) {
    const body = document.getElementById('sync-body');
    if (!body) return;
    if (!window.FleetSync || !FleetSync.supported()) {
      body.innerHTML = `<p class="m-sync-p">This browser cannot sync fleets online.</p>`;
      return;
    }
    const flash = syncFlash ? `<p class="m-sync-flash">${esc(syncFlash)}</p>` : '';
    syncFlash = '';
    if (state && state.mode === 'confirm') { body.innerHTML = flash + syncConfirmHTML(state); return; }
    const acct = window.FleetAuth && FleetAuth.user();
    body.innerHTML = flash + syncAccountHTML() + (FleetSync.enabled() ? syncOnHTML() : syncOffHTML());
    // Google's rendered button, mounted lazily: the GIS script only loads when
    // this sheet is actually opened, never on app start.
    const slot = document.getElementById('m-sync-google');
    if (slot && window.FleetAuth && FleetAuth.configured() && !acct) {
      FleetAuth.mountGoogleButton(slot, { theme: settings.theme === 'dark' ? 'filled_black' : 'outline', width: 280 })
        .then(async () => {
          syncSetBusy(true, 'Loading your fleets…');
          try {
            await FleetSync.sync();
            syncFlash = 'Signed in, your fleets are syncing';
            renderSyncBody();
          } catch (e) {
            syncSetBusy(false);
            renderSyncBody();
            syncSetError(e.message || 'Signed in, but the first sync failed.');
          }
        })
        .catch(e => { if (e && e.message) syncSetError(e.message); });
    }
  }

  /* Account block. Google sign-in is the easy road (nothing to carry between
   * devices); the Sync Token below it stays for anyone who wants sync without an
   * account. With no client ID configured in the build this renders nothing, so
   * the token flow is exactly what it was. */
  function syncAccountHTML() {
    const google = !!(window.FleetAuth && FleetAuth.configured());
    const discord = FleetSync.discordConfigured();
    if (!google && !discord) return '';
    const d = FleetSync.discordUser();
    if (d) {
      return `<div class="m-sync-account">
        <div class="m-sync-account-row">
          ${d.avatar ? `<img class="m-sync-avatar" src="${esc(d.avatar)}" alt="" referrerpolicy="no-referrer">` : ''}
          <div class="m-sync-account-who">
            <div class="m-sync-account-name">${esc(d.name)}</div>
            <div class="m-sync-account-mail">Discord</div>
          </div>
        </div>
        <button class="btn btn-ghost btn-block" onclick="App.syncDiscordSignOut()">Sign out</button>
      </div>`;
    }
    const u = google ? FleetAuth.user() : null;
    if (!u) {
      return `<div class="m-sync-account">
        <p class="m-sync-p">Sign in and your fleets follow you to every device you use, with no phrase to type.</p>
        ${discord ? `<button class="m-sync-discord" onclick="App.syncDiscordSignIn()">${DISCORD_ICON} Sign in with Discord</button>` : ''}
        ${google ? `<div id="m-sync-google" class="m-sync-google"></div>` : ''}
      </div>
      <div class="m-sync-or"><span>or</span></div>`;
    }
    const tok = FleetSync.token();
    const adopt = tok
      ? `<button class="btn btn-outline btn-block" onclick="App.syncAdoptToken()">Bring your Sync Token fleets in</button>`
      : '';
    return `<div class="m-sync-account">
      <div class="m-sync-account-row">
        ${u.picture ? `<img class="m-sync-avatar" src="${esc(u.picture)}" alt="" referrerpolicy="no-referrer">` : ''}
        <div class="m-sync-account-who">
          <div class="m-sync-account-name">${esc(u.name)}</div>
          ${u.email ? `<div class="m-sync-account-mail">${esc(u.email)}</div>` : ''}
        </div>
      </div>
      ${adopt}
      <button class="btn btn-ghost btn-block" onclick="App.syncSignOut()">Sign out</button>
    </div>`;
  }

  const DISCORD_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>';
  // The six-word phrase this device can hand to another one, if any. A Discord
  // device still carries the Sync Token it had before signing in.
  function syncPhrase() {
    if (FleetSync.discordUser()) return FleetSync.linkedToken();
    if (FleetSync.mode() === 'account') return null;
    return FleetSync.token();
  }
  function syncDiscordSignIn() {
    try { localStorage.setItem('dfc_tip_discord_seen', '1'); } catch {}
    syncSetBusy(true, 'Opening Discord…');
    FleetSync.discordSignIn();
  }
  function syncDiscordSignOut() {
    FleetSync.discordSignOut();
    syncFlash = 'Signed out';
    renderSyncBody();
  }

  /* Signing out leaves every fleet on the device, and the account's cloud copy
   * is untouched, so signing back in picks up where it left off. */
  function syncSignOut() {
    FleetAuth.signOut();
    syncFlash = 'Signed out';
    renderSyncBody();
  }

  async function syncAdoptToken() {
    syncSetError('');
    syncSetBusy(true, 'Combining your fleets…');
    try {
      const r = await FleetSync.adoptToken();
      fleets = loadFleets();
      syncFlash = r.total === 1 ? '1 fleet in your account' : r.total + ' fleets in your account';
      renderSyncBody();
      renderFleetList();
    } catch (e) {
      syncSetBusy(false);
      syncSetError(e.message || 'Could not combine those fleets.');
    }
  }

  function syncOffHTML() {
    return `
      <p class="m-sync-p">You can sync your fleets across devices. (Your fleets stay on your device as well.)
        Opting in gives you a <strong>Sync Token</strong>.</p>
      <p class="m-sync-p">Put this phrase into any device and it will load and sync your current fleets.</p>
      ${SYNC_NOTE}
      <button class="btn btn-primary btn-block" onclick="App.syncGenerate()">Generate a Sync Token</button>
      <div class="m-sync-sub">Enter a Sync Token from another device</div>
      <input type="text" id="m-sync-input" class="m-sync-input" placeholder="Enter your Sync Token…"
             autocapitalize="none" autocorrect="off" spellcheck="false" aria-label="Sync Token">
      <button class="btn btn-primary btn-block m-sync-confirm" onclick="App.syncLookup()">
        ${sheetIcon('check')} Confirm
      </button>
      <p class="m-sync-status" id="m-sync-busy" hidden></p>
      <p class="m-sync-error" id="m-sync-error" hidden></p>`;
  }

  function syncConfirmHTML(s) {
    const msg = s.exists
      ? `That token has <strong>${s.remoteCount}</strong> fleet${s.remoteCount === 1 ? '' : 's'}.
         This device has <strong>${s.localCount}</strong>. Both sets are kept, giving you
         ${s.remoteCount + s.localCount} at most (fleets already shared between them are not duplicated).`
      : `That token has no fleets saved against it yet. Your ${s.localCount}
         fleet${s.localCount === 1 ? '' : 's'} on this device will be uploaded to it.`;
    return `
      <p class="m-sync-p">${msg}</p>
      <code class="m-sync-token">${esc(s.token)}</code>
      <button class="btn btn-primary btn-block" onclick="App.syncDoJoin('${esc(s.token)}')">
        ${sheetIcon('check')} ${s.exists ? 'Combine fleets' : 'Start syncing'}
      </button>
      <button class="btn btn-ghost btn-block" onclick="App.renderSyncBody()">Cancel</button>
      <p class="m-sync-status" id="m-sync-busy" hidden></p>
      <p class="m-sync-error" id="m-sync-error" hidden></p>`;
  }

  function syncOnHTML() {
    const last = FleetSync.lastSync();
    const when = last ? new Date(last).toLocaleString() : 'not yet';
    // In account mode (Google or Discord) there is no phrase to show, and no
    // "stop syncing here": Sign out is that button, in the account block above.
    const account = FleetSync.mode() === 'account' || !!FleetSync.discordUser();
    const phrase = syncPhrase();
    const tokenPart = !phrase ? '' : `
      <div class="m-sync-sub">Your Sync Token</div>
      <code class="m-sync-token" id="m-sync-token">${esc(phrase)}</code>
      <button class="btn btn-primary btn-block" onclick="App.syncCopyToken()">Copy token</button>
      <p class="m-sync-p m-sync-hint">Put this phrase into any device and it will load and sync your current fleets.</p>
      ${SYNC_NOTE}`;
    return `
      <p class="m-sync-ok"><strong>Syncing is on for this device.</strong>
        ${fleets.length} fleet${fleets.length === 1 ? '' : 's'}, last synced ${esc(when)}.</p>
      ${tokenPart}
      <button class="btn btn-primary btn-block" onclick="App.syncNow()">Sync now</button>
      ${account ? '' : `<button class="btn btn-ghost btn-block" onclick="App.syncStop()">Stop syncing here</button>`}
      <button class="btn btn-ghost btn-block m-sync-danger" onclick="App.syncDeleteRemote()">Delete online copy</button>
      <p class="m-sync-status" id="m-sync-busy" hidden></p>
      <p class="m-sync-error" id="m-sync-error" hidden></p>`;
  }

  async function syncGenerate() {
    syncSetError('');
    syncSetBusy(true, 'Creating your Sync Token…');
    try {
      const r = await FleetSync.start();
      haptic(HAPTIC.tick);
      syncFlash = r.total + ' fleet' + (r.total === 1 ? '' : 's') + ' now syncing';
      renderSyncBody();
    } catch (e) {
      syncSetBusy(false);
      syncSetError(e.message || 'Could not create a Sync Token.');
    }
  }

  async function syncLookup() {
    const input = document.getElementById('m-sync-input');
    if (!input) return;
    const raw = input.value;
    syncSetError('');
    if (!FleetSync.looksLikeToken(raw)) {
      syncSetError('That does not look like a Sync Token. It should be six words.');
      return;
    }
    syncSetBusy(true, 'Looking up that token…');
    try {
      const info = await FleetSync.preview(raw);
      renderSyncBody({ mode: 'confirm', ...info });
    } catch (e) {
      syncSetBusy(false);
      syncSetError(e.message || 'Could not reach the sync service.');
    }
  }

  async function syncDoJoin(tok) {
    syncSetError('');
    syncSetBusy(true, 'Loading fleets…');
    try {
      const r = await FleetSync.join(tok);
      loadFleets();
      haptic(HAPTIC.tick);
      syncFlash = r.total + ' fleet' + (r.total === 1 ? '' : 's') + ' now syncing';
      renderSyncBody();
      renderFleetList();
    } catch (e) {
      syncSetBusy(false);
      syncSetError(e.message || 'Could not load that token.');
    }
  }

  async function syncNow() {
    syncSetError('');
    syncSetBusy(true, 'Syncing…');
    try {
      const r = await FleetSync.sync();
      loadFleets();
      syncFlash = r && r.changed ? 'Fleets updated' : 'Already up to date';
      renderSyncBody();
      renderFleetList();
    } catch (e) {
      syncSetBusy(false);
      syncSetError(e.message || 'Sync failed.');
    }
  }

  async function syncCopyToken() {
    try {
      await navigator.clipboard.writeText(syncPhrase());
      haptic(HAPTIC.tick);
      syncFlash = 'Sync Token copied';
    } catch (e) {
      syncFlash = 'Could not copy, select the token instead';
    }
    renderSyncBody();
  }

  function syncStop() {
    FleetSync.stop();
    syncFlash = 'Syncing stopped on this device';
    renderSyncBody();
  }

  async function syncDeleteRemote() {
    syncSetError('');
    syncSetBusy(true, 'Deleting…');
    try {
      await FleetSync.deleteRemote();
      syncFlash = 'Online copy deleted, fleets kept on this device';
      renderSyncBody();
    } catch (e) {
      syncSetBusy(false);
      syncSetError(e.message || 'Could not delete the online copy.');
    }
  }

  /* ── Offline use ─────────────────────────────────────────────
   * Phone-first case for this feature: no signal in a games hall. Downloads all
   * six factions and every ship thumbnail so nothing is missing at the table.
   * The size is stated before the button, and nothing downloads unasked. */
  async function openOfflineSheet() {
    if (!window.OfflineSync || !OfflineSync.supported) {
      showActionSheet([{ note: true, label: 'This browser cannot store data for offline use.' }]);
      return;
    }
    const s = await OfflineSync.status();
    const size = s.totalText || 'unknown';
    const conn = s.connection;

    const state = s.downloaded
      ? `<strong>Ready to use offline.</strong><br>${s.storedText}, updated ${s.lastSyncText}.`
      : `Click to download all the factions, rules, stats, etc. locally, so you can use this site offline.`;

    // Only warn when there is something to warn about.
    const warn = conn === 'offline'
      ? `<span class="as-warn">You are offline. Reconnect to download.</span>`
      : (conn === 'cellular' || conn === 'metered')
        ? `<span class="as-warn">On mobile data. This uses ${size}.</span>`
        : '';

    const items = [
      { note: true, label: state, id: 'offline-sheet-status' }
    ];
    if (warn) items.push({ note: true, label: warn });
    items.push({ icon: s.downloaded ? 'refresh' : 'download', label: s.downloaded ? 'Update data' : `Download for offline use (${size})`,
      disabled: conn === 'offline', keepOpen: true, action: mobileOfflineSync });
    if (s.downloaded) {
      items.push({ icon: 'delete', label: 'Delete downloaded data', danger: true, action: mobileOfflineDelete });
    }
    showActionSheet(items);
  }

  async function mobileOfflineSync() {
    const status = document.getElementById('offline-sheet-status');
    const btn = document.querySelector('#action-sheet-items .action-sheet-item');
    // Swap only the label, or the button loses its icon mid-download.
    if (btn) { btn.disabled = true; (btn.querySelector('.as-label') || btn).textContent = 'Downloading…'; }
    try {
      const r = await OfflineSync.sync(p => {
        if (status) status.innerHTML = `Downloading… ${p.percent}%, ${p.done} of ${p.total} files (${OfflineSync.formatBytes(p.bytes)} of ${OfflineSync.formatBytes(p.totalBytes)})`;
      });
      haptic(HAPTIC.tick);
      closeActionSheet();
      showSheet('Offline use', r.failed.length
        ? `<p>Downloaded ${r.files} of ${r.total} files. ${r.failed.length} failed, so some ship art is missing. Run Update data again.</p>`
        : `<p><strong>Ready to use offline.</strong> ${OfflineSync.formatBytes(r.bytes)} stored.</p>`);
    } catch (e) {
      closeActionSheet();
      showSheet('Offline use', `<p>${esc(e.message || 'Download failed.')}</p>`);
    }
  }

  async function mobileOfflineDelete() {
    if (!confirm('Delete the downloaded offline data?\n\nYour saved fleets are not affected.')) return;
    const r = await OfflineSync.remove();
    showSheet('Offline use', `<p>Deleted${r.freed ? ' ' + r.freedText : ''}.</p>`);
  }

  function fleetOverflow() {
    showActionSheet([
      { icon: 'play', label: 'Play mode', action: openMobilePlay },
      { icon: 'copy', label: 'Copy army list', action: copyFleetText },
      { icon: 'code', label: 'Copy as JSON', action: copyFleetJSON },
      { icon: 'pdf', label: 'Export PDF', action: exportPdf },
      { icon: 'edit', label: 'Edit name & size', action: openEditFleet },
      { icon: 'share', label: 'Share', action: shareFleet },
      { icon: 'duplicate', label: 'Duplicate fleet', action: duplicateFleet },
      { icon: 'mail', label: 'Send feedback', action: () => { window.location.href = FEEDBACK_HREF; } },
      { icon: 'bug_report', label: 'Report a bug (with screenshot)', action: () => { window.open(BUG_HREF, '_blank', 'noopener'); } },
      { icon: 'delete', label: 'Delete fleet', danger: true, action: deleteFleetPrompt }
    ]);
  }
  function deleteFleetPrompt() {
    showActionSheet([{ icon: 'delete', label: `Delete “${activeFleet.name}”?`, danger: true, action: () => {
      const idx = fleets.indexOf(activeFleet);
      // Tombstone first: without it the next sync would restore the fleet the
      // user just deleted, from another device's copy.
      if (window.FleetSync && activeFleet.id) FleetSync.recordDeleted(activeFleet.id);
      if (idx >= 0) fleets.splice(idx, 1);
      activeFleet = null;
      saveFleets();
      history.length = 0;
      navigate('screen-fleet-list', { replace: true });
    } }]);
  }
  function duplicateFleet() {
    const copy = JSON.parse(JSON.stringify(activeFleet));
    copy.id = uuid();
    copy.name = activeFleet.name + ' (Copy)';
    copy.createdAt = copy.updatedAt = Date.now();
    delete copy._index;
    fleets.push(copy);
    saveFleets();
    activeFleet = copy;
    renderFleetDetail();
  }

  /* ── Share (URL encode, desktop-compatible) ────────────── */
  // Unicode-safe base64 (btoa/atob are Latin1-only and throw on curly apostrophes,
  // em-dashes, accents). Round-trip through UTF-8 bytes; ASCII encodes identically
  // to plain btoa, so old links and cross-app (desktop) links still decode.
  function b64FromStr(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function strFromB64(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function encodeFleet(fleet) {
    const _sz = GAME_SIZES[fleet.gameSize] || GAME_SIZES.clash;
    const mini = {
      n: fleet.name, f: fleet.faction, s: fleet.gameSize,
      pl: (fleet.pointsLimit && fleet.pointsLimit !== _sz.max) ? fleet.pointsLimit : undefined,
      g: (fleet.battleGroups || []).map(g => ({
        n: g.name,
        sh: g.ships.map(s => {
          const e = { c: s.groupCategory, k: s.shipKey, p: s.points };
          if (s.loadouts && Object.keys(s.loadouts).length) e.l = s.loadouts;
          if (s.feature) e.ft = s.feature;                       // deployable feature / Genitor Tower
          if (s.feature2) e.ft2 = s.feature2;                    // second feature (Battle Carriers)
          if (s.systems && s.systems.length) e.sy = s.systems;   // Resistance hardpoints
          return e;
        })
      }))
    };
    if (fleet.description) mini.d = fleet.description;
    if (fleet.admirals?.length) mini.as = fleet.admirals.map(a => {
      const o = { n: a.name, p: a.points };
      if (a.admiralId) o.i = a.admiralId;
      if (a.shipKey) o.k = a.shipKey;
      if (a.level) o.l = a.level;
      if (a.type) o.t = a.type;
      if (a.selectedAbilities?.length) o.sa = a.selectedAbilities;
      if (a.assignedGroupId) o.ag = a.assignedGroupId;
      // A famous admiral's flagship keeps its loadout choice on the admiral
      // (Havelock's Drive Refit). Mobile cannot pick one, but it must not drop
      // one made on desktop when re-sharing a fleet it received.
      if (a.loadouts && Object.keys(a.loadouts).length) o.lo = a.loadouts;
      return o;
    });
    if (fleet.spaceStation) {
      mini.ss = { n: fleet.spaceStation.name, c: fleet.spaceStation.cost, k: fleet.spaceStation.stationKey };
      if (fleet.spaceStation.systems && fleet.spaceStation.systems.length) mini.ss.sy = fleet.spaceStation.systems;
    }
    if (fleet.secondaryObjectives?.length) mini.so = fleet.secondaryObjectives;
    return b64FromStr(JSON.stringify(mini)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // A share link / pasted JSON is untrusted: numbers must be real finite numbers
  // (a string there would land raw in the print sheet and break the totals).
  function finiteNum(v, fallback) {
    const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
    return Number.isFinite(n) ? n : fallback;
  }
  // Once the faction file is loaded, recompute every cost the DB can price, so an
  // imported fleet never trusts the points it was handed.
  function sanitizeImportedFleet(fleet) {
    if (!fleet) return fleet;
    const faction = FACTIONS[fleet.faction];
    fleet.pointsLimit = finiteNum(fleet.pointsLimit, 0) > 0 ? finiteNum(fleet.pointsLimit, 0) : (GAME_SIZES[fleet.gameSize] || GAME_SIZES.clash).max;
    (fleet.battleGroups || []).forEach(g => (g.ships || []).forEach(s => {
      const db = findShip(fleet.faction, s.groupCategory, s.shipKey);
      s.points = db ? recalcShipPoints(fleet.faction, db, s) : finiteNum(s.points, 0);
    }));
    (fleet.admirals || []).forEach(a => {
      a.level = Math.max(1, Math.round(finiteNum(a.level, 1)));
      const def = faction && (faction.admirals || []).find(x => x.id === a.admiralId);
      if (def) a.points = (def.cost || 0) + (def.flagship ? (def.flagship.cost || 0) : 0);
      else if (a.type === 'Generic') { const gen = GENERIC_ADMIRAL_LEVELS.find(l => l.level === a.level); a.points = gen ? gen.cost : finiteNum(a.points, 0); }
      else a.points = finiteNum(a.points, 0);
    });
    if (fleet.spaceStation) {
      fleet.spaceStation.cost = finiteNum(fleet.spaceStation.cost, 0);
      if (fleet.spaceStation.baseCost != null) fleet.spaceStation.baseCost = finiteNum(fleet.spaceStation.baseCost, 0);
      if (faction) recalcStation(fleet.faction, fleet.spaceStation);
    }
    return fleet;
  }
  function decodeFleet(encoded) {
    try {
      let b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const mini = JSON.parse(strFromB64(b64));
      const size = GAME_SIZES[mini.s] ? mini.s : 'clash';
      const str = v => (v == null ? '' : String(v));
      const arr = v => (Array.isArray(v) ? v.map(str) : []);
      const pl = finiteNum(mini.pl, 0);
      const fleet = {
        id: uuid(), name: str(mini.n) || 'Shared Fleet', description: str(mini.d),
        faction: str(mini.f), gameSize: size,
        pointsLimit: pl > 0 ? pl : GAME_SIZES[size].max, maxGroups: maxGroupsFor({ gameSize: size, pointsLimit: pl > 0 ? pl : 0 }),
        admirals: [], spaceStation: null,
        battleGroups: (Array.isArray(mini.g) ? mini.g : []).map(g => ({
          id: uuid(), name: str(g && g.n) || 'Group',
          ships: (Array.isArray(g && g.sh) ? g.sh : []).map(s => ({
            id: uuid(), groupCategory: str(s.c), shipKey: str(s.k), points: finiteNum(s.p, 0), loadouts: (s.l && typeof s.l === 'object') ? s.l : {},
            feature: s.ft ? str(s.ft) : undefined, feature2: s.ft2 ? str(s.ft2) : undefined, systems: arr(s.sy)
          }))
        })),
        secondaryObjectives: arr(mini.so),
        createdAt: Date.now(), updatedAt: Date.now()
      };
      if (mini.ss) fleet.spaceStation = { name: str(mini.ss.n), cost: finiteNum(mini.ss.c, 0), stationKey: mini.ss.k ? str(mini.ss.k) : null, systems: arr(mini.ss.sy) };
      if (Array.isArray(mini.as)) fleet.admirals = mini.as.map(a => ({
        // Famous admirals are keyed by id; desktop stores it as `k`, mobile as `i`
        // — cross-fall-back so a fleet shared from either device resolves.
        name: str(a.n), points: finiteNum(a.p, 0), admiralId: str(a.i || a.k) || null, shipKey: str(a.k || a.i) || null,
        level: Math.max(1, Math.round(finiteNum(a.l, 1))), type: ['Generic', 'Faction', 'Famous'].includes(a.t) ? a.t : 'Generic',
        shipName: null, selectedAbilities: arr(a.sa), assignedGroupId: a.ag ? str(a.ag) : null,
        loadouts: (a.lo && typeof a.lo === 'object') ? a.lo : {}
      }));
      return fleet;
    } catch (e) { console.warn('decode failed', e); return null; }
  }

  async function importFromHash() {
    const m = location.hash.match(/#share\/(.+)$/) || location.hash.match(/#fleet=(.+)$/);
    if (!m) return false;
    const fleet = decodeFleet(m[1]);
    window.history.replaceState(null, '', location.pathname); // clear hash (local `history` is the nav stack)
    if (!fleet) return false;
    await ensureFaction(fleet.faction);   // shared fleet may be a faction we haven't loaded
    sanitizeImportedFleet(fleet);
    fleets.push(fleet);
    saveFleets();
    openFleet(fleets.length - 1);
    return true;
  }

  /* ── Fleet as plain-text army list (New-Recruit style, Discord-friendly) ── */
  // Mirrors the desktop generateFleetText: header + total, then Famous Admirals
  // (split into admiral + flagship), then groups by tonnage Colossal→Light, then
  // Space Station. Multi-ship groups read "• Nx Name [per-ship pts]".
  function fleetToText(fleet) {
    const total = fleetPoints(fleet);
    const name = fleet.name || 'Fleet';
    const faction = FACTIONS[fleet.faction] || {};
    let out = `# ++ ${name} ++ [${total} pts]\n`;

    const admirals = fleet.admirals || [];
    if (admirals.length) {
      const admPts = admirals.reduce((t, a) => t + (a.points || 0), 0);
      const anyFamous = admirals.some(a => a.type === 'Famous' || a.type === 'Faction');
      out += `\n## ${anyFamous ? 'Famous Admirals' : 'Admirals'} [${admPts} pts]\n`;
      admirals.forEach(a => {
        const src = (faction.admirals || []).find(x => x.id === a.admiralId);
        const flagCost = (src && src.flagship && src.flagship.cost) || 0;
        const flagName = a.shipName || (src && src.flagship && src.flagship.name);
        if (flagName && flagCost) {
          out += `• 1x ${a.name} [${(a.points || 0) - flagCost} pts]\n`;
          out += `• 1x ${flagName} [${flagCost} pts]\n`;
        } else {
          out += `• 1x ${a.name} [${a.points || 0} pts]\n`;
        }
        if (a.type !== 'Generic') {
          const innate = (src && src.abilities) || [];
          // Sub-items use "•" too: Discord reads an indented "-" as a markdown
          // list and nests each line deeper than the last.
          innate.forEach(ab => { out += `    • ${ab.name} (innate)\n`; });
          (Array.isArray(a.selectedAbilities) ? a.selectedAbilities : []).forEach(n => { out += `    • ${n}\n`; });
        }
      });
    }

    const TONNAGE = [['colossal', 'Colossal'], ['heavy', 'Heavy'], ['medium', 'Medium'], ['light', 'Light'], ['payload', 'Payload']];
    TONNAGE.forEach(([cat, label]) => {
      const groups = (fleet.battleGroups || []).filter(g => g.ships.length && (g.ships[0].groupCategory || 'medium') === cat);
      if (!groups.length) return;
      const secPts = groups.reduce((t, g) => t + groupPoints(fleet, g), 0);
      out += `\n## ${label} Groups [${secPts} pts]\n`;
      groups.forEach(g => {
        const profs = [];
        g.ships.forEach(s => {
          const key = s.shipKey + ':' + JSON.stringify(s.loadouts || {}) + ':' + JSON.stringify(s.systems || []) + ':' + (s.feature || '') + ':' + (s.feature2 || '');
          let p = profs.find(x => x.key === key);
          if (!p) { p = { key, s, count: 0 }; profs.push(p); }
          p.count++;
        });
        profs.forEach(({ s, count }) => {
          const db = findShip(fleet.faction, s.groupCategory, s.shipKey);
          const nm = db ? db.name : s.shipKey;
          out += count > 1 ? `• ${count}x ${nm} [${(s.points || 0) * count} pts]\n` : `• ${nm} [${s.points} pts]\n`;
          const notes = [];
          (db && db.loadoutOptions || []).forEach((lo, i) => { const o = lo.options[(s.loadouts && s.loadouts[i]) || 0]; if (o && o.cost) notes.push(o.name); });
          if (s.systems && s.systems.length) { const c = {}; s.systems.forEach(n => c[n] = (c[n] || 0) + 1); notes.push(...Object.entries(c).map(([n, k]) => k > 1 ? `${k}x ${n}` : n)); }
          FEATURE_SLOT_KEYS.forEach(k => { if (s[k]) notes.push(s[k]); });
          notes.forEach(n => { out += `    • ${n}\n`; });
        });
      });
    });

    if (fleet.spaceStation) {
      out += `\n## Space Station [${fleet.spaceStation.cost || 0} pts]\n`;
      out += `• ${fleet.spaceStation.name} [${fleet.spaceStation.cost || 0} pts]\n`;
      (fleet.spaceStation.systems || []).forEach(n => { out += `    • ${n}\n`; });
    }

    return out.trimEnd();
  }
  function copyFleetText() {
    const text = fleetToText(activeFleet);
    const show = (msg) => showSheet('Copy List',
      `<p>${msg}</p><pre class="copy-pre">${esc(text)}</pre>`);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => show('Copied to clipboard, paste it into Discord, etc.')).catch(() => show('Select and copy:'));
    } else {
      show('Select and copy:');
    }
  }

  /* ── Copy fleet as JSON (backup / power users) — desktop parity ─ */
  function copyFleetJSON() {
    const json = JSON.stringify(activeFleet, null, 2);
    const show = (msg) => showSheet('Copy JSON', `<p>${msg}</p><pre class="copy-pre">${esc(json)}</pre>`);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(json).then(() => show('Copied JSON to clipboard.')).catch(() => show('Select and copy:'));
    } else { show('Select and copy:'); }
  }

  /* ── Back up every fleet to a downloaded JSON file — desktop parity.
     Produces the same array shape desktop's export does, so a backup taken on
     either app restores on either app. ─ */
  function exportAllFleets() {
    if (!fleets.length) { showSheet('Nothing to back up', `<p>You have no saved fleets yet.</p>`); return; }
    const data = JSON.stringify(fleets, null, 2);
    const name = `dropfleet-fleets-${new Date().toISOString().slice(0, 10)}.json`;
    try {
      const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      haptic();
    } catch (e) {
      // Some in-app browsers block programmatic downloads; fall back to copy/paste
      // so the backup is never simply unreachable.
      showSheet('Back up fleets', `<p>This browser blocked the download. Copy this and save it somewhere safe:</p><pre class="copy-pre">${esc(data)}</pre>`);
    }
  }

  /* ── Import a fleet from a pasted link / code / JSON — desktop parity ─ */
  function importFleetPrompt() {
    showSheet('Import a fleet',
      `<p><strong>Works with New Recruit.</strong> Paste a New Recruit army list, or a share link, code, fleet JSON, or backup file.</p>
       <textarea id="import-text" class="import-textarea" rows="5" placeholder="a New Recruit army list   or   https://…#share/…   or   { fleet JSON }"></textarea>
       <button class="btn btn-primary btn-block" style="margin-top:var(--sp-m)" onclick="App.doImportText()">Import fleet</button>`);
  }
  async function doImportText() {
    const el = document.getElementById('import-text');
    const raw = ((el && el.value) || '').trim();
    if (!raw) return;
    let fleet = null;
    // 1) Share link or bare share code
    const m = raw.match(/#(?:share\/|fleet=)(.+)$/);
    const code = m ? m[1] : (/^[A-Za-z0-9\-_]+={0,2}$/.test(raw) ? raw : null);
    if (code) fleet = decodeFleet(code);
    // 2) Raw fleet JSON, or a whole backup array from "Back up all fleets" on
    //    either app. Restoring a backup adds every fleet rather than replacing,
    //    so an import can never silently wipe what is already saved.
    if (!fleet) {
      try {
        const o = JSON.parse(raw);
        if (Array.isArray(o)) {
          const valid = o.filter(x => x && x.faction && Array.isArray(x.battleGroups));
          if (!valid.length) { showSheet('Import failed', `<p>No fleets found in that backup.</p>`); return; }
          closeRuleSheet();
          for (const x of valid) {
            await ensureFaction(x.faction);
            sanitizeImportedFleet(x);
            x.id = uuid(); x.createdAt = x.updatedAt = Date.now();
            fleets.push(x);
          }
          saveFleets();
          renderFleetList();
          showSheet('Backup restored', `<p>Added ${valid.length} fleet${valid.length > 1 ? 's' : ''}.</p>`);
          return;
        }
        if (o && o.faction && Array.isArray(o.battleGroups)) {
          fleet = o; fleet.id = uuid(); fleet.createdAt = fleet.updatedAt = Date.now();
        }
      } catch (e) { /* not JSON — try the plain-text army list below */ }
    }
    // 3) A plain-text army list (New Recruit style, or our own simple export).
    if (!fleet) {
      const al = parseArmyListText(raw);
      if (al) { closeRuleSheet(); await importArmyList(al); return; }
    }
    if (!fleet) { showSheet('Import failed', `<p>That doesn’t look like a valid fleet link, code, JSON, or army list.</p>`); return; }
    closeRuleSheet();
    await ensureFaction(fleet.faction);
    sanitizeImportedFleet(fleet);
    fleets.push(fleet);
    saveFleets();
    openFleet(fleets.length - 1);
  }

  /* ── New Recruit army-list import ────────────────────────────
   * Ported from desktop. The parser itself is data-model agnostic (it only reads
   * text), so it is a straight copy; the resolvers below it are rewritten for
   * mobile's shape: FACTIONS[key].groups is a flat array of {id, category, ship},
   * not desktop's category->ships object. Ship instances come out identical
   * ({id, shipKey, groupCategory, points, loadouts}), so an imported fleet is
   * indistinguishable from a hand-built one and shares/syncs the same way. */

  // Find a buildable ship by name across every category. Tolerant of
  // singular/plural, since pasted lists name the class ("Medea Strike Carrier")
  // and our roster may hold the plural ("Medea Strike Carriers").
  function findShipAnyCategory(factionKey, name) {
    const f = FACTIONS[factionKey];
    if (!f || !Array.isArray(f.groups)) return null;
    const lc = String(name || '').trim().toLowerCase();
    if (!lc) return null;
    let fuzzy = null;
    for (const g of f.groups) {
      const sn = ((g.ship && g.ship.name) || '').toLowerCase();
      if (!sn) continue;
      if (sn === lc || sn === lc + 's' || lc === sn + 's') return { key: g.id, category: g.category, ship: g.ship };
      if (!fuzzy && sn.length > 3 && (sn.startsWith(lc) || lc.startsWith(sn))) fuzzy = { key: g.id, category: g.category, ship: g.ship };
    }
    return fuzzy;
  }

  // Detect the faction from a pasted army list's text (name or abbreviation).
  function detectFactionFromText(text) {
    const t = text.toLowerCase();
    const map = [['post-human', 'phr'], ['phr', 'phr'], ['united colonies', 'ucm'], ['ucm', 'ucm'],
      ['scourge', 'scourge'], ['shaltari', 'shaltari'], ['resistance', 'resistance'],
      ['bioficer', 'bioficer']];
    for (const [needle, key] of map) if (t.includes(needle)) return key;
    return null;
  }

  // Section-header keywords used to re-insert line breaks into comma-collapsed exports.
  const NR_SECT_KW = /(Light|Medium|Heavy|Super ?heavy|Colossal|Payload) Groups?\s*\[\s*\d+\s*pts?\s*\]|Admirals?\s*\[\s*\d+\s*pts?\s*\]|Space Stations?\s*\[\s*\d+\s*pts?\s*\]/gi;
  // New Recruit sometimes shares a list collapsed onto one line (commas instead of
  // newlines). Re-introduce breaks so the line parser can read it. No-op for the
  // normal multi-line paste.
  function nrNormalize(text) {
    if (text.split(/\n/).length > 6) return text;
    let t = text;
    t = t.replace(NR_SECT_KW, m => '\n' + m);
    t = t.replace(/\s*[•]\s*(\d+\s*[x×])/g, '\n• $1');
    t = t.replace(/(\])\s+(?=(?:\d+\s*[x×]\s*)?[A-Z][A-Za-z0-9'’.\- ]+?\s*\[\s*\d+\s*pts)/g, '$1\n');
    t = t.replace(/,\s*(?=[A-Z][A-Za-z0-9'’.\- ]+?\s*\[\s*\d+\s*pts)/g, '\n');
    return t;
  }

  const NR_SECT = /^#{0,2}\s*(Light|Medium|Heavy|Super ?heavy|Colossal|Payload|Space Station)s?(?:\s+Groups?)?\s*\[\s*(\d+)\s*pts?\s*\]\s*,?\s*(.*)$/i;
  const NR_ADM  = /^#{0,2}\s*(?:Famous\s+)?Admirals?\s*\[\s*(\d+)\s*pts?\s*\]\s*,?\s*(.*)$/i;
  const NR_TON  = { light: 'light', medium: 'medium', heavy: 'heavy', superheavy: 'colossal', colossal: 'colossal', payload: 'payload', spacestation: 'station' };

  // Parse a New-Recruit (or our own) plain-text army list into a structure. Returns
  // null if it doesn't look like an army list.
  function parseArmyListText(text) {
    if (!/##\s|\[\s*\d+\s*pts\s*\]/i.test(text)) return null;
    text = nrNormalize(text);
    const lines = text.split(/\r?\n/);
    const faction = detectFactionFromText(text);   // tentative; re-voted on import
    let name = (lines.find(l => l.trim()) || 'Imported list').trim()
      .replace(/\s*\[\s*\d+\s*pts\s*\].*/i, '').replace(/^#+\s*/, '').replace(/\+\+/g, '')
      .replace(/\s*[-–]\s*[^-–]*$/, '').replace(/\s*[-–]\s*$/, '').trim() || 'Imported list';
    const sizeM = text.match(/Game Size:\s*(Skirmish|Clash|Battle|Reconquest)/i);
    const size = sizeM ? sizeM[1].toLowerCase() : null;
    const totalM = text.match(/\[\s*(\d+)\s*pts\s*\]/i);
    const totalPts = totalM ? parseInt(totalM[1], 10) : null;
    const admirals = [], groups = [];
    let curTon = null, curGroup = null;

    const SHIP = /^(?:[•\-*]\s*)?(\d+)\s*[x×]\s*(.+?)\s*\[\s*(\d+)\s*pts?\s*\]\s*(?::\s*(.*))?$/i;
    const GROUP_HDR = /\[\s*\d+\s*pts?\s*\]\s*:\s*$/;
    // Our own lists bullet single ships too ("• Delhi Battleship [230 pts]").
    const SINGLE = /^(?:[•\-*]\s*)?(.+?)\s*\[\s*(\d+)\s*pts?\s*\]\s*(?::\s*(.*))?$/;

    function handleEntry(line) {
      line = (line || '').trim(); if (!line) return;
      if (curTon === 'admirals') {
        const lvl = line.match(/Lvl\s*(\d+)/i), pm = line.match(/\[\s*(\d+)\s*pts?\s*\]/);
        const nm = line.split(':')[0]
          .replace(/\[\s*\d+\s*pts?\s*\]/, '').replace(/\(Lvl\s*\d+\)/i, '')
          .replace(/^[•\-*]\s*/, '').replace(/^\d+\s*[x×]\s*/, '').replace(/Lvl\s*\d+/i, '')
          .replace(/^[:,\s]+|[:,\s]+$/g, '').trim();
        if (pm || lvl) admirals.push({ name: nm, level: lvl ? parseInt(lvl[1], 10) : null, pts: pm ? parseInt(pm[1], 10) : 0 });
        return;
      }
      if (!curTon) return;
      let m;
      if ((m = line.match(SHIP))) {
        const ship = { name: m[2].trim(), count: parseInt(m[1], 10), pts: parseInt(m[3], 10), loadouts: (m[4] || '').split(',').map(s => s.trim()).filter(Boolean) };
        if (curGroup) curGroup.ships.push(ship); else groups.push({ tonnage: curTon, ships: [ship] });
        return;
      }
      if (GROUP_HDR.test(line)) { curGroup = { tonnage: curTon, ships: [] }; groups.push(curGroup); return; }
      if ((m = line.match(SINGLE))) {
        groups.push({ tonnage: curTon, ships: [{ name: m[1].trim(), count: 1, pts: parseInt(m[2], 10), loadouts: (m[3] || '').split(',').map(s => s.trim()).filter(Boolean) }] });
        curGroup = null;
      }
    }

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (/^\+\+/.test(line)) continue;                       // "++ Fleet ++ …"
      let m;
      if ((m = line.match(NR_ADM))) { curTon = 'admirals'; curGroup = null; if (m[2]) handleEntry(m[2]); continue; }
      if ((m = line.match(NR_SECT))) {
        curTon = NR_TON[m[1].toLowerCase().replace(/\s+/g, '')] || m[1].toLowerCase();
        curGroup = null; if (m[3]) handleEntry(m[3]); continue;
      }
      if (/^#/.test(line)) { curTon = null; curGroup = null; continue; }  // Configuration / Reference
      if (curTon === null && /[-–].*\[\s*\d+\s*pts\s*\]/.test(line) && !/:/.test(line)) continue;
      handleEntry(line);
    }
    if (!groups.length) return null;
    return { faction, name, size, totalPts, admirals, groups };
  }

  // Best faction for a parsed list: vote by which roster the ship names belong to
  // (fixes e.g. Bioficer lists whose header reads "Post-Human"). Falls back to the
  // header guess.
  function voteFactionFromGroups(parsed) {
    const names = [];
    (parsed.groups || []).forEach(g => g.ships.forEach(s => names.push(s.name)));
    let best = parsed.faction, bestN = -1;
    for (const fac of Object.keys(FACTIONS)) {
      if (!FACTIONS[fac] || !Array.isArray(FACTIONS[fac].groups)) continue;
      let n = 0; for (const nm of names) if (findShipAnyCategory(fac, nm)) n++;
      if (n > bestN) { bestN = n; best = fac; }
    }
    return best || parsed.faction;
  }

  // Resolve parsed weapon/load names into mobile's loadout selection map
  // { optGroupIdx: chosenOptionIdx }; defaults to option 0.
  function resolveLoadoutSelections(dbShip, names) {
    const out = {}; const lc = (names || []).map(n => n.toLowerCase());
    (dbShip.loadoutOptions || []).forEach((lo, i) => {
      out[i] = 0; let best = -1, bestScore = 0;
      (lo.options || []).forEach((o, j) => {
        const cand = [o.name, ...(o.weapons || []).map(w => w.name), ...((o.loads || []).map(l => (l && l.name) || l))]
          .filter(Boolean).map(x => String(x).toLowerCase());
        let score = 0;
        for (const c of cand) if (lc.some(n => n === c || n.includes(c) || c.includes(n))) score++;
        if (score > bestScore) { bestScore = score; best = j; }
      });
      if (best >= 0) out[i] = best;
    });
    return out;
  }

  function findStationByName(factionKey, name) {
    const list = (FACTIONS[factionKey] && FACTIONS[factionKey].spaceStations) || [];
    const lc = String(name || '').trim().toLowerCase();
    return list.find(st => {
      const sn = (st.name || '').toLowerCase();
      return sn === lc || sn === lc + 's' || lc === sn + 's';
    }) || null;
  }

  // Map a parsed admiral {name, level, pts} onto mobile's admiral shape. Famous and
  // faction admirals both live in FACTIONS[key].admirals here (desktop splits famous
  // into groups.famous_admirals), so one lookup covers both.
  function resolveAdmiralFromList(factionKey, a, warnings) {
    const fac = FACTIONS[factionKey] || {};
    const nm = (a.name || '').toLowerCase();
    const match = (fac.admirals || []).find(x => (x.name || '').toLowerCase() === nm);
    if (match) {
      const fs = match.flagship;
      return {
        name: match.name,
        points: fs ? (match.cost + fs.cost) : match.cost,
        admiralId: match.id,
        level: match.level || a.level || 1,
        type: match.isFamous ? 'Famous' : 'Faction',
        shipName: fs ? fs.name : null,
        selectedAbilities: [],
        assignedGroupId: null
      };
    }
    if (a.level) {
      const gen = GENERIC_ADMIRAL_LEVELS.find(l => l.level === a.level);
      return {
        name: `Level ${a.level} Admiral`,
        points: gen ? gen.cost : (a.pts || 0),
        admiralId: null, level: a.level, type: 'Generic',
        shipName: null, selectedAbilities: [], assignedGroupId: null
      };
    }
    if (a.name) warnings.admirals.push(a.name);
    return null;
  }

  // Smallest bracket whose max covers the points (for lists with no explicit size).
  function bracketForPoints(pts) {
    for (const k of ['skirmish', 'clash', 'battle', 'reconquest']) {
      if (pts <= GAME_SIZES[k].max) return k;
    }
    return 'reconquest';
  }

  const IMPORT_FACTIONS = ['ucm', 'phr', 'scourge', 'shaltari', 'bioficer', 'resistance'];

  async function importArmyList(al) {
    // Load every roster first so the faction can be voted by ship names.
    await Promise.all(IMPORT_FACTIONS.map(f => ensureFaction(f).catch(() => {})));
    const faction = voteFactionFromGroups(al);
    if (!faction || !FACTIONS[faction]) {
      showSheet('Import failed', `<p>Could not recognise that faction.</p>`);
      return true;
    }

    const warnings = { ships: [], loadouts: [], admirals: [], stations: [] };
    const battleGroups = [];
    let spaceStation = null;

    al.groups.forEach(g => {
      if (g.tonnage === 'station') {
        g.ships.forEach(sh => {
          const st = findStationByName(faction, sh.name);
          if (st && !spaceStation) spaceStation = { name: st.name, baseCost: st.cost || 0, cost: st.cost || 0, stationKey: st.id, systems: [] };
          else if (!st) warnings.stations.push(sh.name);
        });
        return;
      }
      g.ships.forEach(sh => {
        const found = findShipAnyCategory(faction, sh.name);
        if (!found) { warnings.ships.push(sh.name); return; }
        const sel = resolveLoadoutSelections(found.ship, sh.loadouts);
        // Flag a configurable ship whose listed weapons we couldn't place anywhere,
        // but only when it actually has a non-default choice to get wrong.
        if ((found.ship.loadoutOptions || []).length && sh.loadouts.length && !Object.values(sel).some(v => v > 0)) {
          if ((found.ship.loadoutOptions || []).some(lo => (lo.options || []).length > 1))
            warnings.loadouts.push(`${found.ship.name} (${sh.loadouts.join(', ')})`);
        }
        const ships = [];
        for (let i = 0; i < (sh.count || 1); i++) {
          const inst = { id: uuid(), shipKey: found.key, groupCategory: found.category, points: 0, loadouts: { ...sel } };
          inst.points = recalcShipPoints(faction, found.ship, inst);
          ships.push(inst);
        }
        battleGroups.push({ id: uuid(), name: found.ship.name, ships });
      });
    });
    if (!battleGroups.length) {
      showSheet('Import failed', `<p>No ships matched, so that list could not be imported.</p>`);
      return true;
    }

    const size = al.size || (al.totalPts != null ? bracketForPoints(al.totalPts) : 'clash');
    const gs = GAME_SIZES[size] || GAME_SIZES.clash;
    const admirals = (al.admirals || []).map(a => resolveAdmiralFromList(faction, a, warnings)).filter(Boolean);

    const fleet = {
      id: uuid(), name: al.name + ' (imported)', faction,
      gameSize: size, pointsLimit: (al.totalPts && al.totalPts !== gs.max) ? al.totalPts : gs.max,
      maxGroups: gs.groups, admirals, battleGroups, spaceStation,
      createdAt: Date.now(), updatedAt: Date.now()
    };
    // Sanity check: a big gap from the list's stated total means something was
    // dropped or merged (common with single-line collapsed pastes).
    const computed = fleetPoints(fleet);
    if (al.totalPts && Math.abs(computed - al.totalPts) > 15) {
      warnings.points = `List states ${al.totalPts} pts, imported total is ${computed} pts, so a ship or upgrade may be missing.`;
    }
    fleets.push(fleet);
    saveFleets();
    renderFleetList();
    showImportReport(fleet, warnings);
    return true;
  }

  // After an import, show what came in and, transparently, anything that could not
  // be mapped 1:1, with a button to open the new fleet.
  let lastImportedFleetId = null;
  function showImportReport(fleet, warnings) {
    lastImportedFleetId = fleet.id;
    const shipCount = (fleet.battleGroups || []).reduce((t, g) => t + g.ships.length, 0);
    const pts = fleetPoints(fleet);
    const w = warnings || { ships: [], loadouts: [], admirals: [], stations: [] };
    const clean = !w.ships.length && !w.loadouts.length && !w.admirals.length && !w.stations.length && !w.points;
    const section = (title, items, note) => items && items.length
      ? `<div class="import-report-sect"><div class="import-report-h">${title}</div>`
        + (note ? `<div class="import-report-note">${note}</div>` : '')
        + `<ul class="import-report-list">${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`
      : '';
    showSheet('Import report',
      `<div class="import-report-name">${esc(fleet.name)}</div>`
      + `<div class="import-report-note">${esc((FACTIONS[fleet.faction] || {}).name || fleet.faction)}, ${shipCount} ship${shipCount === 1 ? '' : 's'}, ${pts} pts</div>`
      + (clean
        ? `<div class="import-report-ok">Imported cleanly, everything mapped.</div>`
        : `<div class="import-report-sect">Imported, with a few things to check:</div>`)
      + section('Ships not found (skipped)', w.ships, 'Not in this faction’s roster, or renamed.')
      + section('Loadouts set to default', w.loadouts, 'Could not match the listed weapons to an option, so pick them manually.')
      + section('Admirals to re-check', w.admirals)
      + section('Space stations not found', w.stations)
      + (w.points ? `<div class="import-report-sect"><div class="import-report-h">Points mismatch</div><div class="import-report-note">${esc(w.points)}</div></div>` : '')
      + `<button class="btn btn-primary btn-block" style="margin-top:var(--sp-m)" onclick="App.openLastImported()">Open this fleet</button>`);
  }
  function openLastImported() {
    closeRuleSheet();
    const i = fleets.findIndex(f => f.id === lastImportedFleetId);
    if (i >= 0) openFleet(i);
  }

  // Everything a built ship launches: base loads + the chosen loadout option +
  // chosen systems/hardpoints. Shared by the on-screen launch table and the print
  // sheet so the two can never disagree.
  function shipLoadsFor(ship, inst, factionKey) {
    const loads = [...((ship && ship.loads) || [])];
    ((ship && ship.loadoutOptions) || []).forEach((lo, i) => {
      const sel = inst && inst.loadouts && inst.loadouts[i] != null ? inst.loadouts[i] : 0;
      const opt = lo.options && lo.options[sel];
      if (opt && opt.loads) loads.push(...opt.loads);
    });
    if (inst && Array.isArray(inst.systems) && inst.systems.length) {
      const list = systemsListFor(ship, factionKey);
      if (list) inst.systems.forEach(n => { const o = findSystemOption(list, n); if (o && o.loads) loads.push(...o.loads); });
    }
    return loads;
  }
  // Rule names a chosen loadout option grants (a Cloaking Crest's Cloak-2 + Stealth).
  function loadoutGainedRuleNames(ship, inst) {
    const out = [];
    ((ship && ship.loadoutOptions) || []).forEach((lo, i) => {
      const sel = inst && inst.loadouts && inst.loadouts[i] != null ? inst.loadouts[i] : 0;
      const opt = lo.options && lo.options[sel];
      if (opt && Array.isArray(opt.gainRules)) opt.gainRules.forEach(n => out.push(n));
    });
    return out;
  }

  // Core Abilities (rulebook 4.2.1.1), available to every player. Same verbatim
  // text as the desktop CORE_ABILITIES table.
  const CORE_ABILITIES = [
    { name: 'AP Dice Bonus', cost: '1AP', effect: 'Once per Group, Asset, or Dropsite activation, or during the Repair step of the End Phase, after you roll any dice, you can add 1 to the result of one of those dice. This Ability cannot be used on D3s or dice results of a 1, and dice modified by this ability cannot score criticals.' },
    { name: 'Brace for Impact', cost: '1AP', effect: 'After you roll for Crippling Effects, re-roll the Crippling Effect roll.' },
    { name: 'Contain Reactor', cost: '2AP', effect: 'When a player would roll for Explosion, instead of rolling, make the result of an Explosion roll (for you or your opponent) a 2.' },
    { name: 'Time to Target', cost: '2AP', effect: 'After moving a Wing of your Fighters or Bombers, you may move that Wing (or the Wing it combined into) a second time with a Thrust of 6” in any direction. The Wing cannot divide into smaller Wings or form/be formed into larger Wings due to this additional movement.' }
  ];

  // An Ability written inside a ship rule: "Name (2AP): effect", as in UCMA
  // Battlenet or Fuel Transporter. Lines after an Ability's first line (bullets, a
  // second paragraph) belong to it. Text is kept verbatim. Mirrors desktop.
  const RULE_ABILITY_RE = /^(.+?) \(([0-9X*]+AP)\):\s*(.*)$/;
  function abilitiesInRuleText(text) {
    const out = [];
    String(text || '').split('\n').forEach(line => {
      const m = line.match(RULE_ABILITY_RE);
      if (m) out.push({ name: m[1].trim(), cost: m[2], effect: m[3] });
      else if (out.length && line.trim()) out[out.length - 1].effect += '\n' + line;
    });
    return out;
  }

  // Every Ability this fleet can use, grouped by source: each Faction/Famous
  // Admiral's own Abilities and chosen table picks; the rest of the Abilities Table
  // while picks are still to be made (rows carry pick: 'on' | 'off'); Abilities from
  // ship, flagship and station rules; the Core Abilities. Mirrors desktop.
  function fleetAbilityGroups(f) {
    const groups = [];
    const chosenAll = new Set();
    let openTable = null;
    (f.admirals || []).forEach(a => {
      const info = getAdmiralInfo(a, f.faction);
      if (!info) return;
      const sel = Array.isArray(a.selectedAbilities) ? a.selectedAbilities : [];
      const table = info.table || [];
      const open = table.length > 0 && info.picks > sel.length;
      const rows = (info.innate || []).filter(ab => ab && ab.name).map(ab => ({ ...ab }));
      table.filter(ab => sel.includes(ab.name)).forEach(ab => {
        chosenAll.add(ab.name);
        rows.push(open ? { ...ab, pick: 'on' } : { ...ab });
      });
      if (open) openTable = table;
      if (rows.length) groups.push({ label: a.name, rows });
    });
    if (openTable) {
      const rest = openTable.filter(ab => !chosenAll.has(ab.name)).map(ab => ({ ...ab, pick: 'off' }));
      if (rest.length) groups.push({ label: 'Abilities Table', rows: rest });
    }
    const seenRule = new Set();
    const fromRules = (rules, holder) => (rules || []).forEach(r => {
      if (!r || !r.name || !r.description || seenRule.has(r.name)) return;
      const rows = abilitiesInRuleText(r.description);
      if (!rows.length) return;
      seenRule.add(r.name);
      groups.push({ label: `${r.name} (${holder})`, rows });
    });
    (f.battleGroups || []).forEach(g => {
      const s = g.ships && g.ships[0];
      const db = s && findShip(f.faction, s.groupCategory, s.shipKey);
      if (db) fromRules(db.specialRules, db.name);
    });
    (f.admirals || []).forEach(a => {
      const fs = a.type === 'Famous' ? admiralFlagship(a, f) : null;
      if (fs) fromRules(fs.specialRules, fs.name);
    });
    if (f.spaceStation) {
      const ss = f.spaceStation;
      const def = findStationDef(f.faction, ss);
      fromRules((ss.specialRules && ss.specialRules.length) ? ss.specialRules : (def && def.specialRules), ss.name);
    }
    groups.push({ label: 'Core Abilities', rows: CORE_ABILITIES.map(ab => ({ ...ab })) });
    return groups;
  }

  // Launch-asset table for the printed sheet. Mirrors the on-screen launch
  // table (same data + deploy ranges) so printed docs carry full launch info.
  // Fixed column widths (colgroup + table-layout: fixed) so every launch table on
  // the sheet lines up with the next.
  function printLaunchTable(map, loads, collectRule) {
    if (!loads || !loads.length) return '';
    // Sum identical launch bays so "Launch 4" prints once, not two "Launch 2" rows.
    const grouped = [];
    const byKey = new Map();
    loads.forEach(load => {
      if (!load || !load.name) return;
      const n = parseInt(load.launch, 10);
      const key = Number.isFinite(n) ? `${load.name}|${load.special ?? ''}` : null;
      if (key && byKey.has(key)) { const g = byKey.get(key); g._n += n; g.launch = String(g._n); }
      else { const g = { ...load, _n: Number.isFinite(n) ? n : null }; if (key) byKey.set(key, g); grouped.push(g); }
    });
    let rows = '';
    grouped.forEach(load => {
      const parts = String(load.name).split(/\s*&\s*/).map(p => p.trim()).filter(Boolean);
      const loadSpecial = (load.special && load.special !== '-') ? load.special : '';
      if (loadSpecial && collectRule) loadSpecial.split(',').forEach(s => collectRule(s.trim()));
      parts.forEach((part, i) => {
        const a = map[part.toLowerCase()] || { name: part };
        const has = a.attack != null;
        const t = (a.type || '').toUpperCase();
        const isBattalion = DEPLOY_RANGE[part.toLowerCase()] !== undefined;
        const range = isBattalion ? DEPLOY_RANGE[part.toLowerCase()] : '6"';
        const assetSpecial = (a.special && a.special !== '-') ? a.special
          : a.ksReroll != null ? `Close Protection (re-roll ${a.ksReroll})`
          : '';
        if (a.special && a.special !== '-' && collectRule) a.special.split(',').forEach(s => collectRule(s.trim()));
        if (a.ksReroll != null && collectRule) collectRule('Close Protection');
        // A keyword on both the bay and the asset (Torpedo: Penetrator) prints once.
        const special = [...new Set([i === 0 ? loadSpecial : '', assetSpecial].join(',').split(',').map(s => s.trim()).filter(Boolean))].join(', ');
        rows += `<tr>
          <td>${i === 0 ? esc(load.launch || '-') : ''}</td>
          <td>${esc(part)}</td>
          <td>${esc(range)}</td>
          <td>${esc(a.thrust || '-')}</td>
          <td>${has ? esc(a.attack) : '-'}</td>
          <td>${has ? esc(a.lock) + critHtml(special, a.lock) : '-'}</td>
          <td>${has ? `${esc(a.damage)}${esc(t)}` : '-'}</td>
          <td>${esc(special)}</td>
        </tr>`;
      });
    });
    if (!rows) return '';
    return `<div class="pr-keep"><div class="pr-launch-label">Launch Assets</div>
      <table class="pr-weapons pr-launch"><colgroup><col class="pr-c-launch"><col class="pr-c-load"><col class="pr-c-n"><col class="pr-c-n"><col class="pr-c-n"><col class="pr-c-n"><col class="pr-c-n"><col class="pr-c-lspec"></colgroup><thead><tr><th>Launch</th><th>Load</th><th>Rng</th><th>Thr</th><th>At</th><th>Lk</th><th>Dm</th><th>Special</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  // A critical is any to-hit roll at least 2 higher than the Weapon's Lock (rulebook
  // 7.3.4). It does nothing on its own, so the crit value only prints for Weapons
  // whose rules use criticals. Mirrors weaponCritOn in the desktop app.
  const CRIT_RELEVANT_RE = /^(Penetrator|Critical|Crippling|Reave|Impel|Burnthrough)\b/i;
  function weaponCritOn(special, lock) {
    const list = String(special || '').split(',').map(s => s.trim()).filter(s => s && s !== '-');
    if (!list.some(s => CRIT_RELEVANT_RE.test(s))) return null;
    const m = String(lock || '').match(/(\d+)/);
    return m ? (parseInt(m[1], 10) + 2) + '+' : null;
  }
  const critHtml = (special, lock) => {
    const c = weaponCritOn(special, lock);
    return c ? `<span class="pr-crit">crit ${esc(c)}</span>` : '';
  };

  // Weapon table for the printed sheet, fixed column widths like the launch table.
  function printWeaponTable(wlist, collectRule) {
    if (!wlist.length) return '';
    const rows = wlist.map(w => {
      if (w.special && w.special !== '-') w.special.split(',').forEach(s => collectRule(s.trim()));
      return `<tr><td>${esc(w.name)}</td><td>${esc(w.lock || '')}${critHtml(w.special, w.lock)}</td><td>${esc(w.attack || '')}</td><td>${esc(w.damage || '')}${esc(w.type || '')}</td><td>${esc(w.arc || '')}</td><td>${esc(w.special && w.special !== '-' ? w.special : '')}</td></tr>`;
    }).join('');
    return `<table class="pr-weapons"><colgroup><col class="pr-c-wname"><col class="pr-c-n"><col class="pr-c-n"><col class="pr-c-n"><col class="pr-c-arc"><col class="pr-c-wspec"></colgroup><thead><tr><th>Weapon</th><th>Lk</th><th>At</th><th>Dm</th><th>Arc</th><th>Special</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  // Pen-markable hull boxes, one row per ship, in fives. Capital ships (not Light
  // or Payload) get the half-hull box outlined heavier, as on the desktop sheet.
  function printHullTrack(hull, count, tonnage) {
    const h = parseInt(hull, 10);
    if (!h || h <= 0) return '';
    const noCrip = /^(L|P|Light|Payload)$/i.test(String(tonnage || ''));
    const crip = noCrip ? -1 : Math.ceil(h / 2);
    let grouped = '';
    for (let i = 0; i < h; i += 5) {
      let grp = '';
      for (let j = i; j < Math.min(h, i + 5); j++) grp += `<span class="pr-box${j + 1 === crip ? ' pr-box-crip' : ''}"></span>`;
      grouped += `<span class="pr-hull-grp">${grp}</span>`;
    }
    // The hull number shows once; each ship in the group gets its own row of boxes.
    const head = `<span class="pr-hull-lab">Hull</span><span class="pr-hull-num">${h}</span>`;
    const boxes = `<span class="pr-hull-boxes">${grouped}</span>`;
    if (count <= 1) return `<div class="pr-hull">${head}${boxes}</div>`;
    return `<div class="pr-hull">${head}</div>` + Array.from({ length: count }, () => `<div class="pr-hull">${boxes}</div>`).join('');
  }

  /* ── Export as PDF (printable view → browser "Save as PDF") ─ */
  // buildPrintSheet() fills #print-root; exportPdf() fills it and prints.
  // They are split because a print started from the browser itself (the Share
  // sheet's Print, a keyboard Ctrl+P, Chrome's menu) goes through the
  // `beforeprint` hook below instead. iOS may never fire that event, so the Export
  // PDF path always builds the sheet itself before calling print.
  function exportPdf() {
    buildPrintSheet();
    window.print();
  }

  // Screens that belong to one fleet. A print from anywhere else (the fleet list,
  // settings, rules) is not a print of `activeFleet`, which is only the last fleet
  // opened, so it must fall through to the normal page.
  const FLEET_SCOPED_SCREENS = new Set(['screen-fleet-detail', 'screen-add-group', 'screen-group-detail',
    'screen-admiral', 'screen-admiral-detail', 'screen-station', 'screen-station-detail']);
  function clearPrintSheet() {
    const root = document.getElementById('print-root');
    if (root) root.innerHTML = '';
    document.body.classList.remove('has-print-sheet');
  }

  function buildPrintSheet() {
    const f = activeFleet;
    const root = document.getElementById('print-root');
    if (!f || !root) { clearPrintSheet(); return; }
    const size = GAME_SIZES[f.gameSize] || GAME_SIZES.clash;
    const limit = finiteNum(f.pointsLimit, 0) || size.max;
    const pts = fleetPoints(f);
    const num = v => finiteNum(v, 0);
    const info = FACTION_INFO[f.faction];
    const usedRules = new Map();  // keyword -> description (for the glossary)

    const collectRule = name => {
      if (!name || usedRules.has(name)) return;
      const r = lookupRule(name);
      if (r.description) usedRules.set(name, r.description);
    };
    // Rulebook section (2.3.1) closing a rule's text; faction-only rules have none.
    const ruleSecHtml = name => {
      const sec = lookupRule(name).section;
      return sec ? ` <span class="pr-rule-sec">${esc(sec)}</span>` : '';
    };
    const addRuleText = (name, description) => {
      if (name && description && !usedRules.has(name)) usedRules.set(name, description);
    };
    const laMap = getLaunchAssetMap(f.faction);

    // One ship card: stats, hull boxes, weapons, launch, special rules, choices.
    // `opt.label` is trusted HTML (already escaped by the caller).
    const shipCard = (db, inst, qty, opt) => {
      const st = db.stats || {};
      const mods = loadoutStatMods(db, inst, f.faction);
      const statCells = [['Scan', 'scan', st.scan], ['Sig', 'sig', st.sig], ['Thrust', 'thrust', st.thrust],
        ['ES', 'es', st.es], ['KS', 'ks', st.ks], ['BS', 'bs', st.bs], ['PD', 'pd', st.pd]]
        .filter(([, , v]) => v != null && v !== '-' && v !== '')
        .map(([lab, key, v]) => `<span class="pr-stat${mods[key] ? ' pr-stat-mod' : ''}"><b>${lab}</b> ${esc(mods[key] ? adjustStatVal(v, mods[key]) : v)}</span>`).join('');
      const hullVal = mods.hull ? adjustStatVal(st.hull, mods.hull) : st.hull;
      const tonnage = db.tonnage || st.tonnage || '';
      const tonText = tonLabel(tonnage) || CATEGORY_LABELS[db.category || inst.groupCategory] || '';

      // Merge base + selected loadout + selected system/hardpoint weapons into one
      // table, so "systems that are weapons" read as weapon rows on the print sheet.
      const wlist = (db.weapons || []).map(w => ({ ...w }));
      (db.loadoutOptions || []).forEach((lo, i) => {
        const si = inst.loadouts && inst.loadouts[i] != null ? inst.loadouts[i] : 0;
        const o = lo.options && lo.options[si];
        if (o && o.weapons) o.weapons.forEach(w => wlist.push({ ...w }));
      });
      const sysList = systemsListFor(db, f.faction);
      const sysLines = [];
      if (sysList && Array.isArray(inst.systems) && inst.systems.length) {
        const cnts = {}; inst.systems.forEach(n => cnts[n] = (cnts[n] || 0) + 1);
        Object.entries(cnts).forEach(([nm, c]) => {
          const o = findSystemOption(sysList, nm);
          if (o && o.weapons && o.weapons.length) o.weapons.forEach(w => wlist.push({ ...w, name: (c > 1 ? c + '× ' : '') + (w.name || nm) }));
          const hasKit = o && ((o.weapons && o.weapons.length) || (o.loads && o.loads.length));
          sysLines.push(`${c > 1 ? c + '× ' : ''}${nm}${o && o.effect && !hasKit ? ', ' + o.effect : ''}`);
        });
      }
      const weapons = printWeaponTable(wlist, collectRule);
      const launch = printLaunchTable(laMap, shipLoadsFor(db, inst, f.faction), collectRule);

      // Special line: the ship's rules, rules granted by the chosen refit, and any
      // Special-column keyword that has no rule entry (the screen shows those too).
      const shipRules = (db.specialRules || []).filter(r => r && r.name);
      shipRules.forEach(r => addRuleText(r.name, r.description));
      // Compare names with curly and straight quotes treated alike, so "Vanguard-6”"
      // in the Special column and "Vanguard-6"" as a rule are one keyword.
      const ruleKey = s => String(s).toLowerCase().replace(/[”“″]/g, '"').replace(/[’‘]/g, "'").trim();
      const known = new Set();
      const specialNames = [];
      const addName = n => { const k = ruleKey(n); if (!n || known.has(k)) return false; known.add(k); specialNames.push(n); return true; };
      shipRules.forEach(r => addName(r.name));
      loadoutGainedRuleNames(db, inst).forEach(n => { if (addName(n)) collectRule(n); });
      (st.special && st.special !== '-' ? String(st.special) : '')
        .split(',').map(s => s.trim()).forEach(t => { if (addName(t)) collectRule(t); });

      const lines = [];
      (db.loadoutOptions || []).forEach((lo, i) => {
        const si = inst.loadouts && inst.loadouts[i] != null ? inst.loadouts[i] : 0;
        const o = lo.options && lo.options[si];
        // A "No <refit>" option is the nothing-taken default (desktop treats it the same).
        if (!o || !o.name || /^No\b/i.test(o.name)) return;
        // "Engine Refit (+2" Thrust)" already names its slot; don't repeat "Engine Refit:".
        if (lo.name && ruleKey(o.name).startsWith(ruleKey(lo.name))) lines.push([o.name, '']);
        else lines.push([lo.name || 'Loadout', esc(o.name)]);
      });
      if (sysLines.length) lines.push([(db.systemSelection && db.systemSelection.listName) || 'Systems', esc(sysLines.join('; '))]);
      const feats = FEATURE_SLOT_KEYS.map(k => inst[k]).filter(Boolean);
      // A feature's torpedoes get the same launch table as the ship's, under it.
      const featLoads = [];
      const collectRuleAll = collectRule;
      feats.forEach(name => {
        const feat = factionFeatures(f.faction).find(x => x.name === name);
        const parts = [esc(name)];
        if (feat) {
          // A special the feature card spells out itself (its Calibre-X) keeps the
          // card's text instead of adding the rulebook's (Calibre-H/C) beside it.
          const base = n => String(n).split('-')[0].trim().toLowerCase();
          const own = new Set((feat.rules || []).filter(r => r.description && r.name !== name).map(r => base(r.name)));
          const collectRule = n => { if (!own.has(base(n))) collectRuleAll(n); };
          (feat.features || []).forEach(x => {
            const bits = [x.es ? `ES ${x.es}` : '', x.ks ? `KS ${x.ks}` : '', x.hull ? `Hull ${x.hull}` : '', x.special && x.special !== '-' ? x.special : ''].filter(Boolean).join(', ');
            if (bits) parts.push(esc(bits));
            if (x.special && x.special !== '-') x.special.split(',').forEach(s => collectRule(s.trim()));
          });
          // A feature's own guns (Ghost Orb, Electrowave Caster) range by Scan, not arc.
          (feat.weapons || []).forEach(w => {
            const sp = w.special && w.special !== '-' ? w.special : '';
            parts.push(esc(`${w.name}: ${w.scan && w.scan !== '-' ? `Scan ${w.scan}, ` : ''}Att ${w.attack}, Lock ${w.lock}, Dmg ${w.damage}${w.type || ''}${sp ? ', ' + sp : ''}`));
            if (sp) sp.split(',').forEach(s => collectRule(s.trim()));
          });
          (feat.loads || []).forEach(l => { if (l && l.name) featLoads.push(l); });
          (feat.rules || []).forEach(r => addRuleText(r.name, r.description));
        }
        // Name, stats; each gun after a semicolon so its stats read apart.
        const [statPart, ...gunParts] = parts.slice(1);
        lines.push(['Deployable Feature', [parts[0] + (statPart ? ', ' + statPart : ''), ...gunParts].join('; ')]);
      });
      const featLaunch = printLaunchTable(laMap, featLoads, collectRule);

      const hullHtml = printHullTrack(hullVal, qty, tonnage || tonText);
      const tags = `${tonText ? ` <span class="pr-ton">${esc(tonText)}</span>` : ''}${db.isUnique ? ' <span class="pr-badge">Unique</span>' : ''}`;
      return `<div class="pr-group${opt.flagship ? ' pr-flagship' : ''}">
        <div class="pr-group-head"><span class="pr-group-name">${opt.label}${tags}</span>${opt.ptsHtml ? `<span class="pr-group-pts">${opt.ptsHtml}</span>` : ''}</div>
        <div class="pr-stats">${statCells}</div>
        ${hullHtml}
        ${weapons}
        ${launch}
        ${specialNames.length ? `<div class="pr-rules-line"><b>Special:</b> ${specialNames.map(esc).join(', ')}</div>` : ''}
        ${lines.map(([k, v]) => `<div class="pr-opts"><b>${esc(k)}${v ? ':' : ''}</b>${v ? ' ' + v : ''}</div>`).join('')}
        ${featLaunch}
      </div>`;
    };

    const groupsHtml = sortGroupsByWeight(f.battleGroups).map(g => {
      const inst = g.ships[0];
      if (!inst) return '';
      // Mobile picks for a whole group, but a fleet built on desktop can give each
      // ship its own features, loadouts or systems. Those print a card per setup,
      // as desktop does, so no ship's picks are lost.
      const setupKey = s => `${s.shipKey}:${s.groupCategory}:${JSON.stringify(s.loadouts || {})}:${JSON.stringify(s.systems || [])}:${s.feature || ''}:${s.feature2 || ''}`;
      const buckets = [];
      g.ships.forEach(s => {
        const k = setupKey(s);
        const b = buckets.find(x => x.k === k);
        if (b) b.ships.push(s); else buckets.push({ k, ships: [s] });
      });
      if (buckets.length > 1) {
        return buckets.map(b => {
          const bi = b.ships[0];
          const bdb = findShip(f.faction, bi.groupCategory, bi.shipKey);
          if (!bdb) return '';
          const n = b.ships.length;
          const pts = b.ships.reduce((t, s) => t + num(s.points), 0);
          const label = (g.name && g.name !== bdb.name)
            ? `${esc(g.name)} <span class="pr-group-class">(${n > 1 ? n + '× ' : ''}${esc(bdb.name)})</span>`
            : `${n > 1 ? n + '× ' : ''}${esc(bdb.name)}`;
          return shipCard(bdb, bi, n, { label, ptsHtml: `${esc(pts)} pts` });
        }).join('');
      }
      const db = findShip(f.faction, inst.groupCategory, inst.shipKey);
      if (!db) return '';
      const qty = g.ships.length;
      const gp = groupPoints(f, g);
      const each = num(inst.points);
      const sameEach = g.ships.every(s => num(s.points) === each);
      const label = (g.name && g.name !== db.name)
        ? `${esc(g.name)} <span class="pr-group-class">(${qty > 1 ? qty + '× ' : ''}${esc(db.name)})</span>`
        : `${qty > 1 ? qty + '× ' : ''}${esc(db.name)}`;
      const ptsHtml = qty > 1 && sameEach ? `${esc(gp)} pts <span class="pr-each">(${esc(each)} ea)</span>` : `${esc(gp)} pts`;
      return shipCard(db, inst, qty, { label, ptsHtml });
    }).join('');

    // Admirals. A famous admiral's flagship is a ship on the table, so its full
    // card prints inside the admiral block; its cost is already part of the
    // admiral's points, so it shows in parentheses there and adds nothing.
    const admiralsHtml = (f.admirals || []).map(a => {
      const bonus = commandShipBonusFor(f, a);
      const lvl = admiralEffectiveLevel(f, a) || '?';
      const fs = admiralFlagship(a, f);
      let flagshipHtml = '';
      if (fs) {
        const count = Math.max(1, parseInt((fs.stats || {}).g, 10) || 1);
        const inst = { shipKey: null, groupCategory: fs.category || 'medium', loadouts: a.loadouts || {}, systems: [] };
        const label = `${flagshipLabel(fs, true, true)}${fs.cost ? ` <span class="pr-group-class">(${esc(fs.cost)} pts)</span>` : ''}`;
        flagshipHtml = shipCard(fs, inst, count, { label, ptsHtml: '', flagship: true });
      }
      return `<div class="pr-admiral">
        <div class="pr-group-head"><span class="pr-group-name">${esc(a.name)}, Level ${esc(lvl)}${bonus ? ` <span class="pr-group-class">(Lv${esc(a.level)} +${esc(bonus)} Command Ship)</span>` : ''}</span><span class="pr-group-pts">${esc(num(a.points))} pts</span></div>
        ${flagshipHtml}
      </div>`;
    }).join('');

    // Every Ability this fleet can use (fleetAbilityGroups), with full effect text.
    const abilBox = r => r.pick ? `<span class="pr-check pr-check-inline${r.pick === 'on' ? ' on' : ''}" aria-hidden="true">${r.pick === 'on' ? '✓' : ''}</span> ` : '';
    // Each group's label runs up the left edge beside its own rows. Mirrors desktop.
    const abilitiesHtml = `<table class="pr-weapons pr-abilities"><colgroup><col class="pr-c-agroup"><col class="pr-c-abil"><col class="pr-c-ap"><col></colgroup><thead><tr><th></th><th>Ability</th><th>AP</th><th>Effect</th></tr></thead><tbody>${
      fleetAbilityGroups(f).map(g => g.rows.map((r, i) => `<tr class="${i === 0 ? 'pr-abil-first' : ''}${r.pick === 'on' ? ' pr-abil-on' : ''}">${i === 0 ? `<th class="pr-abil-group" rowspan="${g.rows.length}" scope="rowgroup"><span>${esc(g.label)}</span></th>` : ''}<td>${abilBox(r)}<b>${esc(r.name)}</b></td><td>${esc(r.cost || '')}</td><td>${ruleHtml(r.effect || '')}</td></tr>`).join('')).join('')
    }</tbody></table>`;

    // Space station: full card, like a ship.
    let stationHtml = '';
    const ss = f.spaceStation;
    if (ss) {
      const def = findStationDef(f.faction, ss) || {};
      const st = def.stats || {};
      const statCells = [['Scan', st.scan], ['Sig', st.sig], ['Hull', st.hull], ['ES', st.es], ['KS', st.ks], ['BS', st.bs]]
        .filter(([, v]) => v != null && v !== '-' && v !== '')
        .map(([lab, v]) => `<span class="pr-stat"><b>${lab}</b> ${esc(v)}</span>`).join('');
      const wlist = (def.weapons || []).map(w => ({ ...w }));
      const loads = [...(def.loads || [])];
      const armLines = [], upgLines = [];
      const counts = {};
      (ss.systems || []).forEach(n => { counts[n] = (counts[n] || 0) + 1; });
      Object.entries(counts).forEach(([nm, c]) => {
        const o = stationOpt(nm);
        const pre = c > 1 ? c + '× ' : '';
        if (o && o.weapons) o.weapons.forEach(w => wlist.push({ ...w, name: pre + (w.name || nm) }));
        if (o && o.loads) for (let i = 0; i < c; i++) loads.push(...o.loads);
        const text = `<b>${esc(pre + nm)}</b>${o && o.effect ? ': ' + ruleHtml(o.effect) : ''}`;
        (o && o.category === 'Upgrades' ? upgLines : armLines).push(text);
      });
      const stRules = [];
      const stSeen = new Set();
      (def.stationRules || []).forEach(r => { if (r && r.name && !stSeen.has(r.name)) { stSeen.add(r.name); stRules.push([r.name, r.effect || '']); } });
      (def.specialRules || []).forEach(r => { if (r && r.name && !stSeen.has(r.name)) { stSeen.add(r.name); stRules.push([r.name, r.description || '']); } });
      stationHtml = `<div class="pr-group">
        <div class="pr-group-head"><span class="pr-group-name">${esc(ss.name)}</span><span class="pr-group-pts">${esc(num(ss.cost))} pts</span></div>
        ${statCells ? `<div class="pr-stats">${statCells}</div>` : ''}
        ${printHullTrack(st.hull, 1, '')}
        ${printWeaponTable(wlist, collectRule)}
        ${printLaunchTable(laMap, loads, collectRule)}
        ${armLines.length ? `<div class="pr-opts"><b>Armaments:</b> ${armLines.join('; ')}</div>` : ''}
        ${upgLines.map(t => `<div class="pr-opts"><b>Upgrade:</b> ${t}</div>`).join('')}
        ${stRules.map(([n, d]) => `<div class="pr-gloss pr-inline-rule"><b>${esc(n)}</b>${d ? ': ' + ruleHtml(d) + ruleSecHtml(n) : ''}</div>`).join('')}
      </div>`;
    }

    // Secondary objectives: every option as a checklist, chosen ones pre-ticked.
    const chosen = new Set(f.secondaryObjectives || []);
    const allObjs = [...(SECONDARY_OBJECTIVES || [])];
    chosen.forEach(n => { if (!allObjs.some(o => o.name === n)) allObjs.push({ name: n, description: '' }); });
    const secObjsHtml = allObjs.map(o => `<div class="pr-gloss pr-check-row"><span class="pr-check${chosen.has(o.name) ? ' on' : ''}" aria-hidden="true">${chosen.has(o.name) ? '✓' : ''}</span><span><b>${esc(o.name)}</b>${o.description ? ': ' + ruleHtml(o.description) : ''}</span></div>`).join('');

    const glossary = [...usedRules.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([n, d]) => `<div class="pr-gloss"><b>${esc(n)}</b>: ${ruleHtml(d)}${ruleSecHtml(n)}</div>`).join('');

    root.innerHTML = `
      <div class="pr-header">
        <div class="pr-title">${esc(f.name || 'Unnamed Fleet')}</div>
        <div class="pr-sub">${esc(info?.name || f.faction)}, ${esc(size.label)}, ${esc(pts)} / ${esc(limit)} pts</div>
      </div>
      ${f.description ? `<div class="pr-desc">${esc(f.description)}</div>` : ''}
      <div class="pr-units">${groupsHtml}</div>
      ${admiralsHtml ? `<div class="pr-section-title">Admiral</div>${admiralsHtml}` : ''}
      ${abilitiesHtml}
      ${stationHtml ? `<div class="pr-section-title">Space Station</div>${stationHtml}` : ''}
      ${secObjsHtml ? `<div class="pr-section-title">Secondary Objectives</div><div class="pr-glossary">${secObjsHtml}</div>` : ''}
      ${glossary ? `<div class="pr-section-title">Rules Glossary</div><div class="pr-glossary">${glossary}</div>` : ''}
      <div class="pr-foot">type37.github.io/dropfleet-builder</div>
    `;
    document.body.classList.add('has-print-sheet');
  }

  window.addEventListener('beforeprint', () => {
    const screen = document.querySelector('.screen.active');
    if (activeFleet && screen && FLEET_SCOPED_SCREENS.has(screen.id)) buildPrintSheet();
    else if (screen && UNIT_SCREENS.has(screen.id)) buildUnitsPrintSheet();
    else clearPrintSheet();   // not on a fleet: let the normal page print
  });
  // Clear it afterwards so a later browser-initiated print can never send the
  // sheet of a fleet the user has since left.
  window.addEventListener('afterprint', clearPrintSheet);

  function shareFleet() {
    // Default share = the simple army list (New Recruit style text). The import link
    // rides along in the share payload / shown below for anyone who wants the exact
    // fleet with loadouts.
    const text = fleetToText(activeFleet);
    const code = encodeFleet(activeFleet);
    const url = location.origin + location.pathname.replace(/mobile\/?$/, '') + '#share/' + code;
    const sheet = (msg) => showSheet('Share Fleet',
      `${msg ? `<p>${msg}</p>` : ''}<pre class="copy-pre">${esc(text)}</pre><p style="word-break:break-all;font-family:var(--font-condensed);font-size:var(--text-caption1);color:var(--fg3);margin-top:var(--sp-s)">Import link: ${esc(url)}</p>`);
    if (navigator.share) {
      navigator.share({ title: activeFleet.name, text, url }).catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => sheet('Army list copied to clipboard.')).catch(() => sheet(''));
    } else {
      sheet('');
    }
  }

  /* ── Create / Edit Fleet modal ─────────────────────────── */
  let editingFleet = null;
  function populateFleetForm(fleet) {
    const fp = document.getElementById('new-fleet-faction');
    const ordered = Object.keys(FACTION_FILES).sort((a, b) => (FACTION_INFO[a]?.order || 99) - (FACTION_INFO[b]?.order || 99));
    fp.innerHTML = ordered.map(k => `<option value="${k}">${FACTION_INFO[k]?.name || k}</option>`).join('');
    document.getElementById('new-fleet-name').value = fleet ? (fleet.name || '') : '';
    document.getElementById('new-fleet-desc').value = fleet ? (fleet.description || '') : '';
    fp.value = fleet ? fleet.faction : (ordered.includes('ucm') ? 'ucm' : ordered[0]);
    selectFleetSize(fleet ? fleet.gameSize : 'skirmish');
    // Points limit: show the custom value if one is set, else blank (= bracket max).
    const pl = document.getElementById('new-fleet-points');
    if (pl) {
      const sz = GAME_SIZES[fleet ? fleet.gameSize : 'skirmish'] || GAME_SIZES.clash;
      pl.value = (fleet && fleet.pointsLimit && fleet.pointsLimit !== sz.max) ? fleet.pointsLimit : '';
    }
    updateFactionDesc();
  }

  // Visible game-size picker (cards, not a dropdown) so all sizes show at once.
  function selectFleetSize(key) {
    const sp = document.getElementById('new-fleet-size');
    if (sp) sp.value = key;
    const c = document.getElementById('new-fleet-size-cards');
    if (!c) return;
    c.innerHTML = Object.entries(GAME_SIZES).map(([k, s]) => {
      const lines = gameSizeLines(s);
      return `<button type="button" class="size-card${k === key ? ' selected' : ''}" onclick="App.selectFleetSize('${k}')">
        ${gameSizeBlocks(k)}
        <span class="size-card-info">
          <span class="size-card-name">${s.label}</span>
          <span class="size-card-sub">${lines[0]}</span>
          <span class="size-card-sub">${lines[1]}</span>
          <span class="size-card-sub">${lines[2]}, ${s.time}</span>
        </span>
      </button>`;
    }).join('');
  }
  function openCreateFleet() {
    editingFleet = null;
    document.getElementById('modal-fleet-title').textContent = 'New Fleet';
    document.getElementById('modal-fleet-submit').textContent = 'Create Fleet';
    document.getElementById('new-fleet-faction').disabled = false;
    populateFleetForm(null);
    document.getElementById('modal-create-fleet').classList.add('active');
    syncBackGuard();
  }
  function openEditFleet() {
    if (!activeFleet) return;
    editingFleet = activeFleet;
    document.getElementById('modal-fleet-title').textContent = 'Edit Fleet';
    document.getElementById('modal-fleet-submit').textContent = 'Save Changes';
    // Faction is locked once ships exist (ships are faction-specific)
    document.getElementById('new-fleet-faction').disabled = (activeFleet.battleGroups || []).length > 0;
    populateFleetForm(activeFleet);
    document.getElementById('modal-create-fleet').classList.add('active');
    syncBackGuard();
  }
  function updateFactionDesc() {
    const k = document.getElementById('new-fleet-faction').value;
    const el = document.getElementById('new-fleet-faction-desc');
    if (el) el.textContent = FACTION_INFO[k]?.desc || '';
  }
  function closeCreateFleet() { document.getElementById('modal-create-fleet').classList.remove('active'); syncBackGuard(); }
  async function doCreateFleet() {
    // Fleet names start blank by design (naming UX to be revisited); no auto-default.
    const name = document.getElementById('new-fleet-name').value.trim();
    const desc = document.getElementById('new-fleet-desc').value.trim();
    const faction = document.getElementById('new-fleet-faction').value;
    const gameSize = document.getElementById('new-fleet-size').value;
    const size = GAME_SIZES[gameSize] || GAME_SIZES.clash;
    // Custom points limit: blank/invalid → bracket max (shared field with desktop).
    const plRaw = parseInt(document.getElementById('new-fleet-points').value, 10);
    const pointsLimit = (isNaN(plRaw) || plRaw <= 0) ? size.max : plRaw;
    await ensureFaction(faction);   // make sure the chosen faction's data is loaded
    if (editingFleet) {
      editingFleet.name = name;
      editingFleet.description = desc;
      if (!document.getElementById('new-fleet-faction').disabled) editingFleet.faction = faction;
      editingFleet.gameSize = gameSize;
      editingFleet.pointsLimit = pointsLimit;
      editingFleet.maxGroups = maxGroupsFor(editingFleet);
      editingFleet.updatedAt = Date.now();
      saveFleets();
      closeCreateFleet();
      renderFleetDetail();
      updateAppBar('screen-fleet-detail');
      editingFleet = null;
      return;
    }
    const fleet = {
      id: uuid(), name, description: desc, faction, gameSize,
      pointsLimit, maxGroups: maxGroupsFor({ gameSize, pointsLimit }),
      admirals: [], battleGroups: [], spaceStation: null,
      createdAt: Date.now(), updatedAt: Date.now()
    };
    fleets.push(fleet);
    saveFleets();
    closeCreateFleet();
    openFleet(fleets.length - 1);
  }

  /* ── Init ──────────────────────────────────────────────── */
  async function init() {
    bumpVisitCount();
    // Cold load fetches ONLY the rules glossary (~20K). Faction files (~150K each)
    // load on demand — we never need all six at once. fleet-data.json (1MB) and
    // ship-lore.json (216K) were unused dead weight and are no longer fetched.
    await fetch('../data/fleet-index.json').then(r => r.json()).then(idx => {
      Object.entries(idx.sharedRules || {}).forEach(([k, v]) => {
        RULES_DB[k] = (typeof v === 'string') ? { description: v, page: '' } : { description: v.description || '', page: v.page || '', section: v.section || '' };
      });
      SECONDARY_OBJECTIVES = idx.secondaryObjectives || [];
      STATION_ARMAMENTS = idx.stationArmaments || null;
      EDITION = idx.edition || null;
    }).catch(() => {});

    await fetch('../data/pronunciations.json').then(r => r.json()).then(raw => {
      PRON = {};
      Object.keys(raw).forEach(k => { if (!k.startsWith('_')) PRON[k] = raw[k]; });
      PRON_KEYS = Object.keys(PRON).sort((a, b) => b.length - a.length);
    }).catch(() => {});

    loadFleets();
    loadCollection();
    // Your model photos load from IndexedDB after the first paint.
    if (window.ShipPhotos) ShipPhotos.ready.then(() => { if (document.querySelector('#coll-list .coll-row')) renderCollectionList(); });

    // Refresh an already-downloaded offline bundle, silently and only on wifi.
    // Never starts a first download on its own.
    if (window.OfflineSync) OfflineSync.init();

    // Bottom-sheet swipe gestures — wire early so they work even on the
    // share-link path below (which returns before the rest of init runs).
    setupSheetGestures();

    // If arriving via a #share/ link, import it and open it directly.
    if (await importFromHash()) return;

    // Preload only the factions referenced by saved fleets (the list needs their
    // data to compute points/validation). Usually 0–2 files, not 6.
    const used = [...new Set(fleets.map(f => f.faction).filter(Boolean))];
    await Promise.all(used.map(ensureFaction));

    renderFleetList();
    navigate('screen-fleet-list', { replace: true });
    // A #rules or #rules/<id> link (the desktop Interactive Rules route, which a
    // phone is bounced here with) opens Interactive Rules over the fleet list, so
    // Back still lands somewhere.
    const rulesLink = location.hash.match(/^#rules(?:\/(.+))?$/);
    if (rulesLink) {
      navigate('screen-rules');
      // The rulebook loads async, so wait (up to ~5s) for the section to exist.
      if (rulesLink[1]) {
        const id = decodeURIComponent(rulesLink[1]);
        let tries = 0;
        const tryJump = () => {
          if (document.getElementById('rules-sec-' + id)) jumpMobileRules(id);
          else if (++tries < 25) setTimeout(tryJump, 200);
        };
        tryJump();
      }
    }
    // A #units, #units/<faction> or #units/<faction>/<ship> link (the desktop
    // Unit Reference route) opens the Unit Reference, and that ship if named.
    const unitsLink = location.hash.match(/^#units(?:\/([a-z]+))?(?:\/(.+))?$/);
    if (unitsLink) {
      if (unitsLink[1] && FACTION_FILES[unitsLink[1]]) unitsM.faction = unitsLink[1];
      await ensureFaction(unitsM.faction);
      navigate('screen-units');
      if (unitsLink[2]) openUnitM(decodeURIComponent(unitsLink[2]));
    }
    // One tip per load: the Discord one wins for a returning visitor who has not
    // seen it, and the offline tip waits for a later visit.
    setTimeout(() => { if (!maybeShowDiscordTip()) maybeShowOfflineTip(); }, 1200);

    // Back from Discord's sign-in page: join the account's sync document, then
    // show the result in the sync sheet (mobile has no toast).
    const discordDone = window.FleetSync && FleetSync.discordFinish();
    if (discordDone) {
      discordDone.then(r => {
        loadFleets();
        renderFleetList();
        syncFlash = 'Signed in as ' + r.name + '. ' + r.total + ' fleet' + (r.total === 1 ? '' : 's') + ' syncing';
        installSyncHook();
        openSyncModal();
      }).catch(e => {
        syncFlash = e.message || 'Discord sign-in failed';
        openSyncModal();
      });
    } else {
      installSyncHook();
    }

    // Pull anything another device changed while this one was closed. Runs after
    // the first render so a slow network never delays the app, and stays silent on
    // failure: the next edit or reload retries.
    function installSyncHook() {
      if (!(window.FleetSync && FleetSync.enabled())) return;
      FleetSync.onChange = () => {
        loadFleets();
        renderFleetList();
        // The open fleet may have been edited or deleted on the other device.
        if (activeFleet) {
          const still = fleets.find(f => f.id === activeFleet.id);
          if (still) { activeFleet = still; }
          else {
            activeFleet = null;
            history.length = 0;
            navigate('screen-fleet-list', { replace: true });
            showSheet('Fleet removed', '<p>That fleet was deleted on another device.</p>');
          }
        }
        if (document.getElementById('modal-sync').classList.contains('active')) renderSyncBody();
      };
      setTimeout(() => { FleetSync.sync().catch(() => {}); }, 800);
    }

    const search = document.getElementById('picker-search');
    if (search) search.addEventListener('input', () => renderShipPicker());
    const fp = document.getElementById('new-fleet-faction');
    if (fp) fp.addEventListener('change', updateFactionDesc);

    /* THE SERVICE WORKER IS REGISTERED BY mobile/index.html, NOT HERE.
     *
     * This block did it a second time, with its own controllerchange handler
     * that called location.reload() and its own 60-second update poll -- so
     * the page ran two registrations, two listeners and two polls, and the
     * copy here was the poorer of the two (no visibilitychange check, and
     * localhost was not excluded, so a dev preview registered a worker the
     * inline script had just spent two lines unregistering).
     *
     * The reload is why it is gone rather than merely deduplicated. A reader
     * on Firefox for iOS, 2026-08-13: "Every 1-2 minutes it will almost
     * refresh the whole thing, taking me out of the list." skipWaiting takes
     * each polled update live at once, controllerchange fires, the page
     * reloads, and sixty seconds later it happens again. The full account is
     * in mobile/index.html beside the surviving registration. */
  }

  /* ── Public API ────────────────────────────────────────── */
  window.App = {
    init, goBack, viewDesktop,
    openFleet, openCreateFleet, openEditFleet, closeCreateFleet, doCreateFleet, selectFleetSize, openStarterFleets,
    openAddGroup, filterShips, toggleAttr, toggleExtra, clearFilters, setSort, addShip,
    openGroup, toggleWarnings, cycleShipArt, changeQty, changeGroupQty, swipeDeleteGroup, onGripPointerDown, selectLoadout, selectFeature, addSystem, removeSystem, removeGroup, copyGroup, groupOverflow, editGroupName, toggleSecondary, openSecondaryModal, closeSecondaryModal,
    openAdmiral, addAdmiral, addGenericAdmiral, removeAdmiralPrompt,
    openAdmiralDetail, toggleAdmiralAbility, assignAdmiral, removeActiveAdmiral, closeAbilityModal,
    openStation, addStation, openStationDetail, removeStationPrompt, addStationSystem, removeStationSystem,
    overflow, fleetOverflow, openSettingsSheet, deleteFleetPrompt, duplicateFleet, shareFleet, copyFleetText, copyFleetJSON, exportPdf, exportAllFleets, openLastImported,
    openCollection, collectionSelectFaction, collectionAdjust, collectionPhoto, collectionPhotoRemove,
    importFleetPrompt, doImportText,
    openMobilePlay, renderMobilePlay, mShowPlayPassInfo, mShowPlayAbilities,mPlayChangeRound, mPlayEndRound, mPlayObjFold, mPlayChangeVP, mPlayChangeOppVP, mPlaySpikeChange, mPlaySetOrder, mPlaySetOrderAndShow, mPlayOrderDown, mPlayOrderMove, mPlayOrderUp, mPlayOrderCancel, mPlayToggleActivation, mPlayHullChange, mPlayCripChange, mPlayCripToggle, mPlayToggleCripPanel, mPlayCorruptorChange,
    mPlayToggleReorder, mPlayMoveGroup, mPlayToggleCollapse, mPlayCollapseAll,
    openSyncModal, closeSyncModal, renderSyncBody, syncGenerate, syncLookup, syncDoJoin, syncNow, syncCopyToken, syncStop, syncDeleteRemote,
    syncSignOut, syncAdoptToken, syncDiscordSignIn, syncDiscordSignOut,
    openRule, openRangeTip, openLaunchRule, openStat, closeRuleSheet, closeActionSheet, sayName,
    renderMobileRules, jumpMobileRules, filterMobileRules,
    openUnitM, unitsFactionM, unitsCatM, unitsSearchM, exportUnitsPdf
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
