/* ═══════════════════════════════════════════════════════════════
   DROPFLEET COMMANDER, FLEET BUILDER
   Application Logic
   ═══════════════════════════════════════════════════════════════ */

const App = (() => {
  // ── State ──
  let shipDB = {};
  let factionData = {};
  let sharedRulesDB = {};  // Global rules lookup from BSData (ship + weapon rules)
  let rulesWiki = null;    // Verbatim rulebook tree from data/rules-wiki.json (lazy)
  let rulesFaq = null;     // TTCombat's current FAQ answers from data/rules-faq.json (lazy)
  let fleets = [];
  let currentFleet = null;

  // Feedback goes straight to the maker's inbox via the user's mail app. Body is
  // prefilled with guided questions so responses are useful, not just "looks cool".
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
  // can be pasted or dragged straight into the issue form. Mirrored in mobile.js.
  const BUG_HREF = 'https://github.com/Type37/dropfleet-builder/issues/new?template=bug_report.yml';
let activeGroupId = null;
  let activeFlagship = null;  // admiral index when a famous flagship is selected (shown in the detail panel like a group)
  let shipSort = { key: 'points', dir: 'asc' };  // picker sort (parity w/ mobile: default cheapest-first)
  let activeCategory = 'all';
  let activeFilters = new Set();  // 'launch', 'drop', 'rare', 'unique'
  let shipSearchQuery = '';
  let pendingGroupCreation = false;  // true when "Add Group" opened the ship modal
  let settings = { showAdditionalShips: false, compactView: false, autoExpandLore: false, altStatBlock: false, printSimple: false, printInk: true, printBig: true, printRoster: false, printNoRules: false, printNoObjectives: false, printNoAbilities: false, printPaper: '', showCollection: false, theme: 'light' };
  let fleetSortMode = 'updated'; // 'updated', 'name', 'faction', 'points'

  // Filled check used for selected/active toggle states (replaces the old "✓"
  // text glyph, which rendered as an emoji on some platforms). Inherits colour
  // from the host control via currentColor.
  const CHECK_SVG = '<svg class="check-icon" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5"/></svg>';

  // Game sizes per rulebook Section 4.2. maxAdmiralLevel is the highest admiral
  // level permitted at this game size (not a cap on the number of admirals —
  // you may take any number of admirals per Section 4.2.1).
  // Level 5 Famous Admirals count as Level 4 for game-size restrictions.
  const GAME_SIZES = {
    skirmish:   { label: 'Skirmish',   min: 501,  max: 1000,  groups: 16, maxAdmiralLevel: 2, colossalMax: 0, time: '1–1.5 hrs', desc: '501–1000 pts' },
    clash:      { label: 'Clash',      min: 1001, max: 2000,  groups: 20, maxAdmiralLevel: 3, colossalMax: 1, time: '2–3 hrs',   desc: '1001–2000 pts' },
    battle:     { label: 'Battle',     min: 2001, max: 3000,  groups: 24, maxAdmiralLevel: 4, colossalMax: 2, time: '3–4 hrs',   desc: '2001–3000 pts' },
    reconquest: { label: 'Reconquest', min: 3001, max: 99999, groups: 28, maxAdmiralLevel: 5, colossalMax: 3, time: '4+ hrs',    desc: '3001+ pts' }
  };

  // Rulebook 4.2: Reconquest is the one open-ended bracket - 28 Groups at 3001 points,
  // then +4 Groups for every full 1000 points above that (so 32 at 5000). The other
  // three brackets have a fixed cap, and a custom points limit inside one of those
  // does not move it.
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
    const groups = `≤ ${s.groups} Groups${s.max >= 99999 ? ` (+4 per 1000 over ${s.min})` : ''}${s.colossalMax > 0 ? `, ≤ ${s.colossalMax} Colossal Group${s.colossalMax === 1 ? '' : 's'}` : ''}`;
    return [pts, groups, `Admiral Level 1–${s.maxAdmiralLevel}`];
  }

  // Escalating game-size indicator: 4 blocks that fill clockwise (TL, TR, BR, BL)
  // as the game grows, like a clock filling up. Skirmish 1 -> Reconquest 4.
  const GAME_SIZE_LEVEL = { skirmish: 1, clash: 2, battle: 3, reconquest: 4 };
  function gameSizeBlocks(key) {
    const lvl = GAME_SIZE_LEVEL[key] || 1;
    const clockwise = [0, 1, 3, 2]; // grid cell order: top-left, top-right, bottom-right, bottom-left
    let html = '';
    for (let p = 0; p < 4; p++) html += `<span class="gs-block${clockwise.indexOf(p) < lvl ? ' filled' : ''}"></span>`;
    return html;
  }

  const FACTION_COLORS = {
    ucm: '#3e9945', phr: '#B8952F', scourge: '#c43c2f',
    shaltari: '#d98c1f', bioficer: '#2a8c8c', resistance: '#2a6099'
  };

  const FACTION_LABELS = {
    ucm: 'UCM', phr: 'PHR', scourge: 'Scourge',
    shaltari: 'Shaltari', bioficer: 'Bioficers', resistance: 'Resistance'
  };


  const CATEGORY_LABELS = {
    colossal: 'Colossal',
    heavy: 'Heavy',
    medium: 'Medium',
    light: 'Light',
    payload: 'Payload',
    famous_admirals: 'Famous Admiral'
  };

  const CATEGORY_ORDER = ['light','medium','heavy','colossal','payload'];

  // Battlegroups always display heaviest-first (Colossal > Heavy > Medium > Light),
  // with Bioficer payload Cells last. Used by the sidebar nav, the centre overview
  // and the printout so screen and paper read in the same order. Array.sort is
  // stable, so groups within the same weight class keep the order they were added.
  const GROUP_CAT_ORDER = { colossal: 0, heavy: 1, medium: 2, light: 3, payload: 4 };
  function sortGroupsByWeight(groups) {
    return [...(groups || [])].sort((a, b) =>
      (GROUP_CAT_ORDER[a.ships[0]?.groupCategory] ?? 9) - (GROUP_CAT_ORDER[b.ships[0]?.groupCategory] ?? 9));
  }

  // Spell out the single-letter tonnage code for display (L = Light, not Large).
  // Stored values stay single-letter (rules/sorting depend on them) — display only.
  const TON_WORDS = { L: 'Light', M: 'Medium', H: 'Heavy', C: 'Colossal', P: 'Payload' };
  function tonLabel(t) { return TON_WORDS[t] || t || ''; }

  let rawFleetData = null;

  const fastplaySpecs = [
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
    // Resistance fastplay ships are MODULAR (Cruiser/Strike Carrier/Frigate hulls with
    // chosen systems) and carry flavour names on the official sheet. Each is its own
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

  // ── Init ──
  let factionLoadPromises = {};

  // "How do you say it?" guide for hard namesakes (data/pronunciations.json).
  // Map of distinctive word -> respelling string, or { say, ipa }. Matched as a
  // whole word, longest key wins. Shown inline in the lore "Namesake:" line only
  // (after the first mention). See pronFor() / namesakePron().
  let PRON = {};
  let PRON_KEYS = [];

  // ── City mini-maps (UCM ships, desktop only) ─────────────────────────────
  let _worldTopo = null;
  const _cityMapCache = new Map();

  const SIAM_POLY=[[[99.2,21.2],[100,22],[101.5,22.5],[102.3,22.2],[102.8,21],[103.3,20.5],[104.2,20],[104.8,18.5],[105.2,17.5],[105.5,16.5],[105,15],[104.5,13.5],[103.5,11.5],[102.5,10.5],[101.8,7.5],[101.3,6],[100.7,5.2],[100,5],[99.5,5.5],[99,6.5],[98.5,8],[97.8,9.5],[97.5,12],[97.5,14.5],[97.8,16.5],[98,18],[98.5,19.5],[99,20.5],[99.2,21.2]]];

  const CITY_DATA=[
    {n:'Washington DC',lo:-77.04,la:38.91},
    {n:'London',lo:-.13,la:51.51,eu:1},
    {n:'Delhi',lo:77.21,la:28.61,as:1},
    {n:'Hanoi',lo:105.85,la:21.03,as:1},
    {n:'Tokyo',lo:139.69,la:35.69,as:1},
    {n:'New York',lo:-74.01,la:40.71},
    {n:'Beijing',lo:116.41,la:39.91,as:1},
    {n:'Milwaukee',lo:-87.91,la:43.04},
    {n:'Rotterdam',lo:4.48,la:51.92,eu:1},
    {n:'Dubai',lo:55.27,la:25.2,as:1},
    {n:'Hong Kong',lo:114.17,la:22.32,as:1},
    {n:'Siam',lo:100.5,la:13.75,t:1},
    {n:'Venice',lo:12.34,la:45.44,eu:1},
    {n:'Rome',lo:12.5,la:41.9,eu:1},
    {n:'Perth',lo:115.86,la:-31.95},
    {n:'Johannesburg',lo:28.04,la:-26.2},
    {n:'Busan',lo:129.08,la:35.1,as:1},
    {n:'Yokohama',lo:139.64,la:35.44,as:1},
    {n:'Las Vegas',lo:-115.14,la:36.17},
    {n:'Edmonton',lo:-113.49,la:53.54},
    {n:'Vilnius',lo:25.28,la:54.69,eu:1},
    {n:'Warsaw',lo:21.01,la:52.23,eu:1},
    {n:'San Francisco',lo:-122.42,la:37.77},
    {n:'Mombasa',lo:39.67,la:-4.05},
    {n:'Seattle',lo:-122.33,la:47.61},
    {n:'Geneva',lo:6.14,la:46.2,eu:1},
    {n:'Glasgow',lo:-4.25,la:55.86,eu:1},
    {n:'Bucharest',lo:26.1,la:44.44,eu:1},
    {n:'Ulaanbaatar',lo:106.92,la:47.92,z:94},
    {n:'Bruges',lo:3.22,la:51.21,eu:1},
    {n:'Madrid',lo:-3.7,la:40.42,eu:1},
    {n:'Berlin',lo:13.4,la:52.52,eu:1},
    {n:'Rio de Janeiro',lo:-43.17,la:-22.91,z:113},
    {n:'Boston',lo:-71.06,la:42.36},
    {n:'New Cairo',lo:31.47,la:30.01},
    {n:'Osaka',lo:135.5,la:34.69,as:1},
    {n:'Caracas',lo:-66.88,la:10.48},
    {n:'Kyiv',lo:30.52,la:50.45,eu:1},
    {n:'Vancouver',lo:-123.12,la:49.28},
    {n:'Havana',lo:-82.38,la:23.13},
    {n:'Oslo',lo:10.75,la:59.91,eu:1},
    {n:'Nuuk',lo:-51.74,la:64.18,z:113},
    {n:'Reykjavik',lo:-21.94,la:64.14,z:113},
    {n:'Vienna',lo:16.37,la:48.21,eu:1},
    {n:'Istanbul',lo:28.98,la:41.01,eu:1},
    {n:'Detroit',lo:-83.05,la:42.33},
    {n:'Sheffield',lo:-1.47,la:53.38,eu:1},
    {n:'New Orleans',lo:-90.07,la:29.95},
    {n:'Lima',lo:-77.04,la:-12.05},
    {n:'Jakarta',lo:106.85,la:-6.21,as:1},
    {n:'Taipei',lo:121.56,la:25.04,as:1},
    {n:'Toulon',lo:5.93,la:43.12,eu:1},
    {n:'Santiago',lo:-70.67,la:-33.45},
  ];

  const _cityLookup = (function() {
    const m = new Map();
    CITY_DATA.forEach(c => m.set(c.n.toLowerCase(), c));
    m.set('new dubai', m.get('dubai'));
    m.set('new mombasa', m.get('mombasa'));
    m.set('rio', m.get('rio de janeiro'));
    return m;
  })();

  function cityForShip(shipName) {
    if (!shipName || !_worldTopo) return null;
    const words = shipName.toLowerCase().split(' ');
    for (let i = words.length; i >= 1; i--) {
      const key = words.slice(0, i).join(' ');
      if (_cityLookup.has(key)) return _cityLookup.get(key);
    }
    return null;
  }

  function cityMapHtml(shipName) {
    if (!_worldTopo || !window.d3 || !window.topojson) return '';
    if (_cityMapCache.has(shipName)) return _cityMapCache.get(shipName);
    const city = cityForShip(shipName);
    if (!city) { _cityMapCache.set(shipName, ''); return ''; }
    const W = 90, H = 110;
    const sc = city.z !== undefined ? city.z : (city.t ? 188 : city.eu ? 225 : city.as ? 188 : 150);
    const proj = d3.geoMercator().center([city.lo, city.la]).scale(sc).translate([W/2, H/2]);
    const pathGen = d3.geoPath().projection(proj);
    const countries = topojson.feature(_worldTopo, _worldTopo.objects.countries);
    let paths = '';
    for (const f of countries.features) {
      const d = pathGen(f);
      if (d) paths += `<path d="${d}" fill="#1b3050" stroke="#2a4870" stroke-width="0.5"/>`;
    }
    let siamPath = '';
    if (city.t) {
      const sf = { type:'Feature', geometry:{ type:'Polygon', coordinates:SIAM_POLY } };
      const sd = pathGen(sf);
      if (sd) siamPath = `<path d="${sd}" fill="#4a6fa5" stroke="#6a8fc5" stroke-width="0.8" opacity="0.65"/>`;
    }
    const [px, py] = proj([city.lo, city.la]);
    const absLa = Math.abs(city.la).toFixed(0), absLo = Math.abs(city.lo).toFixed(0);
    const coords = `${absLa}${city.la>=0?'N':'S'} ${absLo}${city.lo>=0?'E':'W'}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block"><rect width="${W}" height="${H}" fill="#091520"/>${paths}${siamPath}<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3" fill="#f0c84a"/><text x="${W/2}" y="${H-18}" text-anchor="middle" fill="rgba(255,255,255,0.72)" font-size="8" font-family="sans-serif">${esc(city.n)}</text><text x="${W/2}" y="${H-8}" text-anchor="middle" fill="rgba(255,255,255,0.35)" font-size="7" font-family="sans-serif">${coords}</text></svg>`;
    const html = `<div style="margin-top:var(--sp-md)"><div style="border-radius:7px;border:0.5px solid var(--border-strong);overflow:hidden;display:inline-block;line-height:0">${svg}</div></div>`;
    _cityMapCache.set(shipName, html);
    return html;
  }

  async function init() {
    try {
      const res = await fetch('data/fleet-index.json');
      rawFleetData = await res.json();
      transformIndex(rawFleetData);
      populateLanding(rawFleetData);
    } catch (e) {
      console.error('Failed to load fleet index:', e);
    }

    try {
      const pr = await fetch('data/pronunciations.json');
      const raw = await pr.json();
      PRON = {};
      Object.keys(raw).forEach(k => { if (!k.startsWith('_')) PRON[k] = raw[k]; });
      // Longest keys first so multi-word names ("Baba Yaga") win over any short one.
      PRON_KEYS = Object.keys(PRON).sort((a, b) => b.length - a.length);
    } catch (e) {
      console.error('Failed to load pronunciations:', e);
    }

    fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json')
      .then(r => r.json()).then(d => { _worldTopo = d; }).catch(() => {});

    bumpVisitCount();
    loadSettings();
    applyTheme(settings.theme);
    // Refresh an already-downloaded offline bundle, silently and only on wifi.
    // Never starts a first download on its own — see OfflineSync.shouldAutoSync.
    if (window.OfflineSync) OfflineSync.init((err) => { if (!err) renderOfflinePanel(); });
    loadFleets();
    seedFastplayFleetsIfFirstRun();
    loadCollection();
    // Your model photos load from IndexedDB after the first paint.
    if (window.ShipPhotos) ShipPhotos.ready.then(() => { if (document.querySelector('#coll-grid .coll-card')) renderCollectionGrid(); });
    setupRouting();
    initBottomSheetGestures();
    const fb = document.getElementById('footer-feedback');
    if (fb) fb.href = FEEDBACK_HREF;   // upgrade the plain mailto to the guided one
    window.dispatchEvent(new Event('hashchange'));
    const settingsBtn = document.getElementById('topbar-settings-btn');
    // One tip per load: the Discord one wins for a returning visitor who has not
    // seen it, and the offline tip waits for a later visit.
    if (settingsBtn) setTimeout(() => { if (!maybeShowDiscordTip(settingsBtn)) maybeShowOfflineTip(settingsBtn); }, 1200);

    // Back from Discord's sign-in page: join the account's sync document now,
    // then fall into the normal hook below so later edits keep syncing.
    const discordDone = window.FleetSync && FleetSync.discordFinish();
    if (discordDone) {
      discordDone.then(r => {
        loadFleets();
        renderFleetList();
        installSyncHook();
        showToast('Signed in as ' + r.name + '. ' + r.total + ' fleet' + (r.total === 1 ? '' : 's') + ' syncing');
      }).catch(e => showToast(e.message || 'Discord sign-in failed'));
      return;
    }

    // Pull anything another device changed while this one was closed. Runs after
    // the first render so a slow or failed network never delays the app, and stays
    // silent on failure: the next edit or reload retries.
    installSyncHook();
  }

  function installSyncHook() {
    if (window.FleetSync && FleetSync.enabled()) {
      FleetSync.onChange = () => {
        loadFleets();
        renderFleetList();
        if (currentFleet) {
          // The open fleet may have been edited or deleted elsewhere.
          const still = fleets.find(f => f.id === currentFleet.id);
          if (still) { currentFleet = still; renderBuilder(); }
          else { currentFleet = null; navigate('fleets'); showToast('That fleet was deleted on another device'); }
        }
        renderSyncPanel();
      };
      setTimeout(() => { FleetSync.sync().catch(() => {}); }, 800);
    }
  }

  // Find the pronunciation entry whose key appears as a whole word in `name`
  // (usually the ship name). Returns { word, say, ipa } or null. Cached per name.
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

  // The subtle "(thee-syoos)" respelling shown after a namesake; tap to hear it.
  function pronSpan(p) {
    const say = esc(p.say), word = esc(p.word);
    const tip = p.ipa ? `IPA /${esc(p.ipa)}/, tap to hear ${word}` : `Tap to hear ${word}`;
    return `(<span class="lore-pron" role="button" tabindex="0" onclick="event.stopPropagation();App.sayName(this)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.sayName(this)}" data-word="${word}" data-say="${say}" title="${tip}">${say}</span>)`;
  }

  // Insert a pronunciation span right after the first mention of `entityName`'s
  // hard word inside `html` (a wiki-linked mention wins over a bare one, wherever
  // either falls in the string). Returns { html, wove }; `wove` is false when the
  // word never appears in the text (caller decides what to do then).
  function weavePronIntoHtml(html, entityName) {
    const p = pronFor(entityName);
    if (!p) return { html, wove: false };
    const span = pronSpan(p);
    const w = p.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const linkRe = new RegExp('<a\\b[^>]*>\\s*' + w + '[^<]*<\\/a>', 'i');
    if (linkRe.test(html)) return { html: html.replace(linkRe, m => m + ' ' + span), wove: true };
    const wordRe = new RegExp('\\b' + w + '\\b', 'i');
    if (wordRe.test(html)) return { html: html.replace(wordRe, m => m + ' ' + span), wove: true };
    return { html, wove: false };
  }

  // Render a namesake line's HTML with the pronunciation woven in. If the text
  // names the figure (PHR/UCM lead with it), the respelling drops in right after
  // the first mention; otherwise (Shaltari minerals describe without naming) the
  // name + respelling leads the line. `shipName` supplies the hard word to match.
  function namesakePron(namesakeText, shipName) {
    const html = loreLinks(namesakeText);
    const p = pronFor(shipName || namesakeText);
    if (!p) return html;
    const { html: woven, wove } = weavePronIntoHtml(html, shipName || namesakeText);
    if (wove) return woven;
    return `<span class="lore-namesake-name">${esc(p.word)}</span> ${pronSpan(p)}. ${html}`;
  }

  // For a famous admiral whose CHARACTER name (not their flagship's class) is the
  // hard one to say (e.g. Quetzalcoatl, Mergen the Learned, Nguen) - weave the
  // respelling into the first mention of their name within their own bio text.
  // No-op (returns the bio unchanged) when the admiral's name has no pron entry.
  function admiralBioHtml(a) {
    const html = formatLore(a.admiralLore, '', []);
    if (!html) return html;
    // The bio is the PERSON's, so the pronunciation woven into it is theirs —
    // `name` on a flagship entry is the ship.
    return weavePronIntoHtml(html, a.admiralName || a.name).html;
  }

  // The complete "Namesake:" line for a ship (or ''). Uses the namesake text when
  // present; when a ship has a hard name but no namesake text, still surfaces a
  // bare "Namesake: Kikimora (kih-KEE-mor-uh)" so the guide isn't lost.
  function namesakeDiv(namesakeText, shipName) {
    let inner = '';
    if (namesakeText) inner = namesakePron(namesakeText, shipName);
    else {
      const p = pronFor(shipName);
      if (p) inner = `<span class="lore-namesake-name">${esc(p.word)}</span> ${pronSpan(p)}`;
    }
    return inner ? `<div class="lore-namesake"><span class="lore-namesake-label">Namesake:</span> ${inner}</div>` : '';
  }

  // Hull length, beam, height and displacement, from the ship's tarot card or the
  // TTCombat faction compendium PDFs. Variants (counts-as sculpts) can carry their own.
  function specsDiv(specs) {
    if (!specs) return '';
    const rows = [['Length', specs.length], ['Beam', specs.beam], ['Height', specs.height], ['Displacement', specs.displacement]].filter(r => r[1]);
    return rows.map(([k, v]) => `<div class="lore-namesake lore-spec"><span class="lore-namesake-label">${k}:</span> ${esc(v)}</div>`).join('');
  }

  // Permanent crew roster (a list of "27 Admiralty Staff" lines), when known.
  function crewDiv(crew) {
    if (!crew || !crew.length) return '';
    return `<div class="lore-namesake lore-spec"><span class="lore-namesake-label">Permanent UCMF crew:</span>${crew.map(c => `<br>${esc(c)}`).join('')}</div>`;
  }

  // Speak a namesake aloud. We feed the respelling (not the raw name) to the
  // synth so it lands close to the intended pronunciation.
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

  async function ensureFactionLoaded(factionKey) {
    if (shipDB[factionKey]) return;
    if (factionLoadPromises[factionKey]) return factionLoadPromises[factionKey];
    factionLoadPromises[factionKey] = (async () => {
      try {
        const res = await fetch(`data/faction-${factionKey}.json`);
        const faction = await res.json();
        transformFaction(factionKey, faction);
      } catch (e) {
        console.error(`Failed to load faction ${factionKey}:`, e);
      }
    })();
    return factionLoadPromises[factionKey];
  }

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
    'torrent','vertex','zenith','zodiac',
    // Bioficer: new May-2026 ships + previously art-less hulls/cells
    'aeon','anode','invasion','lander','prism','shade','sierra','sluice','source',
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
    'MK Mass Transporter':'mk_mass_transporter',
    'OBV-64':'obv_64_oblivion_barge',
    'PRK-91':'prk_91_provenance_ark',
    'PSC Interdictor':'psc_interdictor',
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
    // TTCombat's CDN serves two cuts of UCM 260828: "Frances" and "Francis" Mendoza.
    'Francis Mendoza':'frances'
  };
  const ADMIRAL_ART = {
    // PHR
    'claudia rhee': 'claudia_rhee',
    'gaius chau': 'gaius_chau',
    'javelin': 'director_javelin',
    'helena of asgard': 'helena_of_asgard',
    // UCM
    'halsey': 'halsey',
    'havelock': 'havelock',
    'weaver': 'weaver',
    'tayne': 'tayne',
    // Bioficer
    'ascendant': 'ascendant_zenith',
    'agency': 'agency_bastion',
    'atom': 'atom_scion',
    'atlas': 'atlas_catastrophe',
    'genitor': 'genitor',
    // Resistance
    'nguen': 'nguen_olympus'
  };

  function shipArtPath(shipName) {
    if (!shipName) return null;
    // Check special multi-word / irregular mappings first
    for (const [prefix, file] of Object.entries(SHIP_ART_SPECIAL)) {
      if (shipName.startsWith(prefix)) return `assets/art/${file}.webp`;
    }
    const first = shipName.split(/\s+/)[0].toLowerCase();
    return SHIP_ART.has(first) ? `assets/art/${first}.webp` : null;
  }

  // Ships with an alternate resin sculpt at assets/art/<slug>_resin.webp — the same
  // ship, a different physical model, offered as alternate hero art (top toggle).
  const SHIP_ALT = new Set(['rhadamanthus','beelzebub','beijing','bronze','daemon','delhi','devil','diamond','dragon','goethite','gold','hanoi','hematite','heracles','kairos','lucifer','minos','new_york','platinum','sarpedon','silver','tokyo']);
  function shipAltArt(shipName) {
    if (!shipName) return [];
    let slug = null;
    for (const [prefix, file] of Object.entries(SHIP_ART_SPECIAL)) {
      if (shipName.startsWith(prefix)) { slug = file; break; }
    }
    if (!slug) slug = shipName.split(/\s+/)[0].toLowerCase();
    return SHIP_ALT.has(slug) ? [`assets/art/${slug}_resin.webp`] : [];
  }

  // Deployable-feature art (a subset have transparent cutouts). Keyed by the
  // feature name slugified; files live at assets/art/feat-<slug>.webp.
  const FEATURE_ART = new Set(['aegis-platform', 'comms-platform', 'torpedo-platform']);
  function featureArtPath(name) {
    if (!name) return null;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return FEATURE_ART.has(slug) ? `assets/art/feat-${slug}.webp` : null;
  }
  // Small-display variant of an art URL for picker cards, overview/list thumbs
  // and admiral thumbs (source art is ~1100-1500px, shown at ~96-140px). The
  // unit-detail hero and print keep full resolution. Thumbs: assets/art/thumb/.
  function thumbUrl(url) { return url ? url.replace('/art/', '/art/thumb/') : url; }
  // Faction-specific stations → their transparent renders in assets/art/stations/.
  // Names are unique across factions, so a flat name→file map is unambiguous. The
  // generic Small/Medium/Large Space Stations have no dedicated art (kept blank
  // rather than showing the wrong faction's model).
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
    if (!station || !station.name) return null;
    const f = STATION_NAME_ART[station.name];
    return f ? `assets/art/stations/${f}.webp` : null;
  }
  // Two universal station upgrades have their own art; shown as a small thumb on
  // the upgrade row in the armament picker.
  const STATION_UPGRADE_ART = { 'Astrobotanical Lab': 'astrobotanical-lab', 'Defence Grid': 'defence-grid' };
  function stationOptThumb(name) {
    const f = STATION_UPGRADE_ART[name];
    return f ? `<img class="sys-opt-art" src="${thumbUrl('assets/art/stations/' + f + '.webp')}" alt="" loading="lazy" onerror="this.remove()">` : '';
  }

  // ── TTCombat store links ───────────────────────────────────────────────
  // Ships are sold in boxed sets (battlefleets, sprues), so per-ship product
  // pages mostly don't exist and a name search returns cross-faction noise
  // (e.g. "Sheffield Heavy Frigate" -> every faction's frigate sprue). So:
  // honour an explicit storeUrl when set; else land on the ship's FACTION
  // collection page (always the right faction, never a dead end); else a name
  // search as a last resort.
  const TTC_FACTION_TAG = {
    ucm: 'ucm', phr: 'phr', scourge: 'scourge', shaltari: 'shaltari',
    resistance: 'resistance', bioficer: 'bioficers'
  };
  function shipStoreUrl(name, ship) {
    if (ship && Array.isArray(ship.models) && ship.models.length) return ship.models[0].url;
    if (ship && ship.storeUrl) return ship.storeUrl;
    const tag = TTC_FACTION_TAG[currentFleet && currentFleet.faction];
    if (tag) return 'https://ttcombat.com/collections/dropfleet-commander/faction_' + tag;
    return 'https://ttcombat.com/search?q=' + encodeURIComponent((name || '').trim());
  }
  // Wrap a ship <img> string in a TTCombat store link (no icon overlay; the art
  // itself is the link). Used only on the unit-detail hero image so the store
  // link doesn't clutter the fleet menu or picker. stopPropagation so tapping the
  // art opens the store without triggering a clickable parent card.
  function shopLinkImg(name, imgTag, ship) {
    if (!imgTag) return '';
    const url = shipStoreUrl(name, ship);
    return `<a class="shop-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Find ${esc(name || 'this ship')} on the TTCombat store" onclick="event.stopPropagation()">${imgTag}</a>`;
  }
  // Alternate-sculpt store links (e.g. the PHR Leonidas kit is an alt Agamemnon).
  // A ship's `altSculpts` is [{name, url}]; rendered as a small line in the detail.
  function altSculptLinks(ship) {
    const alts = ship && Array.isArray(ship.altSculpts) ? ship.altSculpts : [];
    if (!alts.length) return '';
    const links = alts.map(a => `<a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${esc(a.name)}</a>`).join(', ');
    return `<div class="ship-alt-sculpt no-print"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4h9v9H2z"/><path d="M5 4V2h9v9h-2"/></svg> Alternate sculpt: ${links} <span class="ship-alt-sculpt-src">(TTCombat)</span></div>`;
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
    return `<div class="ship-models no-print"><span class="ship-models-lead"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4h9v9H2z"/><path d="M5 4V2h9v9h-2"/></svg> Models</span>${links}<span class="ship-models-src">TTCombat</span></div>`;
  }

  function admiralArtPath(admiralName) {
    if (!admiralName) return null;
    const lower = admiralName.toLowerCase();
    for (const [pattern, file] of Object.entries(ADMIRAL_ART)) {
      if (lower.includes(pattern)) return `assets/art/${file}.webp`;
    }
    return null;
  }

  function transformIndex(raw) {
    if (raw.sharedRules) {
      Object.entries(raw.sharedRules).forEach(([k, v]) => {
        if (typeof v === 'string') {
          sharedRulesDB[k] = { description: v, page: '' };
        } else {
          sharedRulesDB[k] = { description: v.description || '', page: v.page || '', section: v.section || '' };
        }
      });
    }
    Object.entries(raw.factions).forEach(([factionKey, meta]) => {
      factionData[factionKey] = { name: meta.name, shortName: meta.shortName };
    });
  }

  function transformFaction(factionKey, faction) {
    factionData[factionKey] = { name: faction.name, shortName: faction.shortName };

    const groups = {};

    // One builder for every ship profile in the game, so a famous admiral's
    // flagship comes out field-for-field identical to a line cruiser. `s` is the
    // raw ship object from the faction JSON; `cat` its weight class. Anything
    // specific to a flagship (its admiral, cost split, proper name) is layered on
    // by the caller — never mixed into the ship's own fields.
    const buildShip = (s, cat) => ({
      name: s.name,
      points: s.cost,
      tonnage: (s.stats?.tonnage && s.stats.tonnage !== '?') ? s.stats.tonnage : (CATEGORY_LABELS[cat] || cat),
      scan: s.stats?.scan, sig: s.stats?.sig,
      thrust: s.stats?.thrust, hull: s.stats?.hull,
      es: s.stats?.es, ks: s.stats?.ks,
      bs: s.stats?.bs, g: s.stats?.g,
      special: s.stats?.special,
      weapons: s.weapons || [],
      loads: s.loads || [],
      special_rules: (s.specialRules || []).map(r => r.name),
      specialRuleDetails: s.specialRules || [],
      groupMin: s.groupMin, groupMax: s.groupMax,
      isRare: s.isRare, isUnique: s.isUnique,
      additional: !!s.additional,
      // Hero: "You cannot assign an Admiral to this Ship" and only two Hero Groups per fleet.
      isHero: (s.specialRules || []).some(r => r.name === 'Hero'),
      noAdmiral: !!s.noAdmiral || (s.specialRules || []).some(r => r.name === 'Hero'),   // e.g. Argonaut "Mind of its Own": no Admiral may be assigned
      noTonnageCount: !!s.noTonnageCount, // e.g. Argonaut: excluded from the 4.2 tonnage-points budget
      // How many Deployable Features a Feature Carrier chooses. 1 for every ship
      // until the Resistance 260731 Battle Carriers (Actium, Salamis), which
      // "choose two Deployable Features ... (duplicates are allowed)".
      featureSlots: s.featureSlots || 1,
      loadoutOptions: s.loadoutOptions || [],
      lore: s.lore || '',
      rulesText: s.rulesText || '',
      famousShipsPrefix: s.famousShipsPrefix || '',
      famousShips: s.famousShips || [],
      namesake: s.namesake || '',
      specs: s.specs || null,
      crew: s.crew || [],
      image: shipArtPath(s.name),
      variants: s.variants || [],
      systemSelection: s.systemSelection || null,
      storeUrl: s.storeUrl || null,
      altSculpts: s.altSculpts || [],
      models: s.models || []
    });

    (faction.groups || []).forEach(g => {
      const cat = g.category || 'medium';
      if (!groups[cat]) groups[cat] = { ships: {} };
      groups[cat].ships[g.id] = buildShip(g.ship, cat);
    });

    const famous = (faction.admirals || []).filter(a => a.isFamous);
    if (famous.length > 0) {
      // A famous admiral's flagship is a hero unit, not "the line ship plus a
      // character": 22 of the 24 differ from the class they are named after in
      // stats, weapons, special rules, loads or cost — Typhoon Vasquez's Heavy
      // Cruiser is 75 pts as a line ship and 113 as hers, with better Scan and
      // saves and two rules the line ship has never had. So the flagship is built
      // from its OWN profile by the same builder as every other ship, and inherits
      // nothing from its namesake that could be mistaken for rules.
      //
      // What it does inherit is flavour, because the hero shares the class's
      // aesthetic: lore, the namesake note and the recorded-ships list. rulesText
      // is deliberately NOT inherited — it reads as the ship's own rules, and six
      // flagships were showing their namesake's upgrade options, offering refits
      // and system picks the hero unit does not have.
      const flavourByName = {};
      Object.values(groups).forEach(cat => {
        if (cat && cat.ships) Object.values(cat.ships).forEach(sh => {
          if (sh && sh.name) flavourByName[sh.name] = sh;
        });
      });
      groups.famous_admirals = { ships: {} };
      famous.forEach(a => {
        const fs = a.flagship;
        const src = (fs && flavourByName[fs.name]) || {};
        const ship = buildShip(fs || { name: a.name }, fs?.category || 'medium');
        groups.famous_admirals.ships[a.id] = Object.assign(ship, {
          // Ship fields that need the flagship's own framing.
          points: fs ? (a.cost + fs.cost) : a.cost,   // admiral + hull, as bought
          className: fs?.className || null,
          shipCategory: fs?.category || null,
          image: admiralArtPath(a.name) || shipArtPath(fs?.name),
          lore: fs?.lore || src.lore || '',
          namesake: fs?.namesake || src.namesake || '',
          famousShips: fs?.famousShips || src.famousShips || [],
          famousShipsPrefix: fs?.famousShipsPrefix || src.famousShipsPrefix || '',
          // The admiral riding it. Kept beside the ship's fields, not blended into
          // them: `name` is the SHIP, `admiralName` is the person.
          admiralName: a.name,
          admiral_cost: a.cost,
          ship_cost: fs ? fs.cost : 0,
          level: a.level,
          type: 'Famous',
          special_abilities: a.abilities || [],
          ability_picks: a.abilityPicks || 1,
          flagshipName: a.flagshipName || null,   // proper named flagship, e.g. "Fortune's Fancy"
          admiralLore: a.bio || a.lore || '',     // the admiral's bio, distinct from ship lore
          // Retained so older callers that read `ship_name` for the class keep working.
          ship_name: fs?.name || null
        });
      });
    }

    const launchAssets = [];
    (faction.launchAssets || []).forEach(la => {
      (la.assets || []).forEach(a => launchAssets.push(a));
    });

    const spaceStations = (faction.spaceStations || []).map(ss => ({
      id: ss.id,
      name: ss.name,
      cost: ss.cost || 0,
      stats: ss.stats || {},
      specialRules: ss.specialRules || [],
      special: ss.stats?.special || '-',
      weapons: ss.weapons || [],
      loads: ss.loads || [],
      stationRules: ss.stationRules || [],
      featurePicks: ss.featurePicks || null
    }));
    const deployableFeatures = (faction.deployableFeatures || []).map(df => ({
      id: df.id,
      name: df.name,
      cost: df.cost || 0,
      features: df.features || [],
      weapons: df.weapons || [],
      loads: df.loads || [],
      rules: df.rules || []
    }));

    shipDB[factionKey] = { groups, admirals: faction.admirals || [], abilitiesTable: faction.abilitiesTable || [], launchAssets, spaceStations, deployableFeatures, systemsLists: faction.systemsLists || {} };
  }

  // ── Landing Page Dynamic Content ──
  function populateLanding(raw) {
    // Faction showcase — with hero ship art per faction
    const factionsEl = document.getElementById('landing-factions');
    if (factionsEl && raw) {
      // Pick 3 signature ships per faction for the preview strip
      const heroShips = {
        ucm: ['beijing', 'tokyo', 'seattle'],
        phr: ['agamemnon', 'orion', 'ajax'],
        scourge: ['akuma', 'wyvern', 'djinn'],
        shaltari: ['hematite', 'turquoise', 'cobalt'],
        bioficer: [],
        resistance: ['vanguard', 'gladiator', 'armstrong']
      };
      const factionKeys = ['ucm','phr','scourge','shaltari','bioficer','resistance']
        .filter(k => raw.factions[k]);
      const chips = factionKeys.map(fk => {
        const f = raw.factions[fk];
        const color = FACTION_COLORS[fk] || 'var(--navy)';
        const label = FACTION_LABELS[fk] || fk.toUpperCase();
        const count = f.shipCount || (f.groups || []).length;
        const fIcon = FACTION_ICONS[fk];
        const heroes = (heroShips[fk] || []).map(h => shipArtPath(h)).filter(Boolean);
        const heroStrip = heroes.length > 0
          ? `<div class="faction-chip-heroes">${heroes.map(h => `<img src="${h}" alt="" loading="lazy">`).join('')}</div>`
          : '';
        return `<div class="faction-chip" style="--current-faction:${color}" onclick="App.startFactionFleet('${fk}')">
          ${heroStrip}
          <div class="faction-chip-info">
            ${fIcon ? `<img src="${fIcon}" alt="" class="faction-chip-icon">` : '<div class="faction-chip-dot"></div>'}
            <span class="faction-chip-name">${label}</span>
            <span class="faction-chip-count">${count} ships</span>
          </div>
        </div>`;
      }).join('');
      factionsEl.innerHTML = `
        <div class="landing-factions-title">Choose Your Faction</div>
        <div class="faction-showcase">${chips}</div>`;
    }

    // Objectives reference
    // Secondary objectives reference removed from the landing (it lives in the
    // builder's Secondary Objectives picker where it's actually used).
    const objEl = document.getElementById('landing-objectives');
    if (objEl) { objEl.innerHTML = ''; objEl.style.display = 'none'; }
  }

  // Quick start: create a new fleet for the chosen faction
  function startFactionFleet(factionKey) {
    navigate('fleets');
    // Wait for view render, then open modal with pre-selected faction
    setTimeout(() => {
      openNewFleetModal();
      setTimeout(() => selectFaction(factionKey), 100);
    }, 150);
  }

  // ── Routing ──
  function setupRouting() {
    window.addEventListener('hashchange', () => {
      const hash = location.hash.slice(1) || 'landing';
      const parts = hash.split('/');
      const view = parts[0];
      // Rejoin the rest: a rulebook deep link is #rules/<id> and an id can carry
      // dots or a slash ("12.1.1/1-line"), so param is everything after view.
      const param = parts.slice(1).join('/');
      showView(view, param);
    });
    // A Unit Reference ship card closed by Back (or by the Back guard unwinding
    // after its close button) leaves #units/<faction>/<ship> in the address.
    // Registered here, after the Back guard's own popstate listener, so the card
    // is already closed when this runs.
    // Only the address of the card that was open is tidied: following a link to
    // another ship also fires popstate (before hashchange), and that new address
    // must survive for hashchange to open it.
    window.addEventListener('popstate', () => {
      if (!unitsDetailHash || location.hash !== unitsDetailHash) return;
      if (document.getElementById('modal-ship-detail')?.classList.contains('active')) return;
      unitsDetailHash = '';
      history.replaceState(history.state, '', '#units/' + location.hash.slice(1).split('/')[1]);
    });
  }

  function navigate(view, param) {
    location.hash = param ? `${view}/${param}` : view;
  }

  function showView(view, param) {
    // Privacy-friendly analytics: count each view as a virtual pageview (the SPA
    // never reloads, so onload alone would only ever register one visit).
    if (window.goatcounter && window.goatcounter.count) {
      window.goatcounter.count({ path: '/' + (view || 'landing'), title: view || 'landing', event: false });
    }
    document.querySelectorAll('#app > section').forEach(s => s.classList.add('hidden'));
    // Tag the body with the active view so view-scoped chrome can react. The
    // builder is a full-height (100vh) workspace, so the credits footer is hidden
    // there — otherwise it hangs just below the fold and forces a small scroll.
    document.body.dataset.view = view || 'landing';
    const topActions = document.getElementById('topbar-actions');
    const topContext = document.getElementById('topbar-context');
    topActions.innerHTML = '';

    switch (view) {
      case 'landing':
        show('view-landing');
        // Left empty: the static "Unofficial Fleet Builder" title already names
        // the app, and repeating "Fleet Builder" here would say it twice.
        topContext.textContent = '';
        break;
      case 'fleets':
        show('view-fleets');
        topContext.innerHTML = `<a href="#landing" class="topbar-back" onclick="App.navigate('landing'); return false;" aria-label="Back"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L4 8l6 6"/></svg></a> <span class="topbar-back-label">Your Fleets</span>`;
        renderFleetList();
        break;
      case 'builder':
        if (param) {
          currentFleet = fleets.find(f => f.id === param);
          if (currentFleet) {
            show('view-builder');
            topContext.innerHTML = `<a href="#fleets" class="topbar-back" onclick="App.navigate('fleets'); return false;"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L4 8l6 6"/></svg></a> ${esc(currentFleet.name)}`;
            topActions.innerHTML = `
              <button class="btn btn-ghost btn-sm topbar-action-btn" onclick="App.shareFleet()" data-tooltip="Share">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="4" cy="8" r="2"/><circle cx="12" cy="4" r="2"/><circle cx="12" cy="12" r="2"/><path d="M6 7l4-2M6 9l4 2"/></svg>
                <span class="topbar-action-label">Share</span>
              </button>
              <button class="btn btn-ghost btn-sm topbar-action-btn" onclick="App.printFleet()" data-tooltip="Print preview">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6V2h8v4M4 12H2V7h12v5h-2"/><rect x="4" y="10" width="8" height="4"/></svg>
                <span class="topbar-action-label">Print preview</span>
              </button>
              <button class="btn btn-ghost btn-sm topbar-action-btn topbar-play-btn" onclick="App.openPlayMode()" data-tooltip="Play mode">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M3 2.5a.5.5 0 0 1 .765-.424l10 6a.5.5 0 0 1 0 .848l-10 6A.5.5 0 0 1 3 14.5v-12Z"/></svg>
                <span class="topbar-action-label">Play</span>
              </button>`;
            ensureFactionLoaded(currentFleet.faction).then(() => {
              if (backfillFlagshipKeys(currentFleet)) saveFleets();
              renderBuilder();
            });
            return;
          }
        }
        navigate('fleets');
        break;
      case 'share':
        if (param) {
          const shared = decodeFleet(param);
          if (shared) {
            // Load the fleet's faction first, else a cold-opened share link renders
            // raw ship keys instead of names/stats/art (shipDB isn't populated yet).
            ensureFactionLoaded(shared.faction).then(() => showSharedFleet(shared));
            return;
          } else {
            showToast('Invalid share link');
          }
        }
        navigate('fleets');
        break;
      case 'play':
        if (param) {
          const playTarget = fleets.find(f => f.id === param);
          if (playTarget) {
            show('view-play');
            topContext.innerHTML = `<a href="#builder/${param}" class="topbar-back" onclick="App.navigate('builder','${param}'); return false;"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L4 8l6 6"/></svg></a> ${esc(playTarget.name)} <span style="font-size:11px;color:var(--ink-muted);font-family:var(--font-condensed);letter-spacing:0.04em;text-transform:uppercase"> &mdash; Play Mode</span>`;
            topActions.innerHTML = `<button class="play-end-round-btn" style="margin:0" onclick="App.playEndRound()">End Round</button>`;
            if (playFleet && playFleet.id === param && playState) {
              renderPlayMode();
            } else {
              playFleet = playTarget;
              ensureFactionLoaded(playTarget.faction).then(() => {
                initPlayState(playTarget, playTarget.faction);
                renderPlayMode();
              });
            }
            return;
          }
        }
        navigate('fleets');
        break;
      case 'calc':
        show('view-calc');
        topContext.innerHTML = `<a href="#landing" class="topbar-back" onclick="App.navigate('landing'); return false;"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L4 8l6 6"/></svg></a> Combat Calculator`;
        if (window.Calc) Calc.openStandalone(param);
        break;
      case 'rules':
        show('view-rules');
        topContext.innerHTML = `<a href="#landing" class="topbar-back" onclick="App.navigate('landing'); return false;"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L4 8l6 6"/></svg></a> Interactive Rules`;
        renderRules(param);
        break;
      case 'units':
        show('view-units');
        topContext.innerHTML = `<a href="#landing" class="topbar-back" onclick="App.navigate('landing'); return false;" aria-label="Back"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L4 8l6 6"/></svg></a> Unit Reference`;
        renderUnits(param);
        break;
      default:
        show('view-landing');
    }
  }

  function show(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  // ── Interactive Rules (rulebook) ────────────────────────────────────────────────
  // The whole A5 rulebook, verbatim, lifted into data/rules-wiki.json by
  // scripts/extract-rules-wiki.py (a tree of chapter -> section -> subsection,
  // each carrying its number, heading, paragraphs and tables, with bold runs
  // kept). Rendered here as a style-guide-style page: a sticky left rail of
  // chapters, the book itself on the right. Three blocks the app already owns
  // are woven in: the Card Breakdown legend and the page-5 example card at the
  // head of chapter 1, the searchable Special Rules glossary under chapter 14,
  // and a Tokens reference of every counter off the official token sheet.
  const RULEBOOK_URL = 'https://ttcombat.com/pages/dropfleet-commander-downloads';

  // Vector, cut from TTCombat's downloadable token sheet by
  // scripts/extract-tokens.py. Each group has a key so it can appear both in the
  // Tokens reference at the end AND inline in the section that calls on it.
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
      {s:'launch-battalion',l:'Battalion',d:'Ground troops, deployed onto a Dropsite or one of its Features. Each Battalion token represents a ground force as seen in Dropzone Commander, but on a grand scale: around 300 troops plus armoured support.'},
    ]},
    {key:'turn',t:'Turn Tokens',sub:null,i:[
      {s:'token-activation',l:'Activation',d:'Marks a Group that has activated this phase.'},
      {s:'token-pass',l:'Pass',d:'Used in place of activating a Group. You earn one through Pass Token Generation.'},
    ]},
  ];

  // Which token groups belong inline with which section (by number). They still
  // all appear together in the Tokens reference at the end of Interactive Rules.
  const SECTION_TOKENS = {
    '3.1.2': ['atmosphere'],
    '3.3':   ['spikes'],
    '7':     ['turn'],
    '7.3.6': ['crippling'],
    '7.4':   ['launch'],
    '11':    ['features'],
  };

  // Single tokens shown inline with a section, pulled by filename from the groups
  // above. Battalion Combat wants just the Battalion marker, not the Launch set.
  const SECTION_TOKEN_ITEMS = {
    '8.1':     ['launch-battalion'],
    '8.3.3':   ['launch-fighters'],
    '8.3.4':   ['launch-bombers'],
    '8.3.4.1': ['launch-fire-ship'],
    '8.3.5':   ['launch-torpedo'],
    '8.3.6':   ['launch-mine'],
  };

  // Editorial NB notes woven into a section, keyed by its number. Rendered as a
  // small aside after the section's own text.
  const SECTION_NOTES = {
    '11': ['Measure to the center of the dropsite.'],
  };
  // Paragraphs the book writes as scene-setting rather than rules — set in the
  // flavour face. Matched on a distinctive fragment of the paragraph.
  const RULES_FLAVOR = [
    'a lot of space above planets',
  ];
  function wikiSectionNote(number) {
    const notes = SECTION_NOTES[number];
    return notes ? notes.map(n => `<p class="rules-nb"><b>NB:</b> ${esc(n)}</p>`).join('') : '';
  }

  // A prominent call-to-action link woven into a section (e.g. the Scenario
  // Generator in place of the manual generation tables).
  const SECTION_CTA = {
    '12.1': { href: 'scenarios/dropfleet/generator/', label: 'Generate a scenario', sub: 'Roll every table at once in the Scenario Generator.' },
  };
  function wikiSectionCta(number) {
    const c = SECTION_CTA[number];
    return c ? `<a class="rules-cta" href="${c.href}" target="_blank" rel="noopener">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17"/><circle cx="8.3" cy="8.3" r="1.5" fill="currentColor" stroke="none"/><circle cx="15.7" cy="8.3" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="8.3" cy="15.7" r="1.5" fill="currentColor" stroke="none"/><circle cx="15.7" cy="15.7" r="1.5" fill="currentColor" stroke="none"/></svg>
      <span class="rules-cta-tx"><span class="rules-cta-t">${esc(c.label)}</span><span class="rules-cta-s">${esc(c.sub)}</span></span></a>` : '';
  }

  function renderTokenGroups(groups) {
    return groups.map(g => `<div class="rules-tok-grp">
        <div class="rules-tok-head">${esc(g.t)}${g.sub ? `<span class="rules-tok-sub">${esc(g.sub)}</span>` : ''}</div>
        <ul class="rules-tok-list${g.i.some(k => k.d) ? ' rules-tok-list--wide' : ''}">${g.i.map(k => `<li class="rules-tok${k.d ? ' rules-tok--desc' : ''}">
          <img src="assets/tokens/${k.s}.svg" alt="" width="40" height="40" loading="lazy">
          <span class="rules-tok-nm">${esc(k.l)}</span>
          ${k.r ? `<span class="rules-tok-roll">${esc(k.r)}</span>` : ''}
          ${k.d ? `<span class="rules-tok-desc">${linkifyRules(esc(k.d))}</span>` : ''}
        </li>`).join('')}</ul>
      </div>`).join('');
  }

  function rulesTokensHtml() { return renderTokenGroups(TOKEN_GROUPS); }

  // Inline token strip for the section that references these counters, from whole
  // groups (SECTION_TOKENS) and/or individual tokens picked by filename
  // (SECTION_TOKEN_ITEMS).
  function wikiSectionTokens(number) {
    const groups = (SECTION_TOKENS[number] || []).map(k => TOKEN_GROUPS.find(g => g.key === k)).filter(Boolean);
    const picks = SECTION_TOKEN_ITEMS[number];
    if (picks) {
      const items = [];
      TOKEN_GROUPS.forEach(g => g.i.forEach(k => { if (picks.includes(k.s)) items.push(k); }));
      if (items.length) groups.push({ t: items.length === 1 ? items[0].l : 'Tokens', sub: null, i: items, _bare: true });
    }
    if (!groups.length) return '';
    return `<div class="rules-tok-inline">${renderTokenGroups(groups)}</div>`;
  }

  function rulesLegendHtml() {
    // The game's own abbreviations, expanded. Functional vocabulary the builder
    // already displays (STAT_META / ARC_LABELS / WEAPON_TYPE_LABELS), gathered in
    // one place so a new player can read a ship card. No rules prose.
    const row = (k, v) => `<div class="rules-legend-row"><span class="rules-legend-key">${esc(k)}</span><span class="rules-legend-val">${esc(v)}</span></div>`;
    const stats = Object.values(STAT_META).map(s => row(s.label, s.title)).join('');
    const arcs = ['F', 'S', 'R', 'FN', 'F/S', 'F/S/R', 'B'].filter(a => ARC_LABELS[a]).map(a => row(a, ARC_LABELS[a])).join('');
    const types = Object.entries(WEAPON_TYPE_LABELS).map(([k, v]) => row(k, `${v} damage`)).join('');
    const tons = [['L', 'Light'], ['M', 'Medium'], ['H', 'Heavy'], ['C', 'Colossal']].map(([k, v]) => row(k, `${v} tonnage`)).join('');
    return `
      <div class="rules-legend-grid">
        <div><div class="rules-legend-head">Ship stats</div>${stats}</div>
        <div><div class="rules-legend-head">Weapon arcs</div>${arcs}</div>
        <div><div class="rules-legend-head">Damage type</div>${types}<div class="rules-legend-head" style="margin-top:var(--sp-md)">Tonnage</div>${tons}</div>
      </div>`;
  }

  function rulesGlossaryHtml() {
    // Every keyword in the shared glossary, verbatim — the home the tap/hover
    // tooltips never had. Base "-X" names shown with the X placeholder intact.
    const names = Object.keys(sharedRulesDB || {}).sort((a, b) => a.localeCompare(b));
    if (!names.length) return '<p class="text-caption">Rules are still loading.</p>';
    return `<div class="rules-glossary" id="rules-glossary-list">` + names.map(name => {
      const r = sharedRulesDB[name] || {};
      const page = r.page ? `<span class="rules-kw-page">rulebook p.${esc(r.page)}</span>` : '';
      const desc = (r.description || '').split('\n').map(line => `<p>${esc(line)}</p>`).join('');
      return `<div class="rules-kw" id="rules-kw-${esc(rulesSlug(name))}" data-kw="${esc(name.toLowerCase())} ${esc((r.description || '').toLowerCase())}">
        <div class="rules-kw-head"><span class="rules-kw-name">${esc(name)}</span>${page}</div>
        <div class="rules-kw-desc">${desc}</div>
      </div>`;
    }).join('') + `</div>`;
  }

  // Runs -> HTML, keeping the book's bold and turning every cross-reference into
  // a link. A run is {t, b?}.
  function wikiRuns(runs) {
    return (runs || []).map(r => {
      const html = linkifyRules(esc(r.t));
      return r.b ? `<strong>${html}</strong>` : html;
    }).join('');
  }

  // Make the rulebook link as densely as the book cross-references itself. Three
  // kinds of reference become a link to their target section, and the target is
  // a real #rules/<id> hash, so the browser Back button returns you where you
  // were:
  //   * a section number the book prints inline ("7.3.1", "12.1.5");
  //   * the NAME of a chapter or section ("the Scenery section", "Line of Sight");
  //   * any defined keyword in the Special Rules glossary ("Burnthrough",
  //     "Dense Debris Field"), which links to its glossary entry.
  const RULES_LINK_STOP = new Set([
    'ships', 'ship', 'the table', 'name', 'type', 'special', 'assets',
  ]);
  // Chapters that live in a fuller tool of their own: link out there instead of
  // to the book's thin summary. The value is the page, "ext:" marking it external.
  const RULES_EXTERNAL = { '12': 'ext:scenarios/dropfleet/' };
  let _rulesIdx = null;
  function rulesSlug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  function rulesIndex() {
    if (_rulesIdx) return _rulesIdx;
    const numbers = new Set();
    const termMap = {};
    const prio = {};   // lower wins, so a duplicated name resolves to the shallower section
    const add = (phrase, target, p) => {
      const key = (phrase || '').toLowerCase().trim();
      if (key.length < 4 || RULES_LINK_STOP.has(key)) return;
      if (key in termMap && prio[key] <= p) return;
      termMap[key] = target;
      prio[key] = p;
    };
    (function walk(ns) {
      for (const n of ns) {
        if (n.number) numbers.add(n.number);
        // A chapter's own name (e.g. "Scenery", one dot-segment) beats a deep
        // subsection that happens to share it (e.g. 2.3.5 Scenery).
        if (n.heading) add(n.heading, RULES_EXTERNAL[n.number] || n.id, n.number ? n.number.split('.').length : 90);
      }
      for (const n of ns) walk(n.children || []);
    })((rulesWiki && rulesWiki.chapters) || []);
    Object.keys(sharedRulesDB || {}).forEach(name => add(name, 'kw-' + rulesSlug(name), 50));
    // Core game terms the book explains in a section rather than the glossary.
    // Low priority number so they win the phrase.
    add('Kill Points', '12.4', 1);
    add('Backup Save', '7.3.4', 1);
    add('Backup Saves', '7.3.4', 1);
    add('Core hits', '7.3.5', 1);
    add('Core hit', '7.3.5', 1);
    const phrases = Object.keys(termMap).sort((a, b) => b.length - a.length);  // most specific wins
    const alt = phrases.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const re = new RegExp('\\b(?:\\d+(?:\\.\\d+)+' + (alt ? '|' + alt : '') + ')\\b', 'gi');
    _rulesIdx = { numbers, termMap, re };
    return _rulesIdx;
  }

  function linkifyRules(escaped) {
    const idx = rulesIndex();
    // Input is a run's already-escaped text: no tags yet (bold is wrapped after),
    // so one pass cannot nest a link inside another.
    return escaped.replace(idx.re, (m) => {
      let target;
      if (/^\d+(?:\.\d+)+$/.test(m)) {
        if (!idx.numbers.has(m)) return m;
        target = m;
      } else {
        target = idx.termMap[m.toLowerCase()];
        if (!target) return m;
      }
      if (target.indexOf('ext:') === 0) {
        return `<a class="rules-xref" href="${target.slice(4)}" target="_blank" rel="noopener">${m}</a>`;
      }
      return `<a class="rules-xref" href="#rules/${target}">${m}</a>`;
    });
  }

  // A section's body: paragraphs, bulleted lists (consecutive li folded into one
  // ul), captions, and tables. Verbatim; nothing is reordered or reworded.
  function wikiBody(body) {
    let html = '', i = 0;
    const items = body || [];
    while (i < items.length) {
      const it = items[i];
      if (it.kind === 'li') {
        const lis = [];
        while (i < items.length && items[i].kind === 'li') { lis.push(`<li>${wikiRuns(items[i].runs)}</li>`); i++; }
        html += `<ul class="rules-ul">${lis.join('')}</ul>`;
        continue;
      }
      if (it.kind === 'table') { html += wikiTable(it); i++; continue; }
      // Captions are the labels lifted off a diagram ("A", "B", "3\"") or stray
      // table column heads; on their own in the text they are noise, and the
      // diagram that carries them is placed by wikiFigure. Dropped.
      if (it.kind === 'caption') { i++; continue; }
      // A worked example ("E.g. …" / "For example …") is set apart as a callout
      // so it reads as an illustration, not another rule.
      const plain = (it.runs || []).map(r => r.t).join('');
      const isEg = /^\s*(e\.g\.|for example\b)/i.test(plain);
      const isFlavor = RULES_FLAVOR.some(sig => plain.indexOf(sig) !== -1);
      html += `<p class="rules-p${isEg ? ' rules-eg' : ''}${isFlavor ? ' rules-flavor' : ''}">${wikiRuns(it.runs)}</p>`; i++;
    }
    return html;
  }

  // A cell that names a token (a Feature, or a Crippling Effect) gets that
  // token's counter drawn inline before its text, so the reference tables show
  // the same art the token strips do. Matched on the name up to its colon.
  const TABLE_TOK = {
    'Military Outpost': 'dropsite-military-outpost',
    'Orbital Defence Gun': 'dropsite-orbital-defence-gun',
    'Comms Station': 'dropsite-comms-station',
    'Hangar': 'dropsite-hangar',
    'Power Plant': 'dropsite-power-plant',
    'Fire': 'status-fire',
    'Defence Systems Offline': 'status-defence-systems-offline',
    'Scanners Offline': 'status-scanners-offline',
    'Weapons Offline': 'status-weapons-offline',
    'Navigation Offline': 'status-navigation-offline',
    'Orbital Decay': 'status-orbital-decay',
  };
  function cellPlain(cell) { return Array.isArray(cell) ? cell.map(r => (r && r.t) || '').join('') : String(cell || ''); }
  function cellTok(cell) {
    const name = cellPlain(cell).split(':')[0].trim();
    const s = TABLE_TOK[name];
    return s ? `<img class="rules-tbl-tok" src="assets/tokens/${s}.svg" alt="" width="26" height="26" loading="lazy">` : '';
  }

  // The Dropsites stat table (ch.11) prints an Icon column that is image-only, so
  // the extractor leaves it out. Restore it at render time from the six icons cut
  // from rulebook page 26, matched on the Dropsite name in the first cell.
  const DROPSITE_ICON = {
    'Small Space Station': 'dropsite-small-station',
    'Medium Space Station': 'dropsite-medium-station',
    'Large Space Station': 'dropsite-large-station',
    'Small City': 'dropsite-small-city',
    'Medium City': 'dropsite-medium-city',
    'Large City': 'dropsite-large-city',
  };

  function wikiTable(t) {
    const dsIcons = !!(t.header && t.header[0] === 'Dropsite');
    const head = t.header
      ? `<thead><tr>${dsIcons ? '<th>Icon</th>' : ''}${t.header.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>` : '';
    const rows = (t.rows || []).map(row => {
      let iconTd = '';
      if (dsIcons) {
        const s = DROPSITE_ICON[cellPlain(row[0]).trim()];
        iconTd = `<td class="rules-td-dsicon">${s ? `<img class="rules-dsicon" src="assets/rules/${s}.png" alt="" loading="lazy">` : ''}</td>`;
      }
      return `<tr>${iconTd}${row.map(cell => { const tok = cellTok(cell); return `<td${tok ? ' class="rules-td-tok"' : ''}>${tok}${wikiRuns(cell)}</td>`; }).join('')}</tr>`;
    }).join('');
    return `<div class="rules-table-wrap"><table class="rules-table">${head}<tbody>${rows}</tbody></table></div>`;
  }

  // Sections skipped in the document because an app-owned block already covers
  // them: 1.1 Stats Bar is the same ground as the example card + legend above it.
  // 1.1 is the app's own card legend. 12.1.1–12.1.4 are the manual
  // scenario-generation tables — replaced by a link to the Scenario Generator
  // (SECTION_CTA['12.1']), so the reader isn't rolling on D6 tables by hand.
  const RULES_SKIP = new Set(['1.1', '12.1.1', '12.1.2', '12.1.3', '12.1.4']);

  // The book's instructional diagrams, cut out by scripts/extract-rules-figures.py
  // and keyed to the section each one illustrates. Rendered after that section's
  // text. Splash art, photos, scenario maps and the token sheet are not here.
  const RULES_FIGURES = {
    '2.3.1.1': { src: 'fig-base-contact', alt: 'Base Contact: Fig A, all ships in base contact; Fig B, overlapping ships moved back the minimum distance; Fig C, moved back into base contact.' },
    '3.2.1.2': { src: 'fig-coherency', alt: 'Coherency: Ships A, B and C, each within 3 inches of another, are in coherency; Ship D at 6 inches is out of coherency.' },
    '3.4':     { src: 'fig-arcs', alt: 'Weapon arcs around a ship base: Front Narrow, Front, Side, Broadside, Rear and Rear Narrow.' },
    '7.2':     { src: 'fig-move', alt: 'A group of ships moving straight forward and turning to keep in coherency.' },
    '7.3.7':   { src: 'fig-explosion', alt: 'An exploding ship damages ships within range, which may then explode in turn, affecting ships on the same layer.' },
  };

  function wikiFigure(number) {
    const f = RULES_FIGURES[number];
    if (!f) return '';
    return `<figure class="rules-fig"><img src="assets/rules/${f.src}.png" alt="${esc(f.alt)}" loading="lazy"></figure>`;
  }

  // A numbered subsection and everything nested under it. depth 1 = e.g. 2.1,
  // depth 2 = 2.1.1, and so on; the heading level and indent track it.
  // Runs -> HTML keeping bold, but WITHOUT cross-reference links (for use inside
  // a button, where a nested link would be invalid and unwanted).
  function plainRuns(runs) {
    return (runs || []).map(r => r.b ? `<b>${esc(r.t)}</b>` : esc(r.t)).join('');
  }

  function wikiSection(node, depth) {
    const lvl = Math.min(depth + 2, 6);
    const num = node.number ? `<span class="rules-h-n">${esc(node.number)}</span>` : '';
    // A Standard Scenario (12.2/<slug>) is one big button: name + its details,
    // click to open that scenario in the Scenario Reference (map + full rules).
    const scnSlug = typeof node.id === 'string' && node.id.indexOf('12.2/') === 0 ? node.id.slice(5) : '';
    if (scnSlug) {
      // The book repeats "Players:" at the head and foot of each block; show each
      // distinct detail line once.
      const seen = new Set();
      const rows = (node.body || []).filter(it => it.kind === 'p').map(it => plainRuns(it.runs))
        .filter(t => { const k = t.replace(/<[^>]+>/g, '').trim(); if (!k || seen.has(k)) return false; seen.add(k); return true; })
        .map(t => `<span class="rsb-row">${t}</span>`).join('');
      return `<a class="rules-scn-btn" id="rules-sec-${esc(node.id)}" href="scenarios/dropfleet/#${esc(scnSlug)}" target="_blank" rel="noopener">
        <span class="rules-scn-btn-nm">${esc(node.heading)}<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg></span>
        <span class="rsb-rows">${rows}</span>
      </a>`;
    }
    let kids = (node.children || []).filter(c => !RULES_SKIP.has(c.number)).map(c => wikiSection(c, depth + 1)).join('');
    // Standard Scenarios sit in a button grid rather than as stacked subsections.
    if (node.number === '12.2') kids = `<div class="rules-scn-grid">${kids}</div>`;
    return `<div class="rules-sub rules-sub-d${depth}" id="rules-sec-${esc(node.id)}">
      <h${lvl} class="rules-h">${num}${esc(node.heading)}</h${lvl}>
      ${wikiBody(node.body)}${wikiSectionNote(node.number)}${wikiSectionCta(node.number)}${wikiFigure(node.number)}${wikiSectionTokens(node.number)}${kids}
    </div>`;
  }

  // One top-level chapter, with the app-owned extras woven in where they belong.
  function wikiChapter(ch) {
    const extraTop = ch.number === '1' ? rulesCardBreakdownHtml() : '';
    const extraEnd = ch.number === '14'
      ? `<div class="rules-glossary-block">
           <h3 class="rules-h rules-h-extra">Special Rules glossary</h3>
           <input class="rules-search" type="search" placeholder="Search special rules…" oninput="App.filterRules(this.value)" aria-label="Search special rules">
           ${rulesGlossaryHtml()}
         </div>` : '';
    return `<section class="rules-chapter" id="rules-sec-${esc(ch.id)}">
      <h2 class="rules-chapter-title"><span class="rules-chapter-n">${esc(ch.number)}</span>${esc(ch.heading)}</h2>
      ${extraTop}
      ${wikiBody(ch.body)}${wikiSectionNote(ch.number)}${wikiSectionTokens(ch.number)}
      ${(ch.children || []).filter(c => !RULES_SKIP.has(c.number)).map(c => wikiSection(c, 1)).join('')}
      ${extraEnd}
    </section>`;
  }

  // TTCombat's FAQ, from data/rules-faq.json (scripts/extract-rules-faq.py): the
  // answers still current against the rulebook above. A group (Core Rules,
  // Ships...) may hold named subgroups (one ship); a node with a body is a question.
  function faqNode(node, depth) {
    const lvl = Math.min(depth + 2, 6);
    if ((node.body || []).length) {
      return `<div class="rules-faq-q" id="rules-sec-${esc(node.id)}">
        <h${lvl} class="rules-h rules-faq-h">${esc(node.heading)}</h${lvl}>
        ${wikiBody(node.body)}
      </div>`;
    }
    return `<div class="rules-sub rules-sub-d${depth}" id="rules-sec-${esc(node.id)}">
      <h${lvl} class="rules-h">${esc(node.heading)}</h${lvl}>
      ${(node.children || []).map(c => faqNode(c, depth + 1)).join('')}
    </div>`;
  }

  function faqChapterHtml() {
    const groups = (rulesFaq && rulesFaq.groups) || [];
    if (!groups.length) return '';
    return `<section class="rules-chapter" id="rules-sec-faq">
      <h2 class="rules-chapter-title"><span class="rules-chapter-n"></span>FAQ</h2>
      ${groups.map(g => faqNode(g, 1)).join('')}
    </section>`;
  }

  // The page-5 example ship card (extracted to assets/rules) above the legend
  // that names every abbreviation on it.
  function rulesCardBreakdownHtml() {
    return `<figure class="rules-cardfig">
        <img src="assets/rules/ship-card-example.png" alt="An example Dropfleet ship card: the Lysander, a Stealth Lighter." loading="lazy">
      </figure>
      ${rulesLegendHtml()}`;
  }

  // Built once; a deep link (#rules/<id>) only scrolls, so following a
  // cross-reference never rebuilds the whole book and the Back button just works.
  async function renderRules(targetId) {
    const el = document.getElementById('view-rules');
    if (!el) return;

    if (!rulesWiki) {
      el.innerHTML = `<div class="rules-loading">Loading the rulebook…</div>`;
      try {
        const res = await fetch('data/rules-wiki.json');
        rulesWiki = await res.json();
      } catch (e) {
        console.error('Failed to load rules wiki:', e);
        rulesWiki = { chapters: [], edition: '' };
      }
      try {
        rulesFaq = await (await fetch('data/rules-faq.json')).json();
      } catch (e) {
        console.error('Failed to load rules FAQ:', e);
        rulesFaq = { groups: [] };
      }
    }

    if (el.dataset.built !== '1') {
      const chapters = rulesWiki.chapters || [];
      // Nav: every chapter, plus the Tokens reference with no chapter of its own.
      // Each is a #rules/<id> hash so it lands in history like any cross-reference.
      const nav = chapters.map(ch =>
        `<a class="rules-nav-item" data-target="rules-sec-${esc(ch.id)}" href="#rules/${esc(ch.id)}"><span class="rules-nav-n">${esc(ch.number)}</span><span class="rules-nav-t">${esc(ch.heading)}</span></a>`
      ).join('') +
        ((rulesFaq && (rulesFaq.groups || []).length)
          ? `<a class="rules-nav-item" data-target="rules-sec-faq" href="#rules/faq"><span class="rules-nav-n"></span><span class="rules-nav-t">FAQ</span></a>` : '') +
        `<a class="rules-nav-item" data-target="rules-sec-tokens" href="#rules/tokens"><span class="rules-nav-n"></span><span class="rules-nav-t">Tokens</span></a>`;

      const doc = chapters.map(wikiChapter).join('') + faqChapterHtml() +
        `<section class="rules-chapter" id="rules-sec-tokens">
          <h2 class="rules-chapter-title"><span class="rules-chapter-n"></span>Tokens</h2>
          ${rulesTokensHtml()}
        </section>`;

      el.innerHTML = `
        <div class="rules-layout">
          <nav class="rules-nav" aria-label="Rulebook contents">${nav}</nav>
          <div class="rules-doc">
            <div class="rules-intro">
              <p>The Dropfleet Commander rulebook${rulesWiki.edition ? `, edition ${esc(rulesWiki.edition)}` : ''}, reproduced from TTCombat's free download.</p>
              <span class="rules-intro-acts">
                <a class="btn btn-outline" href="assets/rules/game-summary-dfc.pdf" target="_blank" rel="noopener">Game Summary</a>
                <a class="btn btn-outline" href="${RULEBOOK_URL}" target="_blank" rel="noopener">TTCombat downloads</a>
              </span>
            </div>
            ${doc}
          </div>
        </div>`;

      el.dataset.built = '1';
      setupRulesSpy();
    }

    if (targetId) requestAnimationFrame(() => jumpRules(targetId));
  }

  // Highlight the chapter the reader is in as they scroll the document.
  let _rulesSpy = null;
  function setupRulesSpy() {
    if (_rulesSpy) { _rulesSpy.disconnect(); _rulesSpy = null; }
    const nav = document.querySelector('.rules-nav');
    if (!nav || !('IntersectionObserver' in window)) return;
    const items = [...nav.querySelectorAll('.rules-nav-item')];
    const secs = items.map(b => document.getElementById(b.dataset.target)).filter(Boolean);
    _rulesSpy = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (!en.isIntersecting) return;
        items.forEach(b => b.classList.toggle('active', b.dataset.target === en.target.id));
      });
    }, { rootMargin: '-8% 0px -80% 0px', threshold: 0 });
    secs.forEach(s => _rulesSpy.observe(s));
  }

  function jumpRules(id) {
    if (!id) return;
    // A glossary keyword target is "kw-<slug>" (its element is rules-kw-<slug>);
    // everything else is a section id (element rules-sec-<id>).
    const t = id.indexOf('kw-') === 0
      ? document.getElementById('rules-' + id)
      : document.getElementById('rules-sec-' + id);
    if (!t) return;
    t.scrollIntoView({ behavior: 'instant', block: 'start' });
    // A brief highlight so the eye finds the target it jumped to.
    t.classList.remove('rules-hit');
    void t.offsetWidth;
    t.classList.add('rules-hit');
  }

  function filterRules(q) {
    const term = (q || '').trim().toLowerCase();
    document.querySelectorAll('#rules-glossary-list .rules-kw').forEach(card => {
      card.style.display = (!term || (card.dataset.kw || '').includes(term)) ? '' : 'none';
    });
  }

  // Faction files load lazily, so at loadFleets time the famous table is usually
  // not there yet. Mobile marks a famous admiral `type: 'Famous'`, which is enough
  // on its own; an older entry without it waits for the table (the builder runs
  // this again once the faction has loaded). Without shipKey the flagship's cost
  // dropped out of its Tonnage total and an Agency fleet could carry one Heavy
  // too many.
  function backfillFlagshipKeys(f) {
    let changed = false;
    (f && f.admirals || []).forEach(a => {
      if (!a || a.shipKey) return;
      const key = a.admiralId;
      if (!key) return;
      if (a.type !== 'Famous' && !shipDB[f.faction]?.groups?.famous_admirals?.ships?.[key]) return;
      a.shipKey = key;
      a.type = 'Famous';
      changed = true;
    });
    return changed;
  }

  // ── Persistence ──
  function loadFleets() {
    try { fleets = JSON.parse(localStorage.getItem('dfc_fleets') || '[]'); }
    catch { fleets = []; }

    // Migrate legacy single-admiral → admirals array
    let migrated = false;
    fleets.forEach(f => {
      if (!Array.isArray(f.admirals)) {
        f.admirals = f.admiral ? [f.admiral] : [];
        delete f.admiral;
        migrated = true;
      }
    });

    // A famous admiral's flagship is looked up by `shipKey` all through this file,
    // but the mobile app records the same admiral under `admiralId` and leaves
    // shipKey unset. Both hold the same id — famous_admirals.ships is keyed by it
    // — so a fleet that had been through mobile came back here with no flagship:
    // missing from the overview, and missing from the printed sheet. Resolve the
    // id against the famous table (a Generic or Faction admiral's id is not in it,
    // so they are left alone) and fill in what this app reads.
    fleets.forEach(f => { if (backfillFlagshipKeys(f)) migrated = true; });

    // Merge legacy duplicate payload groups (Bioficer Cells) into one group each.
    // Older fleets spawned a separate 1-ship group per copy, which spammed the
    // printout with identical cells; consolidate same-ship payloads into one.
    fleets.forEach(f => {
      if (!Array.isArray(f.battleGroups)) return;
      const firstByKey = {};
      const kept = [];
      f.battleGroups.forEach(g => {
        const s = g.ships && g.ships[0];
        if (s && s.groupCategory === 'payload') {
          if (firstByKey[s.shipKey]) {
            firstByKey[s.shipKey].ships.push(...g.ships);
            migrated = true;
            return; // drop this duplicate group
          }
          firstByKey[s.shipKey] = g;
        }
        kept.push(g);
      });
      f.battleGroups = kept;
    });

    if (migrated) saveFleets();
  }

  function saveFleets() {
    // Stamp updatedAt on whatever actually changed BEFORE writing, so the sync
    // merge can tell a fresh edit from a stale copy. Doing it here rather than at
    // this function's ~48 call sites is the only way to be sure none are missed.
    const changed = window.FleetSync ? FleetSync.stampChanged(fleets) : true;
    localStorage.setItem('dfc_fleets', JSON.stringify(fleets));
    if (changed && window.FleetSync) FleetSync.notifyChanged();
  }

  // ── Collection (models you own) ──────────────────────────────
  // { factionKey: { shipKey: count } }, stored locally (shared schema w/ mobile).
  let collection = {};
  let collectionFaction = 'ucm'; // active faction tab in the Collection view
  let collectionFilterOn = false; // picker "Buildable" filter (only ships you have spare)
  function toggleBuildableFilter() {
    collectionFilterOn = !collectionFilterOn;
    renderShipFilters();
    const fg = shipDB[currentFleet && currentFleet.faction];
    if (fg && fg.groups) renderShipSelectGrid(fg.groups, activeCategory);
  }
  function loadCollection() {
    try { collection = JSON.parse(localStorage.getItem('dfc_collection') || '{}'); }
    catch { collection = {}; }
  }
  function saveCollection() { localStorage.setItem('dfc_collection', JSON.stringify(collection)); }
  // Civilian and mercenary ships any fleet can take are one set of models on the
  // shelf, not one per faction, so they are counted once under `civilian` (the
  // Collection's Civilian Ships tab), whichever fleet asks. Mobile does the same.
  const COLL_FACTIONS = ['ucm', 'phr', 'scourge', 'shaltari', 'resistance', 'bioficer'];
  function collectionBucket(faction, key) {
    if (faction === 'civilian') return 'civilian';
    const fdb = shipDB[faction];
    if (fdb && fdb.groups) {
      for (const cat of CATEGORY_ORDER) {
        const s = fdb.groups[cat] && fdb.groups[cat].ships && fdb.groups[cat].ships[key];
        if (s) return isCivilianShip(key, s) ? 'civilian' : faction;
      }
    }
    return faction;
  }
  // A count recorded before the Civilian Ships tab sat under a faction, maybe
  // under several for the same models. The first read moves the largest across.
  function adoptLegacyCivilian(key) {
    if (collection.civilian && collection.civilian[key] != null) return;
    let n = 0;
    COLL_FACTIONS.forEach(fk => {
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
  // How many of a ship a fleet uses (ships + famous-admiral flagships) — for the
  // picker's owned / in-this-fleet / spare readout.
  function usedInFleet(fleet, key) {
    if (!fleet) return 0;
    let n = 0;
    (fleet.battleGroups || []).forEach(g => (g.ships || []).forEach(s => { if (s.shipKey === key) n++; }));
    (fleet.admirals || []).forEach(a => { if (a.shipKey === key) n++; });
    return n;
  }
  function shipPointsByKey(faction, key) {
    const fdb = shipDB[faction]; if (!fdb || !fdb.groups) return 0;
    for (const cat of CATEGORY_ORDER) { const g = fdb.groups[cat]; if (g && g.ships && g.ships[key]) return g.ships[key].points || 0; }
    return 0;
  }

  function selectCollectionFaction(fk) { collectionFaction = fk; renderCollection(); }
  function collectionAdjust(faction, key, delta) {
    setOwned(faction, key, ownedCount(faction, key) + delta);
    const card = document.querySelector(`.coll-card[data-key="${key}"]`);
    if (card) {
      const n = ownedCount(faction, key);
      const c = card.querySelector('.coll-count'); if (c) c.textContent = n;
      card.classList.toggle('owned', n > 0);
    }
    updateCollectionSummary();
  }
  function renderCollection() {
    const container = document.getElementById('collection-container');
    if (!container) return;
    const tabs = [...COLL_FACTIONS, 'civilian'].map(fk => {
      const lbl = fk === 'civilian' ? UNITS_LABELS.civilian
        : (factionData[fk] && (factionData[fk].shortName || factionData[fk].name)) || fk.toUpperCase();
      return `<button class="coll-fac-tab${fk === collectionFaction ? ' active' : ''}" onclick="App.collectionFaction('${fk}')">${esc(lbl)}</button>`;
    }).join('');
    container.innerHTML = `
      <div class="coll-fac-tabs">${tabs}</div>
      <div class="coll-summary" id="coll-summary"></div>
      <div class="coll-grid" id="coll-grid"><div class="coll-loading">Loading…</div></div>`;
    ensureFactionLoaded(unitsDb(collectionFaction)).then(renderCollectionGrid);
  }
  // A photo of your own model (ShipPhotos, kept in this browser) stands in for
  // the ship art here and on the printed sheet, so the sheet lines up with the
  // models on the table.
  function ownPhoto(faction, key) {
    return (window.ShipPhotos && key) ? (ShipPhotos.get(faction, key) || ShipPhotos.get('civilian', key)) : null;
  }
  const CAMERA_SVG = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5.5h2.5L6 3.5h4l1.5 2H14v7.5H2z"/><circle cx="8" cy="9" r="2.4"/></svg>';
  function collectionArtHtml(fk, key, s) {
    const photo = ownPhoto(fk, key);
    const art = photo || thumbUrl(s.image || shipArtPath(s.name));
    const img = art
      ? `<img class="coll-art${photo ? ' coll-art-photo' : ''}" src="${esc(art)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
      : '<div class="coll-art"></div>';
    const k = escAttr(key);
    return `<div class="coll-art-wrap">
      ${img}
      <button class="coll-photo-btn" title="${photo ? 'Replace your photo' : 'Add a photo of your model'}" aria-label="${photo ? 'Replace your photo of' : 'Add a photo of your'} ${esc(s.name)}" onclick="App.collectionPhoto('${fk}','${k}')">${CAMERA_SVG}</button>
      ${photo ? `<button class="coll-photo-del" title="Remove your photo" aria-label="Remove your photo of ${esc(s.name)}" onclick="App.collectionPhotoRemove('${fk}','${k}')">&times;</button>` : ''}
    </div>`;
  }
  function refreshCollectionArt(fk, key) {
    const card = document.querySelector(`.coll-card[data-key="${CSS.escape(key)}"]`);
    const wrap = card && card.querySelector('.coll-art-wrap');
    const fdb = shipDB[unitsDb(fk)];
    let s = null;
    if (fdb && fdb.groups) CATEGORY_ORDER.forEach(cat => { const g = fdb.groups[cat]; if (!s && g && g.ships && g.ships[key]) s = g.ships[key]; });
    if (wrap && s) wrap.outerHTML = collectionArtHtml(fk, key, s);
  }
  function collectionPhoto(fk, key) {
    if (!window.ShipPhotos) return;
    ShipPhotos.pick(fk, key)
      .then(url => { if (url) refreshCollectionArt(fk, key); })
      .catch(err => showToast(`Photo not saved: ${err && err.message ? err.message : err}`));
  }
  function collectionPhotoRemove(fk, key) {
    if (!window.ShipPhotos) return;
    ShipPhotos.remove(fk, key)
      .then(() => refreshCollectionArt(fk, key))
      .catch(err => showToast(`Photo not removed: ${err && err.message ? err.message : err}`));
  }
  function renderCollectionGrid() {
    const grid = document.getElementById('coll-grid');
    if (!grid) return;
    const fk = collectionFaction;
    const fdb = shipDB[unitsDb(fk)];
    if (!fdb || !fdb.groups) { grid.innerHTML = '<div class="coll-empty">No ships.</div>'; return; }
    const civ = fk === 'civilian';
    CATEGORY_ORDER.forEach(cat => Object.entries((fdb.groups[cat] || {}).ships || {}).forEach(([key, s]) => {
      if (isCivilianShip(key, s)) adoptLegacyCivilian(key);
    }));
    let html = '';
    CATEGORY_ORDER.forEach(cat => {
      const g = fdb.groups[cat];
      if (!g || !g.ships) return;
      const ships = Object.entries(g.ships).filter(([key, s]) => s.type !== 'launch_asset' && isCivilianShip(key, s) === civ);
      if (!ships.length) return;
      html += `<div class="coll-cat">${esc(CATEGORY_LABELS[cat] || cat)}</div><div class="coll-cards">`;
      ships.forEach(([key, s]) => {
        const n = ownedCount(fk, key);
        html += `<div class="coll-card${n > 0 ? ' owned' : ''}" data-key="${esc(key)}">
          ${collectionArtHtml(fk, key, s)}
          <div class="coll-info"><span class="coll-name">${esc(s.name)}</span><span class="coll-pts">${s.points || 0} pts</span></div>
          <div class="coll-step">
            <button class="coll-btn" aria-label="Remove one ${esc(s.name)}" onclick="App.collectionAdjust('${fk}','${esc(key)}',-1)">&minus;</button>
            <span class="coll-count">${n}</span>
            <button class="coll-btn" aria-label="Add one ${esc(s.name)}" onclick="App.collectionAdjust('${fk}','${esc(key)}',1)">+</button>
          </div>
        </div>`;
      });
      html += `</div>`;
    });
    grid.innerHTML = html || '<div class="coll-empty">No ships.</div>';
    updateCollectionSummary();
  }
  function updateCollectionSummary() {
    const el = document.getElementById('coll-summary');
    if (!el) return;
    const fk = collectionFaction;
    const c = collection[fk] || {};
    let total = 0, distinct = 0, pts = 0;
    Object.entries(c).forEach(([key, n]) => { if (n > 0) { distinct++; total += n; pts += shipPointsByKey(unitsDb(fk), key) * n; } });
    el.textContent = total
      ? `${total} model${total !== 1 ? 's' : ''}, ${distinct} distinct, ${pts} pts of ships owned`
      : 'Nothing recorded yet. Punch in what you own below.';
  }

  function uuid() {
    return 'xxxx-xxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16));
  }

  // ── Fleet Sharing (URL encode/decode) ──
  // Unicode-safe base64: btoa/atob only handle Latin1, so fleet/ship names with
  // curly apostrophes, em-dashes or accented characters would throw on share.
  // Round-trip through UTF-8 bytes instead. ASCII-only input produces the same
  // base64 as plain btoa, so previously-shared links still decode.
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
    // Build a minimal representation — only data needed to reconstruct
    const mini = {
      n: fleet.name,
      f: fleet.faction,
      s: fleet.gameSize,
      pl: isCustomMax(fleet) ? fleet.pointsLimit : undefined,
      g: fleet.battleGroups.map(g => ({
        n: g.name,
        sh: g.ships.map(s => {
          const entry = { c: s.groupCategory, k: s.shipKey, p: s.points };
          if (s.loadouts && Object.keys(s.loadouts).length > 0) entry.l = s.loadouts;
          if (s.feature) entry.ft = s.feature;
          if (s.feature2) entry.ft2 = s.feature2;
          if (s.systems && s.systems.length > 0) entry.sy = s.systems;
          return entry;
        })
      }))
    };
    if (fleet.description) mini.d = fleet.description;
    if (fleet.admirals && fleet.admirals.length > 0) {
      mini.as = fleet.admirals.map(adm => {
        const a = { n: adm.name, p: adm.points };
        if (adm.admiralId) a.i = adm.admiralId;
        if (adm.shipKey) a.k = adm.shipKey;
        if (adm.level) a.l = adm.level;
        if (adm.type) a.t = adm.type;
        if (adm.selectedAbilities && adm.selectedAbilities.length) a.sa = adm.selectedAbilities;
        if (adm.assignedGroupId) a.ag = adm.assignedGroupId;
        // A famous admiral's flagship keeps its loadout choice on the admiral, not
        // on a ship entry (Havelock's Drive Refit). Without this the recipient got
        // the default refit at the chosen refit's price. Optional key: older
        // clients ignore it, so shared links stay compatible both ways.
        if (adm.loadouts && Object.keys(adm.loadouts).length) a.lo = adm.loadouts;
        return a;
      });
    }
    if (fleet.spaceStation) {
      mini.ss = { n: fleet.spaceStation.name, c: fleet.spaceStation.cost };
      const sk = fleet.spaceStation.id || fleet.spaceStation.stationKey;
      if (sk) mini.ss.k = sk;
      if (fleet.spaceStation.systems && fleet.spaceStation.systems.length) mini.ss.sy = fleet.spaceStation.systems;
    }
    if (fleet.secondaryObjectives && fleet.secondaryObjectives.length) mini.so = fleet.secondaryObjectives;
    const json = JSON.stringify(mini);
    // base64url encode (no padding, URL-safe chars)
    return b64FromStr(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeFleet(encoded) {
    try {
      // Restore base64 padding and standard chars
      let b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const json = strFromB64(b64);
      const mini = JSON.parse(json);

      const fleet = {
        id: uuid(),
        name: mini.n || 'Shared Fleet',
        description: mini.d || '',
        faction: mini.f,
        gameSize: mini.s || 'clash',
        pointsLimit: Number(mini.pl) > 0 ? Number(mini.pl) : (GAME_SIZES[mini.s] || GAME_SIZES.clash).max,
        maxGroups: maxGroupsFor({ gameSize: mini.s, pointsLimit: Number(mini.pl) > 0 ? Number(mini.pl) : undefined }),
        admirals: [],
        battleGroups: (mini.g || []).map(g => ({
          id: uuid(),
          name: g.n || 'Group',
          ships: (g.sh || []).map(s => ({
            id: uuid(),
            groupCategory: s.c,
            shipKey: s.k,
            points: Number(s.p) || 0,
            loadouts: s.l || {},
            feature: s.ft || undefined,
            feature2: s.ft2 || undefined,
            systems: s.sy || []
          }))
        })),
        spaceStation: null,
        secondaryObjectives: mini.so || [],
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      // Decode space station
      if (mini.ss) {
        fleet.spaceStation = {
          id: mini.ss.k || null,
          name: mini.ss.n,
          cost: Number(mini.ss.c) || 0,
          stationKey: mini.ss.k || null,
          systems: mini.ss.sy || []
        };
      }

      // Decode admirals array (new format) or legacy single admiral
      if (mini.as && mini.as.length > 0) {
        fleet.admirals = mini.as.map(a => ({
          name: a.n,
          points: Number(a.p) || 0,
          // Famous-admiral id: desktop stores `k`, mobile stores `i` — cross-fall-back.
          admiralId: a.i || a.k || null,
          shipKey: a.k || a.i || null,
          level: Math.max(1, parseInt(a.l, 10) || 1),
          type: a.t || 'Generic',
          selectedAbilities: a.sa || [],
          assignedGroupId: a.ag || null,
          loadouts: a.lo || {}
        }));
      } else if (mini.a) {
        fleet.admirals = [{
          name: mini.a.n,
          points: Number(mini.a.p) || 0,
          admiralId: mini.a.i || null,
          shipKey: mini.a.k || null,
          level: Math.max(1, parseInt(mini.a.l, 10) || 1)
        }];
      }

      return fleet;
    } catch (e) {
      console.error('Failed to decode fleet:', e);
      return null;
    }
  }

  function getShareURL(fleet) {
    const encoded = encodeFleet(fleet);
    return `${location.origin}${location.pathname}#share/${encoded}`;
  }

  // ── Fleet CRUD ──
  function openNewFleetModal() {
    document.getElementById('new-fleet-name').value = '';
    document.getElementById('new-fleet-desc').value = '';
    const ptsInput = document.getElementById('new-fleet-points');
    if (ptsInput) ptsInput.value = '';   // floating label; blank = bracket default
    renderFactionPicker();
    renderSizePicker();
    openModal('modal-new-fleet');
    const nameInput = document.getElementById('new-fleet-name');
    setTimeout(() => nameInput.focus(), 200);
    // Enter key creates fleet (from name input only, not desc textarea)
    nameInput.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); createFleet(); }
    };
  }

  const FACTION_ICONS = {
    ucm: 'assets/factions/ucm.webp',
    phr: 'assets/factions/phr.webp',
    scourge: 'assets/factions/scourge.webp',
    shaltari: 'assets/factions/shaltari.webp',
    resistance: 'assets/factions/resistance.webp',
    bioficer: 'assets/factions/bioficer.webp'
  };

  function renderFactionPicker() {
    const container = document.getElementById('faction-picker');
    // 2x3 grid, column order UCM/PHR/RES then SCOURGE/SHALTARI/BIOFICER, so it
    // reads: UCM, SCOURGE / PHR, SHALTARI / RES, BIOFICERS (row-major fill).
    const factions = ['ucm','scourge','phr','shaltari','resistance','bioficer'];
    container.innerHTML = factions.map(key => {
      const name = FACTION_LABELS[key] || (factionData[key] || {}).name || key.toUpperCase();
      const icon = FACTION_ICONS[key]
        ? `<img src="${FACTION_ICONS[key]}" alt="" style="width:20px;height:20px;object-fit:contain;flex-shrink:0">`
        : `<span style="width:20px;height:20px;border-radius:2px;background:${FACTION_COLORS[key]};flex-shrink:0;display:block"></span>`;
      return `<button type="button" class="btn btn-outline faction-pick-btn" data-faction="${key}"
        onclick="App.selectFaction('${key}')"
        style="position:relative;overflow:hidden">
        ${icon}
        <span>${name}</span>
        <svg class="gold-frame" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><rect x="1" y="1" width="98" height="98" pathLength="100" vector-effect="non-scaling-stroke"/></svg>
      </button>`;
    }).join('');
    // Descriptor line beneath the picker (new-recruit onboarding)
    let desc = document.getElementById('faction-pick-desc');
    if (!desc) {
      desc = document.createElement('div');
      desc.id = 'faction-pick-desc';
      desc.className = 'faction-pick-desc';
      container.insertAdjacentElement('afterend', desc);
    }
    desc.textContent = '';
  }

  function selectFaction(key) {
    // Selection cue is the gold frame only (data-selected drives it); the button
    // keeps its outline look, no navy fill.
    document.querySelectorAll('.faction-pick-btn').forEach(btn => {
      delete btn.dataset.selected;
    });
    const btn = document.querySelector(`.faction-pick-btn[data-faction="${key}"]`);
    if (btn) btn.dataset.selected = 'true';
    const desc = document.getElementById('faction-pick-desc');
    if (desc) desc.textContent = '';
  }

  function renderSizePicker() {
    const container = document.getElementById('size-picker');
    // Compact cards in a 2x2 grid so the whole New Fleet modal fits with no scroll.
    container.innerHTML = Object.entries(GAME_SIZES).map(([key, size]) => {
      const lines = gameSizeLines(size);
      return `
      <div class="game-size-option ${key === 'clash' ? 'selected' : ''}" data-size="${key}" onclick="App.selectGameSize('${key}')">
        <input type="radio" name="game-size" value="${key}" style="display:none" ${key === 'clash' ? 'checked' : ''}>
        <div class="game-size-info">
          <div class="game-size-name">${size.label}</div>
          <div class="game-size-details">${lines[0]}</div>
          <div class="game-size-details game-size-sub">${lines[1]}, ${lines[2]}</div>
        </div>
      </div>`;
    }).join('');
  }

  function selectGameSize(key) {
    document.querySelectorAll('.game-size-option').forEach(opt => {
      opt.classList.remove('selected');
      const radio = opt.querySelector('input[type="radio"]');
      if (radio) radio.checked = false;
    });
    const selected = document.querySelector(`.game-size-option[data-size="${key}"]`);
    if (selected) {
      selected.classList.add('selected');
      const radio = selected.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
    }
  }

  function openGameSizeChanger() {
    if (!currentFleet) return;
    // Remove any existing popover
    const existing = document.getElementById('game-size-popover');
    if (existing) { existing.remove(); return; }

    const popover = document.createElement('div');
    popover.id = 'game-size-popover';
    popover.className = 'game-size-popover';
    popover.innerHTML = Object.entries(GAME_SIZES).map(([key, size]) => {
      const active = key === currentFleet.gameSize ? ' active' : '';
      const lines = gameSizeLines(size);
      const bars = gameSizeBlocks(key);
      return `<button class="game-size-popover-item${active}" onclick="App.applyGameSize('${key}')">
        <div class="game-size-visual">${bars}</div>
        <div>
          <span class="game-size-popover-name">${size.label}</span>
          <span class="game-size-popover-desc">${lines[0]}, ${lines[1]}</span>
        </div>
      </button>`;
    }).join('') + `
      <div class="game-size-custom">
        <label class="game-size-custom-label" for="gs-custom-pts">Custom points limit</label>
        <div class="game-size-custom-row">
          <input id="gs-custom-pts" type="number" min="1" step="50" inputmode="numeric"
            class="game-size-custom-input" placeholder="${bracketMax(currentFleet)}"
            value="${isCustomMax(currentFleet) ? currentFleet.pointsLimit : ''}"
            onclick="event.stopPropagation()" oninput="App.setCustomMax(this.value)">
          <span class="game-size-custom-unit">pts</span>
        </div>
        <span class="game-size-custom-hint">e.g. 1500. Overrides the bracket cap; blank uses the bracket default</span>
      </div>`;

    // Position near the badge
    const badge = document.getElementById('builder-fleet-size');
    const rect = badge.getBoundingClientRect();
    popover.style.position = 'fixed';
    popover.style.top = (rect.bottom + 4) + 'px';
    popover.style.left = rect.left + 'px';
    document.body.appendChild(popover);

    // Dismiss on click outside
    function dismiss(e) {
      if (!popover.contains(e.target) && e.target !== badge) {
        popover.remove();
        document.removeEventListener('click', dismiss, true);
      }
    }
    setTimeout(() => document.addEventListener('click', dismiss, true), 10);
  }

  function applyGameSize(key) {
    if (!currentFleet) return;
    currentFleet.gameSize = key;
    const sizeInfo = GAME_SIZES[key];
    currentFleet.pointsLimit = sizeInfo.max;
    currentFleet.maxGroups = maxGroupsFor(currentFleet);
    saveFleets();

    // Remove popover
    const popover = document.getElementById('game-size-popover');
    if (popover) popover.remove();

    renderBuilder();
    showToast(`Game size changed to ${sizeInfo.label}`);
  }

  function createFleet() {
    const selectedFaction = document.querySelector('.faction-pick-btn[data-selected="true"]');
    if (!selectedFaction) return;
    const faction = selectedFaction.dataset.faction;

    const sizeRadio = document.querySelector('input[name="game-size"]:checked');
    const gameSize = sizeRadio ? sizeRadio.value : 'clash';
    const sizeInfo = GAME_SIZES[gameSize];

    // Fleet names start blank by design (naming UX to be revisited); no auto-default.
    const name = document.getElementById('new-fleet-name').value.trim();

    // Optional custom points limit (e.g. a 1500-pt Clash). Blank = bracket max.
    const ptsRaw = (document.getElementById('new-fleet-points') || {}).value;
    const customPts = ptsRaw ? parseInt(ptsRaw, 10) : NaN;
    const pointsLimit = (!isNaN(customPts) && customPts > 0) ? customPts : sizeInfo.max;

    const fleet = {
      id: uuid(),
      name,
      description: document.getElementById('new-fleet-desc').value.trim(),
      faction,
      gameSize,
      pointsLimit,
      maxGroups: maxGroupsFor({ gameSize, pointsLimit }),
      admirals: [],
      battleGroups: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    fleets.push(fleet);
    saveFleets();
    closeModal('modal-new-fleet');
    navigate('builder', fleet.id);
  }

  // "Surprise me" — generate a random, roughly-legal fleet that fills out the
  // points budget: a spread of ships across tonnages (respecting each ship's
  // group size, Unique/Rare limits, the colossal cap and max battlegroups), plus
  // a faction admiral with random abilities and, often, a space station. Honours
  // a faction picked in the modal; otherwise picks one at random. NOTE: this is a
  // fun starting point, not validated against full battlegroup-composition rules.
  async function generateRandomFleet() {
    const factions = ['ucm', 'phr', 'scourge', 'shaltari', 'resistance', 'bioficer'];
    const sel = document.querySelector('.faction-pick-btn[data-selected="true"]');
    const faction = (sel && sel.dataset.faction) || factions[Math.floor(Math.random() * factions.length)];
    const btn = document.getElementById('btn-random-fleet');
    if (btn) { btn.disabled = true; btn.textContent = 'Rolling…'; }
    await ensureFactionLoaded(faction);
    const fdb = shipDB[faction];
    if (!fdb || !fdb.groups) { if (btn) { btn.disabled = false; btn.textContent = 'Surprise me'; } return; }

    const rng = n => Math.floor(Math.random() * n);
    const pick = a => a[rng(a.length)];
    const sizeKey = pick(['skirmish', 'clash', 'battle']);
    const sizeInfo = GAME_SIZES[sizeKey];
    const limit = sizeInfo.max;

    const pools = {};
    ['light', 'medium', 'heavy', 'colossal'].forEach(c => {
      const g = fdb.groups[c];
      pools[c] = (g && g.ships) ? Object.entries(g.ships).map(([key, s]) => ({ key, s })) : [];
    });

    const battleGroups = [];
    let pts = 0, colossalUsed = 0, rareUsed = 0;
    const uniqueUsed = new Set();
    const rareCap = Math.max(1, Math.floor(limit / 1000) + 1);
    const weighted = ['light', 'light', 'light', 'medium', 'medium', 'medium', 'heavy', 'heavy'];
    let guard = 0;
    const genGroupCap = maxGroupsFor({ gameSize: sizeKey, pointsLimit: limit });
    while (pts < limit * 0.9 && battleGroups.length < genGroupCap && guard++ < 500) {
      let cat = pick(weighted);
      if (Math.random() < 0.07 && colossalUsed < sizeInfo.colossalMax && pools.colossal.length) cat = 'colossal';
      const pool = pools[cat];
      if (!pool || !pool.length) continue;
      const { key, s } = pick(pool);
      if (!s || !s.points) continue;
      if (s.isUnique && uniqueUsed.has(key)) continue;
      if (s.isRare && rareUsed >= rareCap) continue;
      if (cat === 'colossal' && colossalUsed >= sizeInfo.colossalMax) continue;
      const gmin = s.groupMin || 1, gmax = s.groupMax || 1;
      let qty = gmin + rng(gmax - gmin + 1);
      const loadouts = {}; let loCost = 0;
      (s.loadoutOptions || []).forEach((lo, i) => { loadouts[i] = 0; loCost += lo.options[0]?.cost || 0; });
      const per = (s.points || 0) + loCost;
      if (pts + per * qty > limit) { if (pts + per * gmin > limit) continue; qty = gmin; }
      const ships = Array.from({ length: qty }, () => ({ id: uuid(), shipKey: key, groupCategory: cat, points: per, loadouts: { ...loadouts } }));
      battleGroups.push({ id: uuid(), name: s.name, ships });
      pts += per * qty;
      if (s.isUnique) uniqueUsed.add(key);
      if (s.isRare) rareUsed++;
      if (cat === 'colossal') colossalUsed++;
    }
    if (!battleGroups.length) { if (btn) { btn.disabled = false; btn.textContent = 'Surprise me'; } return; }

    // Faction admiral (level within the bracket cap, affordable) with random abilities.
    const admirals = [];
    const admPool = (fdb.admirals || []).filter(a => !a.isFamous && (a.level || 1) <= sizeInfo.maxAdmiralLevel && (a.cost || 0) <= (limit - pts));
    if (admPool.length) {
      const a = pick(admPool);
      const admObj = { admiralId: a.id, name: a.name, points: a.cost || 0, level: a.level || 1, type: 'Faction', selectedAbilities: [] };
      // Inline the Abilities-Table pick (getAdmiralAbilityInfo needs currentFleet,
      // which isn't set yet during generation).
      const table = fdb.abilitiesTable || [];
      const picks = a.abilityPicks || 1;
      if (table.length) admObj.selectedAbilities = [...table].sort(() => Math.random() - 0.5).slice(0, Math.min(picks, table.length)).map(t => t.name);
      admirals.push(admObj);
      pts += a.cost || 0;
    }

    // Space station, sometimes, if there's budget.
    let spaceStation = null;
    const stations = fdb.spaceStations || [];
    if (stations.length && Math.random() < 0.6) {
      const st = pick(stations);
      if ((st.cost || 0) <= (limit - pts)) {
        spaceStation = { name: st.name, cost: st.cost || 0, stats: st.stats, weapons: st.weapons, specialRules: st.specialRules, systems: [] };
      }
    }

    const fleet = {
      id: uuid(), name: '', description: '', faction, gameSize: sizeKey,
      pointsLimit: limit, maxGroups: sizeInfo.groups,
      admirals, battleGroups, spaceStation,
      createdAt: Date.now(), updatedAt: Date.now()
    };
    fleets.push(fleet);
    saveFleets();
    if (btn) { btn.disabled = false; btn.textContent = 'Surprise me'; }
    closeModal('modal-new-fleet');
    navigate('builder', fleet.id);
  }

  // Fleet-card overflow (⋮) menu — toggle the inline options menu, closing on
  // outside click. Duplicate/Delete re-render the list so the menu clears.
  function toggleFleetCardMenu(ev, btn) {
    ev.stopPropagation();
    const wrap = btn.closest('.fleet-card-menu-wrap');
    if (!wrap) return;
    const isOpen = wrap.classList.contains('open');
    document.querySelectorAll('.fleet-card-menu-wrap.open').forEach(w => w.classList.remove('open'));
    if (!isOpen) {
      wrap.classList.add('open');
      const close = (e) => {
        if (!wrap.contains(e.target)) { wrap.classList.remove('open'); document.removeEventListener('click', close, true); }
      };
      setTimeout(() => document.addEventListener('click', close, true), 0);
    }
  }

  function deleteFleet(id) {
    const fleet = fleets.find(f => f.id === id);
    if (!fleet) return;
    confirmAction(`Delete "${fleet.name}"?`, 'This cannot be undone.', () => {
      fleets = fleets.filter(f => f.id !== id);
      // Tombstone first: without it the next sync would helpfully restore the
      // fleet the user just deleted, from another device's copy.
      if (window.FleetSync) FleetSync.recordDeleted(id);
      saveFleets();
      if (currentFleet && currentFleet.id === id) currentFleet = null;
      renderFleetList();
    });
  }

  function duplicateFleet(id) {
    const src = fleets.find(f => f.id === id);
    if (!src) return;
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = uuid();
    copy.name = src.name + ' (copy)';
    copy.createdAt = Date.now();
    copy.updatedAt = Date.now();
    copy.battleGroups.forEach(g => { g.id = uuid(); g.ships.forEach(s => { s.id = uuid(); }); });
    if (copy.admirals) copy.admirals.forEach(a => { a.id = uuid(); });
    fleets.push(copy);
    saveFleets();
    renderFleetList();
    showToast(`Duplicated "${src.name}"`);
  }

  function sortFleetList(mode) {
    fleetSortMode = mode;
    document.querySelectorAll('.fleet-sort-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.sort === mode);
    });
    renderFleetList();
  }

  // ── Fleet List View ──
  function renderFleetList() {
    const grid = document.getElementById('fleet-grid');
    const sortBar = document.getElementById('fleet-sort-bar');
    if (sortBar) sortBar.style.display = fleets.length > 1 ? '' : 'none';

    // Sort fleets before rendering
    const sortedFleets = [...fleets];
    if (fleetSortMode === 'name') {
      sortedFleets.sort((a, b) => a.name.localeCompare(b.name));
    } else if (fleetSortMode === 'faction') {
      sortedFleets.sort((a, b) => a.faction.localeCompare(b.faction) || a.name.localeCompare(b.name));
    } else if (fleetSortMode === 'points') {
      sortedFleets.sort((a, b) => calcFleetPoints(b) - calcFleetPoints(a));
    } else {
      sortedFleets.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }

    const cards = sortedFleets.map(f => {
      const pts = calcFleetPoints(f);
      const sizeInfo = GAME_SIZES[f.gameSize] || GAME_SIZES.clash;
      const fName = (factionData[f.faction] || {}).name || f.faction.toUpperCase();
      const shipCount = f.battleGroups.reduce((t, g) => t + g.ships.length, 0);
      const admCount = (f.admirals || []).length;
      const updated = f.updatedAt ? new Date(f.updatedAt) : null;
      const timeAgo = updated ? formatTimeAgo(updated) : '';
      const warnings = validateFleet(f);
      const errorCount = warnings.filter(w => w.type === 'error').length;
      const warnCount = warnings.filter(w => w.type === 'warn').length;
      const limit = effMax(f);
      const pctFill = limit === 99999 ? 0 : Math.min((pts / limit) * 100, 100);
      const barClass = pts > limit ? 'fleet-card-bar-over' : pctFill > 85 ? 'fleet-card-bar-near' : '';
      const validationBadge = '';  // issue counts are not shown on fleet cards
      const fIcon = FACTION_ICONS[f.faction];
      return `
      <div class="fleet-card card-deco" onclick="App.navigate('builder','${f.id}')">
        <div class="fleet-card-header">
          <div class="flex items-center gap-xs">
            ${fIcon ? `<img src="${fIcon}" alt="" class="fleet-card-faction-icon">` : ''}
            <span class="badge badge-navy">${fName}</span>
          </div>
          <div class="fleet-card-menu-wrap" onclick="event.stopPropagation()">
            <button class="fleet-card-menu-btn" aria-label="Fleet options" aria-haspopup="true" onclick="App.toggleFleetCardMenu(event, this)"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="8" cy="3" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="8" cy="13" r="1.4"/></svg></button>
            <div class="fleet-card-menu" role="menu">
              <button role="menuitem" onclick="App.duplicateFleet('${f.id}')"><svg width="14" height="14" viewBox="0 0 16 16"><g fill="currentColor"><path d="M4 9a3 3 0 0 0 3 3h4v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1z"/><path d="M13 1a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2zM9 5H7v2h2v2h2V7h2V5h-2V3H9z"/></g></svg> Duplicate</button>
              <button role="menuitem" class="danger" onclick="App.deleteFleet('${f.id}')"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h12M5 4V2h6v2M6 7v5M10 7v5"/><path d="M3 4l1 10h8l1-10"/></svg> Delete</button>
            </div>
          </div>
        </div>
        <div class="fleet-card-name">${esc(f.name)}</div>
        ${f.description ? `<div class="text-caption" style="line-height:1.4">${esc(f.description)}</div>` : ''}
        <div class="fleet-card-points-row">
          <span class="fleet-card-points">${pts} <span class="fleet-card-pts-label">/ ${limit === 99999 ? '∞' : limit} pts</span></span>
          <span class="text-caption">${sizeInfo.label}, ${f.battleGroups.length} group${f.battleGroups.length !== 1 ? 's' : ''}${admCount > 0 ? `, ${admCount} admiral${admCount !== 1 ? 's' : ''}` : ''}${f.spaceStation ? `, ${esc(f.spaceStation.name).replace(' Space Station','')}` : ''}</span>
        </div>
        <div class="fleet-card-bar"><div class="fleet-card-bar-fill ${barClass}" style="width:${pctFill}%"></div></div>
        ${renderFleetCardComp(f)}
        ${timeAgo ? `<div class="fleet-card-time text-caption">${timeAgo}</div>` : ''}
      </div>`;
    }).join('');

    const newCard = `
      <div class="fleet-card fleet-card-new" onclick="App.openNewFleetModal()">
        <div class="fleet-card-new-icon"><svg width="24" height="24" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg></div>
        <div style="font-family:var(--font-display);font-weight:var(--weight-semibold);font-size:var(--text-md)">Create New Fleet</div>
        <div class="text-caption">New Fleet</div>
      </div>`;

    if (fleets.length === 0) {
      grid.innerHTML = `
        <div class="fleet-list-empty">
          <h2 class="fleet-list-empty-title">No fleets yet</h2>
          <button class="btn btn-primary" style="margin-top:var(--sp-lg)" onclick="App.openNewFleetModal()"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg> New Fleet</button>
        </div>`;
    } else {
      grid.innerHTML = cards + newCard;
    }
  }

  let activeFleetTab = 'my';
  function showFleetTab(tab) {
    activeFleetTab = tab;
    const myTab = document.getElementById('tab-my-fleets');
    const fpTab = document.getElementById('tab-fastplay');
    const colTab = document.getElementById('tab-collection');
    const grid = document.getElementById('fleet-grid');
    const sortBar = document.getElementById('fleet-sort-bar');
    const fpContainer = document.getElementById('fastplay-container');
    const colContainer = document.getElementById('collection-container');
    const actions = document.getElementById('fleet-actions');

    [myTab, fpTab, colTab].forEach(t => t && t.classList.remove('active'));
    grid.classList.add('hidden'); sortBar.classList.add('hidden');
    fpContainer.classList.add('hidden');
    if (colContainer) colContainer.classList.add('hidden');

    if (tab === 'fastplay') {
      if (fpTab) fpTab.classList.add('active');
      fpContainer.classList.remove('hidden');
      if (actions) actions.style.display = 'none';
      renderFastplayFleets();
    } else if (tab === 'collection') {
      if (colTab) colTab.classList.add('active');
      if (colContainer) colContainer.classList.remove('hidden');
      if (actions) actions.style.display = 'none';
      renderCollection();
    } else {
      if (myTab) myTab.classList.add('active');
      grid.classList.remove('hidden'); sortBar.classList.remove('hidden');
      if (actions) actions.style.display = '';
    }
  }

  function renderFastplayFleets() {
    const container = document.getElementById('fastplay-container');
    if (!container) return;

    const factionKeys = ['ucm','phr','scourge','shaltari','bioficer','resistance'];
    const cards = factionKeys.map(fk => {
      const label = FACTION_LABELS[fk] || fk.toUpperCase();
      const fIcon = FACTION_ICONS[fk];
      const spec = fastplaySpecs.find(s => s.faction === fk);
      if (!spec) return '';
      const shipList = spec.groups.map(e => esc(Array.isArray(e) ? e[1] : (e.name || e.ship))).join(', ');
      return `<button class="fastplay-faction-btn" onclick="App.loadFastplayFaction('${fk}')">
        ${fIcon ? `<img src="${fIcon}" alt="" style="width:20px;height:20px;object-fit:contain">` : ''}
        <div style="text-align:left;flex:1">
          <div style="font-weight:var(--weight-semibold)">${label}</div>
          <div style="font-size:var(--text-xs);color:var(--ink-muted);font-weight:var(--weight-normal)">${shipList}</div>
        </div>
      </button>`;
    }).join('');

    container.innerHTML = `<div class="fastplay-grid">${cards}</div>`;
  }

  function loadFastplayFaction(fk) {
    ensureFactionLoaded(fk).then(() => {
      const spec = fastplaySpecs.find(s => s.faction === fk);
      if (!spec) return;
      const battleGroups = [];
      spec.groups.forEach(entry => {
        const g = makeGroupFromEntry(fk, entry);
        if (g) battleGroups.push(g);
      });
      if (battleGroups.length === 0) return;
      const gs = GAME_SIZES[spec.size || 'skirmish'] || GAME_SIZES.skirmish;
      const fleet = {
        id: uuid(), name: spec.name,
        faction: fk, gameSize: spec.size || 'skirmish', pointsLimit: gs.max, maxGroups: gs.groups,
        admirals: [], battleGroups, spaceStation: null,
        createdAt: Date.now(), updatedAt: Date.now()
      };
      fleets.push(fleet);
      saveFleets();
      navigate('builder', fleet.id);
    });
  }

  function loadSingleFastplay(factionKey) {
    ensureFactionLoaded(factionKey).then(() => {
      const spec = fastplaySpecs.find(s => s.faction === factionKey);
      if (!spec) return;
      const battleGroups = [];
      spec.groups.forEach(entry => {
        const g = makeGroupFromEntry(factionKey, entry);
        if (g) battleGroups.push(g);
      });
      if (battleGroups.length === 0) return;
      const gs = GAME_SIZES[spec.size || 'skirmish'] || GAME_SIZES.skirmish;
      fleets.push({
        id: uuid(), name: spec.name,
        faction: factionKey, gameSize: spec.size || 'skirmish', pointsLimit: gs.max, maxGroups: gs.groups,
        admirals: [], battleGroups, spaceStation: null,
        createdAt: Date.now(), updatedAt: Date.now()
      });
      saveFleets();
      showFleetTab('my');
      renderFleetList();
      showToast(`${FACTION_LABELS[factionKey]} Fast Play fleet added`);
    });
  }

  // Mini composition strip for fleet cards
  function renderFleetCardComp(f) {
    if (f.battleGroups.length === 0) return '';
    const catColors = { light: '#5b9bd5', medium: '#3e9945', heavy: '#d98c1f', colossal: '#c43c2f', payload: '#6a4c9c' };
    // Collect unique ship names with art paths (deduplicated)
    const seen = new Set();
    const shipPreviews = [];
    f.battleGroups.forEach(g => {
      if (g.ships.length === 0) return;
      const s = g.ships[0];
      const key = `${s.groupCategory}:${s.shipKey}`;
      if (seen.has(key)) return;
      seen.add(key);
      const db = findShipInDB(f.faction, s.groupCategory, s.shipKey);
      if (db) {
        const art = shipArtPath(db.name);
        if (art) shipPreviews.push({ art, name: db.name, cat: s.groupCategory });
      }
    });
    if (shipPreviews.length === 0) return '';
    const maxShow = 5;
    const shown = shipPreviews.slice(0, maxShow);
    const overflow = shipPreviews.length - maxShow;
    const thumbs = shown.map(sp =>
      `<div class="fleet-card-thumb" style="border-color:${catColors[sp.cat] || '#999'}" title="${esc(sp.name)}"><img src="${sp.art}" alt="" loading="lazy"></div>`
    ).join('');
    return `<div class="fleet-card-comp">${thumbs}${overflow > 0 ? `<span class="fleet-card-thumb-more">+${overflow}</span>` : ''}</div>`;
  }

  // ── Ship Lookup Helpers ──
  function findShipKey(factionKey, category, namePart) {
    const faction = shipDB[factionKey];
    if (!faction || !faction.groups || !faction.groups[category]) return null;
    const ships = faction.groups[category].ships;
    const lc = namePart.toLowerCase();
    let substringMatch = null;
    for (const [key, ship] of Object.entries(ships)) {
      const sn = ship.name.toLowerCase();
      if (sn === lc || sn === lc + 's') return { key, ship };
      if (!substringMatch && sn.startsWith(lc)) substringMatch = { key, ship };
      if (!substringMatch && sn.includes(lc)) substringMatch = { key, ship };
    }
    return substringMatch;
  }

  // A fastplay group entry is either the legacy [category, name, qty] tuple OR an
  // object {cat, ship, qty, name, systems} — the object form names the group and
  // pre-selects modular systems (Resistance fastplay ships ship WITH modules chosen).
  function makeGroupFromEntry(factionKey, entry) {
    const f = Array.isArray(entry)
      ? { cat: entry[0], ship: entry[1], qty: entry[2], name: null, systems: null }
      : { cat: entry.cat, ship: entry.ship, qty: entry.qty || 1, name: entry.name || null, systems: entry.systems || null };
    const found = findShipKey(factionKey, f.cat, f.ship);
    if (!found) return null;
    const { key, ship: dbShip } = found;
    const ships = [];
    for (let i = 0; i < f.qty; i++) {
      const loadouts = {};
      if (dbShip.loadoutOptions && dbShip.loadoutOptions.length > 0) {
        dbShip.loadoutOptions.forEach((lo, loIdx) => { loadouts[loIdx] = 0; });
      }
      const bs = { id: uuid(), shipKey: key, groupCategory: f.cat, points: dbShip.points || 0, loadouts };
      if (f.systems && f.systems.length) bs.systems = f.systems.slice();
      bs.points = recalcShipPoints(bs, dbShip, factionKey);
      ships.push(bs);
    }
    return { id: uuid(), name: f.name || dbShip.name, ships };
  }

  // On a fresh first run, drop the six Fast Play fleets straight into "My Fleets"
  // so there's something to open immediately. Guarded by a one-time flag, and only
  // when the user has no fleets yet (never clobbers an existing collection).
  function seedFastplayFleetsIfFirstRun() {
    if (localStorage.getItem('dfc_fastplay_seeded_v1') === '1') return;
    localStorage.setItem('dfc_fastplay_seeded_v1', '1');
    if (fleets.length > 0) return;
    Promise.all(fastplaySpecs.map(s => ensureFactionLoaded(s.faction))).then(() => {
      fastplaySpecs.forEach(spec => {
        if (!shipDB[spec.faction]) return;
        const battleGroups = [];
        spec.groups.forEach(entry => { const g = makeGroupFromEntry(spec.faction, entry); if (g) battleGroups.push(g); });
        if (!battleGroups.length) return;
        const gs = GAME_SIZES[spec.size || 'skirmish'] || GAME_SIZES.skirmish;
        fleets.push({
          id: uuid(), name: spec.name, faction: spec.faction,
          gameSize: spec.size || 'skirmish', pointsLimit: gs.max, maxGroups: gs.groups,
          admirals: [], battleGroups, spaceStation: null,
          createdAt: Date.now(), updatedAt: Date.now()
        });
      });
      saveFleets();
      const onFleets = !location.hash || location.hash.startsWith('#fleets') || location.hash === '#';
      if (onFleets && typeof renderFleetList === 'function') renderFleetList();
    });
  }

  // ── Demo Fleets ──
  function loadDemoFleets() {
    if (fleets.some(f => f.name.includes('Demo'))) {
      showToast('Demo fleets already loaded');
      return;
    }

    const demoSpecs = fastplaySpecs;

    let loaded = 0;
    const loadPromises = demoSpecs.map(spec => ensureFactionLoaded(spec.faction));
    Promise.all(loadPromises).then(() => {
      demoSpecs.forEach(spec => {
        if (!shipDB[spec.faction]) return;
        const battleGroups = [];
        spec.groups.forEach(entry => {
          const g = makeGroupFromEntry(spec.faction, entry);
          if (g) battleGroups.push(g);
        });
        if (battleGroups.length === 0) return;

        const gs = GAME_SIZES[spec.size || 'skirmish'] || GAME_SIZES.skirmish;
        fleets.push({
          id: uuid(), name: spec.name,
          faction: spec.faction, gameSize: spec.size || 'skirmish', pointsLimit: gs.max, maxGroups: gs.groups,
          admirals: [], battleGroups, spaceStation: null,
          createdAt: Date.now() - (5 - loaded) * 60000, updatedAt: Date.now() - (5 - loaded) * 60000
        });
        loaded++;
      });

      saveFleets();
      renderFleetList();
      showToast(`${loaded} demo fleet${loaded !== 1 ? 's' : ''} loaded!`);
    });
  }

  // ── Render Batching ──
  // Coalesce render calls within a frame: multiple mutations in one tick
  // (e.g. updatePoints + nav + panels) collapse into a single paint, and
  // duplicate render functions are deduped by reference.
  let _renderQueue = new Set();
  let _renderPending = false;
  function scheduleRender(...fns) {
    fns.forEach(fn => _renderQueue.add(fn));
    if (_renderPending) return;
    _renderPending = true;
    // Microtask, not requestAnimationFrame: it still coalesces a burst of
    // mutations from one handler into a single render, but always fires —
    // rAF is throttled/paused in background tabs, which would freeze the UI.
    queueMicrotask(() => {
      const queued = Array.from(_renderQueue);
      _renderQueue.clear();
      _renderPending = false;
      queued.forEach(fn => { try { fn(); } catch(e) { console.error('Render error:', e); } });
    });
  }

  // ── Builder View ──
  // Drop feature picks a ship cannot hold: a non-carrier, or a second slot on a
  // one-slot carrier. Before v531 the Genitor Tower showed the carrier picker,
  // and a pick made there kept adding its points. Needs the faction loaded, so
  // it runs when the builder opens rather than in loadFleets.
  function dropStrayFeatures(fleet) {
    let changed = false;
    (fleet.battleGroups || []).forEach(g => (g.ships || []).forEach(s => {
      if (!FEATURE_SLOT_KEYS.some(k => s[k])) return;
      const db = findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
      if (!db) return;
      const slots = isFeatureCarrier(db) ? featureSlotCount(db) : 0;
      const stray = FEATURE_SLOT_KEYS.filter((k, i) => i >= slots && s[k]);
      if (!stray.length) return;
      stray.forEach(k => delete s[k]);
      s.points = recalcShipPoints(s, db, fleet.faction);
      changed = true;
    }));
    return changed;
  }

  function renderBuilder() {
    if (!currentFleet) return;
    const f = currentFleet;
    if (dropStrayFeatures(f)) saveFleets();
    const sizeInfo = GAME_SIZES[f.gameSize] || GAME_SIZES.clash;
    const fName = (factionData[f.faction] || {}).name || f.faction.toUpperCase();

    const nameEl = document.getElementById('builder-fleet-name');
    nameEl.textContent = f.name;
    nameEl.title = 'Click to rename fleet';
    nameEl.style.cursor = 'pointer';
    nameEl.onclick = () => editFleetName();
    document.getElementById('builder-fleet-faction').textContent = fName;
    const sizeEl = document.getElementById('builder-fleet-size');
    sizeEl.textContent = sizeInfo.label;
    sizeEl.style.cursor = 'pointer';
    sizeEl.title = 'Click to change game size';
    sizeEl.onclick = () => App.openGameSizeChanger();

    // Game size summary beneath the badge
    const sizeDetail = document.getElementById('game-size-detail');
    if (sizeDetail) {
      // One line per rule (rulebook Section 4.2), stacked.
      sizeDetail.innerHTML = gameSizeLines(sizeInfo).map(l => `<div>${l}</div>`).join('');
    }

    const panel = document.getElementById('fleet-info-panel');
    panel.closest('[id="view-builder"]').dataset.faction = f.faction;

    // Default to fleet overview (no group selected)
    if (!activeGroupId) {
      activeGroupId = null;
    }

    updatePoints();
    renderAdmiralSlot();
    renderStationSlot();
    renderGroupsNav();
    renderActiveGroup();
  }

  // Command Ship-X (rulebook p.36): "Increase the Level of any Admiral assigned to
  // this Ship by X." So the bonus belongs to the ONE admiral aboard that hull, not
  // to the fleet: it is read from the group the admiral is assigned to, and a
  // second admiral on a second Command Ship earns their own.
  //
  // A Famous admiral is aboard their own flagship, which is not one of the fleet's
  // battlegroups -- it hangs off the admiral entry. Reading only the battlegroups
  // meant Magellan (Level 3, in a Command Ship-2 Coloniser) and "Granite" Halsey
  // both showed their base Level with no bonus at all.
  function commandShipValue(db) {
    const m = String((db && db.special) || '').match(/Command Ship-(\d+)/i);
    return m ? parseInt(m[1], 10) : 0;
  }

  function commandShipBonusFor(f, admiral) {
    if (!f || !admiral) return 0;
    if (admiral.type === 'Famous' && admiral.shipKey) {
      return commandShipValue(findShipInDB(f.faction, 'famous_admirals', admiral.shipKey));
    }
    if (!admiral.assignedGroupId) return 0;
    const g = (f.battleGroups || []).find(x => x.id === admiral.assignedGroupId);
    const s = g && g.ships && g.ships[0];
    if (!s) return 0;
    return commandShipValue(findShipInDB(f.faction, s.groupCategory, s.shipKey));
  }

  // An admiral's Level after the Command Ship they are aboard, which is the Level
  // the game actually uses (AP per turn, and the Level printed on the sheet).
  function admiralEffectiveLevel(f, admiral) {
    return (admiral.level || 0) + commandShipBonusFor(f, admiral);
  }

  function updatePoints() {
    const f = currentFleet;
    if (!f) return;
    const pts = calcFleetPoints(f);
    const sizeInfo = GAME_SIZES[f.gameSize] || GAME_SIZES.clash;
    const limit = effMax(f);
    const pct = Math.min((pts / limit) * 100, 100);

    document.getElementById('points-current').textContent = pts;
    document.getElementById('points-limit').textContent = limit === 99999 ? '∞' : limit;
    const remainEl = document.getElementById('points-remaining');
    if (remainEl && limit !== 99999) {
      const rem = limit - pts;
      remainEl.textContent = rem >= 0 ? `${rem} left` : `${Math.abs(rem)} over`;
      remainEl.className = 'points-remaining' + (rem < 0 ? ' points-over' : '');
    }

    const fill = document.getElementById('points-fill');
    fill.style.width = limit === 99999 ? '0%' : pct + '%';
    fill.className = 'points-fill' + (pts > limit ? ' over-budget' : pct > 85 ? ' near-limit' : '');

    const groupCount = countableGroups(f).length;
    const gcEl = document.getElementById('groups-count');
    if (gcEl) gcEl.textContent = `${groupCount} / ${maxGroupsFor(f)} groups`;
    const glEl = document.getElementById('groups-limit');
    if (glEl) glEl.textContent = '';

    // AP/turn, per rulebook 6.1 Ability Point Generation: "Players generate one
    // Ability Point plus an amount equal to their Admiral's Level." With several
    // Admirals only the highest-level one counts (4.2.1), so Levels never add up.
    // Each Level is already raised by the Command Ship-X of the hull it is aboard.
    const admiralAP = (f.admirals || []).reduce((t, a) => Math.max(t, admiralEffectiveLevel(f, a)), 0);
    const totalAP = 1 + admiralAP;
    const apEl = document.getElementById('fleet-ap-per-turn');
    const hasFleet = (f.admirals || []).length > 0 || (f.battleGroups || []).length > 0;
    if (apEl) apEl.textContent = hasFleet ? `${totalAP} AP/turn` : '';

    // Update mobile sidebar peek summary
    const peekPts = document.getElementById('sidebar-peek-points');
    const peekGrp = document.getElementById('sidebar-peek-groups');
    if (peekPts) peekPts.textContent = `${pts} / ${limit === 99999 ? '∞' : limit} pts`;
    if (peekGrp) peekGrp.textContent = `${groupCount} group${groupCount !== 1 ? 's' : ''}`;

    f.updatedAt = Date.now();
    saveFleets();

    // Composition breakdown
    renderCompositionBar();
    // Validation warnings live in the centre overview panel only (the sidebar
    // copy was a duplicate).
  }

  // ── Fleet Validation ──
  // Returns an array of {type: 'error'|'warn', message} for display
  // Payload groups (Bioficer Cells, deployed from carriers) are not independent
  // battle groups — they don't count toward the game-size group limit.
  function isPayloadGroup(fleet, g) {
    if (!g || !g.ships || !g.ships.length) return false;
    const s = g.ships[0];
    if (s.groupCategory === 'payload') return true;
    const db = findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
    const ton = (db && db.tonnage) || s.tonnage || '';
    return ton === 'P';
  }
  function countableGroups(fleet) {
    return (fleet.battleGroups || []).filter(g => !isPayloadGroup(fleet, g))
      .concat(flagshipGroups(fleet));
  }

  // A famous admiral's flagship deploys as its own battle group, but it is stored
  // on the admiral rather than in fleet.battleGroups, so every tally that walked
  // battleGroups alone was one group light: a Heavy flagship read as 2 Heavy
  // groups instead of 3, and the fleet looked one group under the cap. These
  // stand in for it wherever groups are counted. Only `cat` and the count are
  // read; they are never rendered as real groups.
  function flagshipGroups(fleet) {
    if (!fleet) return [];
    return (fleet.admirals || []).map(a => {
      const key = a && (a.shipKey || a.admiralId);
      if (!key) return null;
      const fs = shipDB[fleet.faction]?.groups?.famous_admirals?.ships?.[key];
      if (!fs) return null;
      return { id: 'flagship:' + key, isFlagship: true, cat: fs.shipCategory || 'medium', ships: [] };
    }).filter(Boolean);
  }

  // Effective points cap for a fleet. `pointsLimit` (shared with the mobile app)
  // holds the live cap; it defaults to the game size's max but can be overridden
  // to any custom value (e.g. a 1500-pt game in the Clash bracket). 99999 = open.
  function bracketMax(fleet) {
    return (GAME_SIZES[fleet && fleet.gameSize] || GAME_SIZES.clash).max;
  }
  function effMax(fleet) {
    return (fleet && fleet.pointsLimit) ? fleet.pointsLimit : bracketMax(fleet);
  }
  function isCustomMax(fleet) {
    return !!(fleet && fleet.pointsLimit && fleet.pointsLimit !== bracketMax(fleet));
  }

  // Set/clear the fleet's points limit (empty/invalid → revert to bracket default).
  function setCustomMax(val) {
    if (!currentFleet) return;
    const n = parseInt(val, 10);
    currentFleet.pointsLimit = (val === '' || val == null || isNaN(n) || n <= 0) ? bracketMax(currentFleet) : n;
    saveFleets();
    scheduleRender(renderGroupsNav, renderActiveGroup, updatePoints);
  }

  // How many Abilities-Table picks an admiral is supposed to make (0 = none, e.g.
  // generic level admirals). Famous/faction admirals carry their own pick count.
  function admiralRequiredPicks(fleet, adm) {
    const fs = shipDB[fleet && fleet.faction];
    if (!fs || !adm) return 0;
    if (adm.shipKey) { const a = fs.groups?.famous_admirals?.ships?.[adm.shipKey]; return a ? (a.ability_picks || 0) : 0; }
    if (adm.admiralId) { const a = (fs.admirals || []).find(x => x.id === adm.admiralId); return a ? (a.abilityPicks || 0) : 0; }
    return 0;
  }

  function validateFleet(fleet) {
    if (!fleet) return [];
    const warnings = [];
    const sizeInfo = GAME_SIZES[fleet.gameSize] || GAME_SIZES.clash;
    const pts = calcFleetPoints(fleet);

    // 1. Points range. Only the over-budget case is flagged: the live points
    // total (e.g. "715 / 2001") already shows progress toward the minimum, so a
    // separate "below minimum" warning is just noise the whole time you build.
    const maxPts = effMax(fleet);
    if (pts > maxPts && maxPts !== 99999) {
      warnings.push({ type: 'error', msg: `Over budget: ${pts}/${maxPts} pts` });
    }

    // 2. Group count
    const groupTally = countableGroups(fleet).length;
    const groupCap = maxGroupsFor(fleet);
    if (groupTally > groupCap) {
      warnings.push({ type: 'error', msg: `Too many groups: ${groupTally}/${groupCap}` });
    }

    // 3. Colossal group limit
    const colossalMax = sizeInfo.colossalMax ?? 99;
    const colossalGroups = fleet.battleGroups.filter(g => {
      if (g.ships.length === 0) return false;
      const s = g.ships[0];
      const db = findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
      return db && (db.category === 'colossal' || s.groupCategory === 'colossal');
    });
    if (colossalGroups.length > colossalMax) {
      warnings.push({ type: 'error', msg: `Too many Colossal groups: ${colossalGroups.length}/${colossalMax}` });
    }

    // 4. Unique ship limit (max 1 group per unique ship)
    // 5. Rare ship limit (scales with game size: skirmish 1, clash 2, battle 3, reconquest 4)
    const rareMax = { skirmish: 1, clash: 2, battle: 3, reconquest: 4 }[fleet.gameSize] || 2;
    const shipGroupCounts = {};
    fleet.battleGroups.forEach(g => {
      if (g.ships.length === 0) return;
      const s = g.ships[0];
      const key = `${s.groupCategory}:${s.shipKey}`;
      if (!shipGroupCounts[key]) {
        const db = findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
        shipGroupCounts[key] = { count: 0, name: db ? db.name : s.shipKey, isRare: db?.isRare, isUnique: db?.isUnique };
      }
      shipGroupCounts[key].count++;
    });

    const heroGroups = fleet.battleGroups.filter(g => {
      const s = g.ships[0];
      const db = s && findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
      return db && db.isHero;
    }).length;
    if (heroGroups > 2) warnings.push({ type: 'error', msg: `Only two Hero Groups per fleet (you have ${heroGroups})` });

    Object.values(shipGroupCounts).forEach(info => {
      if (info.isUnique && info.count > 1) {
        warnings.push({ type: 'error', msg: `${info.name} is Unique, max 1 group` });
      }
      if (info.isRare && info.count > rareMax) {
        warnings.push({ type: 'error', msg: `${info.name} is Rare, max ${rareMax} group${rareMax > 1 ? 's' : ''} at ${sizeInfo.label}` });
      }
    });

    // 5b. (Removed) The "fielding N, you own M" collection warnings were noise in
    // the legality alerts. The Collection tab and the picker's owned/spare badges
    // still show what you own; the alert rail no longer flags over-collection.

    // 6. Group size validation (ships per group within min-max). Payloads
    // (Bioficer Cells) have no group size, so they're exempt from this check.
    fleet.battleGroups.forEach(g => {
      if (g.ships.length === 0) return;
      const s = g.ships[0];
      if (s.groupCategory === 'payload') return;
      const db = findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
      if (!db) return;
      const min = db.groupMin || 1;
      const max = db.groupMax || 1;
      if (g.ships.length < min) {
        warnings.push({ type: 'warn', msg: `${esc(g.name)}: needs ${min} ${db.name} (has ${g.ships.length})` });
      }
      if (g.ships.length > max) {
        warnings.push({ type: 'error', msg: `${esc(g.name)}: max ${max} ${db.name} (has ${g.ships.length})` });
      }
    });

    // 7. Tonnage restrictions (Section 4.2)
    let lightPts = 0, mediumPts = 0, heavyPts = 0, colossalPts = 0;
    fleet.battleGroups.forEach(g => {
      const s0 = g.ships[0];
      const cat = s0?.groupCategory;
      // A ship whose rule exempts it from tonnage points (e.g. Argonaut "Mind of
      // its Own") contributes to neither its tonnage total nor the allowances.
      const db0 = s0 ? findShipInDB(fleet.faction, s0.groupCategory, s0.shipKey) : null;
      if (db0 && db0.noTonnageCount) return;
      const groupPts = g.ships.reduce((t, s) => t + (s.points || 0), 0);
      if (cat === 'light') lightPts += groupPts;
      else if (cat === 'medium') mediumPts += groupPts;
      else if (cat === 'heavy') heavyPts += groupPts;
      else if (cat === 'colossal') colossalPts += groupPts;
    });
    // Famous-admiral flagships are ships on the table too (rulebook 4.2 makes no
    // exemption for them), so their ship cost counts toward their Tonnage total
    // just like any other ship's points would.
    (fleet.admirals || []).forEach(a => {
      if (!a.shipKey) return;
      const db = findShipInDB(fleet.faction, 'famous_admirals', a.shipKey);
      if (!db) return;
      const shipPts = db.ship_cost || 0;
      const cat = (db.shipCategory || '').toLowerCase();
      if (cat === 'light') lightPts += shipPts;
      else if (cat === 'medium') mediumPts += shipPts;
      else if (cat === 'heavy') heavyPts += shipPts;
      else if (cat === 'colossal') colossalPts += shipPts;
    });
    // Both are hard restrictions per Section 4.2: Heavy and Colossal points
    // together may not exceed Medium points (2.4 added Colossal); Light points
    // may not exceed Medium + Heavy points.
    if (heavyPts + colossalPts > mediumPts) {
      const what = colossalPts ? 'Heavy and Colossal' : 'Heavy';
      warnings.push({ type: 'error', msg: `${what} points (${heavyPts + colossalPts}) can't exceed Medium points (${mediumPts}) (rulebook 4.2)` });
    }
    if (lightPts > mediumPts + heavyPts) {
      warnings.push({ type: 'error', msg: `Light points (${lightPts}) can't exceed Medium + Heavy points (${mediumPts + heavyPts}) (rulebook 4.2)` });
    }

    // 7b. A carrier whose rule says it "must be assigned" a Deployable Feature
    // when building the fleet (2.4) needs every slot filled. The older game-day
    // wording ("At the start of the game ... choose") is never flagged.
    fleet.battleGroups.forEach(g => {
      g.ships.forEach(s => {
        const db = findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
        if (!db || !featureRequired(db)) return;
        const n = featureSlotCount(db);
        const missing = FEATURE_SLOT_KEYS.slice(0, n).filter(k => !s[k]).length;
        if (missing) warnings.push({ type: 'warn', msg: `${db.name}: choose ${n > 1 ? `${n} Deployable Features` : 'a Deployable Feature'} (Feature Carrier)` });
      });
    });

    // 7c. Systems/Hardpoint selections must satisfy their list rules
    fleet.battleGroups.forEach(g => {
      if (g.ships.length === 0) return;
      const s = g.ships[0];
      const db = findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
      validateSystems(s, db, fleet.faction).forEach(msg => warnings.push({ type: 'warn', msg }));
    });

    // 7d. Payload capacity — Payload Ships "take up X of a Porter Ship's capacity"
    // and must be assigned to a Porter of the same size letter (S or L). Soft
    // warning when the fleet's total Payload of a letter exceeds its total Porter
    // capacity of that letter. Fleet-wide aggregate, not per-Porter assignment.
    const porterCap = {};      // { S: n, L: n } — capacity from Porter stat strings
    const payloadDemand = {};  // { S: n, L: n } — capacity consumed by Payload Ships
    const tallyPorter = special => {
      let m;
      const pRe = /Porter\s*([SLF])-(\d+)/gi;
      while ((m = pRe.exec(special || ''))) { const L = m[1].toUpperCase(); porterCap[L] = (porterCap[L] || 0) + parseInt(m[2], 10); }
      const dRe = /Payload\s*([SLF])-(\d+)/gi;
      while ((m = dRe.exec(special || ''))) { const L = m[1].toUpperCase(); payloadDemand[L] = (payloadDemand[L] || 0) + parseInt(m[2], 10); }
    };
    fleet.battleGroups.forEach(g => {
      g.ships.forEach(s => {
        const db = findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
        tallyPorter(db && db.special);
      });
    });
    // Famous-admiral flagships are ships on the table too — their Porter ability
    // (e.g. Atlas's Catastrophe is Porter S-1) counts toward fleet capacity.
    (fleet.admirals || []).forEach(a => {
      if (!a.shipKey) return;
      const db = findShipInDB(fleet.faction, 'famous_admirals', a.shipKey);
      tallyPorter(db && db.special);
    });
    ['S', 'L', 'F'].forEach(letter => {
      const demand = payloadDemand[letter] || 0;
      if (demand > (porterCap[letter] || 0)) {
        warnings.push({ type: 'warn', msg: `Payload ${letter}: ${demand} assigned, fleet Porter ${letter} capacity ${porterCap[letter] || 0}` });
      }
    });

    // 8. Admiral checks
    const admirals = fleet.admirals || [];
    // Nagging for an Admiral on the first ship you add is noise: most people pick
    // ships first and the admiral later. Hold the warning until a third of the
    // points budget is spent (for an open-ended Reconquest, a third of its floor).
    const admBudget = (maxPts && maxPts !== 99999) ? maxPts : sizeInfo.min;
    if (admirals.length === 0 && fleet.battleGroups.length > 0 && pts >= admBudget / 3) {
      warnings.push({ type: 'error', msg: 'Fleet must contain an Admiral' });
    }
    let namedCount = 0;
    admirals.forEach(adm => {
      const admLvl = adm.level || 0;
      const effectiveLvl = admLvl >= 5 ? 4 : admLvl;
      if (effectiveLvl > sizeInfo.maxAdmiralLevel) {
        warnings.push({ type: 'error', msg: `${adm.name} (Lv${admLvl}) exceeds max Lv${sizeInfo.maxAdmiralLevel} for ${sizeInfo.label}` });
      }
      if (adm.type === 'Famous' || adm.type === 'Faction') namedCount++;
      // Generic/Faction admirals must be assigned to a Capital ship (Section 4.2.1).
      if (adm.type !== 'Famous') {
        const caps = capitalShipGroups();
        if (caps.length && !caps.some(g => g.id === adm.assignedGroupId)) {
          warnings.push({ type: 'warn', msg: `${adm.name} is not assigned to a Capital ship` });
        }
      }
      // Admiral hasn't picked all its Abilities Table choices yet (soft nudge).
      const picks = admiralRequiredPicks(fleet, adm);
      // A saved pick whose ability left the faction's table (2.4 replaced several)
      // no longer counts and is dropped, so the slot opens again.
      const tableNames = new Set(((shipDB[fleet.faction] || {}).abilitiesTable || []).map(t => t.name));
      if (tableNames.size && Array.isArray(adm.selectedAbilities)) adm.selectedAbilities = adm.selectedAbilities.filter(n => tableNames.has(n));
      const chosen = (adm.selectedAbilities || []).length;
      if (picks > 0 && chosen < picks) {
        warnings.push({ type: 'warn', msg: `${adm.name}: choose ${picks} Abilit${picks > 1 ? 'ies' : 'y'} (${chosen}/${picks})` });
      }
    });
    if (namedCount > 1) {
      warnings.push({ type: 'error', msg: `Only one Famous/Faction Admiral per fleet (you have ${namedCount})` });
    }

    // A station that must take Features (Medium, Large, Gatestation, Anchor).
    if (fleet.spaceStation) {
      const spec = stationArmamentSpec(fleet.spaceStation);
      if (spec && spec.featReq) {
        const { featTotal } = summariseStation(fleet.spaceStation, spec);
        if (featTotal < spec.featReq) {
          warnings.push({ type: 'warn', msg: `${fleet.spaceStation.name}: choose ${spec.featReq} Feature${spec.featReq > 1 ? 's' : ''} (has ${featTotal})` });
        }
      }
    }

    return warnings;
  }

  function validateGroupSize(group, fleet) {
    if (!group || group.ships.length === 0) return [];
    const errors = [];
    const s = group.ships[0];
    const db = findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
    if (!db) return [];

    // Payloads (Bioficer Cells) have no group size — skip the min/max check.
    const isPayload = s.groupCategory === 'payload';
    const min = db.groupMin || 1;
    const max = isPayload ? Infinity : (db.groupMax || 1);
    if (group.ships.length > max) {
      errors.push(`max ${max} ${db.name} (has ${group.ships.length})`);
    }
    if (!isPayload && group.ships.length < min) {
      errors.push(`needs at least ${min} ${db.name} (has ${group.ships.length})`);
    }
    if (db.isUnique) {
      // Check fleet-wide for other groups with same ship
      const otherGroups = fleet.battleGroups.filter(g =>
        g.id !== group.id && g.ships.length > 0 &&
        g.ships[0].groupCategory === s.groupCategory && g.ships[0].shipKey === s.shipKey
      );
      if (otherGroups.length > 0) {
        errors.push(`${db.name} is Unique, only 1 group allowed`);
      }
    }
    return errors;
  }

  function calcFleetPoints(fleet) {
    let total = 0;
    (fleet.admirals || []).forEach(a => { total += a.points || 0; });
    fleet.battleGroups.forEach(g => {
      g.ships.forEach(s => { total += s.points || 0; });
    });
    if (fleet.spaceStation) total += fleet.spaceStation.cost || 0;
    return total;
  }

  function renderCompositionBar() {
    const container = document.getElementById('fleet-composition');
    if (!container || !currentFleet) { if (container) container.innerHTML = ''; return; }

    const catCounts = {};
    let totalPts = 0;
    const tally = (cat, pts, ships) => {
      if (!catCounts[cat]) catCounts[cat] = { pts: 0, ships: 0 };
      catCounts[cat].pts += pts;
      catCounts[cat].ships += ships;
      totalPts += pts;
    };
    currentFleet.battleGroups.forEach(g => {
      g.ships.forEach(s => tally(s.groupCategory || 'medium', s.points || 0, 1));
    });
    // A famous admiral's flagship is a ship on the table, so it belongs in the
    // composition like any other hull. Only the hull's own cost counts - the admiral
    // riding it is not a ship and has no weight class. G is the hull count: the Twins
    // of Aaru are 200 pts for two Amber Cruisers, so they read as two Medium ships.
    (currentFleet.admirals || []).forEach(a => {
      if (!a.shipKey) return;
      const db = findShipInDB(currentFleet.faction, 'famous_admirals', a.shipKey);
      if (!db) return;
      const cat = (db.shipCategory || '').toLowerCase();
      if (!cat) return;
      tally(cat, db.ship_cost || 0, Math.max(1, parseInt(db.g, 10) || 1));
    });

    if (totalPts === 0) { container.innerHTML = ''; return; }

    const catColors = {
      light: '#5b9bd5', medium: '#3e9945', heavy: '#d98c1f',
      colossal: '#c43c2f', payload: '#6a4c9c'
    };
    const catOrder = ['light', 'medium', 'heavy', 'colossal', 'payload'];

    const present = catOrder.filter(cat => catCounts[cat]);
    const bars = present.map(cat => {
      const info = catCounts[cat];
      const pct = (info.pts / totalPts) * 100;
      const color = catColors[cat] || 'var(--ink-muted)';
      return `<div class="comp-segment" style="width:${pct}%;background:${color}"></div>`;
    }).join('');
    // No colour-key legend — one hover tooltip explains the whole (thicker) bar.
    const explain = present.map(cat => {
      const i = catCounts[cat];
      return `${CATEGORY_LABELS[cat] || cat}: ${i.ships} ship${i.ships > 1 ? 's' : ''}, ${i.pts} pts (${Math.round((i.pts / totalPts) * 100)}%)`;
    }).join('\n');
    container.innerHTML = `<div class="comp-bar comp-bar-thick" title="${esc(explain)}">${bars}</div>`;
  }

  // ── Groups ──
  function renderGroupsNav() {
    const nav = document.getElementById('groups-nav');
    if (!nav || !currentFleet) return;  // groups nav lives in the overview panel now

    if (currentFleet.battleGroups.length === 0) {
      nav.innerHTML = '<div class="text-caption text-center" style="padding:var(--sp-md)">No groups yet</div>';
      return;
    }

    const catColors = { light: '#5b9bd5', medium: '#3e9945', heavy: '#d98c1f', colossal: '#c43c2f', payload: '#6a4c9c' };
    // Per-class group counts — the drag grip only appears when a weight class has
    // 2+ groups (with one group there's nothing to reorder it against).
    const classCounts = {};
    currentFleet.battleGroups.forEach(g => { const c = (g.ships[0]?.groupCategory) || 'medium'; classCounts[c] = (classCounts[c] || 0) + 1; });
    // The centre panel always shows the fleet overview, so a dedicated
    // "Overview" nav row in the sidebar is redundant — clicking the active
    // group again deselects it and returns focus to the overview.
    // Groups auto-bucket by weight class (heaviest first), matching the overview
    // and printout. The grip handle drag-reorders groups WITHIN the same weight
    // class only (cross-class position is always decided by weight).
    nav.innerHTML = sortGroupsByWeight(currentFleet.battleGroups).map((g) => {
      const shipCount = g.ships.length;
      const groupPts = g.ships.reduce((t, s) => t + (s.points || 0), 0);
      const isActive = g.id === activeGroupId;

      // Ship info from first ship
      let catLabel = '';
      let catKey = 'medium';
      let artThumb = '';
      let shipName = '';
      if (g.ships.length > 0) {
        catKey = g.ships[0].groupCategory || 'medium';
        catLabel = CATEGORY_LABELS[catKey] || catKey;
        const firstDb = findShipInDB(currentFleet.faction, g.ships[0].groupCategory, g.ships[0].shipKey);
        if (firstDb) {
          shipName = firstDb.name;
          const art = shipArtPath(firstDb.name);
          if (art) artThumb = `<div class="group-nav-art"><img src="${art}" alt="" loading="lazy"></div>`;
        }
      }

      // Validation status
      const groupErrors = validateGroupSize(g, currentFleet);
      const hasError = groupErrors.length > 0;
      const statusDot = hasError ? `<span class="group-nav-dot group-nav-dot-error" title="${esc(groupErrors[0])}"></span>` : '';

      // Tonnage accent color
      const accentColor = catColors[catKey] || 'rgba(255,255,255,0.15)';

      return `
      <div class="group-nav-item ${isActive ? 'active' : ''}${hasError ? ' has-error' : ''}" onclick="App.selectGroup('${g.id}')" role="button" tabindex="0" aria-pressed="${isActive}" aria-label="${esc(g.name)}, ${catLabel}, ${groupPts} points, ${shipCount} ship${shipCount !== 1 ? 's' : ''}" style="--nav-accent:${accentColor}" data-gcat="${catKey}" data-gid="${g.id}">
        ${artThumb}
        <div class="group-nav-body">
          <div class="group-nav-top">
            <span class="group-nav-name group-name-editable" onclick="event.stopPropagation(); App.editGroupName('${g.id}', this)" title="Click to rename battlegroup">${esc(g.name)}</span>
            ${statusDot}
          </div>
          <div class="group-nav-meta">
            <span class="group-nav-cat">${catLabel}</span>
            <span class="group-nav-pts">${groupPts}pts</span>
            <span class="group-nav-count">${shipCount} ship${shipCount !== 1 ? 's' : ''}</span>
          </div>
        </div>
        ${classCounts[catKey] > 1 ? `<span class="group-nav-grip" title="Drag to reorder within ${esc(catLabel)}" aria-label="Drag to reorder ${esc(g.name)} within its weight class" onclick="event.stopPropagation()" onpointerdown="App.onGripPointerDown(event,'${g.id}','.group-nav-item')"><svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.3"/><circle cx="7" cy="3" r="1.3"/><circle cx="3" cy="8" r="1.3"/><circle cx="7" cy="8" r="1.3"/><circle cx="3" cy="13" r="1.3"/><circle cx="7" cy="13" r="1.3"/></svg></span>` : ''}
      </div>`;
    }).join('');
  }

  function addGroup() {
    if (!currentFleet) return;
    const sizeInfo = GAME_SIZES[currentFleet.gameSize] || GAME_SIZES.clash;
    if (countableGroups(currentFleet).length >= maxGroupsFor(currentFleet)) {
      showToast('Maximum groups reached for ' + sizeInfo.label);
      return;
    }
    // Open ship selection — picking a ship creates the group
    pendingGroupCreation = true;
    openShipSelectModal(null);
  }

  function selectGroup(gid) {
    // Clicking the already-active group toggles it off, returning focus to the
    // always-visible overview (there's no dedicated Overview nav row anymore).
    activeGroupId = (gid && gid === activeGroupId) ? null : (gid || null);
    activeFlagship = null;   // selecting a group deselects any selected flagship
    // Re-render the overview too so the card you're editing gets the active highlight.
    scheduleRender(renderGroupsNav, renderOverviewPanel, renderDetailPanel);

    // On mobile, collapse sidebar
    if (gid) {
      const sidebar = document.getElementById('builder-sidebar');
      if (sidebar.classList.contains('expanded')) sidebar.classList.remove('expanded');
    }
  }

  // Select a famous admiral's flagship (by admiral index): it shows in the detail
  // panel like a normal battlegroup. Toggles off if already selected.
  function selectFlagship(idx) {
    activeFlagship = (activeFlagship === idx) ? null : idx;
    activeGroupId = null;
    scheduleRender(renderGroupsNav, renderDetailPanel);
    const sidebar = document.getElementById('builder-sidebar');
    if (sidebar && sidebar.classList.contains('expanded')) sidebar.classList.remove('expanded');
  }

  // The flagship's detail-panel view: same shape as a battlegroup's (header bar +
  // ship card with the full ship card). The admiral character is managed in the
  // left rail; this is the ship on the table.
  // A famous admiral's flagship label: its proper name when it has one (e.g.
  // "Fortune's Fancy"), optionally with the ship class in parentheses; falls back
  // to the class name. `o` is a famous_admirals ship object.
  // asHtml=true wraps the "(Class)" part in a smaller, muted inline span so a
  // named flagship's proper name reads as the primary text and its class as a
  // quieter aside — stays on the same line. Plain (asHtml false/omitted) callers
  // get the same "Name (Class)" as a flat string, unchanged: some feed a plain-text
  // export (the army-list share text) where HTML markup would be wrong.
  function flagshipLabel(o, withClass, asHtml) {
    if (!o) return 'Ship';
    const cls = o.ship_name || o.className || (o.tonnage ? tonLabel(o.tonnage) + ' Ship' : 'Ship');
    if (!o.flagshipName) return asHtml ? esc(cls) : cls;
    if (!(withClass && cls)) return asHtml ? esc(o.flagshipName) : o.flagshipName;
    return asHtml
      ? `${esc(o.flagshipName)} <span class="flagship-class-inline">(${esc(cls)})</span>`
      : `${o.flagshipName} (${cls})`;
  }

  // Famous-admiral flagships can carry loadoutOptions too (e.g. Havelock's Drive
  // Refit). Render them as the same radio picker a battlegroup ship uses; the choice
  // lives on the admiral instance (a.loadouts) so effectiveStats + points pick it up.
  function renderFlagshipLoadout(idx, a, fdb) {
    const los = (fdb && fdb.loadoutOptions) || [];
    if (!los.length) return '';
    const blocks = los.map((lo, loIdx) => {
      if (!lo.options || lo.options.length < 2) return '';
      const selIdx = (a.loadouts && a.loadouts[loIdx] !== undefined) ? a.loadouts[loIdx] : 0;
      const cards = lo.options.map((opt, oi) => {
        const on = oi === selIdx;
        const costLabel = opt.cost > 0 ? `+${opt.cost} pts` : opt.cost < 0 ? `${opt.cost} pts` : 'Included';
        const redundant = opt.weapons && opt.weapons.length && opt.weapons.every(w => w.name === opt.name);
        const head = redundant
          ? `<div class="loadout-radio-head loadout-radio-head-costonly"><span class="loadout-radio-cost">${costLabel}</span></div>`
          : `<div class="loadout-radio-head"><span class="loadout-radio-name">${esc(opt.name)}</span><span class="loadout-radio-cost">${costLabel}</span></div>`;
        const sheet = (opt.weapons && opt.weapons.length)
          ? '<div class="weapon-list loadout-weapons">' + renderWeaponHeader() + opt.weapons.map(renderWeaponRow).join('') + '</div>' : '';
        return `<label class="loadout-radio${on ? ' selected' : ''}">
          <input type="radio" class="loadout-radio-input" name="flo-${idx}-${loIdx}" ${on ? 'checked' : ''} onchange="App.changeFlagshipLoadout(${idx},${loIdx},${oi})">
          <span class="loadout-radio-dot" aria-hidden="true"></span>
          <div class="loadout-radio-main">${head}${sheet}</div>
        </label>`;
      }).join('');
      return `<div class="detail-section-label">${esc(lo.name)}</div><div class="loadout-picker">${cards}</div>`;
    }).join('');
    return blocks;
  }

  function changeFlagshipLoadout(admiralIdx, loIdx, optIdx) {
    if (!currentFleet) return;
    const a = (currentFleet.admirals || [])[admiralIdx];
    if (!a) return;
    const db = (((shipDB[currentFleet.faction] || {}).groups || {}).famous_admirals || {ships:{}}).ships[a.shipKey];
    if (!db || !db.loadoutOptions) return;
    a.loadouts = a.loadouts || {};
    a.loadouts[loIdx] = optIdx;
    // Points = the admiral's base cost (admiral + flagship at default loadout) plus
    // every selected option's cost.
    let extra = 0;
    db.loadoutOptions.forEach((lo, i) => {
      const sel = a.loadouts[i] !== undefined ? a.loadouts[i] : 0;
      extra += (lo.options[sel] && lo.options[sel].cost) || 0;
    });
    a.points = (db.points || 0) + extra;
    saveFleets();
    scheduleRender(renderDetailPanel, renderOverviewPanel, updatePoints);
  }

  function renderFlagshipDetail(idx, a, fdb) {
    // Famous admirals fly a named flagship (e.g. "Fortune's Fancy"); show that as the
    // title with its class beside it. Falls back to the class name if unnamed.
    const shipName = fdb.flagshipName || fdb.ship_name || fdb.name || 'Flagship';
    const shipClass = fdb.flagshipName ? (fdb.ship_name || '') : '';
    const ton = tonLabel(fdb.tonnage) || '';
    const tonClass = (fdb.tonnage || '').toLowerCase().replace(/\s+/g, '-');
    const img = fdb.image;
    return `
    <button class="detail-back mobile-only" onclick="App.selectFlagship(${idx})">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L4 8l6 6"/></svg> Back to fleet
    </button>
    <div class="group-header-bar">
      <div class="flex items-center gap-md flex-wrap">
        <h2 class="group-title ship-card-name-link" onclick="App.openShipDetail('${currentFleet.faction}','famous_admirals','${a.shipKey}')">${esc(shipName)}</h2>
        ${shipClass ? `<span class="flagship-class">${esc(shipClass)}</span>` : ''}
        <span class="ship-badge ship-badge-unique">Flagship</span>
        ${ton ? `<span class="badge badge-tonnage badge-tonnage-${tonClass}">${esc(ton)}</span>` : ''}
        <span class="badge badge-navy">${a.points} pts</span>
      </div>
      <div class="group-header-actions">
        <button class="btn btn-danger btn-sm" onclick="App.removeAdmiral(${idx})"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h12M5 4V2h6v2M6 7v5M10 7v5"/><path d="M3 4l1 10h8l1-10"/></svg> Remove</button>
      </div>
    </div>
    <div class="group-ships-list">
      <div class="group-ship-entry">
        ${img ? `<div class="ship-card-image">${shopLinkImg(shipName, `<img src="${esc(img)}" alt="${esc(shipName)}" loading="lazy" decoding="async" onerror="this.style.display='none'">`, fdb)}</div>` : ''}
        <div class="ship-card-body" style="flex:1;min-width:0;display:flex;flex-direction:column;gap:var(--sp-sm)">
          ${sharedShipCard(currentFleet, a, fdb)}
          ${renderFlagshipLoadout(idx, a, fdb)}
          ${fdb.rulesText ? `<div class="ship-rules-block"><div class="ship-rules-block-label">Ship Rules</div><div class="ship-rules-block-text">${esc(fdb.rulesText)}</div></div>` : ''}
          ${renderShipRulesGlossary(fdb, a)}
          ${fdb.admiralLore ? `<details class="ship-lore no-print"${settings.autoExpandLore ? ' open' : ''}><summary class="ship-lore-toggle">About ${esc(a.name)}</summary><div class="ship-lore-text">${formatLore(fdb.admiralLore, '', [])}</div></details>` : ''}
          ${(fdb.lore || namesakeDiv(fdb.namesake, fdb.name)) ? `<details class="ship-lore no-print"${settings.autoExpandLore ? ' open' : ''}><summary class="ship-lore-toggle">Flagship lore</summary><div class="ship-lore-text">${fdb.lore ? formatLore(fdb.lore, fdb.famousShipsPrefix, fdb.famousShips) : ''}${namesakeDiv(fdb.namesake, fdb.name)}${cityMapHtml(fdb.name)}</div></details>` : ''}
          <div class="text-caption">Flies with ${esc(a.name)}, who is managed in the left rail.</div>
        </div>
      </div>
    </div>`;
  }

  function removeGroup(gid) {
    if (!currentFleet) return;
    const g = currentFleet.battleGroups.find(g => g.id === gid);
    if (!g) return;
    confirmAction(`Remove "${g.name}"?`, 'All ships in this group will be removed.', () => {
      currentFleet.battleGroups = currentFleet.battleGroups.filter(g => g.id !== gid);
      if (activeGroupId === gid) {
        activeGroupId = currentFleet.battleGroups.length > 0 ? currentFleet.battleGroups[0].id : null;
      }
      saveFleets();
      scheduleRender(renderGroupsNav, renderActiveGroup, updatePoints);
    });
  }

  // Duplicate a whole group — ships, loadouts, systems, features and quantity —
  // as a fresh group right after the original. A big time-saver for repeated
  // builds (especially Payload-heavy Resistance lists). Honours the same
  // Unique/Rare/Colossal/group-count limits as creating a group from scratch.
  function copyGroup(gid) {
    if (!currentFleet) return;
    const idx = currentFleet.battleGroups.findIndex(g => g.id === gid);
    if (idx < 0) return;
    const g = currentFleet.battleGroups[idx];
    const s = g.ships[0];
    if (!s) return;
    const dbShip = findShipInDB(currentFleet.faction, s.groupCategory, s.shipKey);
    const sizeInfo = GAME_SIZES[currentFleet.gameSize] || GAME_SIZES.clash;
    const isPayload = s.groupCategory === 'payload';

    // Group-count limit (payloads don't count toward it).
    if (!isPayload && countableGroups(currentFleet).length >= maxGroupsFor(currentFleet)) {
      showToast('Maximum groups reached for ' + sizeInfo.label);
      return;
    }
    if (dbShip && dbShip.isUnique) {
      showToast(`${dbShip.name} is Unique, only 1 group allowed`);
      return;
    }
    if (dbShip && dbShip.isRare) {
      const rareMax = { skirmish: 1, clash: 2, battle: 3, reconquest: 4 }[currentFleet.gameSize] || 2;
      const existing = currentFleet.battleGroups.filter(x =>
        x.ships.length > 0 && x.ships[0].shipKey === s.shipKey && x.ships[0].groupCategory === s.groupCategory).length;
      if (existing >= rareMax) {
        showToast(`${dbShip.name} is Rare, max ${rareMax} group${rareMax > 1 ? 's' : ''} at ${sizeInfo.label}`);
        return;
      }
    }
    if (s.groupCategory === 'colossal') {
      const colossalMax = sizeInfo.colossalMax ?? 0;
      const existing = currentFleet.battleGroups.filter(x =>
        x.ships.length > 0 && x.ships[0].groupCategory === 'colossal').length;
      if (existing >= colossalMax) {
        showToast(`${sizeInfo.label} allows max ${colossalMax} Colossal group${colossalMax !== 1 ? 's' : ''}`);
        return;
      }
    }

    const clone = JSON.parse(JSON.stringify(g));
    clone.id = uuid();
    clone.ships = clone.ships.map(sh => ({ ...sh, id: uuid() }));
    clone.name = `${g.name} (copy)`;
    currentFleet.battleGroups.splice(idx + 1, 0, clone);
    activeGroupId = clone.id;
    saveFleets();
    scheduleRender(renderGroupsNav, renderActiveGroup, updatePoints);
    showToast(`Copied ${g.name}`);
  }

  // ── Drag-to-reorder battlegroups (within a weight class only) ──
  // Groups always bucket by weight class (sortGroupsByWeight). Dragging a group's
  // grip handle reorders it among its same-class siblings; the underlying array
  // order IS the within-class order (the sort is stable), so we just move the
  // dragged group next to its drop target in currentFleet.battleGroups.
  //
  // Uses Pointer Events, NOT native HTML5 drag-and-drop. Native drag-and-drop
  // never fires on touch at all in iOS Safari and is inconsistent on Android —
  // Pointer Events (with setPointerCapture) work identically for mouse, touch
  // and pen, which is why this was rewritten (2026-07-09, "unusably bad/broken
  // on touch" report).
  let groupDrag = null; // { gid, rowEl, startY, rowTop, rowH, peers, targetGid, after }
  function groupCatOf(g) { return (g && g.ships && g.ships[0] && g.ships[0].groupCategory) || 'medium'; }

  function onGripPointerDown(ev, gid, peerSelector) {
    if (!currentFleet || ev.button === 2) return;
    ev.preventDefault();
    ev.stopPropagation();
    const grip = ev.currentTarget;
    const row = grip.closest(peerSelector);
    const dragged = currentFleet.battleGroups.find(g => g.id === gid);
    if (!row || !dragged) return;
    const cat = groupCatOf(dragged);
    const peers = [...document.querySelectorAll(peerSelector)]
      .filter(r => r.dataset.gcat === cat)
      .map(r => { const rc = r.getBoundingClientRect(); return { gid: r.dataset.gid, el: r, top: rc.top, height: rc.height }; });
    if (peers.length < 2) return;
    const rowRect = row.getBoundingClientRect();
    groupDrag = { gid, rowEl: row, startY: ev.clientY, rowTop: rowRect.top, rowH: rowRect.height, peers, targetGid: null, after: false };
    row.classList.add('dragging');
    row.style.zIndex = '50';
    try { grip.setPointerCapture(ev.pointerId); } catch (e) {}
    grip.addEventListener('pointermove', onGripPointerMove);
    grip.addEventListener('pointerup', onGripPointerUp);
    grip.addEventListener('pointercancel', onGripPointerCancel);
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
    rowEl.style.zIndex = '';
    rowEl.classList.remove('dragging');
    peers.forEach(p => p.el.classList.remove('drag-over-before', 'drag-over-after'));
    groupDrag = null;
    if (commit && targetGid) reorderGroupWithinClass(gid, targetGid, after);
  }

  function onGripPointerUp(ev) { endGripDrag(ev.currentTarget, true); }
  function onGripPointerCancel(ev) { endGripDrag(ev.currentTarget, false); }

  function reorderGroupWithinClass(draggedGid, targetGid, placeAfter) {
    if (!currentFleet || !draggedGid || draggedGid === targetGid) return;
    const groups = currentFleet.battleGroups;
    const dragged = groups.find(g => g.id === draggedGid);
    const target = groups.find(g => g.id === targetGid);
    if (!dragged || !target || groupCatOf(dragged) !== groupCatOf(target)) return;
    groups.splice(groups.indexOf(dragged), 1);
    const ti = groups.indexOf(target);
    groups.splice(placeAfter ? ti + 1 : ti, 0, dragged);
    saveFleets();
    scheduleRender(renderGroupsNav, renderOverviewPanel);
  }

  function editFleetName() {
    if (!currentFleet) return;
    const nameEl = document.getElementById('builder-fleet-name');
    const current = currentFleet.name;

    // Replace the name display with an inline input
    const input = document.createElement('input');
    input.type = 'text';
    input.value = current;
    input.className = 'fleet-name-input';
    input.style.cssText = 'font:inherit;color:inherit;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.3);border-radius:3px;padding:2px 6px;width:100%;outline:none;';
    nameEl.textContent = '';
    nameEl.appendChild(input);
    nameEl.onclick = null;
    input.focus();
    input.select();

    const commit = () => {
      const val = input.value.trim();
      if (val && val !== current) {
        currentFleet.name = val;
        saveFleets();
        document.getElementById('topbar-context').innerHTML = `<a href="#fleets" class="topbar-back" onclick="App.navigate('fleets'); return false;"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L4 8l6 6"/></svg></a> ${esc(val)}`;
        showToast('Fleet renamed');
      }
      nameEl.textContent = currentFleet.name;
      nameEl.onclick = () => editFleetName();
    };

    input.addEventListener('blur', commit);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
      if (e.key === 'Escape') { input.value = current; input.blur(); }
    });
  }

  // Inline-rename a battlegroup. `el` is the name element clicked (overview card,
  // sidebar nav, or detail header title); it's swapped for an input and the whole
  // builder re-renders on commit so the new name shows everywhere it appears.
  function editGroupName(groupId, el) {
    if (!currentFleet || !el) return;
    const group = (currentFleet.battleGroups || []).find(g => g.id === groupId);
    if (!group) return;
    const current = group.name || '';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = current;
    input.maxLength = 40;
    input.className = 'group-name-input';
    input.setAttribute('aria-label', 'Battlegroup name');
    el.textContent = '';
    el.appendChild(input);
    input.focus();
    input.select();
    let handled = false;
    const finish = (save) => {
      if (handled) return;
      handled = true;
      const val = input.value.trim();
      if (save && val && val !== current) {
        group.name = val;
        saveFleets();
        showToast('Battlegroup renamed');
      }
      renderBuilder();
    };
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      e.stopPropagation();
    });
    input.addEventListener('click', e => e.stopPropagation());
  }

  // ── Fleet Overview ──
  function renderFleetOverview() {
    const f = currentFleet;
    const pts = calcFleetPoints(f);
    const sizeInfo = GAME_SIZES[f.gameSize] || GAME_SIZES.clash;
    const fName = (factionData[f.faction] || {}).name || f.faction.toUpperCase();
    const warnings = validateFleet(f);
    const errors = warnings.filter(w => w.type === 'error');
    const notes = warnings.filter(w => w.type === 'warn');
    const fIcon = FACTION_ICONS[f.faction];

    // Group cards — sorted by weight class then rendered with section dividers.
    const sortedGroups = sortGroupsByWeight(f.battleGroups);
    // Per-weight-class group counts — the drag-reorder grip only appears when a
    // class holds 2+ groups (a lone group has nothing to reorder against).
    const ovClassCounts = {};
    sortedGroups.forEach(sg => { const c = (sg.ships[0]?.groupCategory) || 'medium'; ovClassCounts[c] = (ovClassCounts[c] || 0) + 1; });
    // The flagship is a group of its own weight class, so the class chips count it
    // alongside the rest (see flagshipGroups).
    flagshipGroups(f).forEach(fg => { ovClassCounts[fg.cat] = (ovClassCounts[fg.cat] || 0) + 1; });

    // Famous admirals fly their own flagship, a ship on the table, so it shows in
    // its own weight class's section and that section's group and points tally
    // (the hull's cost; the card says "incl." because the admiral's price already
    // holds it). Read-only, managed via the admiral slot.
    const flagshipCatColor = { light: '#2f6ba0', medium: '#2f7a3a', heavy: '#8a5e10', colossal: '#b83828', payload: '#6a4c9c' };
    const fsCards = (f.admirals || []).map((a, ai) => {
      if (a.type !== 'Famous' || !a.shipKey) return null;
      const fs = shipDB[f.faction]?.groups?.famous_admirals?.ships?.[a.shipKey];
      if (!fs) return null;
      const name = flagshipLabel(fs);
      const cat = fs.shipCategory || 'medium';
      const catLabel = CATEGORY_LABELS[cat] || cat;
      const catColor = flagshipCatColor[cat] || 'var(--navy)';
      const artSrc = fs.image || null;
      const html = `<div class="overview-group-card card-deco overview-flagship-card overview-flagship-clickable" style="border-left-color:${catColor}" title="${esc(name)} flies ${esc(a.name)}. Click to open its profile" onclick="App.selectFlagship(${ai})" role="button" tabindex="0">
        <div class="overview-group-top">
          ${artSrc ? `<div class="overview-group-art"><img src="${esc(thumbUrl(artSrc))}" alt="" onerror="this.parentElement.remove()"></div>` : ''}
          <div class="overview-group-info">
            <div class="overview-group-name">${esc(name)}</div>
            <div class="overview-group-meta">
              <span class="ship-tonnage-label ship-tonnage-${cat}" style="font-size: 12px;padding:1px 6px">${esc(catLabel)}</span>
              <span class="text-caption">flies with ${esc(a.name)}</span>
            </div>
          </div>
          <div class="overview-group-right">
            <div class="overview-group-pts overview-flagship-pts">incl.</div>
          </div>
        </div>
      </div>`;
      return { cat, pts: fs.ship_cost || 0, html };
    }).filter(Boolean);
    const fsInCat = cat => fsCards.filter(c => c.cat === cat);
    const catDivider = (cat, count, pts) => {
      const color = flagshipCatColor[cat] || 'var(--navy)';
      return `<div class="overview-cat-divider" style="--cat-color:${color}">
            <span class="overview-cat-label">${esc(CATEGORY_LABELS[cat] || cat)}</span>
            <span class="overview-cat-count">${count} group${count !== 1 ? 's' : ''}, ${pts} pts</span>
          </div>`;
    };

    let lastCat = null;
    const groupItems = sortedGroups.map(g => {
      const gPts = g.ships.reduce((t, s) => t + (s.points || 0), 0);
      const shipNames = [];
      const shipCounts = {};
      g.ships.forEach(s => {
        const db = findShipInDB(f.faction, s.groupCategory, s.shipKey);
        const n = db ? db.name : s.shipKey;
        shipCounts[n] = (shipCounts[n] || 0) + 1;
      });
      Object.entries(shipCounts).forEach(([n, c]) => {
        shipNames.push(c > 1 ? `${c}× ${n}` : n);
      });
      const shipsLine = shipNames.join(', ');
      const cat = g.ships.length > 0 ? (g.ships[0].groupCategory || 'medium') : 'medium';
      const catLabel = CATEGORY_LABELS[cat] || cat;
      const firstShip = g.ships[0];
      const firstDbForArt = firstShip ? findShipInDB(f.faction, firstShip.groupCategory, firstShip.shipKey) : null;
      let artSrc = firstDbForArt ? shipArtPath(firstDbForArt.name) : null;
      let artThumb = true;
      // Reflect a chosen alternate sculpt (persisted on the ship) on the card art.
      if (firstShip && firstShip.artIdx && firstDbForArt) {
        const alts = [];
        if (firstDbForArt.image) alts.push(firstDbForArt.image);
        shipAltArt(firstDbForArt.name).forEach(a => alts.push(a));
        (firstDbForArt.variants || []).forEach(v => { if (v.image) alts.push(v.image); });
        if (alts[firstShip.artIdx]) { artSrc = alts[firstShip.artIdx]; artThumb = false; }
      }
      const artModularClass = isFullyModular(firstDbForArt) ? ' ship-img-modular' : '';

      const catColor = { light: '#2f6ba0', medium: '#2f7a3a', heavy: '#8a5e10', colossal: '#b83828', payload: '#6a4c9c' }[cat] || 'var(--navy)';

      // Inline quantity stepper — a group IS "×N of one ship", so editing the
      // count must happen right here without opening the detail panel.
      // stopPropagation keeps the card's selectGroup click from firing too.
      const gMin = firstDbForArt ? (firstDbForArt.groupMin || 1) : 1;
      // Payloads (Bioficer Cells) have no group size — you take as many as you
      // like, so they get a stepper that grows without limit instead of spamming
      // the list with identical 1-ship groups.
      const isPayloadCat = cat === 'payload';
      const gMax = isPayloadCat ? Infinity : (firstDbForArt ? (firstDbForArt.groupMax || 1) : 1);
      const qty = g.ships.length;
      const shipName = firstDbForArt ? firstDbForArt.name : g.name;
      // A group's size is adjustable only when the ship's min and max differ.
      // Fixed-size groups (gMin === gMax) get no stepper — just a static ×N when
      // they hold more than one (removal is via the group's Remove button).
      const stepperHtml = gMax > gMin
        ? `<div class="overview-group-stepper" onclick="event.stopPropagation()">
            <button class="ovg-step${qty <= gMin ? ' ovg-step-remove' : ''}" onclick="event.stopPropagation();App.removeLastShip('${g.id}')" aria-label="${qty <= gMin ? 'Remove group' : 'Remove one ' + esc(shipName)}">&minus;</button>
            <span class="ovg-qty" aria-label="${qty} ${esc(shipName)} in group">${qty}</span>
            <button class="ovg-step" onclick="event.stopPropagation();App.addSameShip('${g.id}')" ${qty >= gMax ? 'disabled' : ''} aria-label="Add one ${esc(shipName)}">+</button>
          </div>`
        : (qty > 1 ? `<div class="overview-group-stepper overview-group-stepper-static"><span class="ovg-qty">×${qty}</span></div>` : '');

      // Validation status for this group
      const gErrors = validateGroupSize(g, f);
      const gErrorDot = gErrors.length > 0
        ? `<span class="overview-group-error" title="${esc(gErrors[0])}">${esc(gErrors[0])}</span>`
        : '';

      // Count groups in this category for the section header
      const catCount = sortedGroups.filter(sg => {
        const sc = sg.ships.length > 0 ? (sg.ships[0].groupCategory || 'medium') : 'medium';
        return sc === cat;
      }).length + fsInCat(cat).length;
      const catSectionPts = sortedGroups.filter(sg => {
        const sc = sg.ships.length > 0 ? (sg.ships[0].groupCategory || 'medium') : 'medium';
        return sc === cat;
      }).reduce((t, sg) => t + sg.ships.reduce((st, s) => st + (s.points || 0), 0), 0)
        + fsInCat(cat).reduce((t, c) => t + c.pts, 0);

      // Insert section divider when tonnage category changes
      const sectionDivider = cat !== lastCat ? catDivider(cat, catCount, catSectionPts) : '';
      lastCat = cat;

      const gripHtml = ovClassCounts[cat] > 1
        ? `<span class="overview-group-grip" title="Drag to reorder within ${esc(catLabel)}" aria-label="Drag to reorder ${esc(g.name)} within its weight class" onclick="event.stopPropagation()" onpointerdown="App.onGripPointerDown(event,'${g.id}','.overview-group-card')"><svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.3"/><circle cx="7" cy="3" r="1.3"/><circle cx="3" cy="8" r="1.3"/><circle cx="7" cy="8" r="1.3"/><circle cx="3" cy="13" r="1.3"/><circle cx="7" cy="13" r="1.3"/></svg></span>`
        : '';
      return { cat, html: `${sectionDivider}<div class="overview-group-card card-deco${g.id === activeGroupId ? ' overview-group-active' : ''}" onclick="App.selectGroup('${g.id}')" role="button" tabindex="0" aria-current="${g.id === activeGroupId ? 'true' : 'false'}" aria-label="${esc(g.name)}, ${esc(catLabel)}, ${gPts} points" style="cursor:pointer;border-left-color:${catColor}" data-gcat="${cat}" data-gid="${g.id}">
        <div class="overview-group-top">
          ${gripHtml}
          ${artSrc ? `<div class="overview-group-art${artModularClass}"><img src="${artThumb ? thumbUrl(artSrc) : esc(artSrc)}" alt="" onerror="this.closest('.overview-group-art').remove()"></div>` : ''}
          <div class="overview-group-info">
            <div class="overview-group-name group-name-editable" onclick="event.stopPropagation(); App.editGroupName('${g.id}', this)" role="button" tabindex="0" title="Click to rename battlegroup">${esc(g.name)}</div>
            <div class="overview-group-meta">
              <span class="ship-tonnage-label ship-tonnage-${cat}" style="font-size: 12px;padding:1px 6px">${esc(catLabel)}</span>
              <span class="text-caption">${g.ships.length} ship${g.ships.length !== 1 ? 's' : ''}</span>
            </div>
            ${shipsLine && shipsLine !== g.name ? `<div class="overview-group-ships">${esc(shipsLine)}</div>` : ''}
            ${gErrorDot}
          </div>
          <div class="overview-group-right">
            <div class="overview-group-actions">
              <button class="overview-group-copy" onclick="event.stopPropagation(); App.copyGroup('${g.id}')" aria-label="Duplicate ${esc(g.name)}" title="Duplicate group"><svg width="19" height="19" viewBox="0 0 16 16"><g fill="currentColor"><path d="M4 9a3 3 0 0 0 3 3h4v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1z"/><path d="M13 1a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2zM9 5H7v2h2v2h2V7h2V5h-2V3H9z"/></g></svg></button>
              <button class="overview-group-remove" onclick="event.stopPropagation(); App.removeGroup('${g.id}')" aria-label="Remove ${esc(g.name)}" title="Remove group"><svg width="19" height="19" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>
            </div>
            <div class="overview-group-pts">${gPts} pts</div>
            ${stepperHtml}
          </div>
        </div>
      </div>` };
    });

    // Lay the groups out by weight class with each flagship at the end of its own
    // class. A class held only by a flagship gets its own section, in weight order.
    const placedFs = new Set();
    const emitFsSection = cat => {
      const cards = fsInCat(cat);
      if (!cards.length || placedFs.has(cat)) return '';
      placedFs.add(cat);
      return catDivider(cat, cards.length, cards.reduce((t, c) => t + c.pts, 0)) + cards.map(c => c.html).join('');
    };
    const fsOnlyCatsBefore = order => [...new Set(fsCards.map(c => c.cat))]
      .filter(c => !placedFs.has(c) && !groupItems.some(it => it.cat === c) && (GROUP_CAT_ORDER[c] ?? 9) < order)
      .sort((a, b) => (GROUP_CAT_ORDER[a] ?? 9) - (GROUP_CAT_ORDER[b] ?? 9));
    let groupCards = '';
    groupItems.forEach((it, i) => {
      fsOnlyCatsBefore(GROUP_CAT_ORDER[it.cat] ?? 9).forEach(c => { groupCards += emitFsSection(c); });
      groupCards += it.html;
      const next = groupItems[i + 1];
      if (!next || next.cat !== it.cat) {
        fsInCat(it.cat).forEach(c => { groupCards += c.html; });
        placedFs.add(it.cat);
      }
    });
    fsOnlyCatsBefore(Infinity).forEach(c => { groupCards += emitFsSection(c); });

    // Admirals + Station now render via renderAdmiralSlot / renderStationSlot
    // into the #admiral-slot / #station-slot containers in the sections below.

    // Secondary Objectives — pick 2 for your game (picked in a modal, like
    // admiral/station). The overview shows just the chosen ones + an edit button.
    let secondaryHtml = '';
    const secObjs = (rawFleetData && rawFleetData.secondaryObjectives) || [];
    if (secObjs.length) {
      const sel = f.secondaryObjectives || [];
      const chosen = secObjs.filter(o => sel.includes(o.name));
      secondaryHtml = `<div class="overview-section">
        <div class="overview-section-head">
          <div class="overview-section-label">Secondary Objectives</div>
          <button class="overview-add-group-btn" onclick="App.openSecondaryModal()">${sel.length ? 'Edit' : 'Choose 2'} ›</button>
        </div>
        ${chosen.length
          ? `<div class="overview-secondary-chosen">${chosen.map(o => `<span class="secondary-chip">${esc(o.name)}</span>`).join('')}</div>`
          : ''}
      </div>`;
    }

    // Validation summary is tucked into the legal mark's tooltip (hover to read
    // the full alerts), not shown as standalone lines. Errors first, then notes.
    const warnTitle = warnings.length
      ? [...errors, ...notes].map(w => w.msg).join('\n')
      : 'Legal fleet, ready to play';
    // The visible alert panel (errors + notes) now lives on the left rail
    // (#sidebar-alerts, filled by renderSidebarAlerts) so it's always in view.
    // Here we keep only the legal-check icon + pts pill in the overview header.

    // Sticky tallies row: Groups X/cap plus a per-weight-class count, Colossal
    // shown against its cap. These are the same numbers the left-rail tracker and
    // the composition bar use (countableGroups / maxGroupsFor / colossalMax), just
    // pinned to the top of the scrolling list so they never leave view.
    const totalGroupCap = maxGroupsFor(f);
    const groupTally = countableGroups(f).length;
    const colCap = sizeInfo.colossalMax ?? 0;
    const classChips = ['light', 'medium', 'heavy', 'colossal']
      .filter(c => (ovClassCounts[c] || 0) > 0 || (c === 'colossal' && colCap > 0))
      .map(c => {
        const n = ovClassCounts[c] || 0;
        const label = CATEGORY_LABELS[c] || c;
        const cap = c === 'colossal' ? `/${colCap}` : '';
        const over = c === 'colossal' && n > colCap;
        return `<span class="tally-chip tally-${c}${over ? ' is-over' : ''}"><span class="tally-dot"></span>${esc(label)} <b>${n}${cap}</b></span>`;
      }).join('');
    const talliesHtml = `<div class="overview-tallies">
      <span class="tally-chip tally-groups${groupTally > totalGroupCap ? ' is-over' : ''}">Groups <b>${groupTally}/${totalGroupCap}</b></span>
      ${classChips}
    </div>`;

    return `
      <div class="fleet-overview">
        <div class="overview-topbar">
        <div class="overview-header">
          <div class="overview-header-left">
            ${fIcon ? `<img src="${fIcon}" alt="" class="overview-faction-icon">` : ''}
            <div>
              <div class="overview-pts-line"><span class="overview-pts-big">${pts}</span><span class="overview-pts-cap">/ <input class="overview-pts-cap-input" type="number" min="0" step="50" value="${effMax(f) !== 99999 ? effMax(f) : ''}" placeholder="∞" title="Set a custom points limit" aria-label="Points limit" onclick="event.stopPropagation()" onchange="App.setCustomMax(this.value)"> pts${isCustomMax(f) ? ` <button class="overview-pts-reset" title="Reset to ${esc(sizeInfo.label)} default (${sizeInfo.max})" onclick="App.setCustomMax('')">&#8635;</button>` : ''}</span></div>
            </div>
          </div>
          <div class="overview-header-right">
            ${warnings.length === 0
              ? `<span class="overview-legal-check" title="${esc(warnTitle)}"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="8"/><path d="M6.3 10.3 8.8 12.8 13.7 7.2"/></svg></span>`
              : `<span class="overview-legal-check is-illegal" title="${esc(warnTitle)}"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="8"/><line x1="10" y1="5.6" x2="10" y2="10.6"/><circle cx="10" cy="13.9" r="0.95" fill="currentColor" stroke="none"/></svg></span>`}
            ${effMax(f) !== 99999 ? (pts > effMax(f) ? `<span class="overview-legal-pill is-illegal">${pts - effMax(f)} pts over</span>` : `<span class="overview-legal-pill is-ok">${effMax(f) - pts} pts left</span>`) : ''}
          </div>
        </div>
        ${talliesHtml}
        </div>
        <div class="overview-desc float-field" onclick="this.querySelector('.overview-desc-input')?.focus()">
          <textarea class="overview-desc-input" id="overview-desc-ta" placeholder=" " rows="2" onblur="App.saveFleetDesc(this.value)" onkeydown="if(event.key==='Escape'){this.blur()}">${esc(f.description || '')}</textarea>
          <label class="float-label" for="overview-desc-ta">Add fleet notes</label>
        </div>
        <div class="overview-section">
          <div class="overview-section-head is-actions-only">
            <button class="overview-add-group-btn" onclick="App.addGroup()" aria-label="Add a battle group"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg> Add Group</button>
          </div>
          <div class="overview-groups">${groupCards}</div>
          <div class="add-ship-area add-group-cta" onclick="App.addGroup()" role="button" tabindex="0" aria-label="Add a battle group" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.addGroup()}">
            <span style="font-size:var(--text-sm);font-weight:var(--weight-semibold)"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="vertical-align:-2px"><path d="M8 3v10M3 8h10"/></svg> Add Group</span>
          </div>
        </div>
        <div class="overview-section">
          <div id="admiral-slot"></div>
        </div>
        <div class="overview-section">
          <div id="station-slot"></div>
        </div>
        ${secondaryHtml}
      </div>`;
  }

  function saveFleetDesc(val) {
    if (!currentFleet) return;
    currentFleet.description = val.trim();
    saveFleets();
  }

  function toggleSecondaryObjective(idx) {
    if (!currentFleet) return;
    const objs = (rawFleetData && rawFleetData.secondaryObjectives) || [];
    const obj = objs[idx];
    if (!obj) return;
    currentFleet.secondaryObjectives = currentFleet.secondaryObjectives || [];
    const i = currentFleet.secondaryObjectives.indexOf(obj.name);
    if (i >= 0) currentFleet.secondaryObjectives.splice(i, 1);
    else {
      // Pick up to 2. When two are already chosen, swap out the oldest rather than
      // forcing the player to deselect one first (no "click off then on" dance).
      if (currentFleet.secondaryObjectives.length >= 2) currentFleet.secondaryObjectives.shift();
      currentFleet.secondaryObjectives.push(obj.name);
    }
    saveFleets();
    renderOverviewPanel();
    const modal = document.getElementById('modal-secondary');
    if (modal && modal.classList.contains('active')) renderSecondaryModalBody();
  }

  function renderSecondaryModalBody() {
    if (!currentFleet) return;
    const secObjs = (rawFleetData && rawFleetData.secondaryObjectives) || [];
    const sel = currentFleet.secondaryObjectives || [];
    const sub = document.getElementById('secondary-modal-sub');
    if (sub) sub.textContent = sel.length >= 2 ? 'Both chosen. Tap another to swap it in, or tap a chosen one to drop it.' : `Pick ${2 - sel.length} more, choose 2 for your game.`;
    const doneBtn = document.getElementById('secondary-done-btn');
    if (doneBtn) doneBtn.textContent = `Done (${Math.min(sel.length, 2)}/2)`;
    const body = document.getElementById('secondary-modal-body');
    if (body) body.innerHTML = `<div class="secondary-list">${secObjs.map((o, i) => {
      const on = sel.includes(o.name);
      const locked = !on && sel.length >= 2;
      return `<div class="secondary-item${on ? ' selected' : ''}${locked ? ' locked' : ''}" onclick="App.toggleSecondaryObjective(${i})" role="button" tabindex="0" aria-pressed="${on}">
        <span class="secondary-check">${on ? CHECK_SVG : ''}</span>
        <div class="secondary-body">
          <div class="secondary-name">${esc(o.name)}</div>
          <div class="secondary-desc">${esc(o.description)}</div>
        </div>
      </div>`;
    }).join('')}</div>`;
  }

  function openSecondaryModal() {
    if (!currentFleet) return;
    renderSecondaryModalBody();
    openModal('modal-secondary');
  }

  // ── Active Group View ──
  // Full render of both centre + right panels. Use the narrower
  // renderOverviewPanel / renderDetailPanel when only one side changed —
  // notably group selection, which must NOT rebuild the overview.
  function renderActiveGroup() {
    renderOverviewPanel();
    renderDetailPanel();
  }

  function renderOverviewPanel() {
    if (!currentFleet) return;
    const overviewEl = document.getElementById('builder-overview');
    if (overviewEl) {
      overviewEl.innerHTML = renderFleetOverview();
      // Admiral + Station now live in the overview (moved out of the sidebar);
      // their slot containers are recreated by the innerHTML above, so fill them.
      renderAdmiralSlot();
      renderStationSlot();
    }
    renderSidebarAlerts();
  }

  // Fleet legality alerts on the left rail (#sidebar-alerts): errors (red) first,
  // then soft notes (amber). Always visible, so issues aren't missed below the fold.
  function renderSidebarAlerts() {
    const el = document.getElementById('sidebar-alerts');
    if (!el || !currentFleet) return;
    const warnings = validateFleet(currentFleet);
    const errors = warnings.filter(w => w.type === 'error');
    const notes = warnings.filter(w => w.type === 'warn');
    el.innerHTML = warnings.length
      ? `<div class="overview-alerts ${errors.length ? 'has-errors' : 'has-warns'}">
          <div class="overview-alerts-head">${errors.length ? `${errors.length} issue${errors.length !== 1 ? 's' : ''} to fix` : `${notes.length} note${notes.length !== 1 ? 's' : ''}`}</div>
          <ul class="overview-alerts-list">${[...errors, ...notes].map(w => `<li class="oa-${w.type}">${esc(w.msg)}</li>`).join('')}</ul>
        </div>`
      : '';
  }

  function renderDetailPanel() {
    const detailEl = document.getElementById('builder-detail');
    if (!currentFleet || !detailEl) return;

    // A famous admiral's flagship selected from the overview shows here, exactly
    // like a normal battlegroup (its full ship card in the detail panel).
    if (activeFlagship != null) {
      const fa = (currentFleet.admirals || [])[activeFlagship];
      const fdb = fa && fa.shipKey ? findShipInDB(currentFleet.faction, 'famous_admirals', fa.shipKey) : null;
      if (fa && fdb) {
        detailEl.classList.remove('hidden');
        detailEl.innerHTML = renderFlagshipDetail(activeFlagship, fa, fdb);
        return;
      }
      activeFlagship = null;
    }

    // Detail panel: show when a group is selected
    if (!activeGroupId) {
      detailEl.classList.add('hidden');
      return;
    }

    const group = currentFleet.battleGroups.find(g => g.id === activeGroupId);
    if (!group || !group.ships || group.ships.length === 0) {
      detailEl.classList.add('hidden');
      return;
    }

    detailEl.classList.remove('hidden');

    const groupPts = group.ships.reduce((t, s) => t + (s.points || 0), 0);

    // First-ship facts for the header (a group is one ship profile, so the
    // header is the single authoritative title — name/tonnage/badges live here,
    // not repeated on the card body below).
    let tonnageBadge = '';
    let headerBadges = '';
    let titleHtml = `<h2 class="group-title" id="detail-group-title">${esc(group.name)}</h2>`;
    if (group.ships.length > 0) {
      const fs0 = group.ships[0];
      const firstDb = findShipInDB(currentFleet.faction, fs0.groupCategory, fs0.shipKey);
      const ton = firstDb ? (firstDb.tonnage || '') : '';
      if (ton) {
        const tonClass = ton.toLowerCase().replace(/\s+/g, '-');
        tonnageBadge = `<span class="badge badge-tonnage badge-tonnage-${tonClass}">${esc(tonLabel(ton))}</span>`;
      }
      if (firstDb) {
        if (firstDb.isUnique) headerBadges += '<span class="ship-badge ship-badge-unique">Unique</span>';
        else if (firstDb.isRare) headerBadges += '<span class="ship-badge ship-badge-rare">Rare</span>';
        const gmin = firstDb.groupMin || 1, gmax = firstDb.groupMax || 1;
        if (gmax > 1) headerBadges += `<span class="ship-badge ship-badge-group">${gmin}–${gmax}</span>`;
        titleHtml = `<h2 class="group-title ship-card-name-link" id="detail-group-title" onclick="App.openShipDetail('${currentFleet.faction}','${fs0.groupCategory}','${fs0.shipKey}')">${esc(group.name)}</h2>`;
      }
    }

    // Check for group-level validation errors
    let groupWarnings = '';
    const groupErrors = validateGroupSize(group, currentFleet);
    if (groupErrors.length > 0) {
      groupWarnings = `<div class="group-warnings">${groupErrors.map(e =>
        `<div class="group-warning-item">${esc(e)}</div>`
      ).join('')}</div>`;
    }

    // Fleet budget context
    const fleetPts = calcFleetPoints(currentFleet);
    const sizeInfo = GAME_SIZES[currentFleet.gameSize] || GAME_SIZES.clash;
    const remaining = effMax(currentFleet) - fleetPts;
    const budgetClass = remaining < 0 ? 'budget-over' : remaining < 50 ? 'budget-tight' : '';

    // Quantity stepper (shown in the header's upper-right, under Remove) — only
    // when the ship's group size can actually vary.
    let qtyStepper = '';
    if (group.ships.length > 0) {
      const firstShip = group.ships[0];
      const dbFirst = findShipInDB(currentFleet.faction, firstShip.groupCategory, firstShip.shipKey);
      const groupMax = dbFirst ? (dbFirst.groupMax || 12) : 12;
      const groupMin = dbFirst ? (dbFirst.groupMin || 1) : 1;
      if (groupMax > groupMin) {
        const atMax = group.ships.length >= groupMax;
        const atMin = group.ships.length <= groupMin;
        qtyStepper = `
        <div class="group-qty-stepper" title="${groupMin}–${groupMax} per group">
          <button class="group-qty-btn" onclick="App.removeLastShip('${group.id}')" ${atMin ? 'disabled' : ''} aria-label="Remove one">&minus;</button>
          <span class="group-qty-num">×${group.ships.length}</span>
          <button class="group-qty-btn" onclick="App.addSameShip('${group.id}')" ${atMax ? 'disabled' : ''} aria-label="Add one more">+</button>
        </div>`;
      }
    }

    let html = `
    <button class="detail-back mobile-only" onclick="App.selectGroup('${group.id}')">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L4 8l6 6"/></svg> Back to fleet
    </button>
    <div class="group-header-bar">
      <div class="flex items-center gap-md flex-wrap">
        ${titleHtml}
        <button class="group-rename-btn" onclick="App.editGroupName('${group.id}', document.getElementById('detail-group-title'))" title="Rename battlegroup" aria-label="Rename battlegroup"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M11.5 2.5l2 2L6 12l-2.5.5L4 10z"/></svg></button>
        ${headerBadges}
        ${tonnageBadge}
        <span class="badge badge-navy">${groupPts} pts</span>
      </div>
      <div class="group-header-actions">
        <button class="btn btn-danger btn-sm" onclick="App.removeGroup('${group.id}')"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h12M5 4V2h6v2M6 7v5M10 7v5"/><path d="M3 4l1 10h8l1-10"/></svg> Remove</button>
        ${qtyStepper}
      </div>
    </div>
    ${groupWarnings}`;

    if (group.ships.length > 0) {
      html += '<div class="group-ships-list">';
      // Collapse identical ships (same loadout selection) into a single card
      // with a ×N count instead of repeating the whole card per copy.
      const sigOrder = [];
      const sigGroups = {};
      group.ships.forEach(ship => {
        const sig = JSON.stringify(ship.loadouts || {});
        if (!sigGroups[sig]) { sigGroups[sig] = []; sigOrder.push(sig); }
        sigGroups[sig].push(ship);
      });
      sigOrder.forEach(sig => {
        const ships = sigGroups[sig];
        const rep = ships[0];
        const dbShip = findShipInDB(currentFleet.faction, rep.groupCategory, rep.shipKey);
        html += renderGroupShipEntry(rep, dbShip, group.id, ships.length);
      });
      html += '</div>';
      // Quantity controls now live in the header's upper-right (group-qty-stepper).
      // (Launch Asset Reference renders inline on each ship card.)
    }

    detailEl.innerHTML = html;
    const renameBtn = detailEl.querySelector('.group-rename-btn');
    if (renameBtn) setTimeout(() => maybeShowRenameTip(renameBtn), 500);
  }

  function renderWeaponHeader(omitName) {
    return `<div class="weapon-row weapon-row-header">
      ${omitName === true ? '' : '<span class="weapon-col weapon-col-name">Weapon</span>'}
      <span class="weapon-col weapon-col-arc">Arc</span>
      <span class="weapon-col weapon-col-att">Att</span>
      <span class="weapon-col weapon-col-lock">Lk</span>
      <span class="weapon-col weapon-col-dmg">Dmg</span>
      <span class="weapon-col weapon-col-special">Special</span>
    </div>`;
  }

  const WEAPON_TYPE_LABELS = { K: 'Kinetic', E: 'Energy', C: 'Core' };

  const WEAPON_TYPE_ICONS = {
    // Kinetic = the proper kinetic-impact glyph (never a star), supplied by Jet.
    K: '<svg width="14" height="14" viewBox="0 0 32 32" fill="#0057A3" aria-label="Kinetic"><path d="M30.83 30.773c-0.233 0.070-0.349-0.045-0.473-0.103-3.406-1.623-6.832-3.204-10.115-5.071-0.091-0.052-0.204-0.108-0.32-0.157l-0.023-0.009c-0.559-0.237-0.816-0.158-1.126 0.378-0.126 0.221-0.261 0.494-0.381 0.774l-0.022 0.057c-0.74 1.654-1.474 3.312-2.218 4.966-0.057 0.127-0.080 0.284-0.251 0.391-0.273-0.571-0.546-1.131-0.809-1.695q-0.958-2.044-1.913-4.091c-0.085-0.19-0.169-0.347-0.263-0.498l0.010 0.018c-0.263-0.417-0.558-0.517-1.019-0.334-0.212 0.095-0.387 0.187-0.555 0.288l0.023-0.013c-3.301 1.791-6.633 3.523-9.956 5.261-0.063 0.052-0.145 0.083-0.234 0.083-0.010 0-0.021-0-0.031-0.001l0.001 0c-0.121-0.129 0.028-0.23 0.072-0.328 1.607-3.452 3.185-6.92 5.092-10.223 0.045-0.079 0.090-0.158 0.127-0.241 0.29-0.655 0.116-1.128-0.546-1.42-0.614-0.27-1.242-0.508-1.856-0.785-1.351-0.608-2.697-1.238-4.045-1.859 0.062-0.218 0.249-0.226 0.387-0.292q2.621-1.253 5.259-2.493c0.082-0.039 0.166-0.074 0.247-0.109 0.805-0.399 0.914-0.724 0.476-1.506-1.044-1.879-2.038-3.776-3.025-5.675q-1.168-2.244-2.322-4.497c-0.052-0.102-0.166-0.194-0.12-0.337 0.166-0.076 0.282 0.050 0.402 0.109 3.435 1.643 6.88 3.268 10.206 5.132 0.015 0.009 0.028 0.022 0.045 0.031 0.848 0.455 1.158 0.359 1.565-0.531 0.835-1.83 1.658-3.668 2.486-5.502 0.073-0.161 0.102-0.348 0.293-0.494 0.347 0.764 0.689 1.512 1.026 2.263q0.793 1.762 1.579 3.526c0.029 0.067 0.059 0.133 0.090 0.199 0.429 0.914 0.764 1.024 1.659 0.52 3.286-1.856 6.661-3.544 10.026-5.251 0.091-0.046 0.175-0.129 0.299-0.109 0.073 0.161-0.053 0.275-0.109 0.394-1.604 3.434-3.193 6.88-5.051 10.185-0.009 0.016-0.022 0.030-0.029 0.046-0.442 0.835-0.358 1.136 0.507 1.529 1.849 0.842 3.664 1.754 5.485 2.652l0.302 0.156c-0.074 0.204-0.278 0.212-0.427 0.278-1.719 0.775-3.443 1.54-5.164 2.31-1.092 0.488-1.192 0.794-0.608 1.826 1.896 3.352 3.598 6.8 5.346 10.251zM7.572 7.754c-0.016-0.050-0.055-0.091-0.094-0.046s0.007 0.074 0.056 0.082c0.048 0.312 0.236 0.566 0.376 0.835 0.954 1.856 1.92 3.698 2.887 5.556-1.27 0.604-2.537 1.208-3.858 1.838 1.31 0.681 2.602 1.239 3.88 1.821-1.192 2.14-2.203 4.307-3.167 6.494l0.095 0.079c2.1-1.104 4.2-2.207 6.321-3.323l1.866 3.943 1.78-3.957c2.146 1.179 4.311 2.206 6.544 3.218-0.012-0.071-0.027-0.133-0.045-0.193l0.003 0.010c-0.988-1.981-1.973-3.962-3.040-5.897-0.218-0.398-0.218-0.399 0.211-0.592 0.828-0.369 1.659-0.733 2.484-1.107 0.287-0.131 0.596-0.218 0.915-0.463l-3.81-1.876q1.778-3.23 3.267-6.574c-2.218 1.052-4.383 2.141-6.536 3.336l-1.823-4.040c-0.624 1.377-1.22 2.691-1.824 4.024-1.92-1.064-3.853-1.983-5.788-2.893-0.227-0.104-0.439-0.259-0.701-0.276z"/><path d="M15.906 12.777c1.75 0.009 3.165 1.43 3.165 3.181 0 1.757-1.424 3.181-3.181 3.181s-3.181-1.424-3.181-3.181c0-0 0-0.001 0-0.001v0c0.006-1.758 1.432-3.18 3.191-3.18 0.002 0 0.005 0 0.007 0h-0zM16.799 15.935c-0.012-0.483-0.406-0.871-0.891-0.871-0.492 0-0.891 0.399-0.891 0.891 0 0.007 0 0.015 0 0.022l-0-0.001c0.019 0.48 0.413 0.863 0.896 0.863 0.015 0 0.030-0 0.044-0.001l-0.002 0c0.473-0.034 0.844-0.426 0.844-0.905 0 0 0-0 0-0v0z"/></svg>',
    E: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#92400E"><path d="M9 1L4 8h4l-1 7 6-8H9l1-6z"/></svg>',
    C: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="#c43c2f" stroke-width="1.5"><circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="2"/></svg>'
  };

  // Launch-asset TYPE icons for the picker cards, so you can tell at a glance what a
  // ship can launch (fighters, fire ships, mines, dropships/landers, torpedoes, or
  // something else). Detection is by the load name.
  // Distinct launch-asset types (each its own worded chip). Order matters: the
  // more specific patterns (drop pod, boarding pod, bulk lander) are listed before
  // generic ones so e.g. "Drop Pod" never reads as a "Dropship".
  const LAUNCH_TYPE_DEFS = [
    { key: 'fighters', re: /fighter/i, label: 'Fighters',
      icon: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1l5.5 13L8 11l-5.5 3z"/></svg>' },
    { key: 'bombers', re: /bomber/i, label: 'Bombers',
      icon: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 15L2.5 3h11z"/></svg>' },
    { key: 'torpedoes', re: /torpedo/i, label: 'Torpedoes',
      icon: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><rect x="1.5" y="6" width="9" height="4" rx="2"/><path d="M10.5 8l4-2.2v4.4z"/></svg>' },
    { key: 'boardingpods', re: /boarding\s*pod/i, label: 'Boarding Pods',
      icon: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="2" width="8" height="12" rx="4"/><circle cx="8" cy="6" r="1.3" fill="currentColor" stroke="none"/></svg>' },
    { key: 'bulklanders', re: /bulk\s*lander/i, label: 'Bulk Landers',
      icon: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1.5v8M4.5 6.5L8 10l3.5-3.5M2.5 14h11"/></svg>' },
    { key: 'dropships', re: /dropship/i, label: 'Dropships',
      icon: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5l5 4 5-4M3 9.5l5 4 5-4"/></svg>' },
    { key: 'droppods', re: /drop\s*pod/i, label: 'Drop Pods',
      icon: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5" y="1.5" width="6" height="9" rx="3" fill="currentColor" stroke="none"/><path d="M5.5 12.5L8 15l2.5-2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
    { key: 'fireships', re: /fire\s*ship/i, label: 'Fire Ships',
      // Phosphor "fire-simple" (MIT) — an actual flame silhouette; the old hand-drawn
      // one read as a teardrop blob at this size.
      icon: '<svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor"><path d="M143.38,17.85a8,8,0,0,0-12.63,3.41l-22,60.41L84.59,58.26a8,8,0,0,0-11.93.89C51,87.53,40,116.08,40,144a88,88,0,0,0,176,0C216,84.55,165.21,36,143.38,17.85ZM128,216a72.08,72.08,0,0,1-72-72c0-22,8.09-44.79,24.06-67.84l26.37,25.58a8,8,0,0,0,13.09-3l22.27-61.07C164.21,58.08,200,97.91,200,144A72.08,72.08,0,0,1,128,216Z"/></svg>' },
    { key: 'mines', re: /\bmine/i, label: 'Mines',
      icon: '<svg width="14" height="14" viewBox="0 0 16 16"><circle cx="8" cy="8" r="3.4" fill="currentColor"/><g stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M8 1.6v2.3M8 12.1v2.3M1.6 8h2.3M12.1 8h2.3M3.4 3.4l1.6 1.6M11 11l1.6 1.6M12.6 3.4 11 5M5 11l-1.6 1.6"/></g></svg>' },
  ];
  const LAUNCH_TYPE_OTHER = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="3"/><path d="M8 1.6v2M8 12.4v2M1.6 8h2M12.4 8h2" stroke-linecap="round"/></svg>';

  function shipLaunchIcons(dbShip, factionKey) {
    if (!dbShip) return '';
    const names = new Set();
    const add = loads => (loads || []).forEach(l => { if (l && l.name) String(l.name).split(/\s*&\s*/).forEach(p => names.add(p.trim().toLowerCase())); });
    add(dbShip.loads);
    (dbShip.loadoutOptions || []).forEach(lo => (lo.options || []).forEach(o => add(o.loads)));
    // Only show system-option launch types for fully-modular ships (no base loads);
    // ships with fixed launches (like the Zenith) shouldn't show optional extras here.
    const hasBaseLaunches = (dbShip.loads && dbShip.loads.length > 0) ||
      (dbShip.loadoutOptions || []).some(lo => lo.options.some(o => o.loads && o.loads.length > 0));
    if (!hasBaseLaunches) {
      const list = systemsListFor(dbShip, factionKey);
      if (list) (list.options || []).forEach(o => add(o.loads));
    }
    if (!names.size) return '';
    const arr = [...names];
    const icons = [];
    LAUNCH_TYPE_DEFS.forEach(t => { if (arr.some(n => t.re.test(n))) icons.push(`<span class="launch-type-chip">${t.icon}<span>${esc(t.label)}</span></span>`); });
    if (arr.some(n => !LAUNCH_TYPE_DEFS.some(t => t.re.test(n)))) icons.push(`<span class="launch-type-chip">${LAUNCH_TYPE_OTHER}<span>Other launch asset</span></span>`);
    return icons.length ? `<div class="ship-card-launch"><span class="launch-cap-lead">Launches</span>${icons.join('')}</div>` : '';
  }

  // Bombardment capability tag for ship cards (sibling to the Launches tag).
  function shipBombardmentTag(dbShip) {
    if (!dbShip || !shipHasBombardment(dbShip)) return '';
    // Phosphor "meteor" (MIT) — a body streaking down with a trail, which reads as
    // orbital bombardment. The old circle-with-ticks was indistinguishable from the
    // "Other launch asset" glyph at this size.
    const icon = '<svg width="13" height="13" viewBox="0 0 256 256" fill="currentColor"><path d="M96,120a40,40,0,1,0,40,40A40,40,0,0,0,96,120Zm0,64a24,24,0,1,1,24-24A24,24,0,0,1,96,184Zm125.66-61.66a8,8,0,0,1,0,11.32l-48,48a8,8,0,0,1-11.32-11.32l48-48A8,8,0,0,1,221.66,122.34ZM160,136a8,8,0,0,1-5.66-13.66l24-24a8,8,0,0,1,11.32,11.32l-24,24A8,8,0,0,1,160,136Zm69.66-66.34-16,16a8,8,0,0,1-11.32-11.32l16-16a8,8,0,0,1,11.32,11.32ZM122.34,90.34l72-72a8,8,0,1,1,11.32,11.32l-72,72a8,8,0,0,1-11.32-11.32ZM146.91,199.6a8,8,0,0,1,0,11.31A72,72,0,1,1,45.09,109.09l82.74-82.75a8,8,0,1,1,11.32,11.32L56.4,120.4a56,56,0,0,0,79.2,79.2A8,8,0,0,1,146.91,199.6Z"/></svg>';
    return `<div class="ship-card-launch ship-card-bombard"><span class="launch-cap-lead">Bombardment</span><span class="launch-type-chip">${icon}<span>Orbital bombardment</span></span></div>`;
  }

  const ARC_LABELS = {
    'B': 'Broadside (Port & Starboard)',
    'F': 'Front',
    'F/S': 'Front & Side',
    'F/S/R': 'Front, Side & Rear',
    'FN': 'Front Narrow',
    'Fn': 'Front Narrow',
    'S': 'Side',
    'SL': 'Side Left',
    'SR': 'Side Right',
    'R': 'Rear',
    '*': 'Shuriken Arcs: 5 unique 72° arcs (see Disintegrator Bank)'
  };

  // Firing-arc glyphs, tuned for legibility at ~16px in weapon rows: bow points up,
  // a bolder ring + an edge stroke on each wedge so even narrow arcs read. FN/RN are
  // 30deg (the rule's 22deg is an invisible sliver at this size); Broadside (B) uses
  // wider fore/aft gaps so it stays distinct from the full F/S/R disc when tiny.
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

  const STAT_ICONS = {
    scan:   '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M3,12 A9,9 0 0,1 21,12"/><path d="M7,12 A5,5 0 0,1 17,12"/><circle cx="12" cy="12" fill="currentColor" r="1.5" stroke="none"/></svg>',
    sig:    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="11"/></svg>',
    thrust: '<svg width="14" height="14" viewBox="0 0 24 24"><polygon fill="currentColor" points="4,4 20,12 4,20 8,12"/></svg>',
    hull:   '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="12,2 22,8 22,16 12,22 2,16 2,8"/></svg>',
    es:     '<svg width="14" height="14" viewBox="0 0 16 22"><rect fill="#FAECC8" height="24" rx="2.5" width="18" x="-1" y="-1"/><path d="M8,0.5 C8,0.5 0.5,3.5 0.5,3.5L0.5,10.5 C0.5,16 8,21.5 8,21.5 C8,21.5 15.5,16 15.5,10.5L15.5,3.5Z" fill="#1C1A17"/><path d="M8.5,4.5 L5,11 L7.5,11 L6,18.5 L12,9.5 L9,9.5 L11,4.5Z" fill="#FAECC8"/></svg>',
    ks:     '<svg width="14" height="14" viewBox="0 0 16 22"><rect fill="#D0E4FF" height="24" rx="2.5" width="18" x="-1" y="-1"/><path d="M5.5,0 L10.5,0 L10.5,3 L5.5,3Z" fill="#1C1A17"/><path d="M3,3 C1,5 0,8 0,11L0,15 L3,15 L3,18 C3,20 5.5,21.5 8,21.5 C10.5,21.5 13,20 13,18L13,15 L16,15 L16,11 C16,8 15,5 13,3Z" fill="#1C1A17"/><rect fill="#D0E4FF" height="2" rx="0.5" width="7" x="4.5" y="10"/><rect fill="#D0E4FF" height="7" rx="0.5" width="2" x="7" y="10"/></svg>',
    bs:     '<svg width="14" height="14" viewBox="0 0 16 22"><rect fill="#E8E5DF" height="24" rx="2.5" width="18" x="-1" y="-1"/><path d="M8,1 C8,1 1,4 1,4L1,11 C1,16.5 8,21 8,21 C8,21 15,16.5 15,11L15,4Z" fill="none" stroke="#1C1A17" stroke-width="1.5"/><line stroke="#1C1A17" stroke-linecap="round" stroke-width="1.2" x1="4" x2="12" y1="11" y2="11"/></svg>',
    // Phosphor "circles-three" (MIT) — three grouped bodies, i.e. how many of this
    // ship form one battle group. Two flat dots read as an ellipsis, not a group.
    g:      '<svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor"><path d="M172,76a44,44,0,1,0-44,44A44.05,44.05,0,0,0,172,76Zm-44,28a28,28,0,1,1,28-28A28,28,0,0,1,128,104Zm60,24a44,44,0,1,0,44,44A44.05,44.05,0,0,0,188,128Zm0,72a28,28,0,1,1,28-28A28,28,0,0,1,188,200ZM68,128a44,44,0,1,0,44,44A44.05,44.05,0,0,0,68,128Zm0,72a28,28,0,1,1,28-28A28,28,0,0,1,68,200Z"/></svg>'
  };

  const STAT_META = {
    scan:   { label: 'Scan',   title: 'Scan range, detection distance' },
    sig:    { label: 'Sig',    title: 'Signature, how visible the ship is' },
    thrust: { label: 'Thrust', title: 'Thrust, movement speed' },
    hull:   { label: 'Hull',   title: 'Hull points, structural integrity' },
    es:     { label: 'ES',     title: 'Energy Save, defence save against Energy hits', cssClass: 'stat-cell-es' },
    ks:     { label: 'KS',     title: 'Kinetic Save, defence save against Kinetic hits', cssClass: 'stat-cell-ks' },
    bs:     { label: 'BS',     title: 'Backup Save, a last line of defence save', cssClass: 'stat-cell-bs' },
    g:      { label: 'G',      title: 'Group Size, how many of this ship may operate together as a Group' }
  };

  // Adjust the numeric part of a stat value by a signed delta, keeping its suffix
  // (so "8\"" + 3 -> "11\"", a save "4+" - 1 -> "3+", "12" + 2 -> "14").
  function adjustStatValue(v, delta) {
    if (v == null) return v;
    const s = String(v);
    const m = s.match(/-?\d+/);
    if (!m) return v;
    return s.slice(0, m.index) + (parseInt(m[0], 10) + delta) + s.slice(m.index + m[0].length);
  }

  // Effective stats for a built ship: apply any selected loadout option's
  // statMods (e.g. a Drive Refit's +3" Thrust) onto the base stats. Returns
  // { stats, mods } where mods maps stat-key -> total delta, so the grid can
  // colour the cells the upgrade changed.
  function effectiveStats(dbShip, ship, factionKey) {
    const stats = Object.assign({}, dbShip);
    const mods = {};
    const apply = (sm) => {
      if (!sm) return;
      Object.entries(sm).forEach(([k, delta]) => {
        stats[k] = adjustStatValue(stats[k], delta);
        mods[k] = (mods[k] || 0) + delta;
      });
    };
    // Loadout options (either/or refits, e.g. UCM Drive Refit).
    const opts = dbShip && Array.isArray(dbShip.loadoutOptions) ? dbShip.loadoutOptions : [];
    opts.forEach((lo, i) => {
      const sel = ship && ship.loadouts ? ship.loadouts[i] : undefined;
      const opt = lo.options && lo.options[sel];
      if (opt) apply(opt.statMods);
    });
    // Selected system/hardpoint options (e.g. Resistance Scanner Array Scan +4").
    if (factionKey && ship && Array.isArray(ship.systems) && ship.systems.length) {
      const list = systemsListFor(dbShip, factionKey);
      if (list) ship.systems.forEach(name => { const o = findSystemOption(list, name); if (o) apply(o.statMods); });
    }
    return { stats, mods };
  }

  function renderStatGrid(ship, mods) {
    // 2-col grid, each main stat paired with a save on its row, Hull full-width:
    //   Scan | KS,  Sig | ES,  Thrust | BS,  Hull (spans both).
    // Each save is its own cell (not a combined column). `mods` (optional) marks
    // stats changed by a selected upgrade so the cell reads in the upgrade colour.
    const cell = (k, cls = '') => {
      const v = ship[k];
      if (v === undefined || v === 0) return '';
      const meta = STAT_META[k];
      let extra = meta.cssClass || '';
      if (k === 'bs' && (v === '-' || v === '--')) extra = 'stat-cell-none';
      const md = mods && mods[k];
      if (md) extra += ' stat-cell-modified';
      const icon = STAT_ICONS[k] || '';
      const title = md ? `${meta.title} (upgraded ${md > 0 ? '+' + md : md})` : meta.title;
      return `<div class="stat-cell ${extra} ${cls}" title="${title}">
        ${icon ? `<span class="stat-cell-icon">${icon}</span>` : ''}
        <span class="stat-cell-text">
          <span class="stat-cell-value">${v}</span>
          <span class="stat-cell-label">${meta.label}</span>
        </span>
      </div>`;
    };
    // Reinforced Armour is an armour rule, so surface it as a chip on the Hull cell.
    const raHay = (ship.special || '') + ' ' + (ship.special_rules || []).join(' ');
    let hullCell = cell('hull', 'stat-cell-wide');
    if (hullCell && /Reinforced Armour/i.test(raHay)) {
      const ra = lookupRuleFull('Reinforced Armour');
      const raChip = ra && ra.description
        ? `<span class="stat-ra-chip has-tooltip" data-rule-desc="${esc(ra.description)}" onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">Reinforced Armour</span>`
        : `<span class="stat-ra-chip">Reinforced Armour</span>`;
      hullCell = hullCell.replace('</div>', raChip + '</div>');
    }
    const cells = [
      cell('thrust'), cell('ks'),
      cell('scan'), cell('es'),
      cell('sig'),  cell('bs'),
      hullCell
    ].filter(Boolean).join('');
    return cells ? `<div class="stat-grid">${cells}</div>` : '';
  }

  // Weapon special rules — descriptions from the rulebook
  function lookupRule(name) {
    // Shared rules lookup: try exact, then base keyword (strip numeric suffix),
    // then base-X form (BSData uses e.g. "Crippling-X" for parameterized rules)
    // Returns description string only
    const full = lookupRuleFull(name);
    return full ? full.description : '';
  }

  // Substitute the actual parameter value into a resolved "-X" rule so e.g.
  // "Reave-2" reads "...reduce ... by 2" instead of "...by X".
  function ruleWithValue(rule, val) {
    if (!rule || !val || !/\bX\b/.test(rule.description || '')) return rule;
    return { description: rule.description.replace(/\bX\b/g, val), page: rule.page, section: rule.section };
  }
  function lookupRuleFull(name) {
    // Returns {description, page} or null. Single source of truth: the shared
    // rules glossary (data/fleet-index.json). Resolve parameterized keywords to
    // their base "-X" entry — numeric suffixes ("Reave 2") and letter/word
    // suffixes alike ("Calibre-H", "Crippling-Fire" -> "Calibre-X"/"Crippling-X")
    // — and substitute the value (2, H, …) into the description's X placeholders.
    if (sharedRulesDB[name]) return sharedRulesDB[name];
    const numM = name.match(/^(.*?)[-\s]?(\d+)$/);
    if (numM) {
      const base = numM[1].trim(), val = numM[2];
      const hit = sharedRulesDB[base] || sharedRulesDB[base + '-X'];
      if (hit) return ruleWithValue(hit, val);
    }
    const hi = name.lastIndexOf('-');
    if (hi > 0) {
      const pb = name.slice(0, hi).trim(), val = name.slice(hi + 1).trim();
      const hit = sharedRulesDB[pb] || sharedRulesDB[pb + '-X'];
      if (hit) return ruleWithValue(hit, val);
    }
    return null;
  }

  // Wrap known glossary keywords found in prose (e.g. an ability's effect) in a
  // hover/tap tooltip. Case-sensitive (keywords are Title Case in the text).
  let _kwRe = null;
  function keywordRegex() {
    if (_kwRe) return _kwRe;
    const bases = new Set();
    Object.keys(sharedRulesDB || {}).forEach(k => {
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
    return esc(text).replace(keywordRegex(), m => {
      const full = lookupRuleFull(m);
      if (full && full.description) {
        const pageAttr = full.page ? ` data-rule-page="${esc(full.page)}"` : '';
        return `<span class="kw-link has-tooltip" data-rule-desc="${esc(full.description)}"${pageAttr} onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">${m}</span>`;
      }
      return m;
    });
  }

  function renderWeaponSpecialChips(specialStr) {
    if (!specialStr || specialStr === '-') return '';
    return specialStr.split(',').map(s => {
      const trimmed = s.trim();
      if (!trimmed) return '';
      // "Alt-N" is a choose-one group id, NOT a rated value — the bare "Alt-1" reads
      // like a rating (cf. Reave-2). Show it as a clearer "Alt" chip; the tooltip
      // carries the verbatim rule (only one same-Alt Weapon/Load may fire per round).
      const isAlt = /^Alt-\d+$/i.test(trimmed);
      const label = isAlt ? 'Alt' : esc(trimmed);
      const altClass = isAlt ? ' weapon-special-chip-alt' : '';
      const full = lookupRuleFull(trimmed);
      if (full && full.description) {
        let desc = full.description;
        // Overcharging a Weapon turns it into a High Power Weapon, so fold that rule's
        // text into the Overcharge tooltip too (no need to hunt for it separately).
        if (/^Overcharge$/i.test(trimmed)) {
          const hp = lookupRuleFull('High Power');
          if (hp && hp.description) desc += `\n\nHigh Power (when Overcharged): ${hp.description}`;
        }
        const pageAttr = full.page ? ` data-rule-page="${esc(full.page)}"` : '';
        return `<span class="weapon-special-chip${altClass} has-tooltip" data-rule-desc="${esc(desc)}"${pageAttr} onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">${label}</span>`;
      }
      return `<span class="weapon-special-chip${altClass}">${label}</span>`;
    }).join('');
  }

  // A weapon's Attack value is how many dice you roll, so show it as "6 [die]" as a
  // reminder you're rolling that many dice. Only for a plain attack count (not "-",
  // not random/variable attacks like "D6").
  const DICE_SVG = '<svg class="atk-die" xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10.998 1.58a2 2 0 0 1 2.004 0l7.5 4.342a2 2 0 0 1 .998 1.731v8.694a2 2 0 0 1-.998 1.73l-7.5 4.343a2 2 0 0 1-2.004 0l-7.5-4.342a2 2 0 0 1-.998-1.731V7.653a2 2 0 0 1 .998-1.73zM5.25 8.092a.5.5 0 0 0-.751.433v6.669a2 2 0 0 0 .998 1.73l5.751 3.33a.5.5 0 0 0 .751-.432v-6.669a2 2 0 0 0-.998-1.73zm10.517-2.575c-.478-.276-1.254-.276-1.732 0s-.478.724 0 1s1.254.276 1.732 0s.478-.724 0-1m-5.8 0c-.478-.276-1.254-.276-1.732 0s-.478.724 0 1s1.254.276 1.732 0c.479-.276.479-.724 0-1m7.025 10.328c.597-.345 1.082-1.184 1.082-1.875c0-.69-.485-.97-1.082-.625S15.91 14.53 15.91 15.22s.485.97 1.082.625M6.365 12.2c.478.277.866.053.866-.5c0-.552-.388-1.223-.866-1.5s-.866-.052-.866.5c0 .553.388 1.224.866 1.5m4.33 5.498c0 .552-.389.776-.867.5s-.866-.948-.866-1.5s.388-.776.866-.5s.866.948.866 1.5M7.231 15.7c0 .553-.388.777-.866.5c-.478-.276-.866-.947-.866-1.5c0-.552.388-.776.866-.5c.478.277.866.948.866 1.5m3.463-2c0 .553-.388.777-.866.5c-.479-.275-.866-.947-.866-1.5c0-.551.387-.775.866-.5c.478.277.866.949.866 1.5"/></svg>';
  function attackHtml(att) {
    const s = String(att == null ? '' : att).trim();
    return /^\d+$/.test(s) ? s + DICE_SVG : esc(s);
  }

  function renderWeaponRow(w, omitName, withCalc) {
    const special = w.special && w.special !== '-' ? w.special : '';
    const typeLabel = WEAPON_TYPE_LABELS[w.type] || w.type || '?';
    // Critical-on value (Lock + 2) — shown under the Lock only for weapons whose
    // rules actually use criticals (Penetrator, Critical-X, Crippling, Reave-X,
    // Impel-X, Burnthrough-X). Same logic as the print ship card.
    const critOn = weaponCritOn(w);
    // Damage carries its type as a colour-coded letter (e.g. 1E, 2K, 1C) — the
    // type is part of the damage, not a separate "special".
    const typeTag = w.type ? `<span class="dmg-type dmg-type-${esc(w.type)}">${esc(w.type)}</span>` : '';
    // In the builder main pane (withCalc), the DAMAGE cell is the click target
    // that sends the weapon to the Combat Calculator pane. Data rides on that
    // cell; rule chips elsewhere are untouched.
    const dmgCell = withCalc === true
      ? `<span class="weapon-col weapon-col-dmg weapon-col-dmg--calc" role="button" tabindex="0"`
        + ` title="Damage odds, open in the Combat Calculator"`
        + ` onclick="Calc.addBuilderWeapon(this)"`
        + ` onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();Calc.addBuilderWeapon(this)}"`
        + ` data-cn="${esc(w.name || '')}" data-ca="${esc(w.attack)}" data-cl="${esc(w.lock)}" data-cd="${esc(w.damage)}" data-ct="${esc(w.type || '')}" data-cs="${esc(w.special || '')}" data-carc="${esc(w.arc || '')}">`
        + `${w.damage}${typeTag}</span>`
      : `<span class="weapon-col weapon-col-dmg" title="${w.damage} ${typeLabel}">${w.damage}${typeTag}</span>`;
    return `<div class="weapon-row">
      ${omitName === true ? '' : `<span class="weapon-col weapon-col-name">${esc(w.name)}</span>`}
      <span class="weapon-col weapon-col-arc" title="${ARC_LABELS[w.arc] || 'Firing Arc: ' + (w.arc || '')}">${ARC_ICONS[w.arc] ? ARC_ICONS[w.arc] + '<span class="arc-label">' + esc(w.arc || '') + '</span>' : esc(w.arc || '')}</span>
      <span class="weapon-col weapon-col-att">${attackHtml(w.attack)}</span>
      <span class="weapon-col weapon-col-lock">${w.lock}${critOn ? `<span class="weapon-col-crit" title="Scores a critical on ${esc(critOn)} (2 over Lock); this weapon has rules that use criticals">crit ${esc(critOn)}</span>` : ''}</span>
      ${dmgCell}
      ${special ? `<span class="weapon-col weapon-col-special">${renderWeaponSpecialChips(special)}</span>` : ''}
    </div>`;
  }

  // A Feature Carrier deploys one Deployable Feature chosen at fleet-build time.
  // Detected from the rules text ("choose one Deployable Feature from the
  // [Faction] Deployable Features List").
  function isFeatureCarrier(dbShip) {
    if (!dbShip) return false;
    // A ship gets the picker only if its rules actually offer a CHOICE — every
    // real Feature Carrier rule reads "choose ... Deployable Feature(s) ..."
    // (either "from the [Faction] Deployable Features List", or, for Bioficer,
    // "from the Gravitational Arc or Ghost Orb Tower Deployable Feature").
    // Matching on the rule name "Feature Carrier" alone is too broad — some
    // "Feature Carrier" ships always carry one specific, non-chosen feature (the
    // M-Type Barge's fixed Military Outpost, already represented as its Load; the
    // EX-7 Packet Runner's single Hangar Feature, which isn't on any faction's
    // Deployable Features List at all) and must NOT show a picker of unrelated
    // faction features. The Genitor Tower is NOT handled here either: it is a
    // Payload S-1 unit in the Payload tab (consumes Porter S capacity), not a
    // per-Porter upgrade.
    // 2.4 rewords it "When building your fleet, this Ship must be assigned ...",
    // which is still a choice. The subject has to be "this Ship": the Genitor
    // Tower's own rule reads "This Deployable Feature must be assigned to a Ship
    // with the Porter special rule", and must not give it a picker.
    return carrierTexts(dbShip).some(t => /choose[\s\S]*Deployable Feature|this Ship must be assigned/i.test(t));
  }
  function carrierTexts(dbShip) {
    const texts = (dbShip.specialRuleDetails || []).map(r => r.description || '');
    if (dbShip.rulesText) texts.push(dbShip.rulesText);
    return texts;
  }

  // 2.4: "When building your fleet, this Ship must be assigned ... paying points
  // for this Feature." The older "At the start of the game ... choose" wording
  // left it to game day, so those carriers stay optional.
  function featureRequired(dbShip) {
    return isFeatureCarrier(dbShip) && carrierTexts(dbShip).some(t => /must be assigned/i.test(t));
  }

  // A ship is "fully modular" when it has a Systems selection and NO fixed
  // loadout at all — no base weapons AND no base launch loads. Its entire
  // armament comes from chosen options, so the art is just a base-hull
  // placeholder (we desaturate it to make that clear). Ships with a fixed load
  // (e.g. the Strike Carrier's Dropships) or a fixed weapon (the Interstellar
  // Dreadnoughts) are NOT fully modular.
  function isFullyModular(dbShip) {
    return !!(dbShip && dbShip.systemSelection
      && (!dbShip.weapons || dbShip.weapons.length === 0)
      && (!dbShip.loads || dbShip.loads.length === 0));
  }

  // A deployable feature can carry a weapon (e.g. the Scourge Skybane Halo's
  // Skybane Oculus Array). Feature weapons fire by Scan range, not Arc.
  function renderFeatureWeapons(feat) {
    return (feat.weapons || []).map(w =>
      `<div class="feature-weapon">${esc(w.name)}: ${w.scan ? `Scan ${esc(w.scan)}, ` : ''}Att ${esc(w.attack)}, Lock ${esc(w.lock)}, Dmg ${esc(w.damage)}${w.type ? `<span class="dmg-type dmg-type-${esc(w.type)}">${esc(w.type)}</span>` : ''}${w.special && w.special !== '-' ? ` ${renderWeaponSpecialChips(w.special)}` : ''}</div>`
    ).join('');
  }
  // A feature can also carry a launch bay (the Resistance ICBM Silo launches
  // Bombardment Torpedoes, Launch 2, Limited-6).
  function renderFeatureLoads(feat) {
    return (feat.loads || []).map(l =>
      `<div class="feature-weapon">Launch ${esc(String(l.launch))} ${esc(String(l.name))}${l.special && l.special !== '-' ? ` ${renderWeaponSpecialChips(l.special)}` : ''}</div>`
    ).join('');
  }
  function renderFeatureStats(feat) {
    if (!feat) return '';
    const statLine = (feat.features || []).map(f =>
      `<span class="station-stat">${esc(f.name)}${f.es ? ` ES ${f.es}` : ''}${f.ks ? ` KS ${f.ks}` : ''}${f.hull ? ` Hull ${f.hull}` : ''}${f.special && f.special !== '-' ? `, ${esc(f.special)}` : ''}</span>`
    ).join('');
    const weapons = renderFeatureWeapons(feat) + renderFeatureLoads(feat);
    const ruleChips = (feat.rules || []).map(r =>
      r.description
        ? `<span class="rule-chip rule-chip-sm has-tooltip" data-rule-desc="${esc(r.description)}" onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">${esc(r.name)}</span>`
        : `<span class="rule-chip rule-chip-sm">${esc(r.name)}</span>`
    ).join('');
    return `${statLine ? `<div class="station-stats" style="margin-top:var(--sp-xs)">${statLine}</div>` : ''}${weapons ? `<div style="margin-top:var(--sp-xs)">${weapons}</div>` : ''}${ruleChips ? `<div style="margin-top:var(--sp-xs)">${ruleChips}</div>` : ''}`;
  }

  // A Feature Carrier's chosen features, one entry per slot. Slot 1 lives on
  // `ship.feature` (the original single-slot field, kept so old saves and shared
  // links still load); slot 2 on `ship.feature2`.
  const FEATURE_SLOT_KEYS = ['feature', 'feature2'];
  function featureSlotCount(dbShip) {
    return Math.min(FEATURE_SLOT_KEYS.length, Math.max(1, (dbShip && dbShip.featureSlots) || 1));
  }

  // `readOnly` = { faction } lists every Deployable Feature this carrier can take,
  // with its price and full rules, for the Unit Reference (nothing to choose).
  function renderFeatureCarrierBlock(ship, dbShip, groupId, readOnly) {
    if (!isFeatureCarrier(dbShip)) return '';
    const faction = shipDB[readOnly ? readOnly.faction : currentFleet.faction];
    const feats = (faction && faction.deployableFeatures) || [];
    if (feats.length === 0) return '';
    if (readOnly) {
      const rows = feats.map(f => {
        const art = featureArtPath(f.name);
        return `<div class="feature-radio">
          ${art ? `<img class="feature-radio-art" src="${art}" alt="" loading="lazy" onerror="this.remove()">` : ''}
          <span class="feature-radio-main">
            <span class="feature-radio-name">${esc(f.name)}${f.cost ? ` <span class="feature-radio-cost">+${f.cost} pts</span>` : ''}</span>
            ${renderFeatureFullRules(f)}
          </span>
        </div>`;
      }).join('');
      return `<div class="feature-carrier-block"><div class="feature-carrier-label">Deployable Features</div><div class="feature-radio-list">${rows}</div></div>`;
    }
    const slots = featureSlotCount(dbShip);
    // Radio list (not a dropdown) so every option's full rules are visible while
    // choosing, rather than hidden until selected.
    const row = (slot, value, name, cost, feat, isChosen) => {
      const costLabel = cost ? ` <span class="feature-radio-cost">+${cost} pts</span>` : '';
      const art = feat ? featureArtPath(feat.name) : null;
      return `<label class="feature-radio${isChosen ? ' selected' : ''}">
        <input type="radio" name="feat-${ship.id}-${slot}"${isChosen ? ' checked' : ''} onchange="App.changeFeature('${groupId}','${ship.id}','${value.replace(/'/g, "\\'")}',${slot})">
        ${art ? `<img class="feature-radio-art" src="${art}" alt="" loading="lazy" onerror="this.remove()">` : ''}
        <span class="feature-radio-main">
          <span class="feature-radio-name">${esc(name)}${costLabel}</span>
          ${feat ? renderFeatureFullRules(feat) : ''}
        </span>
      </label>`;
    };
    // A carrier whose rule says "must be assigned" (2.4) is required, worded as
    // the mobile build already words it; the older game-day wording stays
    // optional. Ships that take two get one independent list per slot, and
    // duplicates across slots are allowed.
    const required = featureRequired(dbShip);
    const blocks = [];
    for (let slot = 0; slot < slots; slot++) {
      const chosen = ship[FEATURE_SLOT_KEYS[slot]] || '';
      const state = required ? (chosen ? '' : ', required') : ', optional';
      const label = slots > 1
        ? `Deployable Feature ${slot + 1} of ${slots}${state}`
        : `Deployable Feature${state}`;
      const noneRow = row(slot, '', required ? 'None (choose one)' : 'No feature', 0, null, chosen === '');
      const featRows = feats.map(f => row(slot, f.name, f.name, f.cost, f, f.name === chosen)).join('');
      blocks.push(`<div class="feature-carrier-label">${label}</div>
        <div class="feature-radio-list">${noneRow}${featRows}</div>`);
    }
    return `<div class="feature-carrier-block">${blocks.join('')}</div>`;
  }

  // Full inline rules for one Deployable Feature: stat line + every rule's verbatim
  // text (so options can be compared before picking).
  function renderFeatureFullRules(feat) {
    const statLine = (feat.features || []).map(f =>
      `<span class="station-stat">${esc(f.name)}${f.es ? ` ES ${f.es}` : ''}${f.ks ? ` KS ${f.ks}` : ''}${f.hull ? ` Hull ${f.hull}` : ''}${f.special && f.special !== '-' ? `, ${esc(f.special)}` : ''}</span>`
    ).join('');
    const weapons = renderFeatureWeapons(feat) + renderFeatureLoads(feat);
    const rules = (feat.rules || []).map(r =>
      `<div class="feature-rule">${r.description ? `<b>${esc(r.name)}:</b> ${ruleHtml(r.description)}` : `<b>${esc(r.name)}</b>`}</div>`
    ).join('');
    return `${statLine ? `<div class="station-stats" style="margin-top:2px">${statLine}</div>` : ''}${weapons ? `<div style="margin-top:2px">${weapons}</div>` : ''}${rules}`;
  }

  // ── Systems / Hardpoint selection (Resistance Cruiser/Frigate/Dreadnought) ──
  function systemsListFor(dbShip, factionKey) {
    const sel = dbShip && dbShip.systemSelection;
    if (!sel) return null;
    const lists = (shipDB[factionKey] && shipDB[factionKey].systemsLists) || {};
    const list = lists[sel.listName];
    return (list && Array.isArray(list.options) && list.options.length) ? list : null;
  }

  function findSystemOption(list, name) {
    return list.options.find(o => o.name === name) || null;
  }

  // Selections are stored on the ship as an array of option names (repeats
  // allowed unless oncePerShip). Returns {counts, total, capUsage, byCategory}.
  function summariseSystems(ship, list, sel) {
    const counts = {};
    (ship.systems || []).forEach(n => { counts[n] = (counts[n] || 0) + 1; });
    const total = (ship.systems || []).length;
    // Cap usage: a cap key matches an option category by prefix (startsWith).
    const capUsage = {};
    Object.keys(sel.categoryCaps || {}).forEach(k => { capUsage[k] = 0; });
    // catCounts: exact per-category tallies, keyed by full category name. Drives
    // the per-tier hardpoint model (categoryReq) where each tier has its own count.
    const catCounts = {};
    (ship.systems || []).forEach(n => {
      const o = findSystemOption(list, n);
      if (!o) return;
      Object.keys(capUsage).forEach(k => { if ((o.category || '').startsWith(k)) capUsage[k]++; });
      const cat = o.category || '';
      catCounts[cat] = (catCounts[cat] || 0) + 1;
    });
    return { counts, total, capUsage, catCounts };
  }

  function validateSystems(ship, dbShip, factionKey) {
    const sel = dbShip && dbShip.systemSelection;
    const list = systemsListFor(dbShip, factionKey);
    if (!sel || !list) return [];
    const errors = [];
    const { total, capUsage, catCounts } = summariseSystems(ship, list, sel);
    if (sel.categoryReq) {
      // Per-tier hardpoint requirements (Bioficer dreadnoughts: exactly 1
      // Secondary, exactly 2 Tertiary, up to 1 Launch). Each tier owns its count.
      Object.entries(sel.categoryReq).forEach(([cat, req]) => {
        const c = catCounts[cat] || 0;
        const min = req.min || 0, max = req.max != null ? req.max : Infinity;
        if (c < min) errors.push(`${dbShip.name}: choose ${min === max ? min : min + '+'} from ${cat} (has ${c})`);
        else if (c > max) errors.push(`${dbShip.name}: max ${max} from ${cat} (has ${c})`);
      });
      return errors;
    }
    if (sel.totalIsExact && total !== sel.totalRequired) {
      errors.push(total < sel.totalRequired
        ? `${dbShip.name}: choose ${sel.totalRequired} ${sel.listName} (has ${total})`
        : `${dbShip.name}: too many ${sel.listName}, max ${sel.totalRequired} (has ${total})`);
    } else if (!sel.totalIsExact && total > sel.totalRequired) {
      errors.push(`${dbShip.name}: max ${sel.totalRequired} ${sel.listName} (has ${total})`);
    }
    Object.entries(sel.categoryCaps || {}).forEach(([k, max]) => {
      if (capUsage[k] > max) errors.push(`${dbShip.name}: max ${max} from ${k} (has ${capUsage[k]})`);
    });
    return errors;
  }

  // True if another copy of this option can still be added right now.
  function canAddSystem(ship, dbShip, factionKey, optName) {
    const sel = dbShip.systemSelection;
    const list = systemsListFor(dbShip, factionKey);
    if (!sel || !list) return false;
    const opt = findSystemOption(list, optName);
    if (!opt) return false;
    const { counts, total, capUsage, catCounts } = summariseSystems(ship, list, sel);
    if (opt.oncePerShip && (counts[optName] || 0) >= 1) return false;
    if (sel.categoryReq) {                                   // per-tier: block at this tier's max
      const req = sel.categoryReq[opt.category || ''];
      const max = (req && req.max != null) ? req.max : 0;
      return (catCounts[opt.category || ''] || 0) < max;
    }
    if (total >= sel.totalRequired) return false;            // at the total cap
    for (const [k, max] of Object.entries(sel.categoryCaps || {})) {
      if ((opt.category || '').startsWith(k) && capUsage[k] >= max) return false;
    }
    return true;
  }

  function systemOptionSummary(opt) {
    if (opt.weapons && opt.weapons.length) {
      const w = opt.weapons[0];
      const typeTag = w.type ? ` <span class="dmg-type dmg-type-${esc(w.type)}">${esc(w.type)}</span>` : '';
      return `<span class="sys-opt-detail">${esc(w.arc || '')}, ${esc(w.attack || '')}/${esc(w.lock || '')}/${esc(w.damage || '')}${typeTag}${w.special && w.special !== '-' ? ', ' + esc(w.special) : ''}</span>`;
    }
    if (opt.loads && opt.loads.length) {
      const l = opt.loads[0];
      return `<span class="sys-opt-detail">Launch ${esc(l.launch || '')}${l.special && l.special !== '-' ? ', ' + esc(l.special) : ''}</span>`;
    }
    if (opt.effect) return `<span class="sys-opt-detail">${esc(opt.effect)}</span>`;
    return '';
  }

  // `readOnly` draws the same option list for the Unit Reference: every option
  // with its price and its full weapon or launch table, no counters.
  function renderSystemsPicker(ship, dbShip, groupId, factionKey, readOnly) {
    const sel = dbShip && dbShip.systemSelection;
    if (!sel) return '';
    const list = systemsListFor(dbShip, factionKey);
    if (!list) return '';   // option table not loaded yet, Ship Rules text still explains it
    if (readOnly) ship = { id: 'ref', systems: [] };

    const { counts, total, capUsage, catCounts } = summariseSystems(ship, list, sel);
    const required = sel.totalRequired;
    const req = sel.categoryReq;
    const sumMin = req ? Object.values(req).reduce((a, r) => a + (r.min || 0), 0) : 0;
    const sumMax = req ? Object.values(req).reduce((a, r) => a + (r.max != null ? r.max : 0), 0) : 0;
    const complete = req
      ? Object.entries(req).every(([cat, r]) => { const c = catCounts[cat] || 0; return c >= (r.min || 0) && c <= (r.max != null ? r.max : Infinity); })
      : (sel.totalIsExact ? total === required : total <= required);
    const headerClass = complete ? '' : ' systems-picker-incomplete';
    const reqLabel = req
      ? `${total} / ${sumMin === sumMax ? sumMax : sumMin + '-' + sumMax}`
      : (sel.totalIsExact ? `${total} / ${required}` : `${total} / up to ${required}`);

    const cats = list.categories && list.categories.length
      ? list.categories
      : [...new Set(list.options.map(o => o.category))];

    // Stepper with the unit cost ON the + button (no separate Pts column), and a
    // snap toggle for Structures (you only ever have 0 or 1 of each).
    const esq = n => esc(n).replace(/'/g, "\\'");
    const sysStepper = (o, c, canAdd) => `<div class="sys-opt-step">
      <button class="sys-step-btn" aria-label="Remove one ${esc(o.name)}" ${c <= 0 ? 'disabled' : ''} onclick="App.removeSystem('${groupId}','${ship.id}','${esq(o.name)}')">&minus;</button>
      <span class="sys-opt-count" aria-label="${c} selected">${c}</span>
      <button class="sys-step-btn sys-step-add" aria-label="Add one ${esc(o.name)}${o.cost ? ', ' + o.cost + ' points' : ''}" ${canAdd ? '' : 'disabled'} onclick="App.addSystem('${groupId}','${ship.id}','${esq(o.name)}')">+${o.cost > 0 ? o.cost : ''}</button>
    </div>`;
    const sysToggle = (o, on, canAdd) => `<button class="sys-toggle${on ? ' on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(o.name)}${o.cost ? ', ' + o.cost + ' points' : ''}" ${(!on && !canAdd) ? 'disabled' : ''} onclick="App.toggleSystem('${groupId}','${ship.id}','${esq(o.name)}')"><span class="sys-toggle-knob"></span>${o.cost > 0 ? `<span class="sys-toggle-cost">+${o.cost}</span>` : ''}</button>`;
    const sysCost = o => `<span class="sys-opt-cost">${o.cost > 0 ? '+' + o.cost : o.cost} pts</span>`;

    const body = cats.map(cat => {
      const isStructureCat = /structure/i.test(cat);
      const opts = list.options.filter(o => o.category === cat);
      if (!opts.length) return '';
      // cap label for this category. Per-tier model shows count/need and flags
      // tiers not yet satisfied; legacy cap model shows usage against the max.
      let capNote = '';
      if (readOnly) {
        // No selection to count against in the reference.
      } else if (req && req[cat]) {
        const r = req[cat];
        const c = catCounts[cat] || 0;
        const lo = r.min || 0, hi = r.max != null ? r.max : Infinity;
        const need = lo === hi ? `${hi}` : `${lo}-${hi === Infinity ? '∞' : hi}`;
        const ok = c >= lo && c <= hi;
        capNote = `<span class="sys-cat-cap${ok ? '' : ' sys-cat-cap-need'}">${c}/${need}</span>`;
      } else {
        Object.entries(sel.categoryCaps || {}).forEach(([k, max]) => {
          if (cat.startsWith(k)) capNote = `<span class="sys-cat-cap">${capUsage[k]}/${max}</span>`;
        });
      }
      // Weapon hardpoints render as ONE aligned table (single header, each option
      // a row) — the same layout as the station armaments picker, which reads far
      // better than per-row inline stat labels. All weapon options are single-weapon.
      const isWeaponCat = opts.every(o => o.weapons && o.weapons.length === 1);
      if (isWeaponCat) {
        const head = `<div class="weapon-row weapon-row-header station-arm-row">
          <span class="weapon-col weapon-col-name">Weapon</span>
          <span class="weapon-col weapon-col-arc">Arc</span>
          <span class="weapon-col weapon-col-att">Att</span>
          <span class="weapon-col weapon-col-lock">Lk</span>
          <span class="weapon-col weapon-col-dmg">Dmg</span>
          <span class="weapon-col weapon-col-special">Special</span>
          <span class="weapon-col station-arm-qty"></span>
        </div>`;
        const swRows = opts.map(o => {
          const c = counts[o.name] || 0;
          const canAdd = canAddSystem(ship, dbShip, factionKey, o.name);
          const w = o.weapons[0];
          const star = o.oncePerShip ? '<span class="sys-opt-star" title="Max one per ship">*</span>' : '';
          const typeTag = w.type ? `<span class="dmg-type dmg-type-${esc(w.type)}">${esc(w.type)}</span>` : '';
          const arcCell = ARC_ICONS[w.arc] ? ARC_ICONS[w.arc] + '<span class="arc-label">' + esc(w.arc || '') + '</span>' : esc(w.arc || '');
          return `<div class="weapon-row station-arm-row${c > 0 ? ' sys-opt-active' : ''}">
            <span class="weapon-col weapon-col-name">${esc(o.name)}${star}</span>
            <span class="weapon-col weapon-col-arc" title="${esc(ARC_LABELS[w.arc] || w.arc || '')}">${arcCell}</span>
            <span class="weapon-col weapon-col-att">${attackHtml(w.attack)}</span>
            <span class="weapon-col weapon-col-lock">${esc(String(w.lock))}${weaponCritOn(w) ? `<span class="weapon-col-crit" title="Scores a critical on ${esc(weaponCritOn(w))} (2 over Lock); this weapon has rules that use criticals">crit ${esc(weaponCritOn(w))}</span>` : ''}</span>
            ${readOnly
              ? `<span class="weapon-col weapon-col-dmg">${esc(String(w.damage))}${typeTag}</span>`
              : `<span class="weapon-col weapon-col-dmg weapon-col-dmg--calc" role="button" tabindex="0" title="Damage odds, open in the Combat Calculator" onclick="event.stopPropagation();Calc.addBuilderWeapon(this)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();Calc.addBuilderWeapon(this)}" data-cn="${esc(w.name || o.name || '')}" data-ca="${esc(String(w.attack))}" data-cl="${esc(String(w.lock))}" data-cd="${esc(String(w.damage))}" data-ct="${esc(w.type || '')}" data-cs="${esc(w.special || '')}" data-carc="${esc(w.arc || '')}">${esc(String(w.damage))}${typeTag}</span>`}
            <span class="weapon-col weapon-col-special">${w.special && w.special !== '-' ? renderWeaponSpecialChips(w.special) : ''}</span>
            <span class="weapon-col station-arm-qty">${readOnly ? sysCost(o) : sysStepper(o, c, canAdd)}</span>
          </div>`;
        }).join('');
        return `<div class="sys-cat"><div class="sys-cat-head">${esc(cat)}${capNote}</div><div class="weapon-list station-arm-list">${head}${swRows}</div></div>`;
      }

      const rows = opts.map(o => {
        const c = counts[o.name] || 0;
        const canAdd = canAddSystem(ship, dbShip, factionKey, o.name);
        const star = o.oncePerShip ? '<span class="sys-opt-star" title="Max one per ship">*</span>' : '';
        // Every modular option shows its FULL statblock: weapon options get the
        // weapon ship card, launch options get the launch-asset ship card (Fighters/
        // Bombers/Mines/Fire Ships stats), and stat-modifier/effect options keep the
        // short effect line (e.g. "Scan +4").
        const isWeapon = o.weapons && o.weapons.length;
        const isLaunch = !isWeapon && o.loads && o.loads.length;
        // The option name already heads the card, so a single-weapon ship card
        // drops its redundant name column (and the "Weapon" header). Multi-weapon
        // options keep names so each row is identifiable.
        const omitName = isWeapon && o.weapons.length === 1;
        const summary = (isWeapon || isLaunch) ? '' : systemOptionSummary(o);
        const sheet = isWeapon
          ? `<div class="weapon-list sys-opt-sheet${omitName ? ' weapon-list-noname' : ''}">${renderWeaponHeader(omitName)}${o.weapons.map(w => renderWeaponRow(w, omitName, !readOnly)).join('')}</div>`
          : (isLaunch ? buildLaunchTable(factionKey, o.loads, true) : '');
        const control = readOnly ? sysCost(o) : isStructureCat ? sysToggle(o, c > 0, canAdd) : sysStepper(o, c, canAdd);
        return `<div class="sys-opt${c > 0 ? ' sys-opt-active' : ''}${isStructureCat ? ' sys-opt-structure' : ''}">
          <div class="sys-opt-main">
            <span class="sys-opt-name">${esc(o.name)}${star}</span>
            ${summary}
          </div>
          ${control}
          ${sheet}
        </div>`;
      }).join('');
      return `<div class="sys-cat"><div class="sys-cat-head">${esc(cat)}${capNote}</div>${rows}</div>`;
    }).join('');

    return `<div class="systems-picker${readOnly ? '' : headerClass}">
      <div class="systems-picker-head">
        <span class="systems-picker-title">${esc(sel.listName)}</span>
        ${readOnly ? '' : `<span class="systems-picker-count">${reqLabel}</span>`}
      </div>
      ${body}
    </div>`;
  }

  // Rule NAMES a ship gains from its currently-selected loadout options. An option
  // may carry `gainRules: ["Cloak-2","Stealth"]` to grant special rules that aren't a
  // stat/weapon/load change (e.g. a Scourge Cloaking Crest). Resolved to full text
  // wherever rules are spelled out, like any other rule name.
  function loadoutGainedRuleNames(dbShip, ship) {
    const names = [];
    (dbShip && dbShip.loadoutOptions || []).forEach((lo, i) => {
      const sel = (ship && ship.loadouts && ship.loadouts[i] !== undefined) ? ship.loadouts[i] : 0;
      const opt = lo.options && lo.options[sel];
      if (opt && Array.isArray(opt.gainRules)) names.push(...opt.gainRules);
    });
    return names;
  }

  // Every special rule the ship actually uses (its own + all weapon specials,
  // base and selected loadout), spelled out in full once, deduped. So the rules
  // are readable on the detail page without tapping a single chip.
  // `all` = { faction } spells out the rules of every option the ship could take
  // (all loadout choices, every hardpoint), not just the selected ones, plus any
  // Special-column keyword. Used by the Unit Reference.
  function renderShipRulesGlossary(dbShip, ship, all) {
    if (!dbShip) return '';
    const seen = new Map(); // name -> {description, page}
    const add = (name) => {
      const n = (name || '').trim();
      if (!n || n === '-' || n === '--' || /^(rare|unique)$/i.test(n) || seen.has(n)) return;
      const full = lookupRuleFull(n);
      if (full && full.description) seen.set(n, full);
    };
    (dbShip.specialRuleDetails || []).forEach(r => {
      if (!r || !r.name) return;
      if (r.description && !seen.has(r.name)) seen.set(r.name, { description: r.description, page: r.page || '' });
      else add(r.name);
    });
    const weapons = [...(dbShip.weapons || [])];
    if (all) String(dbShip.special || '').split(',').forEach(add);
    (dbShip.loadoutOptions || []).forEach((lo, i) => {
      const sel = (ship && ship.loadouts && ship.loadouts[i] !== undefined) ? ship.loadouts[i] : 0;
      (all ? (lo.options || []) : [lo.options && lo.options[sel]]).forEach(opt => {
        if (opt && opt.weapons) weapons.push(...opt.weapons);
        if (opt && opt.gainRules) opt.gainRules.forEach(add);
      });
    });
    // Selected systems/hardpoints carry their own weapons (e.g. Vent Cannon Turret).
    const glossarySysList = systemsListFor(dbShip, all ? all.faction : (currentFleet && currentFleet.faction));
    if (glossarySysList && all) {
      glossarySysList.options.forEach(o => { if (o.weapons) weapons.push(...o.weapons); });
    } else if (glossarySysList && ship && Array.isArray(ship.systems)) {
      ship.systems.forEach(nm => { const o = findSystemOption(glossarySysList, nm); if (o && o.weapons) weapons.push(...o.weapons); });
    }
    weapons.forEach(w => { if (w && w.special) { w.special.split(',').forEach(add); } });
    // (High Power is not spelled out here from Overcharge — it is folded into the
    // Overcharge chip's own tooltip so it only surfaces when relevant.)
    if (!seen.size) return '';
    const entries = [...seen.entries()].map(([name, full]) =>
      `<div class="detail-rule-entry"><span class="detail-rule-name">${esc(name)}${full.page ? ` <span class="detail-rule-page">p.${esc(full.page)}</span>` : ''}</span><span class="detail-rule-desc">${ruleHtml(full.description)}</span></div>`
    ).join('');
    return `<div class="ship-rules-glossary"><div class="detail-rules-list">${entries}</div></div>`;
  }

  function renderGroupShipEntry(ship, dbShip, groupId, count = 1) {
    const name = dbShip ? dbShip.name : ship.shipKey;
    const img = dbShip ? dbShip.image : '';
    const tonnage = dbShip ? tonLabel(dbShip.tonnage) : '';
    const specialRules = dbShip && dbShip.special_rules ? dbShip.special_rules : [];

    const eff = dbShip ? effectiveStats(dbShip, ship, currentFleet && currentFleet.faction) : null;
    const statsHtml = dbShip ? renderStatGrid(eff.stats, eff.mods) : '';

    // Weapon table = base weapons + the weapons from the currently selected
    // loadout option(s). This shows the ship's real current guns, so swap options
    // (UCM Laser Refit) and ships whose entire armament is a loadout (the New
    // York) read correctly. Each option's own ship card appears only on the
    // UNSELECTED option cards below (a preview), so nothing is ever listed twice.
    let weaponsHtml = '';
    const wpns = (dbShip && Array.isArray(dbShip.weapons)) ? [...dbShip.weapons] : [];
    (dbShip && Array.isArray(dbShip.loadoutOptions) ? dbShip.loadoutOptions : []).forEach((lo, i) => {
      const sel = (ship.loadouts && ship.loadouts[i] !== undefined) ? ship.loadouts[i] : 0;
      const opt = lo.options && lo.options[sel];
      if (opt && Array.isArray(opt.weapons)) wpns.push(...opt.weapons);
    });
    if (wpns.length > 0) {
      weaponsHtml = '<div class="weapon-list weapon-list--calc">' + renderWeaponHeader() + wpns.map(w => renderWeaponRow(w, false, true)).join('') + '</div>';
    }

    // Loadout options — an either/or weapon swap (e.g. UCM Laser Refit). Present
    // BOTH options as radio cards, each with its full weapon ship card, and pick
    // one (replaces the old dropdown so you can compare the guns before choosing).
    let loadoutsHtml = '';
    const loadoutOpts = dbShip && Array.isArray(dbShip.loadoutOptions) ? dbShip.loadoutOptions : [];
    // Render an option's weapon + launch ship card. In a multi-option picker we
    // show this for BOTH the selected and the unselected choices so the two guns
    // can be compared side by side under their radios. (A single fixed option is
    // not a choice, so it stays out of the picker — its stats are in the ship's
    // main tables already.)
    const optSheet = (opt) => {
      let h = '';
      if (opt.weapons && opt.weapons.length) h += '<div class="weapon-list loadout-weapons">' + renderWeaponHeader() + opt.weapons.map(renderWeaponRow).join('') + '</div>';
      // Launch loadout options show their full launch-asset statblock too.
      if (opt.loads && opt.loads.length) h += buildLaunchTable(currentFleet && currentFleet.faction, opt.loads, true);
      return h;
    };
    if (loadoutOpts.length > 0) {
      loadoutsHtml = loadoutOpts.map((lo, loIdx) => {
        const selIdx = (ship.loadouts && ship.loadouts[loIdx] !== undefined) ? ship.loadouts[loIdx] : 0;
        if (lo.options.length > 1) {
          const cards = lo.options.map((opt, oi) => {
            const on = oi === selIdx;
            const costLabel = opt.cost > 0 ? `+${opt.cost} pts` : opt.cost < 0 ? `${opt.cost} pts` : 'Included';
            // Don't repeat the option name when its weapon ship card already shows
            // it (e.g. option "Cobra Heavy Laser Pair" over a Cobra Heavy Laser Pair
            // weapon row). The selected option shows no ship card (it's in the main
            // table), so always keep its name there so the choice stays labelled.
            const redundant = opt.weapons && opt.weapons.length && opt.weapons.every(w => w.name === opt.name);
            const head = redundant
              ? `<div class="loadout-radio-head loadout-radio-head-costonly"><span class="loadout-radio-cost">${costLabel}</span></div>`
              : `<div class="loadout-radio-head"><span class="loadout-radio-name">${esc(opt.name)}</span><span class="loadout-radio-cost">${costLabel}</span></div>`;
            return `<label class="loadout-radio${on ? ' selected' : ''}">
              <input type="radio" class="loadout-radio-input" name="lo-${ship.id}-${loIdx}" ${on ? 'checked' : ''} onchange="App.changeLoadout('${groupId}','${ship.id}',${loIdx},${oi})">
              <span class="loadout-radio-dot" aria-hidden="true"></span>
              <div class="loadout-radio-main">
                ${head}
                ${optSheet(opt)}
              </div>
            </label>`;
          }).join('');
          return `<div class="loadout-picker">${cards}</div>`;
        }
        // Single fixed option — always applied, so its stats already show in the
        // ship's main weapon/launch tables; nothing extra to render here.
        return '';
      }).join('');
    }

    // One combined Launch Assets table (Launch | Load | stats…) — see renderLaunchTable.
    const launchTableHtml = dbShip ? renderLaunchTable(currentFleet.faction, dbShip, ship) : '';
    const launchBlockHtml = launchTableHtml
      ? `<div class="launch-block">${launchTableHtml}</div>`
      : '';

    let rulesHtml = '';
    // Rare/Unique already show as the prominent badge by the ship name, so drop
    // them from the special-rule chips (don't print the keyword twice).
    const isBadgeRule = r => /^(rare|unique)$/i.test(typeof r === 'string' ? r : (r.name || ''));
    const ruleDetails = (dbShip && dbShip.specialRuleDetails ? dbShip.specialRuleDetails : []).filter(r => !isBadgeRule(r));
    const ruleChips = specialRules.filter(r => !isBadgeRule(r));
    if (ruleDetails.length > 0) {
      rulesHtml = '<div class="special-rules">' + ruleDetails.map(r => {
        const desc = r.description || '';
        if (desc) {
          const pgAttr = r.page ? ` data-rule-page="${esc(r.page)}"` : '';
          return `<span class="rule-chip has-tooltip" data-rule-desc="${esc(desc)}"${pgAttr} onclick="App.showRuleTooltip(event, this)">${esc(r.name)}</span>`;
        }
        return `<span class="rule-chip">${esc(r.name)}</span>`;
      }).join('') + '</div>';
    } else if (ruleChips.length > 0) {
      rulesHtml = '<div class="special-rules">' + ruleChips.map(r =>
        `<span class="rule-chip">${esc(r)}</span>`
      ).join('') + '</div>';
    }

    // Ship-specific rules text (loadout options, deployable features, etc.)
    // Always visible — this is build-critical info, not flavour.
    let rulesTextHtml = '';
    const rulesText = dbShip ? dbShip.rulesText : '';
    if (rulesText) {
      rulesTextHtml = `<div class="ship-rules-block">
        <div class="ship-rules-block-label">Ship Rules</div>
        <div class="ship-rules-block-text">${esc(rulesText)}</div>
      </div>`;
    }

    // Variants / counts-as
    let variantsHtml = '';
    const variants = dbShip ? dbShip.variants : [];
    if (variants.length > 0) {
      const varNames = variants.map(v => esc(v.name)).join(', ');
      const varDetails = variants.map(v => {
        const vImg = v.image ? `<img src="${esc(v.image)}" alt="${esc(v.name)}" loading="lazy" style="height:56px;width:auto;object-fit:contain;border-radius:var(--radius-sm)" onerror="this.style.display='none'">` : '';
        const vf = variantFamous(v);
        const vNamesake = namesakeDiv(v.namesake, v.name);
        const vSpecs = specsDiv(v.specs);
        const vLore = (v.lore || vNamesake || vSpecs) ? `<div class="ship-lore-text" style="border:none;padding:var(--sp-xs) 0 0;background:none;font-size:var(--text-xs)">${v.lore ? formatLore(v.lore, vf.prefix, vf.ships) : ''}${vNamesake}${vSpecs}</div>` : '';
        return `<div style="margin-top:var(--sp-sm);padding:var(--sp-sm);background:var(--paper-alt);border-radius:var(--radius-sm);display:flex;gap:var(--sp-sm);align-items:flex-start">
          ${vImg}
          <div style="flex:1;min-width:0">
            <div style="font-weight:var(--weight-semibold);font-size:var(--text-sm)">${esc(v.name)}</div>
            ${vLore}
          </div>
        </div>`;
      }).join('');
      variantsHtml = `<details class="ship-lore no-print">
        <summary class="ship-lore-toggle" style="font-size:var(--text-xs)">Also available as: ${varNames}</summary>
        ${varDetails}
      </details>`;
    }

    // Lore / flavor text (collapsible, hidden in print)
    let loreHtml = '';
    const loreText = dbShip ? dbShip.lore : '';
    const nsDiv = namesakeDiv(dbShip.namesake, dbShip.name);
    if (loreText) {
      const loreId = `lore-${ship.id}`;
      const openAttr = settings.autoExpandLore ? ' open' : '';
      loreHtml = `<details class="ship-lore no-print" id="${loreId}"${openAttr}>
        <summary class="ship-lore-toggle">Lore</summary>
        <div class="ship-lore-text">${formatLore(loreText, dbShip.famousShipsPrefix, dbShip.famousShips)}${nsDiv}${specsDiv(dbShip.specs)}${crewDiv(dbShip.crew)}${cityMapHtml(dbShip.name)}</div>
      </details>`;
    } else if (nsDiv) {
      // Namesake flavour even when there's no main lore block
      const loreId = `lore-${ship.id}`;
      const openAttr = settings.autoExpandLore ? ' open' : '';
      loreHtml = `<details class="ship-lore no-print" id="${loreId}"${openAttr}>
        <summary class="ship-lore-toggle">Lore</summary>
        <div class="ship-lore-text">${nsDiv}${cityMapHtml(dbShip.name)}</div>
      </details>`;
    }

    const compact = settings.compactView;
    const isRare = dbShip && dbShip.isRare;
    const isUnique = dbShip && dbShip.isUnique;
    const groupMin = dbShip ? dbShip.groupMin : 1;
    const groupMax = dbShip ? dbShip.groupMax : 1;
    let badges = '';
    if (isUnique) badges += '<span class="ship-badge ship-badge-unique">Unique</span>';
    else if (isRare) badges += '<span class="ship-badge ship-badge-rare">Rare</span>';
    if (groupMax > 1) badges += `<span class="ship-badge ship-badge-group">${groupMin}–${groupMax}</span>`;

    // When several identical ships are collapsed into one card, show a ×N
    // multiplier and the combined cost (per-ship cost shown alongside).
    const qtyBadge = '';  // quantity lives on the stepper, not repeated on the art
    const costHtml = count > 1
      ? `<div class="ship-card-cost">${ship.points * count} pts<span class="ship-card-cost-each">${count} × ${ship.points}</span></div>`
      : `<div class="ship-card-cost">${ship.points} pts</div>`;

    // Experimental alt layout (item: 2×4 stat grid): image on top, then the
    // stat grid (forced to 2 columns) sitting beside the special-rules block.
    // Weapons/loadouts/launch flow below as usual. Off by default; toggled in
    // Settings. Suppressed in compact view (which hides stats anyway).
    const useAlt = settings.altStatBlock && !compact;
    const midSection = useAlt
      ? `<div class="alt-statblock-row">
          <div class="alt-stats">${statsHtml}</div>
          <div class="alt-rules">${rulesHtml}${rulesTextHtml}</div>
        </div>
        ${weaponsHtml}
        ${loadoutsHtml}
        ${launchBlockHtml}`
      : `${compact ? '' : `<div class="stat-weapon-row"><div class="sw-stats">${statsHtml}</div>${weaponsHtml ? `<div class="sw-weapons">${weaponsHtml}</div>` : ''}</div>`}
        ${compact ? '' : loadoutsHtml}
        ${compact ? '' : launchBlockHtml}
        ${rulesHtml}
        ${rulesTextHtml}`;

    // Hero art with inline alt-sculpt carousel + TTCombat buy link (mirrors the
    // ship-detail modal and mobile). Art list = primary + resin sculpt(s) +
    // counts-as variant art; cycled per-card via cycleBuilderArt (keyed by ship.id).
    const heroArts = [];
    if (img) heroArts.push({ src: img, label: 'Standard sculpt' });
    shipAltArt(name).forEach(a => heroArts.push({ src: a, label: 'Resin sculpt' }));
    (dbShip && dbShip.variants || []).forEach(v => { if (v.image) heroArts.push({ src: v.image, label: v.name }); });
    builderHeroArts[ship.id] = heroArts;
    // Restore the previously chosen sculpt (persisted on the ship) so it sticks.
    const heroIdx = heroArts.length ? Math.min(Math.max(ship.artIdx || 0, 0), heroArts.length - 1) : 0;
    builderHeroIdx[ship.id] = heroIdx;
    const multiArt = heroArts.length > 1;
    const heroSrc = heroArts.length ? heroArts[heroIdx].src : img;
    const heroImgTag = `<img src="${esc(heroSrc)}" alt="${esc(name)}" loading="lazy" decoding="async" onerror="this.style.display='none'">`;
    const heroCarousel = multiArt
      ? `<button class="hero-art-arrow hero-art-prev" onclick="event.preventDefault();event.stopPropagation();App.cycleBuilderArt('${ship.id}',-1)" aria-label="Previous sculpt">‹</button><button class="hero-art-arrow hero-art-next" onclick="event.preventDefault();event.stopPropagation();App.cycleBuilderArt('${ship.id}',1)" aria-label="Next sculpt">›</button><div class="hero-art-meta"><span class="hero-art-label">${esc(heroArts[heroIdx].label)}</span><span class="hero-art-dots">${heroArts.map((_, i) => `<span class="hero-art-dot${i === heroIdx ? ' active' : ''}"></span>`).join('')}</span></div>`
      : '';
    const heroImageBlock = img
      ? `<div class="ship-card-image${isFullyModular(dbShip) ? ' ship-img-modular' : ''}${multiArt ? ' has-alts' : ''}" data-ship-art="${ship.id}"${isFullyModular(dbShip) ? ' title="Base hull shown, your ship\'s actual look depends on the systems you choose"' : ''}>${qtyBadge}${shopLinkImg(name, heroImgTag, dbShip)}${heroCarousel}</div>`
      : '';

    return `
    <div class="group-ship-entry${compact ? ' compact' : ''}${useAlt ? ' alt2x4' : ''}">
      ${heroImageBlock}
      <div class="ship-card-body" style="flex:1;min-width:0;display:flex;flex-direction:column;gap:var(--sp-sm)">
        ${midSection}
        ${renderShipModels(dbShip)}
        ${renderSystemsPicker(ship, dbShip, groupId, currentFleet.faction)}
        ${renderFeatureCarrierBlock(ship, dbShip, groupId)}
        ${compact ? '' : renderShipRulesGlossary(dbShip, ship)}
        ${compact ? '' : loreHtml}
        ${compact ? '' : variantsHtml}
      </div>
    </div>`;
  }

  // ── Ship Selection Modal ──
  function openShipSelectModal(groupId) {
    if (groupId) activeGroupId = groupId;
    activeCategory = 'all';
    activeFilters = new Set();
    shipSearchQuery = '';

    const factionKey = currentFleet.faction;
    const factionShips = shipDB[factionKey];
    if (!factionShips || !factionShips.groups) return;

    const searchInput = document.getElementById('ship-search-input');
    if (searchInput) searchInput.value = '';

    renderCategoryTabs(factionShips.groups);
    renderShipFilters();
    syncSortButtons();
    renderShipSelectGrid(factionShips.groups, 'all');
    openModal('modal-ship-select');
    if (searchInput) setTimeout(() => searchInput.focus(), 200);

    const fName = (factionData[factionKey] || {}).name || factionKey.toUpperCase();
    document.getElementById('ship-select-title').textContent = pendingGroupCreation
      ? `New Group, ${fName}`
      : `Add Unit, ${fName}`;
  }

  function renderCategoryTabs(groups) {
    const container = document.getElementById('ship-category-tabs');
    let tabs = '<button class="category-tab active" onclick="App.filterCategory(\'all\',this)">All Ships</button>';

    CATEGORY_ORDER.forEach(catKey => {
      if (groups[catKey] && groups[catKey].ships && Object.keys(groups[catKey].ships).length > 0) {
        const label = CATEGORY_LABELS[catKey] || catKey;
        const count = Object.keys(groups[catKey].ships).length;
        tabs += `<button class="category-tab" onclick="App.filterCategory('${catKey}',this)">${label} <span class="text-muted">(${count})</span></button>`;
      }
    });

    container.innerHTML = tabs;
  }

  function filterCategory(cat, el) {
    activeCategory = cat;
    document.querySelectorAll('.category-tab').forEach(t => t.classList.remove('active'));
    if (el) el.classList.add('active');

    const factionShips = shipDB[currentFleet.faction];
    if (factionShips && factionShips.groups) {
      renderShipSelectGrid(factionShips.groups, cat);
    }
  }

  // "Has Drop" = can deliver Battalions to the ground (Bulk Lander / Dropship /
  // Drop Pod loads), directly or via a loadout. Boarding Pods (boarding, not
  // ground drop) don't count.
  const DROP_RE = /bulk lander|dropship|drop pod/i;
  const shipHasDrop = s => {
    const has = arr => (arr || []).some(l => DROP_RE.test((l && l.name) || ''));
    return has(s.loads) || (s.loadoutOptions || []).some(lo => (lo.options || []).some(o => has(o.loads)));
  };
  // "Bombardment" = carries a weapon with the Bombardment rule (orbital strike on
  // cities / ships in atmosphere), directly or via a loadout option.
  const BOMBARDMENT_RE = /\bBombardment\b/i;
  const shipHasBombardment = s => {
    const has = arr => (arr || []).some(w => w && BOMBARDMENT_RE.test(w.special || ''));
    return has(s.weapons) || (s.loadoutOptions || []).some(lo => (lo.options || []).some(o => has(o.weapons)));
  };
  const SHIP_FILTERS = [
    { key: 'launch',  label: 'Has Launch',   test: s => (s.loads && s.loads.length > 0) || (s.loadoutOptions || []).some(lo => lo.options.some(o => o.loads && o.loads.length > 0)) },
    { key: 'drop',    label: 'Has Drop',     test: shipHasDrop },
    { key: 'bombardment', label: 'Bombardment', test: shipHasBombardment },
    // Every ship whose rules name Feature Carrier, including the M-Type Barge's
    // "Feature Carrier (Outpost)" and the EX-7's fixed one, not only the choosers.
    { key: 'feature carrier', label: 'Feature Carrier', test: s => (s.specialRuleDetails || []).some(r => /^Feature Carrier/.test(r.name || '')) },
    { key: 'rare',    label: 'Rare',         test: s => s.isRare },
    { key: 'unique',  label: 'Unique',       test: s => s.isUnique },
    { key: 'famous',  label: 'Famous',       test: s => s.type === 'Famous' },
    { key: 'modular', label: 'Modular',      test: s => isFullyModular(s) }
  ];

  function renderShipFilters() {
    const container = document.getElementById('ship-select-filters');
    if (!container) return;
    // Only show a chip if the current faction actually has a ship matching it
    // (so "Modular" appears for Resistance, "Drop" only where drops exist, etc.).
    const pool = [];
    const fgroups = (shipDB[currentFleet && currentFleet.faction] || {}).groups || {};
    Object.values(fgroups).forEach(cat => { if (cat && cat.ships) Object.values(cat.ships).forEach(d => pool.push(d)); });
    const chips = SHIP_FILTERS.filter(f => activeFilters.has(f.key) || pool.some(d => { try { return f.test(d); } catch (e) { return false; } }));
    const chipsHtml = chips.map(f =>
      `<button class="filter-chip ${activeFilters.has(f.key) ? 'active' : ''}" onclick="App.toggleShipFilter('${f.key}')">${activeFilters.has(f.key) ? CHECK_SVG : ''}${f.label}</button>`
    ).join('');
    // Misc Ships (and In-collection) are not filters on the core list — they CHANGE
    // which pool you're browsing — so they sit apart as labelled snap switches.
    const sw = (on, label, fn, tip, extra) =>
      `<button class="picker-switch${extra ? ' ' + extra : ''}${on ? ' on' : ''}" role="switch" aria-checked="${on}" onclick="${fn}" data-tooltip="${escAttr(tip)}"><span class="picker-switch-track"><span class="picker-switch-knob"></span></span><span class="picker-switch-label">${esc(label)}</span></button>`;
    const toggles = sw(settings.showAdditionalShips, 'Miscellaneous Ships', 'App.toggleMiscShips()', 'Show mercenary, cross-faction & civilian ships', 'picker-switch-misc')
      + (settings.showCollection ? sw(collectionFilterOn, 'In collection', 'App.toggleBuildableFilter()', 'Only ships in your collection') : '');
    container.innerHTML = `<div class="ship-filter-chips">${chipsHtml}</div><div class="ship-filter-switches">${toggles}</div>`;
  }

  // The "Misc Ships" picker chip mirrors the Settings "Additional Ships" toggle:
  // reveals mercenaries / cross-faction / other optional units right in the picker.
  function toggleMiscShips() {
    toggleSetting('showAdditionalShips', !settings.showAdditionalShips);
    renderShipFilters();
    const factionShips = shipDB[currentFleet.faction];
    if (factionShips && factionShips.groups) renderShipSelectGrid(factionShips.groups, activeCategory);
  }

  function toggleShipFilter(key) {
    if (activeFilters.has(key)) {
      activeFilters.delete(key);
    } else {
      activeFilters.add(key);
    }
    renderShipFilters();
    const factionShips = shipDB[currentFleet.faction];
    if (factionShips && factionShips.groups) {
      renderShipSelectGrid(factionShips.groups, activeCategory);
    }
  }

  function clearShipFilters() {
    activeCategory = 'all';
    activeFilters.clear();
    shipSearchQuery = '';
    const si = document.getElementById('ship-search-input'); if (si) si.value = '';
    document.querySelectorAll('.category-tab').forEach(t => t.classList.remove('active'));
    const allTab = document.querySelector('.category-tab'); if (allTab) allTab.classList.add('active');
    renderShipFilters();
    const factionShips = shipDB[currentFleet.faction];
    if (factionShips && factionShips.groups) renderShipSelectGrid(factionShips.groups, 'all');
  }

  let _searchTimer = 0;
  function searchShips(query) {
    shipSearchQuery = (query || '').trim().toLowerCase();
    const clearBtn = document.getElementById('ship-search-clear');
    if (clearBtn) clearBtn.classList.toggle('hidden', !shipSearchQuery);
    clearTimeout(_searchTimer);
    _searchTimer = setTimeout(() => {
      const factionShips = shipDB[currentFleet.faction];
      if (factionShips && factionShips.groups) {
        renderShipSelectGrid(factionShips.groups, activeCategory);
      }
    }, 120);
  }

  function clearShipSearch() {
    const input = document.getElementById('ship-search-input');
    if (input) { input.value = ''; input.focus(); }
    searchShips('');
  }

  function renderShipSelectGrid(groups, category) {
    const grid = document.getElementById('ship-select-grid');
    let ships = [];

    const catsToShow = category === 'all' ? CATEGORY_ORDER : [category];

    catsToShow.forEach(catKey => {
      if (groups[catKey] && groups[catKey].ships) {
        Object.entries(groups[catKey].ships).forEach(([shipKey, ship]) => {
          if (ship.type === 'launch_asset') return;
          ships.push({ key: shipKey, data: ship, category: catKey });
        });
      }
    });

    // Famous admirals fly a flagship that's a ship on the table — surface them in
    // the picker too (not just the Admiral menu, where they sit below the fold).
    // Picking one adds the admiral together with their flagship. They sort in by
    // the flagship's tonnage category.
    const famGroup = groups.famous_admirals;
    if (famGroup && famGroup.ships) {
      Object.entries(famGroup.ships).forEach(([k, adm]) => {
        const fcat = adm.shipCategory || 'medium';
        if (category === 'all' || category === fcat) ships.push({ key: k, data: adm, category: fcat });
      });
    }

    // "Misc Ships" reveals the optional mercenary / cross-faction / civilian ships.
    // OFF (default): hide them so the core faction list stays uncluttered. ON: show
    // them ALONGSIDE the core ships (each tagged "Misc") so the toggle composes with
    // the other filters, the category tabs and search — a real filter, not a list
    // swap that emptied out whenever the active tonnage tab had no misc ships.
    if (!settings.showAdditionalShips) {
      ships = ships.filter(s => s.data.type === 'Famous' || !s.data.additional);
    }

    // Apply search filter. Namesake text is included so a mythological/folklore
    // name (e.g. "Rusalka", "Theseus") finds its ship even if a search doesn't
    // match the ship's own name exactly.
    if (shipSearchQuery) {
      ships = ships.filter(s => {
        const name = (s.data.name || '').toLowerCase();
        const tonnage = (s.data.tonnage || '').toLowerCase();
        const rules = (s.data.special_rules || []).join(' ').toLowerCase();
        const namesake = (s.data.namesake || '').toLowerCase();
        return name.includes(shipSearchQuery) || tonnage.includes(shipSearchQuery) || rules.includes(shipSearchQuery) || namesake.includes(shipSearchQuery);
      });
    }

    // Apply active filters (AND logic — ship must pass all active filters)
    if (activeFilters.size > 0) {
      ships = ships.filter(s => {
        for (const f of SHIP_FILTERS) {
          if (activeFilters.has(f.key) && !f.test(s.data)) return false;
        }
        return true;
      });
    }

    // "In collection" filter: only ships you own (count >= 1).
    if (collectionFilterOn && settings.showCollection && currentFleet) {
      ships = ships.filter(s => {
        if (s.data.type === 'Famous') return true; // never hide named admirals
        return ownedCount(currentFleet.faction, s.key) > 0;
      });
    }

    const sortDir = shipSort.dir === 'desc' ? -1 : 1;
    const shipCmp = {
      points:  (a, b) => (a.data.points || 0) - (b.data.points || 0),
      name:    (a, b) => (a.data.name || '').localeCompare(b.data.name || ''),
      tonnage: (a, b) => (CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
                         || ((a.data.points || 0) - (b.data.points || 0)),
    }[shipSort.key] || ((a, b) => (a.data.points || 0) - (b.data.points || 0));
    ships.sort((a, b) => shipCmp(a, b) * sortDir);

    // Update results bar
    const resultsBar = document.getElementById('ship-results-bar');
    if (resultsBar) {
      const isFiltered = shipSearchQuery || activeFilters.size > 0 || category !== 'all';
      if (isFiltered) {
        let ctx = [];
        if (shipSearchQuery) ctx.push(`"${esc(shipSearchQuery)}"`);
        if (activeFilters.size > 0) ctx.push([...activeFilters].join(', '));
        resultsBar.innerHTML = `<span class="results-count">${ships.length} ship${ships.length !== 1 ? 's' : ''}</span>${ctx.length ? ` <span class="results-context">matching ${ctx.join(' + ')}</span>` : ''}<button class="results-clear" onclick="App.clearShipFilters()">Clear ×</button>`;
        resultsBar.classList.remove('hidden');
      } else {
        resultsBar.classList.add('hidden');
        resultsBar.innerHTML = '';
      }
    }

    if (ships.length === 0) {
      const suggestion = shipSearchQuery
        ? `No ships match "<strong>${esc(shipSearchQuery)}</strong>". Try a different search term or clear filters.`
        : activeFilters.size > 0
          ? 'No ships match the active filters. Try removing some filters.'
          : 'No ships available in this category.';
      grid.innerHTML = `<div class="empty-state"><p class="text-caption">${suggestion}</p></div>`;
      return;
    }

    grid.innerHTML = ships.map(s => renderShipSelectCard(s)).join('');
  }

  // `ref` = { faction, slug } draws the same card for the Unit Reference: no Add
  // button, no fleet checks, and a click opens that ship in the reference.
  function renderShipSelectCard({ key, data, category }, ref) {
    const refFaction = ref ? ref.faction : currentFleet.faction;
    const dbFaction = ref && ref.db ? ref.db : refFaction;
    const catLabel = CATEGORY_LABELS[category] || category;
    const specialRules = data.special_rules || [];
    // Famous admiral entry: the card represents the admiral + their flagship.
    const isFamous = data.type === 'Famous';
    let selectBadges = '';
    if (isFamous) selectBadges += '<span class="ship-badge ship-badge-admiral">Admiral</span>';
    else if (data.isUnique) selectBadges += '<span class="ship-badge ship-badge-unique">Unique</span>';
    else if (data.isRare) selectBadges += '<span class="ship-badge ship-badge-rare">Rare</span>';
    // Mark the optional mercenary / cross-faction / civilian ships so they're
    // distinguishable when revealed alongside the core list via the Misc filter.
    if (!isFamous && data.additional && !(ref && ref.faction === 'civilian')) selectBadges += '<span class="ship-badge ship-badge-misc" title="Mercenary / cross-faction / civilian ship">Misc</span>';
    // (No Launch/Drop badge next to the name — launch capability already reads
    // from the launch-capacity indicator, the weapon summary and the loads.)

    // Compact weapon summary for ship select cards
    const wpns = data.weapons || [];
    const hasLoads = (data.loads && data.loads.length > 0) || (data.loadoutOptions || []).some(lo => lo.options.some(o => o.loads && o.loads.length > 0));
    let weaponSummary = '';
    if (wpns.length > 0) {
      const parts = wpns.map(w => {
        const typeTag = w.type ? `<span class="dmg-type dmg-type-${esc(w.type)}">${esc(w.type)}</span> ` : '';
        return `<span class="weapon-mini" title="${esc(w.name)}: ${w.attack}A Lk${w.lock} D${w.damage} ${w.arc || ''}">${typeTag}${esc(w.name)}</span>`;
      });
      weaponSummary = `<div class="weapon-summary">${parts.join('')}</div>`;
    }

    // Launch capability indicator
    let launchIndicator = '';
    if (hasLoads) {
      const totalLaunch = (data.loads || []).reduce((t, l) => t + (parseInt(l.launch) || 0), 0);
      launchIndicator = totalLaunch > 0
        ? `<span class="launch-indicator" title="Launch capacity: ${totalLaunch}"><svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1l2 5h5l-4 3 1.5 5L8 11l-4.5 3L5 9 1 6h5z"/></svg> ${totalLaunch}</span>`
        : '';
    }

    // Famous admirals open no ship card (handled via the Admiral slot) and use
    // the admiral add-flow; the type line names their flagship.
    const sizeInfoSel = ref ? GAME_SIZES.clash : (GAME_SIZES[currentFleet.gameSize] || GAME_SIZES.clash);
    const famBlocked = !ref && isFamous && (hasFamousAdmiral() || (data.level && data.level > (sizeInfoSel.maxAdmiralLevel || 4)));
    const famReason = (ref || !isFamous) ? '' : (hasFamousAdmiral() ? 'One named admiral per fleet' : (data.level > (sizeInfoSel.maxAdmiralLevel || 4) ? `Requires ${sizeInfoSel.label}+` : ''));
    // Famous admirals live under the famous_admirals group — open their ship card
    // with that category so the "click for info" works for them too.
    const cardOnclick = ref
      ? ` onclick="App.openUnit('${refFaction}','${esc(ref.slug)}')" onkeydown="if(event.key==='Enter'){App.openUnit('${refFaction}','${esc(ref.slug)}')}" tabindex="0"`
      : ` onclick="App.openShipDetail('${currentFleet.faction}','${isFamous ? 'famous_admirals' : category}','${key}',true)"`;
    const typeLine = isFamous
      ? `${flagshipLabel(data, true, true)}, ${esc(tonLabel(data.tonnage) || catLabel)}`
      : `${esc(tonLabel(data.tonnage) || catLabel)}`;
    const addBtn = ref ? '' : isFamous
      ? `<button class="btn btn-primary btn-sm"${famBlocked ? ` disabled title="${esc(famReason)}"` : ''} onclick="event.stopPropagation(); App.addFamousAdmiralFromPicker('${key}')">+ Add Admiral</button>`
      : `<button class="btn btn-primary btn-sm" onclick="event.stopPropagation(); App.addShipToGroup('${key}','${category}')">+ Add</button>`;

    // Collection chip — opt-in via Settings → Collection (default off). Just the
    // owned count from the Collection tab; no fleet-relative maths.
    let collBadge = '';
    if (!ref && !isFamous && settings.showCollection) {
      const owned = ownedCount(currentFleet.faction, key);
      const cls = owned > 0 ? 'coll-badge-ok' : 'coll-badge-none';
      const txt = owned > 0 ? `${owned} in collection` : 'not in collection';
      collBadge = `<span class="coll-badge ${cls}" title="Your collection">${txt}</span>`;
    }

    return `
    <div class="ship-card${isFamous ? ' ship-card-admiral' : ''}"${cardOnclick} title="${isFamous ? esc(data.name) : 'View full profile'}">
      <div class="ship-card-top">
        ${data.image ? `<div class="ship-card-image"><img src="${esc(thumbUrl(data.image))}" alt="${esc(data.name)}" loading="lazy" onerror="this.style.display='none'"></div>` : ''}
        <div class="ship-card-info">
          <div class="ship-card-name">${esc(data.name)}${selectBadges ? ` ${selectBadges}` : ''}</div>
          <div class="ship-card-type">${typeLine}</div>
        </div>
        <div class="ship-card-cost">${(data.groupMin > 1 && !isFamous) ? (data.points || 0) * data.groupMin : (data.points || 0)}<span style="font-size:var(--text-sm);font-weight:var(--weight-regular)"> pts</span>${(data.groupMin > 1 && !isFamous) ? `<span class="ship-card-cost-each">${data.groupMin}× ${data.points}</span>` : ''}</div>
      </div>
      ${renderStatGrid(data)}
      ${weaponSummary}
      ${isFamous ? '' : shipLaunchIcons(data, dbFaction)}
      ${isFamous ? '' : shipBombardmentTag(data)}
      ${specialRules.length > 0 ? `<div class="special-rules">${specialRules.map(r => {
        // Every special rule is a clickable chip: prefer the ship's own detail,
        // else fall back to the shared rules glossary so nothing is a dead chip.
        const detail = (data.specialRuleDetails || []).find(d => d.name === r);
        const full = (detail && detail.description) ? detail : lookupRuleFull(r);
        if (full && full.description) {
          const pgA = full.page ? ` data-rule-page="${esc(full.page)}"` : '';
          return `<span class="rule-chip has-tooltip" data-rule-desc="${esc(full.description)}"${pgA} onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">${esc(r)}</span>`;
        }
        return `<span class="rule-chip">${esc(r)}</span>`;
      }).join('')}</div>` : ''}
      <div class="flex items-center justify-between" style="margin-top:auto">
        <span class="text-caption">${data.g ? `Group: ${data.g}` : ''}${collBadge}</span>
        ${addBtn ? `<div class="flex gap-xs">
          ${addBtn}
        </div>` : ''}
      </div>
    </div>`;
  }

  function addShipToGroup(shipKey, category) {
    // Payloads (Bioficer Cells) have no group size and no tonnage limit. Rather
    // than spawn a fresh 1-ship group for every copy (which spams the printout
    // with identical cells), fold a repeat add into the existing payload group of
    // the same ship as a quantity bump.
    if (category === 'payload' && currentFleet) {
      const existing = currentFleet.battleGroups.find(g =>
        g.ships.length > 0 && g.ships[0].groupCategory === 'payload' && g.ships[0].shipKey === shipKey);
      if (existing) {
        const dbShip = findShipInDB(currentFleet.faction, category, shipKey);
        if (dbShip) {
          addShipToGroupInner(existing, shipKey, category, dbShip);
          activeGroupId = existing.id;
          saveFleets();
          updatePoints();
          scheduleRender(renderGroupsNav, renderActiveGroup);
          showToast(`Added ${dbShip.name} (×${existing.ships.length})`);
          return;
        }
      }
    }
    if (pendingGroupCreation) {
      // Create a brand-new group with this ship and close the modal
      const dbShip = findShipInDB(currentFleet.faction, category, shipKey);
      if (!dbShip) return;
      const sizeInfo = GAME_SIZES[currentFleet.gameSize] || GAME_SIZES.clash;

      // Validate colossal limit
      if (category === 'colossal') {
        const colossalMax = sizeInfo.colossalMax ?? 0;
        const existing = currentFleet.battleGroups.filter(g =>
          g.ships.length > 0 && g.ships[0].groupCategory === 'colossal'
        ).length;
        if (existing >= colossalMax) {
          showToast(`${sizeInfo.label} allows max ${colossalMax} Colossal group${colossalMax !== 1 ? 's' : ''}`);
          return;
        }
      }

      // Validate unique — only 1 group of this ship
      if (dbShip.isUnique) {
        const exists = currentFleet.battleGroups.some(g =>
          g.ships.length > 0 && g.ships[0].shipKey === shipKey && g.ships[0].groupCategory === category
        );
        if (exists) {
          showToast(`${dbShip.name} is Unique, only 1 group allowed`);
          return;
        }
      }

      // Validate rare — limit by game size
      if (dbShip.isRare) {
        const rareMax = { skirmish: 1, clash: 2, battle: 3, reconquest: 4 }[currentFleet.gameSize] || 2;
        const existing = currentFleet.battleGroups.filter(g =>
          g.ships.length > 0 && g.ships[0].shipKey === shipKey && g.ships[0].groupCategory === category
        ).length;
        if (existing >= rareMax) {
          showToast(`${dbShip.name} is Rare, max ${rareMax} group${rareMax > 1 ? 's' : ''} at ${sizeInfo.label}`);
          return;
        }
      }

      const group = { id: uuid(), name: dbShip.name, ships: [] };
      // Seed the group at its minimum size (parity with mobile): a ship whose
      // group is 2-4 starts as ×2, not ×1.
      const startQty = Math.max(1, dbShip.groupMin || 1);
      for (let i = 0; i < startQty; i++) addShipToGroupInner(group, shipKey, category, dbShip);
      currentFleet.battleGroups.push(group);
      activeGroupId = group.id;

      // Keep the picker open so several groups can be created back-to-back —
      // the user dismisses it with the modal's Close (×) when done, instead of
      // hunting for the Add Group button after every single add.
      saveFleets();
      scheduleRender(renderGroupsNav, renderActiveGroup, updatePoints);
      showToast(`Added group: ${dbShip.name}, pick another, or close when done`);
      return;
    }
    addShipToGroupEnforced(shipKey, category);
  }

  function changeLoadout(groupId, shipId, loadoutIdx, optionIdx) {
    if (!currentFleet) return;
    const group = currentFleet.battleGroups.find(g => g.id === groupId);
    if (!group) return;
    const ship = group.ships.find(s => s.id === shipId);
    if (!ship) return;

    const dbShip = findShipInDB(currentFleet.faction, ship.groupCategory, ship.shipKey);
    if (!dbShip || !dbShip.loadoutOptions) return;

    // The card is collapsed by loadout signature, so apply the change to every
    // copy that currently matches this ship's loadout — they're shown as one.
    const beforeSig = JSON.stringify(ship.loadouts || {});
    const targets = group.ships.filter(s =>
      s.shipKey === ship.shipKey &&
      s.groupCategory === ship.groupCategory &&
      JSON.stringify(s.loadouts || {}) === beforeSig
    );

    targets.forEach(s => {
      if (!s.loadouts) s.loadouts = {};
      s.loadouts[loadoutIdx] = optionIdx;
      // Recalculate total points: base + all loadout costs
      let total = dbShip.points || 0;
      dbShip.loadoutOptions.forEach((lo, li) => {
        const selIdx = s.loadouts[li] ?? 0;
        total += lo.options[selIdx]?.cost || 0;
      });
      s.points = total;
    });

    saveFleets();
    updatePoints();
    scheduleRender(renderGroupsNav, renderActiveGroup);
  }

  function changeFeature(groupId, shipId, featureName, slot) {
    if (!currentFleet) return;
    const group = currentFleet.battleGroups.find(g => g.id === groupId);
    if (!group) return;
    const ship = group.ships.find(s => s.id === shipId);
    if (!ship) return;
    const key = FEATURE_SLOT_KEYS[slot || 0] || FEATURE_SLOT_KEYS[0];
    // Every ship in a group must carry the same options — apply to all copies
    // of this ship type so the collapsed card stays consistent.
    const dbShip = findShipInDB(currentFleet.faction, ship.groupCategory, ship.shipKey);
    group.ships
      .filter(s => s.shipKey === ship.shipKey && s.groupCategory === ship.groupCategory)
      .forEach(s => {
        s[key] = featureName || undefined;
        if (dbShip) s.points = recalcShipPoints(s, dbShip, currentFleet.faction);
      });
    saveFleets();
    updatePoints();
    scheduleRender(renderGroupsNav, renderActiveGroup);
  }

  // Recompute a ship's points: base + selected loadout options + chosen systems.
  function recalcShipPoints(ship, dbShip, factionKey) {
    let total = dbShip.points || 0;
    (dbShip.loadoutOptions || []).forEach((lo, li) => {
      const selIdx = (ship.loadouts && ship.loadouts[li] !== undefined) ? ship.loadouts[li] : 0;
      total += lo.options[selIdx]?.cost || 0;
    });
    const list = systemsListFor(dbShip, factionKey);
    if (list && ship.systems) {
      ship.systems.forEach(n => {
        const o = findSystemOption(list, n);
        if (o) total += o.cost || 0;
      });
    }
    // Deployable features (e.g. a Porter's Genitor Tower) add their own cost. A
    // Battle Carrier carries two, so every slot is counted.
    const feats = (shipDB[factionKey] && shipDB[factionKey].deployableFeatures) || [];
    FEATURE_SLOT_KEYS.forEach(k => {
      if (!ship[k]) return;
      const f = feats.find(x => x.name === ship[k]);
      if (f) total += f.cost || 0;
    });
    return total;
  }

  // Every ship in a group takes the same Hardpoint options, so add/remove
  // applies to all copies of this ship type in the group.
  function sameTypeShips(group, ship) {
    return group.ships.filter(s => s.shipKey === ship.shipKey && s.groupCategory === ship.groupCategory);
  }

  function addSystem(groupId, shipId, optName) {
    if (!currentFleet) return;
    const group = currentFleet.battleGroups.find(g => g.id === groupId);
    if (!group) return;
    const ship = group.ships.find(s => s.id === shipId);
    if (!ship) return;
    const dbShip = findShipInDB(currentFleet.faction, ship.groupCategory, ship.shipKey);
    if (!dbShip) return;
    if (!canAddSystem(ship, dbShip, currentFleet.faction, optName)) return;
    sameTypeShips(group, ship).forEach(s => {
      if (!s.systems) s.systems = [];
      s.systems.push(optName);
      s.points = recalcShipPoints(s, dbShip, currentFleet.faction);
    });
    saveFleets();
    updatePoints();
    scheduleRender(renderGroupsNav, renderActiveGroup);
  }

  function removeSystem(groupId, shipId, optName) {
    if (!currentFleet) return;
    const group = currentFleet.battleGroups.find(g => g.id === groupId);
    if (!group) return;
    const ship = group.ships.find(s => s.id === shipId);
    if (!ship) return;
    const dbShip = findShipInDB(currentFleet.faction, ship.groupCategory, ship.shipKey);
    if (!dbShip) return;
    sameTypeShips(group, ship).forEach(s => {
      if (!s.systems) return;
      const i = s.systems.lastIndexOf(optName);
      if (i >= 0) s.systems.splice(i, 1);
      s.points = recalcShipPoints(s, dbShip, currentFleet.faction);
    });
    saveFleets();
    updatePoints();
    scheduleRender(renderGroupsNav, renderActiveGroup);
  }

  // Snap-toggle a binary system (Structures): add it if absent, remove if present.
  function toggleSystem(groupId, shipId, optName) {
    if (!currentFleet) return;
    const group = currentFleet.battleGroups.find(g => g.id === groupId);
    if (!group) return;
    const ship = group.ships.find(s => s.id === shipId);
    if (!ship) return;
    const has = (ship.systems || []).includes(optName);
    if (has) removeSystem(groupId, shipId, optName);
    else addSystem(groupId, shipId, optName);
  }

  function removeShip(groupId, shipId) {
    if (!currentFleet) return;
    const group = currentFleet.battleGroups.find(g => g.id === groupId);
    if (!group) return;
    group.ships = group.ships.filter(s => s.id !== shipId);
    // A group always has a ship — removing the last one removes the group.
    if (group.ships.length === 0) {
      currentFleet.battleGroups = currentFleet.battleGroups.filter(g => g.id !== groupId);
      if (activeGroupId === groupId) activeGroupId = null;
    }
    saveFleets();
    updatePoints();
    scheduleRender(renderGroupsNav, renderActiveGroup);
  }

  function addSameShip(groupId) {
    if (!currentFleet) return;
    const group = currentFleet.battleGroups.find(g => g.id === groupId);
    if (!group || group.ships.length === 0) return;

    const firstShip = group.ships[0];
    const dbShip = findShipInDB(currentFleet.faction, firstShip.groupCategory, firstShip.shipKey);
    if (!dbShip) return;

    // Payloads have no group-size cap; everything else honours groupMax.
    const groupMax = firstShip.groupCategory === 'payload' ? Infinity : (dbShip.groupMax || 12);
    if (group.ships.length >= groupMax) {
      showToast(`Maximum ${groupMax} ships per group`);
      return;
    }

    addShipToGroupInner(group, firstShip.shipKey, firstShip.groupCategory, dbShip);
    saveFleets();
    updatePoints();
    scheduleRender(renderGroupsNav, renderActiveGroup);
  }

  function removeLastShip(groupId) {
    if (!currentFleet) return;
    const group = currentFleet.battleGroups.find(g => g.id === groupId);
    if (!group || group.ships.length === 0) return;

    const firstShip = group.ships[0];
    const dbShip = findShipInDB(currentFleet.faction, firstShip.groupCategory, firstShip.shipKey);
    const groupMin = dbShip ? (dbShip.groupMin || 1) : 1;

    if (group.ships.length <= groupMin) {
      // At the minimum, − removes the whole group (subtract past the floor).
      currentFleet.battleGroups = currentFleet.battleGroups.filter(g => g.id !== groupId);
      if (activeGroupId === groupId) activeGroupId = currentFleet.battleGroups[0] ? currentFleet.battleGroups[0].id : null;
      saveFleets();
      updatePoints();
      scheduleRender(renderGroupsNav, renderActiveGroup);
      return;
    }

    group.ships.pop();
    saveFleets();
    updatePoints();
    scheduleRender(renderGroupsNav, renderActiveGroup);
  }

  function sortShips(mode) {
    // Tap a new key → sort ascending by it; tap the active key → flip direction
    // (mirrors the mobile picker's sort chips).
    if (shipSort.key === mode) shipSort.dir = shipSort.dir === 'asc' ? 'desc' : 'asc';
    else { shipSort.key = mode; shipSort.dir = 'asc'; }
    syncSortButtons();
    const factionShips = shipDB[currentFleet.faction];
    if (factionShips && factionShips.groups) {
      renderShipSelectGrid(factionShips.groups, activeCategory);
    }
  }
  function syncSortButtons() {
    document.querySelectorAll('.sort-btn').forEach(b => {
      const on = b.dataset.sort === shipSort.key;
      b.classList.toggle('active', on);
      const lbl = { points: 'Points', name: 'Name', tonnage: 'Tonnage' }[b.dataset.sort] || b.dataset.sort;
      b.innerHTML = on ? `${lbl} <span class="sort-arrow">${shipSort.dir === 'asc' ? '↑' : '↓'}</span>` : lbl;
    });
  }

  // ── Admirals ──
  // Per rulebook Section 4.2.1, you may take ANY NUMBER of admirals — each
  // assigned to a Capital Ship (Medium/Heavy/Colossal). The only restriction is
  // that you may only include ONE Famous or Faction Admiral per fleet. Admirals
  // are stored as `fleet.admirals` (array).
  function getAdmiralLevelCost(level) {
    if (!rawFleetData || !rawFleetData.gameSystem || !rawFleetData.gameSystem.admiralLevels) return 0;
    const entry = rawFleetData.gameSystem.admiralLevels.find(a => a.level === level);
    return entry ? entry.cost : 0;
  }

  function hasFamousAdmiral() {
    if (!currentFleet) return false;
    return (currentFleet.admirals || []).some(a => a.type === 'Famous' || a.type === 'Faction');
  }

  const GENERIC_ADMIRAL_LEVELS = [
    { level: 2, cost: 20 },
    { level: 3, cost: 40 },
    { level: 4, cost: 60 }
  ];

  // Core player abilities (rulebook 4.2.1.1, verbatim) — available to every player
  // each round regardless of admiral.
  const CORE_ABILITIES = [
    { name: 'AP Dice Bonus', cost: '1AP', effect: 'Once per Group, Asset, or Dropsite activation, or during the Repair step of the End Phase, after you roll any dice, you can add 1 to the result of one of those dice. This Ability cannot be used on D3s or dice results of a 1, and dice modified by this ability cannot score criticals.' },
    { name: 'Brace for Impact', cost: '1AP', effect: 'After you roll for Crippling Effects, re-roll the Crippling Effect roll.' },
    { name: 'Contain Reactor', cost: '2AP', effect: 'When a player would roll for Explosion, instead of rolling, make the result of an Explosion roll (for you or your opponent) a 2.' },
    { name: 'Time to Target', cost: '2AP', effect: 'After moving a Wing of your Fighters or Bombers, you may move that Wing (or the Wing it combined into) a second time with a Thrust of 6” in any direction. The Wing cannot divide into smaller Wings or form/be formed into larger Wings due to this additional movement.' }
  ];

  // An Ability written inside a ship rule: "Name (2AP): effect", as in UCMA
  // Battlenet ("An admiral assigned to this ship gains the following Command
  // Abilities:") or Fuel Transporter ("While a Ship with this rule is on the table,
  // you have access to the following Ability:"). Lines after an Ability's first line
  // (bullets, a second paragraph) belong to it. Text is kept verbatim.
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

  // Every Ability this fleet can use, grouped by where it comes from:
  //  - each Faction or Famous Admiral's own Abilities (passive bonuses included)
  //    and the Abilities Table picks chosen for it;
  //  - while picks are still to be made, the rest of the Abilities Table to pick
  //    from at the table (rows then carry pick: 'on' | 'off');
  //  - Abilities granted by ship, flagship and station rules;
  //  - the Core Abilities every player has (4.2.1.1).
  function fleetAbilityGroups(f) {
    const groups = [];
    const chosenAll = new Set();
    let openTable = null;
    (f.admirals || []).forEach(a => {
      const info = getAdmiralAbilityInfo(a, f.faction);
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
      const db = s && findShipInDB(f.faction, s.groupCategory, s.shipKey);
      if (db) fromRules(db.specialRuleDetails, db.name);
    });
    (f.admirals || []).forEach(a => {
      const key = a.type === 'Famous' && (a.shipKey || a.admiralId);
      const db = key && findShipInDB(f.faction, 'famous_admirals', key);
      if (db) fromRules(db.specialRuleDetails, db.name);
    });
    if (f.spaceStation) {
      const ss = f.spaceStation;
      const def = stationDefFor(ss);
      fromRules((ss.specialRules && ss.specialRules.length) ? ss.specialRules : (def && def.specialRules), ss.name);
    }
    groups.push({ label: 'Core Abilities', rows: CORE_ABILITIES.map(ab => ({ ...ab })) });
    return groups;
  }

  // The portrait-thumbnail slot for an admiral: the portrait when one exists
  // (famous admirals), otherwise the rank insignia fills the whole square
  // (generic/faction admirals have no portrait). The insignia lives here now,
  // not inline with the name.
  function admiralThumb(level, imgUrl) {
    if (imgUrl) return `<div class="admiral-thumb"><img src="${esc(thumbUrl(imgUrl))}" alt="" loading="lazy" onerror="this.style.display='none'"></div>`;
    const ins = window.RankInsignia ? RankInsignia(currentFleet.faction, level, 52) : '';
    return `<div class="admiral-thumb rank-thumb">${ins}</div>`;
  }

  // Collapsible lore for a famous admiral: the admiral's own bio first (their personal
  // background), then their flagship's class lore (+ namesake / known ships).
  function admiralLoreBlock(a) {
    if (!a) return '';
    const open = settings.autoExpandLore ? ' open' : '';
    const namesake = namesakeDiv(a.namesake, a.ship_name || a.shipName || a.flagship);
    const bio = a.admiralLore
      ? `<details class="ship-lore" style="margin-top:var(--sp-sm)"${open}><summary class="ship-lore-toggle">Admiral</summary><div class="ship-lore-text">${admiralBioHtml(a)}</div></details>` : '';
    const ship = (a.lore || namesake)
      ? `<details class="ship-lore" style="margin-top:var(--sp-sm)"${open}><summary class="ship-lore-toggle">Flagship lore</summary><div class="ship-lore-text">${a.lore ? formatLore(a.lore, a.famousShipsPrefix, a.famousShips) : ''}${namesake}${cityMapHtml(a.ship_name || a.shipName || a.flagship || '')}</div></details>` : '';
    return bio + ship;
  }

  // A famous admiral's flagship stat line + weapons. The flagship is a specific
  // named variant, so its stats/guns can differ from the standard hull of that
  // class — show the admiral's own values, not the regular ship's.
  function admiralShipBlock(a) {
    if (!a || !a.es) return '';
    const wpns = a.weapons || [];
    const weaponsHtml = wpns.length ? `<div class="weapon-list" style="margin-top:var(--sp-xs)">${renderWeaponHeader()}${wpns.map(w => renderWeaponRow(w)).join('')}</div>` : '';
    return `<div class="admiral-ship-block">
      ${a.ship_name ? `<div class="admiral-ship-name">${flagshipLabel(a, true, true)}${a.tonnage ? ` <span class="ton-tag">${esc(tonLabel(a.tonnage))}</span>` : ''}</div>` : ''}
      ${renderStatGrid(a)}${weaponsHtml}
    </div>`;
  }

  function openAdmiralModal() {
    if (!currentFleet) return;
    const factionShips = shipDB[currentFleet.faction];
    if (!factionShips) return;

    const sizeInfo = GAME_SIZES[currentFleet.gameSize] || GAME_SIZES.clash;
    const maxLevel = sizeInfo.maxAdmiralLevel || 4;
    const factionAdmirals = (factionShips.admirals || []).filter(a => !a.isFamous);
    const admiralGroup = factionShips.groups?.famous_admirals;
    const alreadyHasNamedAdmiral = hasFamousAdmiral();

    const container = document.getElementById('admiral-options');
    const sectionTitle = (text) => `<div style="margin-top:var(--sp-lg);margin-bottom:var(--sp-sm);font-weight:var(--weight-semibold);font-size:var(--text-sm);letter-spacing:0.05em;color:var(--ink-muted)">${text}</div>`;

    let html = '';

    // ── Generic Admirals: pick a level ──
    html += sectionTitle('Generic Admiral');
    const levelBtns = GENERIC_ADMIRAL_LEVELS.filter(l => l.level <= maxLevel).map(l =>
      `<div class="admiral-card" style="display:flex;align-items:center;justify-content:space-between;gap:var(--sp-md)">
        <div class="flex items-center gap-md" style="min-width:0">
          ${admiralThumb(l.level, null)}
          <div>
            <div class="admiral-name">Level ${l.level} Admiral</div>
            <div class="admiral-level">${l.cost} pts, assign to any Capital Ship</div>
          </div>
        </div>
        <button class="btn btn-primary btn-sm" onclick="App.addGenericAdmiral(null, ${l.level}, ${l.cost})">Add</button>
      </div>`
    ).join('');
    html += levelBtns;

    // ── Faction Admirals ──
    if (factionAdmirals.length > 0) {
      html += sectionTitle('Faction Admirals');
      if (alreadyHasNamedAdmiral) {
        html += `<div style="margin-bottom:var(--sp-sm);padding:var(--sp-sm) var(--sp-md);background:var(--gold-subtle);border:1px solid var(--gold-line);border-radius:var(--radius-sm);font-size:var(--text-sm);color:var(--gold-dark)">Only one Faction or Famous Admiral per fleet.</div>`;
      }
      factionAdmirals.forEach(adm => {
        const disabled = alreadyHasNamedAdmiral;
        const abilities = adm.abilities || [];
        const picks = adm.abilityPicks || 1;
        html += `
        <div class="admiral-card${disabled ? ' disabled' : ''}" style="${disabled ? 'opacity:0.5;' : ''};display:flex;gap:var(--sp-md);align-items:flex-start">
          ${admiralThumb(adm.level, null)}
          <div style="flex:1;min-width:0">
            <div class="admiral-name">${esc(adm.name)}</div>
            <div class="admiral-level">Level ${adm.level || '?'}, ${adm.cost} pts</div>
            ${abilities.length > 0 ? `<div style="margin-top:var(--sp-sm);font-size:var(--text-sm);color:var(--ink-muted);line-height:1.5">${abilities.map(a => `<div style="margin-bottom:var(--sp-xs)"><strong>${esc(a.name || '')}</strong>${a.cost ? ` (${esc(a.cost)})` : ''}${a.effect ? ', ' + esc(a.effect) : ''}</div>`).join('')}</div>` : ''}
            <div class="admiral-modal-picks">+ choose ${picks} from the Abilities Table</div>
            ${disabled ? '' : `<button class="btn btn-primary btn-sm" style="margin-top:var(--sp-sm)" onclick="App.addFactionAdmiral('${adm.id}')">Add to fleet</button>`}
          </div>
        </div>`;
      });
    }

    // ── Famous Admirals ──
    if (admiralGroup && admiralGroup.ships && Object.keys(admiralGroup.ships).length > 0) {
      html += sectionTitle('Famous Admirals');
      if (alreadyHasNamedAdmiral && !factionAdmirals.length) {
        html += `<div style="margin-bottom:var(--sp-sm);padding:var(--sp-sm) var(--sp-md);background:var(--gold-subtle);border:1px solid var(--gold-line);border-radius:var(--radius-sm);font-size:var(--text-sm);color:var(--gold-dark)">Only one Faction or Famous Admiral per fleet.</div>`;
      }
      Object.entries(admiralGroup.ships).forEach(([key, admiral]) => {
        const abilities = admiral.special_abilities || [];
        const disabled = alreadyHasNamedAdmiral;
        const levelForSize = admiral.level >= 5 ? 4 : admiral.level;
        const tooHighLevel = levelForSize > maxLevel;
        const isDisabled = disabled || tooHighLevel;
        html += `
        <div class="admiral-card${isDisabled ? ' disabled' : ''}" style="${isDisabled ? 'opacity:0.5;' : ''}">
          <div class="flex gap-md items-start flex-wrap">
            ${admiral.image ? `<div class="ship-card-image"><img src="${esc(thumbUrl(admiral.image))}" alt="${esc(admiral.admiralName)}" loading="lazy" onerror="this.style.display='none'"></div>` : admiralThumb(admiral.level, null)}
            <div style="flex:1 1 11rem;min-width:0">
              <div class="admiral-name">${esc(admiral.admiralName)}</div>
              <div class="admiral-level">Level ${admiral.level || '?'} Famous${tooHighLevel ? `, requires ${sizeInfo.label}+` : ''}</div>
              <div class="flex gap-sm flex-wrap" style="margin-top:var(--sp-xs)">
                <span class="badge badge-gold">${admiral.points} pts</span>
                ${admiral.ship_cost ? `<span class="badge badge-neutral">Ship: ${admiral.ship_cost} pts</span>` : ''}
              </div>
              ${admiral.ship_name ? `<div style="margin-top:var(--sp-xs);font-size:var(--text-xs);color:var(--ink-muted)">Ship: ${flagshipLabel(admiral, true, true)}${admiral.shipCategory ? ', ' + (CATEGORY_LABELS[admiral.shipCategory] || '') : ''}</div>` : ''}
            </div>
          </div>
          ${admiralShipBlock(admiral)}
          ${abilities.length > 0 ? `<div style="margin-top:var(--sp-md);font-size:var(--text-sm);color:var(--ink-muted);line-height:1.5">${abilities.map(a => `<div style="margin-bottom:var(--sp-xs)"><strong>${esc(a.name || '')}</strong>${a.cost ? ` (${esc(a.cost)})` : ''}${a.effect ? ', ' + esc(a.effect) : ''}</div>`).join('')}</div>` : ''}
          ${admiralLoreBlock(admiral)}
          <div class="admiral-modal-picks">+ choose ${admiral.ability_picks || 1} from the Abilities Table</div>
          ${isDisabled ? `<div class="text-caption" style="margin-top:var(--sp-sm)">${tooHighLevel ? `Requires ${sizeInfo.label}+` : 'One named admiral per fleet'}</div>` : `<button class="btn btn-primary btn-sm" style="margin-top:var(--sp-md)" onclick="App.addFamousAdmiral('${key}')">Add to fleet: brings ${esc(admiral.flagshipName || admiral.ship_name || 'their ship')}</button>`}
        </div>`;
      });
    }

    container.innerHTML = html;
    openModal('modal-admiral');
  }

  function addGenericAdmiral(admiralId, level, cost) {
    if (!currentFleet) return;
    if (!currentFleet.admirals) currentFleet.admirals = [];

    currentFleet.admirals.push({
      name: `Level ${level} Admiral`,
      points: cost,
      level,
      type: 'Generic'
    });

    saveFleets();
    closeModal('modal-admiral');
    // renderOverviewPanel, not renderAdmiralSlot: the slot alone redraws the
    // admiral card and leaves the left rail's legality alerts untouched, so
    // "Fleet must contain an Admiral" stayed on screen over a fleet that now
    // had one, until some unrelated action forced a full render. The overview
    // is what runs validateFleet (via renderSidebarAlerts), and it redraws the
    // slot on the way. Same reason assignAdmiralShip and removeAdmiral call it.
    renderOverviewPanel();
    updatePoints();
  }

  function addFactionAdmiral(admiralId) {
    if (!currentFleet) return;
    if (!currentFleet.admirals) currentFleet.admirals = [];
    if (hasFamousAdmiral()) return;

    const factionShips = shipDB[currentFleet.faction];
    const adm = (factionShips.admirals || []).find(a => a.id === admiralId);
    if (!adm) return;

    currentFleet.admirals.push({
      admiralId,
      name: adm.name,
      points: adm.cost,
      level: adm.level,
      type: 'Faction',
      selectedAbilities: []
    });

    saveFleets();
    closeModal('modal-admiral');
    renderOverviewPanel();   // see addGenericAdmiral: the alerts live here
    updatePoints();
    promptAdmiralAbilities(currentFleet.admirals.length - 1);
  }

  // After adding an admiral that picks from the Abilities Table, pop the picker
  // modal so you're prompted to choose (after the add-admiral modal closes).
  function promptAdmiralAbilities(index) {
    const a = (currentFleet && currentFleet.admirals || [])[index];
    if (!a) return;
    const info = getAdmiralAbilityInfo(a);
    if (info && info.table.length && info.picks > 0) {
      setTimeout(() => openAdmiralAbilityModal(index), 200);
    }
  }

  function addFamousAdmiral(shipKey) {
    if (!currentFleet) return;
    if (!currentFleet.admirals) currentFleet.admirals = [];
    if (hasFamousAdmiral()) return; // enforce one Famous max

    const factionShips = shipDB[currentFleet.faction];
    const admiralGroup = factionShips.groups?.famous_admirals;
    const admiral = admiralGroup?.ships?.[shipKey];
    if (!admiral) return;

    currentFleet.admirals.push({
      shipKey,
      // `name` on the DB entry is the SHIP; the person is admiralName.
      name: admiral.admiralName || admiral.name,
      points: admiral.points || 0,
      level: admiral.level,
      type: 'Famous',
      selectedAbilities: []
    });

    saveFleets();
    closeModal('modal-admiral');
    renderAdmiralSlot();
    renderOverviewPanel();   // the flagship now shows among the groups
    updatePoints();
    promptAdmiralAbilities(currentFleet.admirals.length - 1);
  }

  // Add a famous admiral picked from the ship-selection grid (not the Admiral
  // menu). addFamousAdmiral does the work + pops the ability picker; we just
  // close the ship picker first so the modals don't stack.
  function addFamousAdmiralFromPicker(shipKey) {
    if (!currentFleet) return;
    if (hasFamousAdmiral()) { showToast('One named admiral per fleet'); return; }
    closeModal('modal-ship-select');
    addFamousAdmiral(shipKey);
  }

  function removeAdmiral(index) {
    if (!currentFleet || !currentFleet.admirals) return;
    currentFleet.admirals.splice(index, 1);
    activeFlagship = null;   // its flagship detail (if open) no longer applies
    saveFleets();
    renderAdmiralSlot();
    renderOverviewPanel();   // drop the flagship from the groups list
    renderDetailPanel();
    updatePoints();
  }

  // Resolve a fleet admiral entry's ability data from the faction DB.
  // Returns { innate:[{name,cost,effect}], table:[...], picks:N } or null for
  // generic (abstract) admirals, who do not draw from the Abilities Table.
  // `faction` defaults to the builder's open fleet; Play mode passes its own.
  function getAdmiralAbilityInfo(a, faction) {
    if (!a || a.type === 'Generic') return null;
    const fk = faction || (currentFleet && currentFleet.faction);
    const fdb = fk && shipDB[fk];
    if (!fdb) return null;
    const table = fdb.abilitiesTable || [];
    if (a.type === 'Famous' && a.shipKey) {
      const adm = fdb.groups?.famous_admirals?.ships?.[a.shipKey];
      if (!adm) return null;
      return { innate: adm.special_abilities || [], table, picks: adm.ability_picks || 1 };
    }
    if (a.admiralId) {
      const adm = (fdb.admirals || []).find(x => x.id === a.admiralId);
      if (!adm) return null;
      return { innate: adm.abilities || [], table, picks: adm.abilityPicks || 1 };
    }
    return null;
  }

  // Capital-ship groups (Medium/Heavy/Colossal) an admiral may be assigned to.
  function capitalShipGroups() {
    if (!currentFleet) return [];
    return (currentFleet.battleGroups || []).filter(g => g.ships && g.ships.length).map(g => {
      const s = g.ships[0];
      const db = findShipInDB(currentFleet.faction, s.groupCategory, s.shipKey);
      const cat = db ? (db.category || s.groupCategory) : s.groupCategory;
      // A ship whose rules forbid an Admiral (e.g. Argonaut "Mind of its Own") is
      // never a valid host, even though it is Capital tonnage.
      return { id: g.id, name: g.name, cat, noAdmiral: !!(db && db.noAdmiral) };
    }).filter(g => (g.cat === 'medium' || g.cat === 'heavy' || g.cat === 'colossal') && !g.noAdmiral);
  }

  // Assign a Generic/Faction admiral to one of the fleet's Capital ships.
  function assignAdmiralShip(index, groupId) {
    if (!currentFleet) return;
    const a = (currentFleet.admirals || [])[index];
    if (!a) return;
    a.assignedGroupId = groupId || null;
    saveFleets();
    // Re-render the whole overview (not just the admiral slot) so the validation
    // marks recheck immediately — assigning to a Capital ship clears the
    // "not assigned to a Capital ship" warning without needing another action.
    renderOverviewPanel();
    updatePoints();
  }

  // Ship-assignment selector for Generic/Faction admirals (Famous fly their own
  // flagship, so they are not assignable).
  function renderAdmiralAssignment(a, i) {
    if (a.type === 'Famous') return '';
    const caps = capitalShipGroups();
    if (!caps.length) {
      return `<div class="admiral-assign admiral-assign-empty">Assign to a Capital ship, add a Medium/Heavy/Colossal group first.</div>`;
    }
    const valid = caps.some(g => g.id === a.assignedGroupId);
    const opts = [`<option value=""${valid ? '' : ' selected'}>Assign to a Capital ship</option>`]
      .concat(caps.map(g => `<option value="${g.id}"${a.assignedGroupId === g.id ? ' selected' : ''}>${esc(g.name)}</option>`)).join('');
    return `<div class="admiral-assign">
      <label class="admiral-assign-label">Aboard</label>
      <select class="admiral-assign-select" onchange="App.assignAdmiralShip(${i}, this.value)">${opts}</select>
    </div>`;
  }

  // Toggle a chosen Abilities-Table pick for the admiral at `index`, respecting
  // its pick cap.
  function toggleAdmiralAbility(index, abilityName) {
    if (!currentFleet) return;
    const a = (currentFleet.admirals || [])[index];
    if (!a) return;
    const info = getAdmiralAbilityInfo(a);
    if (!info) return;
    if (!Array.isArray(a.selectedAbilities)) a.selectedAbilities = [];
    const pos = a.selectedAbilities.indexOf(abilityName);
    if (pos >= 0) {
      a.selectedAbilities.splice(pos, 1);   // tap a checked one to uncheck it
    } else if (a.selectedAbilities.length >= info.picks) {
      // At the cap: ticking another one swaps out the oldest, so you never have to
      // uncheck first (no "click off then on").
      if (info.picks === 1) a.selectedAbilities = [abilityName];
      else { a.selectedAbilities.shift(); a.selectedAbilities.push(abilityName); }
    } else {
      a.selectedAbilities.push(abilityName);
    }
    saveFleets();
    renderAdmiralSlot();
    renderOverviewPanel();
    // Keep the modal picker in sync when it's the one being used.
    const modal = document.getElementById('modal-admiral-abilities');
    if (modal && modal.classList.contains('active')) renderAdmiralAbilityModalBody(index);
  }

  // Render an admiral's innate abilities (always expanded) + the Abilities-Table
  // picker. Returns '' for generic admirals.
  // Sidebar admiral slot: a compact, READ-ONLY list of abilities (innate +
  // chosen) so it stays scannable in the narrow column. Picking from the table
  // happens in a roomy modal (openAdmiralAbilityModal), not inline.
  function renderAdmiralAbilities(a, index) {
    const info = getAdmiralAbilityInfo(a);
    if (!info) return '';
    const liteLine = ab => {
      const tip = ab.effect
        ? ` has-tooltip" data-rule-desc="${esc(ab.effect)}" onclick="event.stopPropagation(); App.showRuleTooltip(event, this)`
        : ``;
      return `<div class="admiral-ability-lite${tip}">
        <span class="admiral-ability-name">${esc(ab.name || '')}</span>${ab.cost ? ` <span class="admiral-ability-cost">${esc(ab.cost)}</span>` : ''}
      </div>`;
    };
    let html = '';
    if (info.innate.length) {
      html += `<div class="admiral-abilities-block">
        <div class="admiral-abilities-label">Innate Abilit${info.innate.length === 1 ? 'y' : 'ies'}</div>
        ${info.innate.map(liteLine).join('')}
      </div>`;
    }
    if (info.table.length && info.picks > 0) {
      const sel = Array.isArray(a.selectedAbilities) ? a.selectedAbilities : [];
      const remaining = info.picks - sel.length;
      const chosen = info.table.filter(ab => sel.includes(ab.name));
      html += `<div class="admiral-abilities-block${remaining > 0 ? ' admiral-abilities-unset' : ''}">
        <div class="admiral-abilities-label">Chosen Abilities <span class="admiral-picks-remaining">${sel.length}/${info.picks}</span></div>
        ${chosen.length ? chosen.map(liteLine).join('') : '<div class="admiral-ability-none">None chosen yet</div>'}
        <button class="btn btn-outline btn-sm admiral-choose-btn" onclick="App.openAdmiralAbilityModal(${index})">${remaining > 0 ? `Choose ${remaining} abilit${remaining === 1 ? 'y' : 'ies'} ›` : 'Edit abilities ›'}</button>
      </div>`;
    }
    return html;
  }

  // The interactive Abilities-Table picker (buttons + full effect text). Shown
  // in the modal where there's room to read.
  function renderAbilityPicker(a, index, info) {
    const sel = Array.isArray(a.selectedAbilities) ? a.selectedAbilities : [];
    const remaining = info.picks - sel.length;
    return `<div class="admiral-ability-picks admiral-ability-picks-modal">
      ${info.table.map(ab => {
        const on = sel.includes(ab.name);
        // Visible checkboxes — tick to select, tick another at the cap to swap the
        // oldest. Nothing is ever locked, so there's no "click off then on".
        return `<div class="admiral-pick${on ? ' is-selected' : ''}" role="button" tabindex="0" onclick="App.toggleAdmiralAbility(${index}, ${JSON.stringify(ab.name).replace(/"/g, '&quot;')})">
          <span class="admiral-pick-check">${on ? '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.5 3.5L13 4.5"/></svg>' : ''}</span>
          <div class="admiral-pick-text">
            <span class="admiral-pick-head"><span class="admiral-ability-name">${esc(ab.name)}</span>${ab.cost ? ` <span class="admiral-ability-cost">${esc(ab.cost)}</span>` : ''}</span>
            ${ab.effect ? `<span class="admiral-ability-effect">${linkKeywords(ab.effect)}</span>` : ''}
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  function renderAdmiralAbilityModalBody(index) {
    const a = (currentFleet && currentFleet.admirals || [])[index];
    if (!a) return;
    const info = getAdmiralAbilityInfo(a);
    if (!info) return;
    const sel = Array.isArray(a.selectedAbilities) ? a.selectedAbilities : [];
    const remaining = info.picks - sel.length;
    const titleEl = document.getElementById('admiral-abilities-modal-title');
    if (titleEl) titleEl.textContent = `${a.name}, choose ${info.picks} abilit${info.picks === 1 ? 'y' : 'ies'}`;
    const subEl = document.getElementById('admiral-abilities-modal-sub');
    if (subEl) subEl.textContent = remaining > 0 ? `${remaining} pick${remaining === 1 ? '' : 's'} remaining` : 'All picks made';
    const body = document.getElementById('admiral-abilities-modal-body');
    if (body) body.innerHTML = renderAbilityPicker(a, index, info);
  }

  function openAdmiralAbilityModal(index) {
    const a = (currentFleet && currentFleet.admirals || [])[index];
    if (!a) return;
    if (!getAdmiralAbilityInfo(a)) return;
    renderAdmiralAbilityModalBody(index);
    openModal('modal-admiral-abilities');
  }

  function renderAdmiralSlot() {
    const slot = document.getElementById('admiral-slot');
    if (!currentFleet || !slot) return;   // slot now lives in the overview, created lazily
    const admirals = currentFleet.admirals || [];

    if (admirals.length === 0) {
      slot.innerHTML = `
      <div class="add-ship-area" onclick="App.openAdmiralModal()" style="padding:var(--sp-lg);min-height:60px">
        <span style="font-size:var(--text-sm)"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><circle cx="8" cy="5" r="3"/><path d="M2 15c0-3.3 2.7-6 6-6s6 2.7 6 6"/></svg> Add Admiral</span>
      </div>`;
      return;
    }

    let html = admirals.map((a, i) => {
      let flagshipHtml = '';
      let admiralImgUrl = null;
      if (a.type === 'Famous' && a.shipKey) {
        const flagship = shipDB[currentFleet.faction]?.groups?.famous_admirals?.ships?.[a.shipKey];
        if (flagship) {
          admiralImgUrl = flagship.image || null;
          const fsName = flagshipLabel(flagship, true, true);
          const fsSize = flagship.shipCategory ? (CATEGORY_LABELS[flagship.shipCategory] || '') : '';
          // The flagship is a ship on the table: its card sits in the middle and
          // opens the full ship card. The admiral card here just links to it.
          flagshipHtml = `<button class="admiral-flagship-link" onclick="App.openShipDetail('${currentFleet.faction}','famous_admirals','${a.shipKey}',false)" title="Open the flagship profile">
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 11l6-8 6 8M3 11h10l-1 3H4z"/></svg>
            <span>Flagship: <strong>${fsName}</strong>${fsSize ? `, ${esc(fsSize)}` : ''}</span>
          </button>`;
        }
      }
      return `
      <div class="admiral-card" style="margin-bottom:var(--sp-sm)">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-md" style="min-width:0">
            ${admiralThumb(a.level, admiralImgUrl)}
            <div style="min-width:0">
              <div class="admiral-name">${esc(a.name)}</div>
              <div class="admiral-level">Level ${admiralEffectiveLevel(currentFleet, a) || '?'}${a.type !== 'Generic' ? ', ' + a.type : ''}${(() => {
                const b = commandShipBonusFor(currentFleet, a);
                return b > 0 ? `<span class="admiral-level-boost">Lv${a.level} +${b} Command Ship</span>` : '';
              })()}</div>
            </div>
          </div>
          <span class="badge badge-gold">${a.points} pts</span>
        </div>
        ${flagshipHtml}
        ${renderAdmiralAssignment(a, i)}
        ${renderAdmiralAbilities(a, i)}
        <div class="flex gap-xs" style="margin-top:var(--sp-sm)">
          <button class="btn btn-danger btn-sm" onclick="App.removeAdmiral(${i})"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h12M5 4V2h6v2M6 7v5M10 7v5"/><path d="M3 4l1 10h8l1-10"/></svg> Remove</button>
        </div>
      </div>`;
    }).join('');

    html += `
    <div class="add-ship-area" onclick="App.openAdmiralModal()" style="padding:var(--sp-sm) var(--sp-lg);min-height:40px;margin-top:var(--sp-xs)">
      <span style="font-size:var(--text-xs)">+ Add Another Admiral</span>
    </div>`;

    slot.innerHTML = html;
  }

  // ── Space Station ──
  function renderStationSlot() {
    const slot = document.getElementById('station-slot');
    if (!currentFleet || !slot) return;
    const station = currentFleet.spaceStation;

    if (!station) {
      slot.innerHTML = `
      <button class="station-add-optional" onclick="App.openStationModal()">
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1l6 3.5v7L8 15l-6-3.5v-7L8 1z"/><path d="M8 8v7M2 4.5L8 8l6-3.5"/></svg>
        <span class="opt-tag">(Optional)</span> Add Space Station
      </button>`;
      return;
    }

    // Show station stats inline
    const ss = station;
    recalcStationCost(ss);   // keep cost fresh + set baseCost for migrated stations
    const def = stationDefFor(ss);
    const stats = ss.stats || (def && def.stats) || {};
    const specialRules = (ss.specialRules || []).map(r => r.name || '').filter(Boolean);
    const rulesLine = specialRules.length > 0
      ? `<div class="station-rules">${specialRules.map(r => `<span class="rule-chip rule-chip-sm">${esc(r)}</span>`).join('')}</div>`
      : '';

    // Fixed weapons / launch loads / station rules (faction-specific stations)
    const weapons = (def && def.weapons) || [];
    const weaponSheet = weapons.length
      ? `<div class="weapon-list" style="margin-top:var(--sp-sm)">${renderWeaponHeader()}${weapons.map(renderWeaponRow).join('')}</div>`
      : '';
    // Launch assets rendered as the full ship-style table (Launch/Load/Thrust/
    // Att/Lock/Dmg/Special), not a flat badge.
    const loadsLine = def ? renderLaunchTable(currentFleet.faction, def, ss) : '';
    const stationRules = (def && def.stationRules) || [];
    const stationRulesHtml = stationRules.length
      ? `<div style="margin-top:var(--sp-sm)">${stationRules.map(r => `<div style="margin-bottom:var(--sp-sm);font-size:var(--text-sm);line-height:1.45"><strong>${esc(r.name)}:</strong> ${linkKeywords(r.effect || '')}</div>`).join('')}</div>`
      : '';
    // Generic Small/Medium/Large stations choose modules in a modal (Hobgoblin
    // style). The card shows the chosen modules + a button to open the picker.
    const spec = stationArmamentSpec(ss);
    // Weapons contributed by the selected upgrade (e.g. Defence Grid adds 5 weapons).
    let upgradeWeaponSheet = '';
    if (spec && ss.systems) {
      const upgradeWpns = [];
      ss.systems.forEach(name => {
        const opt = spec.options.find(o => o.name === name);
        if (opt && opt.weapons && opt.weapons.length) upgradeWpns.push(...opt.weapons);
      });
      if (upgradeWpns.length) upgradeWeaponSheet = `<div class="weapon-list" style="margin-top:var(--sp-sm)">${renderWeaponHeader()}${upgradeWpns.map(renderWeaponRow).join('')}</div>`;
    }
    let pickerHtml = '';
    if (spec) {
      const sum = summariseStation(ss, spec);
      const chosen = (ss.systems && ss.systems.length)
        ? `<div class="station-rules" style="margin-top:var(--sp-xs)">${ss.systems.map(n => `<span class="badge badge-neutral">${esc(n)}</span>`).join('')}</div>`
        : '';
      const done = sum.featTotal >= spec.featReq;
      pickerHtml = `${chosen}
        <button class="btn ${done ? 'btn-outline' : 'btn-primary'} btn-sm" onclick="App.openStationArmaments()" style="margin-top:var(--sp-sm)">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5L13 13M13 3l-1.5 1.5M4.5 11.5L3 13"/></svg>
          ${ss.systems && ss.systems.length ? 'Edit modules' : 'Choose modules'}${spec.featReq ? ` (${sum.featTotal}/${spec.featReq})` : ''}
        </button>`;
    }

    const stationArt = stationArtPath(currentFleet.faction, ss);
    slot.innerHTML = `
    <div class="station-card">
      ${stationArt ? `<div class="station-card-art"><img src="${stationArt}" alt="${esc(ss.name)}" loading="lazy" onerror="this.closest('.station-card-art').remove()"></div>` : ''}
      <div class="flex items-center justify-between">
        <div>
          <div class="station-name">${esc(ss.name)}</div>
        </div>
        <span class="badge badge-gold">${ss.cost} pts</span>
      </div>
      ${renderStatGrid(stats)}
      ${rulesLine}
      ${weaponSheet}
      ${upgradeWeaponSheet}
      ${loadsLine}
      ${stationRulesHtml}
      ${pickerHtml}
      <div class="flex gap-xs" style="margin-top:var(--sp-sm)">
        <button class="btn btn-outline btn-sm" onclick="App.openStationModal()"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 1l4 4-9 9H2v-4L11 1z"/></svg> Change</button>
        <button class="btn btn-danger btn-sm" onclick="App.removeStation()"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h12M5 4V2h6v2M6 7v5M10 7v5"/><path d="M3 4l1 10h8l1-10"/></svg> Remove</button>
      </div>
    </div>`;
  }

  function openStationModal() {
    if (!currentFleet) return;
    const factionInfo = shipDB[currentFleet.faction];
    if (!factionInfo) return;

    const stations = factionInfo.spaceStations || [];
    const container = document.getElementById('station-options');
    if (!container) return;

    const currentId = currentFleet.spaceStation ? currentFleet.spaceStation.id : null;

    container.innerHTML = stations.map(ss => {
      const stats = ss.stats || {};
      const specialRules = (ss.specialRules || []).map(r => r.name || '').filter(Boolean);
      const specialStr = ss.special && ss.special !== '-' ? ss.special : '';
      const rulesLine = specialRules.length > 0
        ? `<div class="station-modal-rules">${specialRules.map(r => {
            const desc = r.description || lookupRule(r);
            if (desc) {
              return `<span class="rule-chip has-tooltip" data-rule-desc="${esc(typeof desc === 'string' ? desc : '')}" onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">${esc(r)}</span>`;
            }
            return `<span class="rule-chip">${esc(r)}</span>`;
          }).join('')}</div>`
        : specialStr
          ? `<div class="station-modal-rules">${renderWeaponSpecialChips(specialStr)}</div>`
          : '';

      const isCurrent = ss.id === currentId;
      const optArt = stationArtPath(currentFleet.faction, ss);
      // Show the station's guns in the picker so you can compare before choosing.
      const wpns = ss.weapons || [];
      const wpnHtml = wpns.length
        ? `<div class="weapon-list" style="margin-top:var(--sp-xs)">${renderWeaponHeader()}${wpns.map(renderWeaponRow).join('')}</div>`
        : '';
      const launchHtml = renderLaunchTable(currentFleet.faction, ss, ss);
      return `<div class="station-option${isCurrent ? ' station-option-active' : ''}" onclick="App.selectStation('${ss.id}')">
        <div class="flex items-center justify-between" style="margin-bottom:var(--sp-xs)">
          <span class="station-option-name">${optArt ? `<span class="station-option-thumb"><img src="${thumbUrl(optArt)}" alt="" loading="lazy" onerror="this.closest('.station-option-thumb').remove()"></span>` : ''}${esc(ss.name)}${isCurrent ? ' <span class="badge badge-navy" style="font-size: 12px">Current</span>' : ''}</span>
          <span class="badge badge-gold">${ss.cost} pts</span>
        </div>
        ${renderStatGrid(stats)}
        ${rulesLine}
        ${wpnHtml}
        ${launchHtml}
      </div>`;
    }).join('');

    openModal('modal-station');
  }

  function selectStation(stationId) {
    if (!currentFleet) return;
    const factionInfo = shipDB[currentFleet.faction];
    if (!factionInfo) return;
    const station = (factionInfo.spaceStations || []).find(ss => ss.id === stationId);
    if (!station) return;

    currentFleet.spaceStation = {
      id: station.id,
      name: station.name,
      baseCost: station.cost,
      cost: station.cost,
      stats: station.stats,
      specialRules: station.specialRules,
      systems: []
    };

    saveFleets();
    closeModal('modal-station');
    renderStationSlot();
    updatePoints();
    showToast(`${station.name} selected`);

    // If the station has required modules (generic Small/Med/Large), pop the
    // modules modal straight away so the player fills them in.
    const spec = stationArmamentSpec(currentFleet.spaceStation);
    if (spec && spec.featReq > 0) openStationArmaments();
  }

  /* ── Station hardpoints (Fleet_Space_Stations_261104) ───────
     Mirror of the mobile logic. Generic Small/Medium/Large: armaments up to
     1/2/3, Features they must take 0/3/4, upgrades 1/1/2 where an upgrade may
     be one more Feature. Faction stations buy Features per their featurePicks
     {required, optional}; with none they are fixed and have no picker. */
  function stationArmamentSpec(station) {
    const SA = rawFleetData && rawFleetData.stationArmaments;
    if (!SA || !station) return null;
    const all = SA.options || [];
    const armMax = (SA.armamentMaxBySize || {})[station.name];
    if (armMax != null) {
      return { generic: true, armMax, featReq: (SA.featuresRequiredBySize || {})[station.name] || 0, featOpt: 0,
        upgradeCap: (SA.upgradeCapBySize || {})[station.name] || 0, options: all };
    }
    const fp = station.featurePicks || ((stationDefFor(station) || {}).featurePicks);
    if (!fp || !(fp.required || fp.optional)) return null;
    return { generic: false, armMax: 0, featReq: fp.required || 0, featOpt: fp.optional || 0, upgradeCap: 0,
      options: all.filter(o => o.category === 'Features') };
  }
  function stationOpt(name) {
    const SA = rawFleetData && rawFleetData.stationArmaments;
    return (SA && SA.options || []).find(o => o.name === name) || null;
  }
  function stationDefFor(station) {
    const fdb = currentFleet && shipDB[currentFleet.faction];
    // Match on id, the mobile/shared `stationKey`, or name — so a station that came
    // from a share link or mobile (which store no inline stats) still resolves.
    return (fdb && fdb.spaceStations || []).find(x => x.id === station.id || x.id === station.stationKey || x.name === station.name) || null;
  }
  function recalcStationCost(station) {
    const def = stationDefFor(station);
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
    if (!currentFleet || !currentFleet.spaceStation) return;
    const st = currentFleet.spaceStation;
    const spec = stationArmamentSpec(st); const opt = stationOpt(name);
    if (!spec || !opt || !canAddStationOption(st, opt, spec)) return;
    st.systems = st.systems || []; st.systems.push(name);
    recalcStationCost(st); saveFleets(); renderStationSlot(); renderStationArmamentsModal(); updatePoints(); renderSidebarAlerts();
  }
  function removeStationSystem(name) {
    if (!currentFleet || !currentFleet.spaceStation) return;
    const st = currentFleet.spaceStation;
    const i = (st.systems || []).lastIndexOf(name); if (i < 0) return;
    st.systems.splice(i, 1);
    recalcStationCost(st); saveFleets(); renderStationSlot(); renderStationArmamentsModal(); updatePoints(); renderSidebarAlerts();
  }
  // `readOnly` = { faction } lists the armaments for the Unit Reference: prices
  // and full weapon/launch tables, no counters.
  function renderStationArmamentPicker(station, spec, readOnly) {
    const { counts, featTotal } = summariseStation(readOnly ? { systems: [] } : station, spec);
    const complete = readOnly || featTotal >= spec.featReq;
    const launchFaction = readOnly ? readOnly.faction : currentFleet.faction;
    const byCat = {};
    spec.options.forEach(o => { (byCat[o.category] = byCat[o.category] || []).push(o); });
    const stepper = (o, c, canAdd) => readOnly ? '' : `<div class="sys-opt-step">
            <button class="sys-step-btn" aria-label="Remove one ${esc(o.name)}" ${c <= 0 ? 'disabled' : ''} onclick="App.removeStationSystem('${esc(o.name).replace(/'/g, "\\'")}')">&minus;</button>
            <span class="sys-opt-count">${c}</span>
            <button class="sys-step-btn" aria-label="Add one ${esc(o.name)}" ${canAdd ? '' : 'disabled'} onclick="App.addStationSystem('${esc(o.name).replace(/'/g, "\\'")}')">+</button>
          </div>`;
    const body = Object.keys(byCat).map(cat => {
      const opts = byCat[cat];
      // Weapon armaments share ONE table (single header), each weapon a row with
      // its stats + cost + the +/- stepper inline — no repeated per-weapon table.
      const isWeaponCat = opts.every(o => o.weapons && o.weapons.length);
      if (isWeaponCat) {
        const head = `<div class="weapon-row weapon-row-header station-arm-row">
          <span class="weapon-col weapon-col-name">Weapon</span>
          <span class="weapon-col weapon-col-arc">Arc</span>
          <span class="weapon-col weapon-col-att">Att</span>
          <span class="weapon-col weapon-col-lock">Lk</span>
          <span class="weapon-col weapon-col-dmg">Dmg</span>
          <span class="weapon-col weapon-col-special">Special</span>
          <span class="weapon-col station-arm-pts">Pts</span>
          <span class="weapon-col station-arm-qty"></span>
        </div>`;
        const wrows = opts.map(o => {
          const c = counts[o.name] || 0;
          const canAdd = canAddStationOption(station, o, spec);
          const w = o.weapons[0];
          const star = o.oncePerStation ? '<span class="sys-opt-star" title="Max one">*</span>' : '';
          const typeTag = w.type ? `<span class="dmg-type dmg-type-${esc(w.type)}">${esc(w.type)}</span>` : '';
          const arcCell = ARC_ICONS[w.arc] ? ARC_ICONS[w.arc] + '<span class="arc-label">' + esc(w.arc || '') + '</span>' : esc(w.arc || '');
          return `<div class="weapon-row station-arm-row${c > 0 ? ' sys-opt-active' : ''}">
            <span class="weapon-col weapon-col-name">${esc(o.name)}${star}</span>
            <span class="weapon-col weapon-col-arc" title="${ARC_LABELS[w.arc] || w.arc || ''}">${arcCell}</span>
            <span class="weapon-col weapon-col-att">${w.attack}</span>
            <span class="weapon-col weapon-col-lock">${w.lock}</span>
            <span class="weapon-col weapon-col-dmg">${w.damage}${typeTag}</span>
            <span class="weapon-col weapon-col-special">${w.special && w.special !== '-' ? renderWeaponSpecialChips(w.special) : ''}</span>
            <span class="weapon-col station-arm-pts">${o.cost > 0 ? '+' + o.cost : o.cost}</span>
            <span class="weapon-col station-arm-qty">${stepper(o, c, canAdd)}</span>
          </div>`;
        }).join('');
        // No category header for weapons — the table's "Weapon" column header
        // already labels it (the "Weapon Systems" heading was redundant).
        return `<div class="sys-cat"><div class="weapon-list station-arm-list">${head}${wrows}</div></div>`;
      }
      // Launch modules show their full launch-asset statblock; upgrades with weapons
      // (e.g. Defence Grid) show a weapon table; Structures/effect-only options show
      // their short effect line.
      const rows = opts.map(o => {
        const c = counts[o.name] || 0;
        const canAdd = canAddStationOption(station, o, spec);
        const hasWeapons = o.weapons && o.weapons.length;
        const isLaunch = o.loads && o.loads.length;
        const summary = (!hasWeapons && !isLaunch && o.effect) ? `<span class="sys-opt-detail">${esc(o.effect)}</span>` : '';
        const sheet = hasWeapons
          ? `<div class="weapon-list sys-opt-sheet">${renderWeaponHeader()}${o.weapons.map(w => renderWeaponRow(w)).join('')}</div>`
          : (isLaunch ? buildLaunchTable(launchFaction, o.loads, true) : '');
        const star = o.oncePerStation ? '<span class="sys-opt-star" title="Max one">*</span>' : '';
        return `<div class="sys-opt${c > 0 ? ' sys-opt-active' : ''}">
          ${stationOptThumb(o.name)}<div class="sys-opt-main"><span class="sys-opt-name">${esc(o.name)}${star}</span>${summary}</div>
          <span class="sys-opt-cost">${o.cost > 0 ? '+' + o.cost : o.cost} pts</span>
          ${stepper(o, c, canAdd)}
          ${sheet}
        </div>`;
      }).join('');
      return `<div class="sys-cat"><div class="sys-cat-head">${esc(cat)}</div>${rows}</div>`;
    }).join('');
    return `<div class="systems-picker${complete ? '' : ' systems-picker-incomplete'}">
      <div class="systems-picker-head">
        <span class="systems-picker-title">Modules</span>
        <span class="systems-picker-count">${stationPickLine(station, spec, readOnly)}</span>
      </div>
      ${body}
    </div>`;
  }

  // Module picker as a modal (Hobgoblin-style) for the generic stations.
  function openStationArmaments() {
    if (!currentFleet || !currentFleet.spaceStation) return;
    if (!stationArmamentSpec(currentFleet.spaceStation)) return;
    renderStationArmamentsModal();
    openModal('modal-station-armaments');
  }
  function renderStationArmamentsModal() {
    const body = document.getElementById('station-armaments-body');
    const st = currentFleet && currentFleet.spaceStation;
    if (!body || !st) return;
    const spec = stationArmamentSpec(st);
    body.innerHTML = spec ? renderStationArmamentPicker(st, spec) : '';
    const title = document.getElementById('station-armaments-title');
    if (title) title.textContent = `${st.name} Modules`;
  }

  function removeStation() {
    if (!currentFleet || !currentFleet.spaceStation) return;
    const name = currentFleet.spaceStation.name;
    currentFleet.spaceStation = null;
    saveFleets();
    renderStationSlot();
    updatePoints();
    showToast(`${name} removed`);
  }

  // ── Print / Share ──
  // Dense print helpers. These emit compact, self-contained markup styled the SAME
  // on screen (in the preview) as on paper — so the preview is WYSIWYG and a fleet
  // fits onto a few readable pages (Army-App / Hobgoblin style), instead of reusing
  // the big on-screen stat cells whose compact form only existed inside @media print.
  // A rule spelled out on a printed sheet. The rulebook section number (2.3.1)
  // closes the text, so the name reads clean; faction-only rules have none.
  // Shared by the fleet sheet and the Unit Reference sheet.
  function printRuleSpan([n, d]) {
    const sec = (lookupRuleFull(n) || {}).section;
    return `<span class="dp-rule"><b>${esc(n)}:</b> ${ruleHtml(d)}${sec ? ` <span class="dp-rule-sec">${esc(sec)}</span>` : ''}</span>`;
  }
  // Numeric/measurement value families (Vanguard-4", Reave-2, Critical-2 ...) collapse
  // to a single generic "<base>-X" glossary entry; the value is on each card already.
  // Named-effect families (Crippling-Fire) end in a word, so they stay listed.
  function collapsePrintGloss(pairs) {
    const seen = new Set(), out = [];
    pairs.forEach(([name, def]) => {
      let key = name, d = def;
      const m = String(name).match(/^(.*?)[-\s]\d+\+?"?$/);
      if (m) {
        const generic = m[1].trim() + '-X';
        const gdef = lookupRuleFull(generic);
        if (gdef && gdef.description) { key = generic; d = gdef; }
      }
      if (seen.has(key)) return;
      seen.add(key); out.push([key, d]);
    });
    return out;
  }

  function dpStatLine(stats, mods, hullHtml) {
    // Same 2-col paired layout as the on-screen stat grid (renderStatGrid):
    //   Scan | KS,  Sig | ES,  Thrust | BS,  then Hull spanning both.
    // For ship cards the Hull cell is REPLACED by the actual hull tracking boxes
    // (passed in as hullHtml); the flagship (no boxes) keeps the numeric Hull cell.
    const cell = (k, wide) => {
      const v = stats[k];
      if (v === undefined || v === null || v === 0) return '';
      const meta = STAT_META[k]; if (!meta) return '';
      const none = (k === 'bs' && (v === '-' || v === '--')) ? ' dp-sc-none' : '';
      const mod = mods && mods[k] ? ' dp-stat-mod' : '';
      const icon = STAT_ICONS[k] ? `<span class="dp-sc-icon">${STAT_ICONS[k]}</span>` : '';
      return `<span class="dp-statcell${wide ? ' dp-sc-wide' : ''}${mod}${none}">${icon}<span class="dp-sc-val">${esc(String(v))}</span><span class="dp-sc-lab">${esc(meta.label)}</span></span>`;
    };
    const base = [
      cell('thrust'), cell('ks'),
      cell('scan'), cell('es'),
      cell('sig'), cell('bs')
    ].filter(Boolean).join('');
    const hullEl = hullHtml ? `<div class="dp-sc-wide dp-sc-hull">${hullHtml}</div>` : (hullHtml === false ? '' : cell('hull', true));
    return (base || hullEl) ? `<div class="dp-statgrid">${base}${hullEl}</div>` : '';
  }
  // weapons: array of {name, arc, attack, lock, damage, type, special, qty?}
  // A critical is any to-hit roll at least 2 higher than the Weapon's Lock (rulebook
  // 7.3.4). A critical does nothing on its own, so we only surface the crit value for
  // Weapons whose special rules actually use criticals (Penetrator, Critical-X,
  // Crippling, Reave-X, Impel-X, Burnthrough-X). Returns e.g. "4+" or null.
  const CRIT_RELEVANT_RE = /^(Penetrator|Critical|Crippling|Reave|Impel|Burnthrough)\b/i;
  function weaponCritOn(w) {
    if (!w.special || w.special === '-') return null;
    if (!w.special.split(',').some(s => CRIT_RELEVANT_RE.test(s.trim()))) return null;
    const m = String(w.lock || '').match(/(\d+)/);
    if (!m) return null;
    return (parseInt(m[1], 10) + 2) + '+';
  }
  // A launch asset's crit-using rule can sit on the bay ("Torpedoes (Penetrator)")
  // rather than on the asset, so both count.
  function critOnFor(asset, loadSpecial) {
    const special = [asset.special, loadSpecial].filter(s => s && s !== '-').join(', ');
    return weaponCritOn({ special, lock: asset.lock });
  }
  // A Special column's keywords, each kept whole on one line ("Fusillade-2" never
  // splits into "Fusillade-" / "2"); the list itself still wraps between keywords.
  function specialKeywordsHtml(special) {
    return String(special).split(',').map(s => s.trim()).filter(Boolean)
      .map(s => `<span class="dp-kw">${esc(s)}</span>`).join(', ');
  }
  function dpWeaponTable(weapons) {
    if (!weapons.length) return '';
    const body = weapons.map(w => {
      const dmg = `${esc(w.damage || '')}${w.type ? ' ' + esc(w.type) : ''}`;
      const special = (w.special && w.special !== '-') ? specialKeywordsHtml(w.special) : '';
      const nm = `${w.qty > 1 ? w.qty + '× ' : ''}${esc(w.name || '')}${w.note ? ` <i>(${esc(w.note)})</i>` : ''}`;
      const arc = ARC_ICONS[w.arc]
        ? `<span class="dp-arc" title="${esc(ARC_LABELS[w.arc] || w.arc || '')}">${ARC_ICONS[w.arc]}<span class="dp-arc-lab">${esc(w.arc || '')}</span></span>`
        : esc(w.arc || '');
      const crit = weaponCritOn(w);
      const lockCell = `${esc(w.lock || '')}${crit ? `<span class="dp-w-crit" title="Scores a critical on ${esc(crit)} (2 over Lock); this weapon has rules that use criticals">crit ${esc(crit)}</span>` : ''}`;
      return `<tr><td class="dp-w-name">${nm}</td><td class="dp-w-arc">${arc}</td><td>${attackHtml(w.attack)}</td><td>${lockCell}</td><td>${dmg}</td><td class="dp-w-spec">${special}</td></tr>`;
    }).join('');
    return `<table class="dp-weapons"><thead><tr><th class="dp-w-name">Weapon</th><th>Arc</th><th>Att</th><th>Lk</th><th>Dmg</th><th class="dp-w-spec">Special</th></tr></thead><tbody>${body}</tbody></table>`;
  }
  function dpHullTrack(hull, count, tonnage) {
    const h = parseInt(hull, 10);
    if (!h || h <= 0) return '';
    // Only Capital Ships (Medium/Heavy/Colossal tonnage) suffer Crippling Effects
    // (rulebook 7.3.6 + "Ships of Medium, Heavy, and Colossal Tonnage are referred to
    // as Capital Ships"). Light and Payload ships get no half-hull crippling marker.
    // db.tonnage is normally the word ("Light"/"Payload") via CATEGORY_LABELS, but can
    // be the letter ("L"/"P") when a ship carries its own stats.tonnage — accept both.
    const noCrip = /^(L|P|Light|Payload)$/i.test(String(tonnage || ''));
    const crip = noCrip ? -1 : Math.ceil(h / 2);
    // Boxes grouped in 5s (with a gap between groups) so damage is easy to count.
    const boxes = Array.from({ length: h }, (_, i) => `<span class="dp-box${i + 1 === crip ? ' dp-box-crip' : ''}"></span>`);
    let grouped = '';
    for (let i = 0; i < boxes.length; i += 5) grouped += `<span class="dp-hull-grp">${boxes.slice(i, i + 5).join('')}</span>`;
    // Show the starting hull NUMBER alongside the boxes so you can read it at a glance
    // without counting. Kept as a sibling of the label (not inside it) so it still
    // shows in roster mode, where the "Hull" label itself is hidden.
    // The hull number shows once; each ship in the group gets its own row of boxes.
    const head = `<span class="dp-hull-lab">Hull</span><span class="dp-hull-num">${h}</span>`;
    const boxRow = `<span class="dp-hull-boxes">${grouped}</span>`;
    if (count <= 1) return `<div class="dp-hull">${head}${boxRow}</div>`;
    return `<div class="dp-hull">${head}</div>` + Array.from({ length: count }, () => `<div class="dp-hull dp-hull-row">${boxRow}</div>`).join('');
  }

  // The print layout the preview's Layout control picked. Stored as the older
  // boolean settings so existing users keep the sheet they had.
  function printLayoutMode() {
    if (settings.printSimple) return 'text';
    if (settings.printRoster) return 'table';
    if (settings.printBig) return 'big';
    return 'cards';
  }

  function buildFullPrintHTML(f) {
    const fName = (factionData[f.faction] || {}).name || f.faction.toUpperCase();
    const pts = calcFleetPoints(f);
    const sizeInfo = GAME_SIZES[f.gameSize] || GAME_SIZES.clash;
    const factionInfo = shipDB[f.faction];
    const noRules = !!settings.printNoRules;
    const noObjectives = !!settings.printNoObjectives;
    const noAbilities = !!settings.printNoAbilities;

    // Validation warnings are a build-time aid only — kept in the on-screen builder
    // (sidebar alerts), never printed on the final army-list sheet.

    const fIcon = FACTION_ICONS[f.faction];

    // Fleet description
    const descHtml = f.description
      ? `<div class="print-desc">${esc(f.description)}</div>`
      : '';

    const layout = printLayoutMode();
    const roster = layout === 'table';
    const big = layout === 'big';
    const twoCol = layout === 'cards'; // Cards print two-up; big/roster are one column
    let html = `<div class="print-fleet${twoCol ? ' print-2col' : ''}${settings.printInk ? ' pf-inksaver' : ''}${big ? ' pf-big' : ''}${roster ? ' pf-roster' : ''}" data-fleet-name="${escAttr(f.name)}">
      <div class="print-header">
        <div class="print-header-top">
          ${fIcon ? `<img src="${fIcon}" alt="" class="print-faction-icon">` : ''}
          <div class="print-header-text">
            <div class="print-fleet-name">${esc(f.name)}</div>
            <div class="print-fleet-meta">${esc(fName)}, ${sizeInfo.label}</div>
          </div>
          <div class="print-header-points">
            <div class="print-points-big">${esc(String(pts))}</div>
            <div class="print-points-cap">${effMax(f) !== 99999 ? '/ ' + esc(String(effMax(f))) : ''} pts</div>
          </div>
        </div>
      </div>
      ${descHtml}
      <!--LAUNCH_REF-->
      <!--ADMIRALS-->
      <!--STATION-->`;
    // Launch reference, admirals and station print above the groups, but are filled
    // in after the groups are built: a flagship card shares the ship-card renderer
    // (and its rules glossary), and every card feeds the launch reference.

    // Faction-wide rules glossary: spell a ship special rule out ONCE at the end
    // instead of on every card when it's shared across the fleet (e.g. Shaltari
    // "Shield"). A rule on a single card stays in place; the card always keeps the
    // keyword (with its per-ship value, e.g. "Shield-3+") so you know it has it.
    // Decide by BASE name (Shield-3+/4+/5+ all count as "Shield") so a faction-wide
    // rule is recognised even when its value varies. Cards show the value chip.
    // Also hoist common WEAPON specials (Close Action, Scald, Crippling, …): those
    // repeat hardest and matter most for paper (fewer pages). The keyword stays in
    // the weapon table's Special column, so the card still shows what the gun does;
    // only the spelled-out text moves to the end glossary.
    const baseRuleName = nm => String(nm).replace(/[-\s](?:\d+\+?"?|X"?|[0-9]+x\S*)$/, '').trim();
    const baseCardCount = {};
    const wBaseCardCount = {};
    let glossTotalCards = 0;
    // Print in the same weight-class order as the on-screen builder (heaviest first).
    const printGroups = sortGroupsByWeight(f.battleGroups);
    printGroups.forEach(g => {
      const seen = new Set();
      g.ships.forEach(ship => {
        const k = `${ship.shipKey}:${ship.groupCategory}:${JSON.stringify(ship.loadouts || {})}:${JSON.stringify(ship.systems || [])}:${ship.feature || ''}:${ship.feature2 || ''}`;
        if (seen.has(k)) return; seen.add(k);
        glossTotalCards++;
        const db = findShipInDB(f.faction, ship.groupCategory, ship.shipKey);
        if (!db) return;
        const bases = new Set();
        (db.specialRuleDetails || []).forEach(r => { if (r.description) bases.add(baseRuleName(r.name)); });
        bases.forEach(b => { baseCardCount[b] = (baseCardCount[b] || 0) + 1; });
        const wbases = new Set();
        (db.weapons || []).forEach(w => {
          if (!w.special || w.special === '-') return;
          w.special.split(',').forEach(s => { const t = s.trim(); if (t) wbases.add(baseRuleName(t)); });
        });
        wbases.forEach(b => { wBaseCardCount[b] = (wBaseCardCount[b] || 0) + 1; });
      });
    });
    // Hoist when a rule (by base) is on a meaningful share of the fleet (faction-wide),
    // min 3 cards so a small list doesn't send a 2-ship rule to the back.
    // Roster mode keeps rows tiny by sending EVERY rule's text to the glossary,
    // including rules that only arrive with a refit, system or loadout weapon.
    const glossThreshold = Math.max(3, Math.ceil(glossTotalCards * 0.4));
    const hoistedBases = new Set(Object.keys(baseCardCount).filter(b => baseCardCount[b] >= glossThreshold));
    const hoistedWeaponBases = new Set(Object.keys(wBaseCardCount).filter(b => wBaseCardCount[b] >= glossThreshold));
    const isHoistedShipRule = n => roster || hoistedBases.has(baseRuleName(n));
    const isHoistedWeaponRule = n => roster || hoistedWeaponBases.has(baseRuleName(n));
    // full name -> {description, page}, filled while rendering cards
    const hoistedShipDefs = {};
    const hoistedWeaponDefs = {};
    const allLaunchAssetNames = new Set();
    // The rulebook section number (2.3.1) closes the rule text, so the name reads
    // clean and the reference is where you finish reading. Faction-only rules have
    // no rulebook section and show none.
    const ruleSpan = printRuleSpan;
    const chipsHtml = names => names.length
      ? `<div class="dp-systems"><b>Rules:</b> ${names.map(esc).join(', ')}</div>` : '';

    // One ship card: dense and self-contained, reading the same in the preview as on
    // paper. System/loadout weapons merge into the weapon table. `ship` carries the
    // player's picks (loadouts, systems, features); a famous flagship passes its
    // admiral, which is where its picks live. In roster mode this returns table rows
    // unless opts.card asks for a card (the flagship sits outside the table).
    const shipCardHtml = (db, ship, count, opts = {}) => {
      const asRoster = roster && !opts.card;
      const name = db.name;
      const eff = effectiveStats(db, ship, f.faction);
      let out = '';

      // Weapons: base + selected loadout + selected system/hardpoint weapons, all
      // merged into one table (so "systems that are weapons" read as weapon rows).
      const weaponRows = (db.weapons || []).map(w => ({ ...w }));
      (db.loadoutOptions || []).forEach((lo, loIdx) => {
        const selIdx = (ship.loadouts && ship.loadouts[loIdx] !== undefined) ? ship.loadouts[loIdx] : 0;
        const selOpt = lo.options[selIdx];
        if (selOpt && selOpt.weapons) selOpt.weapons.forEach(w => weaponRows.push({ ...w }));
      });
      // Loads: base + selected loadout. Launch capacity adds up: merge identical
      // loads (name+special) and sum their numeric launch values, so a ship with two
      // base "Fighters & Bombers" bays prints one Launch 4 line, not two Launch 2 lines.
      const allLoads = [];
      const _loadKeys = new Map();
      const _pushLoad = l => {
        if (!l || !l.name) return;
        const n = parseInt(l.launch, 10);
        const key = Number.isFinite(n) ? `${l.name}|${l.special ?? ''}` : null;
        if (key && _loadKeys.has(key)) { const g = _loadKeys.get(key); g._n += n; g.launch = String(g._n); }
        else { const g = { ...l, _n: Number.isFinite(n) ? n : null }; if (key) _loadKeys.set(key, g); allLoads.push(g); }
      };
      (db.loads || []).forEach(_pushLoad);
      (db.loadoutOptions || []).forEach((lo, loIdx) => {
        const selIdx = (ship.loadouts && ship.loadouts[loIdx] !== undefined) ? ship.loadouts[loIdx] : 0;
        const selOpt = lo.options[selIdx];
        if (selOpt && selOpt.loads) selOpt.loads.forEach(_pushLoad);
      });
      // Selected systems: weapon options → the weapon table, load options → launch,
      // everything else → a short note line.
      const nonWeaponSystems = [];
      const sysList = systemsListFor(db, f.faction);
      if (sysList && ship.systems && ship.systems.length) {
        const counts = {};
        ship.systems.forEach(n => { counts[n] = (counts[n] || 0) + 1; });
        Object.entries(counts).forEach(([nm, c]) => {
          const o = findSystemOption(sysList, nm);
          if (!o) return;
          if (o.weapons && o.weapons.length) o.weapons.forEach(w => weaponRows.push({ ...w, name: w.name || nm, qty: c }));
          else if (o.loads && o.loads.length) o.loads.forEach(l => {
            // Launch capacity adds up: a launch bay taken c times is Launch (val×c),
            // merged with any other identical load (via _pushLoad) rather than shown
            // as "c× <name>". Fall back to the count prefix only when the launch
            // value isn't numeric (can't be summed).
            const n = parseInt(l.launch, 10);
            _pushLoad(Number.isFinite(n) && c > 1
              ? { ...l, launch: String(n * c) }
              : { ...l, name: (c > 1 ? c + '× ' : '') + l.name });
          });
          else nonWeaponSystems.push(`${c > 1 ? c + '× ' : ''}${nm}${o.effect ? ', ' + o.effect : ''}`);
        });
      }

      // Every weapon special (incl. system and loadout weapons), spelled out.
      const weaponSpecials = {};
      weaponRows.forEach(w => {
        if (!w.special || w.special === '-') return;
        w.special.split(',').forEach(s => {
          const t = s.trim(); if (!t) return;
          const full = lookupRuleFull(t);
          if (full) weaponSpecials[t] = { description: full.description, page: full.page || '' };
        });
      });
      // (High Power is not injected from Overcharge here — see the note in the ship
      // detail renderer; the Overcharge chip tooltip carries it contextually.)

      // Launch line + feed the fleet launch-asset reference.
      let loadsHtml = '';
      if (allLoads.length) {
        loadsHtml = `<div class="dp-loads"><b>Launch:</b> ${allLoads.map(l => {
          allLaunchAssetNames.add(String(l.name).replace(/^\d+×\s*/, ''));
          return `${esc(String(l.name))} (${esc(String(l.launch))}${l.special && l.special !== '-' ? ', ' + esc(l.special) : ''})`;
        }).join('; ')}</div>`;
      }
      const sysHtml = nonWeaponSystems.length
        ? `<div class="dp-systems"><b>${esc(db.systemSelection ? db.systemSelection.listName : 'Systems')}:</b> ${esc(nonWeaponSystems.join('; '))}</div>` : '';
      let featHtml = '';
      // A chosen Deployable Feature prints like the rest of the card: its stats,
      // guns and launch on the line, its torpedoes in the launch reference, and
      // its own rules plus every special it names in the card's rules.
      const featureRuleEntries = [];
      const _featRuleSeen = new Set();
      const _addFeatRule = (n, d, p) => {
        if (!n || !d || _featRuleSeen.has(n)) return;
        _featRuleSeen.add(n); featureRuleEntries.push([n, d, p || '']);
      };
      // A special the feature card spells out itself (its Calibre-X) keeps the
      // card's text instead of adding the rulebook's (Calibre-H/C) beside it.
      const _ruleBase = n => String(n).split('-')[0].trim().toLowerCase();
      let _featOwnBases = new Set();
      const _addFeatSpecials = sp => {
        if (!sp || sp === '-') return;
        sp.split(',').forEach(s => {
          const t = s.trim();
          if (!t || _featOwnBases.has(_ruleBase(t))) return;
          const full = lookupRuleFull(t);
          if (full) _addFeatRule(t, full.description, full.page);
        });
      };
      const chosenFeats = FEATURE_SLOT_KEYS.map(k => ship[k]).filter(Boolean);
      if (chosenFeats.length) {
        const featLines = chosenFeats.map(name => {
          const feat = ((shipDB[f.faction] || {}).deployableFeatures || []).find(df => df.name === name);
          if (!feat) return esc(name);
          _featOwnBases = new Set((feat.rules || []).filter(r => r.description && r.name !== name).map(r => _ruleBase(r.name)));
          // A part named like its feature drops the repeat ("Aegis Platform, ES 3+").
          const bits = (feat.features || []).map(x => { _addFeatSpecials(x.special); return ([x.name === name ? '' : x.name, x.es ? `ES ${x.es}` : '', x.ks ? `KS ${x.ks}` : '', x.hull ? `Hull ${x.hull}` : ''].filter(Boolean).join(' ') + (x.special && x.special !== '-' ? `, ${x.special}` : '')).replace(/^, /, ''); }).filter(Boolean);
          (feat.weapons || []).forEach(w => { _addFeatSpecials(w.special); bits.push(`${w.name}: ${w.scan && w.scan !== '-' ? `Scan ${w.scan}, ` : ''}Att ${w.attack}, Lock ${w.lock}, Dmg ${w.damage}${w.type || ''}${w.special && w.special !== '-' ? ', ' + w.special : ''}`); });
          (feat.loads || []).forEach(l => {
            if (!l || !l.name) return;
            allLaunchAssetNames.add(String(l.name));
            _addFeatSpecials(l.special);
            bits.push(`Launch ${l.name} (${l.launch}${l.special && l.special !== '-' ? ', ' + l.special : ''})`);
          });
          (feat.rules || []).forEach(r => _addFeatRule(r.name, r.description, r.page));
          const fStat = bits.join('; ');
          return `${esc(name)}${fStat ? ', ' + esc(fStat) : ''}`;
        });
        // Two features (Actium, Salamis) get a line each.
        featHtml = featLines.map(l => `<div class="dp-systems"><b>Deployable Feature:</b> ${l}</div>`).join('');
      }
      // Selected refits that aren't weapon/load swaps (those already show in the
      // weapon table / launch line) — e.g. a Drive/Engine Refit or a Cloaking Crest.
      // Surfacing the option name is the only place a stat-only or rule-only refit
      // (Cloaking gains Cloak-2/Stealth) is visible on the sheet.
      const refitNotes = [];
      (db.loadoutOptions || []).forEach((lo, loIdx) => {
        const selIdx = (ship.loadouts && ship.loadouts[loIdx] !== undefined) ? ship.loadouts[loIdx] : 0;
        const selOpt = lo.options[selIdx];
        if (!selOpt) return;
        if ((selOpt.weapons && selOpt.weapons.length) || (selOpt.loads && selOpt.loads.length)) return;
        if (/^No\b/i.test(selOpt.name)) return; // the "No <refit>" default = nothing taken
        refitNotes.push(selOpt.name);
      });
      const refitHtml = refitNotes.length
        ? `<div class="dp-systems"><b>Refit:</b> ${esc(refitNotes.join('; '))}</div>` : '';

      // Spelled-out rules, split into SHIP rules and WEAPON ("gun") abilities so
      // Big mode can keep gun abilities next to the guns and ship rules separate.
      // Faction-wide ship rules (e.g. Shield) are hoisted to the end glossary: the
      // card shows just the keyword (with its per-ship value) instead of the text.
      const gainedRuleEntries = loadoutGainedRuleNames(db, ship).map(n => {
        const def = lookupRuleFull(n) || { description: '', page: '' };
        return [n, def.description, def.page || ''];
      }).filter(e => e[1]);
      const shipRuleEntriesAll = [...(db.specialRuleDetails || []).filter(r => r.description).map(r => [r.name, r.description, r.page || '']), ...gainedRuleEntries];
      // Feature rules sit under the feature's own line, unless the ship or its
      // guns already spell the rule out, or it goes to the end glossary.
      // A ship with Aegis-6 carrying an Aegis Platform (Aegis-4) explains Aegis once.
      const _shipRuleBaseSet = new Set([...shipRuleEntriesAll.map(e => e[0]), ...Object.keys(weaponSpecials)].map(_ruleBase));
      const _featNames = new Set(chosenFeats);
      const featRulesHere = [];
      featureRuleEntries.forEach(e => {
        if (!_featNames.has(e[0]) && _shipRuleBaseSet.has(_ruleBase(e[0]))) return;
        if (isHoistedShipRule(e[0])) hoistedShipDefs[e[0]] = { description: e[1], page: e[2] };
        else featRulesHere.push(e);
      });
      if (featRulesHere.length && !noRules) featHtml += `<div class="dp-rules">${featRulesHere.map(ruleSpan).join('')}</div>`;
      const shipRuleEntries = shipRuleEntriesAll.filter(e => !isHoistedShipRule(e[0]));
      const hoistedHere = shipRuleEntriesAll.filter(e => isHoistedShipRule(e[0]));
      hoistedHere.forEach(([n, d, p]) => { hoistedShipDefs[n] = { description: d, page: p }; });
      const shipRuleNames = new Set(shipRuleEntriesAll.map(e => e[0]));
      const gunRuleEntries = [];
      Object.entries(weaponSpecials).forEach(([n, e]) => {
        if (shipRuleNames.has(n)) return;
        if (isHoistedWeaponRule(n)) { hoistedWeaponDefs[n] = { description: e.description, page: e.page || '' }; return; }
        gunRuleEntries.push([n, e.description, e.page || '']);
      });
      // Without rules text a card still names every ship rule it has (as keyword
      // chips); weapon rules stay named in the weapon table's Special column.
      const renderRules = entries => (entries.length && !noRules)
        ? `<div class="dp-rules">${entries.map(ruleSpan).join('')}</div>` : '';
      const shipRulesHtml = renderRules(shipRuleEntries);
      const gunRulesHtml = renderRules(gunRuleEntries);
      const rulesHtml = renderRules([...shipRuleEntries, ...gunRuleEntries]); // combined (normal mode)
      const hoistChips = chipsHtml((noRules ? shipRuleEntriesAll : hoistedHere).map(e => e[0]));

      // The weight class shows once: on the card when the card is the whole group (or a
      // flagship), otherwise on the group header above it.
      const catKey = opts.cat || '';
      const catTag = catKey ? ` <span class="dp-group-cat dp-group-cat-${catKey}">${esc(CATEGORY_LABELS[catKey] || catKey)}</span>` : '';
      // A small Unique pill (label only — no rule text needed on the sheet).
      const badge = db.isUnique ? ' <span class="dp-badge">Unique</span>' : '';
      const qtyPrefix = count > 1 ? `${count}× ` : '';
      const shipPts = Number(ship.points) || 0;
      const totalPts = shipPts * count;
      // Your own photo of the model (Collection) wins over the ship art.
      const photo = ownPhoto(f.faction, ship.shipKey);
      const artSrc = photo || db.image || shipArtPath(db.name);
      // Small thumbnail (normal mode) so the sheet can be matched to the model.
      // Never lazy: the sheet is built and printed at once, before a lazy image loads.
      const thumbSrc = photo || thumbUrl(artSrc);
      const thumbHtml = (thumbSrc && !big) ? `<img class="dp-thumb${photo ? ' dp-thumb-photo' : ''}" src="${esc(thumbSrc)}" alt="" onerror="this.remove()">` : '';

      // Hull tracking boxes sit beside the stat grid, filling the card's width.
      const hullHtml = dpHullTrack(db.hull, count, db.tonnage);
      const statHtml = `<div class="dp-statrow">${dpStatLine(eff.stats, eff.mods, false)}${hullHtml ? `<div class="dp-statrow-hull">${hullHtml}</div>` : ''}</div>`;
      const weaponsHtml = dpWeaponTable(weaponRows);
      // The feature and its rules close the card, so they read as one block.
      const abilHtml = `${loadsHtml}${sysHtml}${refitHtml}${rulesHtml}${featHtml}`;
      const nameHtml = opts.nameHtml || `${esc(qtyPrefix)}${esc(name)}`;
      const ptsHtml = opts.ptsHtml !== undefined ? opts.ptsHtml
        : (count > 1 ? `${totalPts} pts <span class="dp-each">(${shipPts} ea)</span>` : `${shipPts} pts`);
      const headHtml = `<div class="dp-ship-head">
            <span class="dp-name">${nameHtml}${catTag}${badge}</span>
            <span class="dp-pts">${ptsHtml}</span>
          </div>`;

      if (asRoster) {
        // Compact roster: one row-block per ship — stats in columns, weapons as
        // sub-rows, hull as a small box strip in the ship cell, all rule text in
        // the end glossary (keywords stay on the row).
        const wr = weaponRows;
        const rowCount = Math.max(1, wr.length + (allLoads.length ? 1 : 0));
        const ruleKw = shipRuleEntriesAll.length ? `<div class="rt-rules">${shipRuleEntriesAll.map(e => esc(e[0])).join(', ')}</div>` : '';
        const ptsStr = count > 1 ? `${totalPts} pts (${shipPts} ea)` : `${shipPts} pts`;
        const nameCell = `<div class="rt-shipname">${nameHtml}${catKey ? ` <span class="rt-gcat">${esc(CATEGORY_LABELS[catKey] || catKey)}</span>` : ''}${badge} <span class="rt-pts">${ptsStr}</span></div>${ruleKw}${sysHtml}${featHtml}${refitHtml}<div class="rt-hull">${hullHtml}</div>`;
        const sc = k => { const v = eff.stats[k]; return (v === undefined || v === null) ? '' : esc(String(v)); };
        const statCells = ['scan', 'sig', 'thrust', 'hull', 'es', 'ks', 'bs'].map(k => `<td class="rt-stat" rowspan="${rowCount}">${sc(k)}</td>`).join('');
        const wCell = w => {
          const dmg = `${esc(w.damage || '')}${w.type ? ` <span class="dmg-type dmg-type-${esc(w.type)}">${esc(w.type)}</span>` : ''}`;
          const sp = (w.special && w.special !== '-') ? ` <span class="rt-wsp">${specialKeywordsHtml(w.special)}</span>` : '';
          const nm = `${w.qty > 1 ? w.qty + '× ' : ''}${esc(w.name || '')}`;
          const arcCell = ARC_ICONS[w.arc]
            ? `<span class="dp-arc" title="${esc(ARC_LABELS[w.arc] || w.arc || '')}">${ARC_ICONS[w.arc]}<span class="dp-arc-lab">${esc(w.arc || '')}</span></span>`
            : esc(w.arc || '');
          const crit = weaponCritOn(w);
          return `<td class="rt-w">${nm}${sp}</td><td class="rt-arc">${arcCell}</td><td>${attackHtml(w.attack)}</td><td>${esc(w.lock || '')}${crit ? `<span class="dp-w-crit">crit ${esc(crit)}</span>` : ''}</td><td>${dmg}</td>`;
        };
        if (wr.length === 0 && allLoads.length === 0) {
          out += `<tr class="rt-ship rt-first"><td class="rt-name">${nameCell}</td>${statCells}<td class="rt-w" colspan="5"><span class="rt-none">No weapons</span></td></tr>`;
        } else {
          wr.forEach((w, i) => {
            out += `<tr class="rt-ship${i === 0 ? ' rt-first' : ''}">`;
            if (i === 0) out += `<td class="rt-name" rowspan="${rowCount}">${nameCell}</td>${statCells}`;
            out += wCell(w) + `</tr>`;
          });
          if (allLoads.length) {
            const loads = allLoads.map(l => `${esc(String(l.name))} (${esc(String(l.launch))}${l.special && l.special !== '-' ? ', ' + esc(l.special) : ''})`).join('; ');
            out += `<tr class="rt-ship${wr.length === 0 ? ' rt-first' : ''}">`;
            if (wr.length === 0) out += `<td class="rt-name">${nameCell}</td>${statCells}`;
            out += `<td class="rt-w rt-load" colspan="5">Launch: ${loads}</td></tr>`;
          }
        }
      } else if (big) {
        // "Big mode": art + stat grid in a compact top row, then weapons and all
        // rules flow FULL-WIDTH beneath, so the card height matches its content
        // (no empty side gap on weapon-heavy ships).
        const bigArt = artSrc ? `<img class="dp-big-art${photo ? ' dp-big-photo' : ''}" src="${esc(artSrc)}" alt="" onerror="(this.closest('.dp-big-art-wrap')||this).remove()">` : '';
        const belowHtml = `${weaponsHtml || '<span class="dp-zone-empty">No weapons</span>'}${gunRulesHtml}${loadsHtml}${shipRulesHtml}${sysHtml}${refitHtml}${featHtml}`;
        out += `<div class="dp-ship dp-ship-big">
            ${headHtml}
            <div class="dp-big-top">
              ${bigArt ? `<div class="dp-big-art-wrap">${bigArt}</div>` : ''}
              <div class="dp-big-stats">${statHtml}${hoistChips}</div>
            </div>
            <div class="dp-big-below">${belowHtml}</div>
          </div>`;
      } else {
        out += `<div class="dp-ship">
            ${headHtml}
            <div class="dp-card-top">${thumbHtml}${statHtml}</div>
            ${hoistChips}
            ${weaponsHtml}
            ${abilHtml}
          </div>`;
      }
      return out;
    };

    let groupsHtml = '';
    printGroups.forEach(g => {
      // Collapse identical ships (same loadout/systems/feature) into one card with N hull tracks.
      const shipBuckets = [];
      g.ships.forEach(ship => {
        const bucketKey = `${ship.shipKey}:${ship.groupCategory}:${JSON.stringify(ship.loadouts || {})}:${JSON.stringify(ship.systems || [])}:${ship.feature || ''}:${ship.feature2 || ''}`;
        let bucket = shipBuckets.find(b => b.key === bucketKey);
        if (!bucket) { bucket = { key: bucketKey, ship, count: 0 }; shipBuckets.push(bucket); }
        bucket.count++;
      });
      const cards = shipBuckets.map(bk => ({ ...bk, db: findShipInDB(f.faction, bk.ship.groupCategory, bk.ship.shipKey) })).filter(bk => bk.db);
      if (!cards.length) return;
      const gCat = g.ships[0].groupCategory || 'medium';
      const label = (bk) => {
        const qty = bk.count > 1 ? `${bk.count}× ` : '';
        return (cards.length === 1 && g.name && g.name !== bk.db.name)
          ? `${esc(g.name)} <span class="dp-name-class">(${qty}${esc(bk.db.name)})</span>`
          : `${qty}${esc(bk.db.name)}`;
      };
      if (cards.length === 1) {
        const card = shipCardHtml(cards[0].db, cards[0].ship, cards[0].count, { nameHtml: label(cards[0]), cat: gCat });
        groupsHtml += roster ? card : `<div class="dp-group" data-cat="${esc(gCat)}">${card}</div>`;
        return;
      }
      const gPts = g.ships.reduce((t, s) => t + (Number(s.points) || 0), 0);
      const gCatLabel = CATEGORY_LABELS[gCat] || gCat;
      if (roster) {
        groupsHtml += `<tr class="rt-group"><td colspan="13">${esc(g.name)} <span class="rt-gcat">${gCatLabel}</span> <span class="rt-gpts">${gPts} pts</span></td></tr>`;
      } else {
        groupsHtml += `<div class="dp-group" data-cat="${esc(gCat)}">
        <div class="dp-group-head">
          <span class="dp-group-name">${esc(g.name)} <span class="dp-group-cat dp-group-cat-${gCat}">${gCatLabel}</span></span>
          <span class="dp-group-pts">${gPts} pts</span>
        </div>`;
      }
      cards.forEach(bk => { groupsHtml += shipCardHtml(bk.db, bk.ship, bk.count, { nameHtml: label(bk) }); });
      if (!roster) groupsHtml += '</div>';
    });
    if (roster) {
      html += `<table class="roster-table"><thead><tr>
        <th class="rt-name">Ship</th><th>Scan</th><th>Sig</th><th>Thr</th><th>Hull</th><th>ES</th><th>KS</th><th>BS</th>
        <th class="rt-w">Weapon</th><th>Arc</th><th>A</th><th>Lk</th><th>Dmg</th>
      </tr></thead><tbody>${groupsHtml}</tbody></table>`;
    } else {
      html += `<div class="dp-groups${twoCol ? ' dp-2col' : ''}">${groupsHtml}</div>`;
    }

    // Admirals — each card carries the admiral header + (for Famous) the flagship,
    // printed as a full ship card: stats, hull boxes (one track per hull, so the
    // Twins of Aaru get two), weapons, launch, refit and rules. Abilities are NOT
    // listed per-card; every ability the fleet can use is collected into one table.
    let admiralsHtml = '';
    if (f.admirals && f.admirals.length > 0) {
      admiralsHtml += `<div class="print-section">
        ${f.admirals.map(a => {
          let flagshipHtml = '';
          if (a.type === 'Famous' && a.shipKey) {
            const fsp = factionInfo?.groups?.famous_admirals?.ships?.[a.shipKey];
            if (fsp) {
              const fsCount = Math.max(1, parseInt(fsp.g, 10) || 1);
              // The flagship's loadout choice lives on the admiral (a.loadouts), so
              // the card resolves it the same way the screen does.
              flagshipHtml = shipCardHtml(fsp, { ...a, groupCategory: fsp.shipCategory || 'medium' }, fsCount, {
                card: true,
                cat: fsp.shipCategory || '',
                nameHtml: `${fsCount > 1 ? fsCount + '× ' : ''}${flagshipLabel(fsp, true, true)}`,
                ptsHtml: fsp.ship_cost ? `(${fsp.ship_cost} pts)` : ''
              });
            }
          }
          return `<div class="print-admiral-card">
            <div class="print-admiral-header">
              <span class="print-admiral-name">${esc(a.name)}, Level ${admiralEffectiveLevel(f, a) || '?'}${(() => {
                const b = admiralEffectiveLevel(f, a) - (a.level || 0);
                return b > 0 ? ` (Lv${a.level} +${b} Command Ship)` : '';
              })()}${a.type === 'Famous' ? ' (Famous)' : ''}</span>
              <span class="print-admiral-pts">${Number(a.points) || 0} pts</span>
            </div>
            ${flagshipHtml}
          </div>`;
        }).join('')}
      </div>`;

    }

    // Abilities: everything this fleet can use (fleetAbilityGroups), always with the
    // full effect text whatever the Rules text setting, since they're played from here.
    if (!noAbilities) {
      const box = r => r.pick ? `<span class="dp-checkbox" aria-hidden="true">${r.pick === 'on' ? '☑' : '☐'}</span> ` : '';
      // Each group's label (Captain, Core Abilities…) runs up the left edge beside
      // its own rows, so the groups read apart without a heading row between them.
      const abilBody = fleetAbilityGroups(f).map(g =>
        g.rows.map((r, i) => `<tr class="${i === 0 ? 'dp-abil-first' : ''}${r.pick === 'on' ? ' dp-abil-on' : ''}">${i === 0 ? `<th class="dp-abil-group" rowspan="${g.rows.length}" scope="rowgroup"><span>${esc(g.label)}</span></th>` : ''}<td class="dp-abil-name">${box(r)}${esc(r.name)}</td><td class="dp-abil-cost">${esc(r.cost || '')}</td><td class="dp-abil-effect">${ruleHtml(r.effect || '')}</td></tr>`).join('')
      ).join('');
      admiralsHtml += `<div class="print-section dp-abilities">
        <table class="launch-ref-table dp-abilities-table">
          <tbody>${abilBody}</tbody>
        </table>
      </div>`;
    }

    // Space Station: stats, hull, its own weapons plus the weapons of every chosen
    // module, the chosen modules' effects, launch, and each rule's full text in place.
    let stationHtml = '';
    if (f.spaceStation) {
      const ss = f.spaceStation;
      // Shared/mobile stations store no inline stats/weapons — fall back to the def.
      const ssDef = stationDefFor(ss);
      const ssStats = ss.stats || (ssDef && ssDef.stats) || {};
      const ssRules = (ss.specialRules && ss.specialRules.length) ? ss.specialRules : ((ssDef && ssDef.specialRules) || []);
      const ssWeapons = ((ss.weapons && ss.weapons.length) ? ss.weapons : ((ssDef && ssDef.weapons) || [])).map(w => ({ ...w }));
      const moduleLines = [];
      const modCounts = {};
      (ss.systems || []).forEach(n => { modCounts[n] = (modCounts[n] || 0) + 1; });
      Object.entries(modCounts).forEach(([n, c]) => {
        const o = stationOpt(n);
        const label = `${c > 1 ? c + '× ' : ''}${n}`;
        if (!o) { moduleLines.push([label, '']); return; }
        const hasWeapons = o.weapons && o.weapons.length;
        if (hasWeapons) o.weapons.forEach(w => ssWeapons.push({ ...w, qty: c > 1 ? c : w.qty }));
        if (!hasWeapons || o.category === 'Upgrades') moduleLines.push([label, o.effect || '']);
      });
      const ssLoads = (ss.loads && ss.loads.length) ? ss.loads : ((ssDef && ssDef.loads) || []);
      ssLoads.forEach(l => { if (l && l.name) allLaunchAssetNames.add(String(l.name)); });
      const ssLoadsHtml = ssLoads.length
        ? `<div class="dp-loads"><b>Launch:</b> ${ssLoads.map(l => `${esc(String(l.name))} (${esc(String(l.launch))}${l.special && l.special !== '-' ? ', ' + esc(l.special) : ''})`).join('; ')}</div>` : '';
      const ruleEntries = [];
      const seenRule = new Set();
      const addRule = (n, d, p) => { if (!n || seenRule.has(n)) return; seenRule.add(n); ruleEntries.push([n, d || '', p || '']); };
      ssRules.forEach(r => { const nm = r.name || ''; addRule(nm, r.description || (lookupRuleFull(nm) || {}).description, r.page); });
      ((ssDef && ssDef.stationRules) || []).forEach(r => addRule(r.name, r.effect));
      ssWeapons.forEach(w => {
        if (!w.special || w.special === '-') return;
        w.special.split(',').forEach(s => {
          const t = s.trim(); const full = t && lookupRuleFull(t);
          if (full && full.description) addRule(t, full.description, full.page);
        });
      });
      const withText = noRules ? [] : ruleEntries.filter(e => e[1]);
      const ssRulesHtml = chipsHtml(ruleEntries.filter(e => noRules || !e[1]).map(e => e[0]))
        + (withText.length ? `<div class="dp-rules">${withText.map(ruleSpan).join('')}</div>` : '');
      const modulesHtml = moduleLines.length
        ? `<div class="dp-systems"><b>Modules:</b> ${moduleLines.map(([n, e]) => `${esc(n)}${e && !noRules ? ', ' + esc(e) : ''}`).join('; ')}</div>` : '';
      stationHtml = `<div class="print-section">
        <div class="print-section-title">Space Station</div>
        <div class="dp-ship">
          <div class="dp-ship-head">
            <span class="dp-name">${esc(ss.name)}</span>
            <span class="dp-pts">${Number(ss.cost) || 0} pts</span>
          </div>
          ${dpStatLine(ssStats, null, dpHullTrack(ssStats.hull, 1))}
          ${dpWeaponTable(ssWeapons)}
          ${modulesHtml}
          ${ssLoadsHtml}
          ${ssRulesHtml}
        </div>
      </div>`;
    }

    // Launch asset reference for the whole fleet. Rendered at the TOP of the sheet
    // via the <!--LAUNCH_REF--> placeholder; computed here because the load names
    // are only known once the cards have been built.
    let launchRefHtml = '';
    if (factionInfo && factionInfo.launchAssets && allLaunchAssetNames.size > 0) {
      const relevantAssets = [];
      const seenNames = new Set();
      allLaunchAssetNames.forEach(loadName => {
        loadName.split(/\s*&\s*/).forEach(part => {
          const key = part.trim().toLowerCase();
          if (!seenNames.has(key)) {
            const match = factionInfo.launchAssets.find(a => a.name.toLowerCase() === key);
            if (match) { seenNames.add(key); relevantAssets.push(match); }
          }
        });
      });
      if (relevantAssets.length > 0) {
        launchRefHtml = renderLaunchAssetReference(relevantAssets, true);
      }
    }

    // Rules glossary — rules shared across the fleet, defined once here
    // (the cards show the keyword + per-ship value, e.g. "Shield-3+").
    // Numeric/measurement value families (Vanguard-4", Reave-2, Critical-2 ...) collapse
    // to a single generic "<base>-X" entry — the value already shows on each ship card,
    // so the glossary just needs the rule once. Named-effect families (Crippling-Fire,
    // Crippling-Navigation Offline) end in a word, so they stay listed individually.
    const collapseGloss = collapsePrintGloss;
    const glossEntries = collapseGloss([
      ...Object.keys(hoistedShipDefs).sort().map(n => [n, hoistedShipDefs[n]]),
      ...Object.keys(hoistedWeaponDefs).sort().map(n => [n, hoistedWeaponDefs[n]])
    ]);
    if (glossEntries.length && !noRules) {
      const items = glossEntries.map(([n, def]) => ruleSpan([n, def.description, def.page])).join('');
      html += `<div class="print-section dp-glossary"><div class="print-section-title">Rules</div><div class="dp-rules">${items}</div></div>`;
    }

    // Secondary objectives — print EVERY option with a checkbox so you can pick/check
    // them off at the table. Options already chosen in the builder are pre-ticked.
    const allSecObjs = (rawFleetData && rawFleetData.secondaryObjectives) || [];
    const chosenSec = new Set(f.secondaryObjectives || []);
    if (allSecObjs.length && !noObjectives) {
      html += `<div class="print-section dp-secobj">
        <div class="print-section-title">Secondary Objectives</div>
        <div class="dp-rules">${allSecObjs.map(o => {
          const on = chosenSec.has(o.name);
          return `<span class="dp-rule dp-secobj-row${on ? ' dp-secobj-on' : ''}"><span class="dp-checkbox" aria-hidden="true">${on ? '☑' : '☐'}</span> <b>${esc(o.name)}:</b> ${o.description ? ruleHtml(o.description) : ''}</span>`;
        }).join('')}</div>
      </div>`;
    }

    html += '</div>';
    // Function replacers: a "$&" or "$'" in rules text must not be read as a pattern.
    return html
      .replace('<!--LAUNCH_REF-->', () => launchRefHtml)
      .replace('<!--ADMIRALS-->', () => admiralsHtml)
      .replace('<!--STATION-->', () => stationHtml);
  }

  // "Simple Print View" = the plain-text army list (the same New-Recruit-style export
  // as Share), rendered in a clean monospace block so it prints dense and readable.
  function buildSimplePrintHTML(f) {
    const secObjs = (f.secondaryObjectives || []);
    let txt = generateFleetText(f);
    if (secObjs.length && !settings.printNoObjectives) txt += `\n\n## Secondary Objectives\n${secObjs.map(o => '• ' + o).join('\n')}`;
    return `<div class="print-fleet print-simple" data-fleet-name="${escAttr(f.name)}"><pre class="print-simple-text">${esc(txt)}</pre></div>`;
  }

  function fleetPrintHTML(f) {
    return paperHTML(settings.printSimple ? buildSimplePrintHTML(f) : buildFullPrintHTML(f));
  }
  // The sheet is paper: no tooltips, click handlers or focus stops survive into it.
  function paperHTML(html) {
    return html.replace(/\s(?:onclick|onkeydown|data-rule-desc|data-tooltip|title|tabindex|role)="[^"]*"/g, '').replace(/\bhas-tooltip\b/g, '');
  }

  // Print uses a #print-container the @media print CSS targets.
  //
  // That CSS hides every other child of <body> while the container exists, so a
  // print started ANY other way than our own button -- the browser's File > Print,
  // a Ctrl+P the app does not catch, a phone's Share > Print -- still gets the sheet:
  // buildPrintContainer() is also wired to `beforeprint` below. It only builds on a
  // screen that shows a fleet (builder, Play Mode); elsewhere currentFleet can be a
  // fleet you left, so the page prints as itself instead.
  const PRINT_PAPER = {
    a4: { label: 'A4', w: 210, h: 297, css: 'A4' },
    letter: { label: 'Letter', w: 215.9, h: 279.4, css: 'letter' }
  };
  const PRINT_MARGIN_MM = 12;
  function printPaperKey() {
    if (PRINT_PAPER[settings.printPaper]) return settings.printPaper;
    // Unset: US/Canada/Mexico/Philippines default to Letter, everywhere else A4.
    const lang = String(navigator.language || '').toLowerCase();
    return /^(en-us|en-ca|fr-ca|es-mx|es-us|en-ph)\b/.test(lang) ? 'letter' : 'a4';
  }
  function applyPrintPageSize() {
    let st = document.getElementById('print-page-size');
    if (!st) { st = document.createElement('style'); st.id = 'print-page-size'; document.head.appendChild(st); }
    st.textContent = `@page { size: ${PRINT_PAPER[printPaperKey()].css}; margin: ${PRINT_MARGIN_MM}mm; }`;
  }
  function fleetOnScreen() {
    const view = (location.hash.slice(1) || 'landing').split('/')[0];
    return currentFleet && (view === 'builder' || view === 'play') ? currentFleet : null;
  }
  // The Unit Reference prints its faction through the same container and preview.
  function unitsOnScreen() {
    const view = (location.hash.slice(1) || 'landing').split('/')[0];
    return view === 'units' && !!shipDB[unitsDb(unitsState.faction)];
  }
  function sheetPrintHTML() {
    return unitsOnScreen() ? unitsPrintHTML() : fleetPrintHTML(currentFleet);
  }
  // Cards print two-up. A CSS grid pairs cards in rows, so a tall card leaves a
  // hole beside a short one, and a group too tall for what is left of a page is
  // pushed whole to the next one, leaving the bottom of the page blank. Instead
  // the groups are placed by measured height, page by page (see bestCut), and
  // when the next one will not fit, a later group of the SAME weight class that
  // does takes the gap, so heaviest-first still holds across classes. Pages
  // become explicit blocks (break-before: page in print, a
  // matching top margin on screen), so the preview shows the breaks print makes.
  //
  // Re-runnable: groups carry their original order and are put back into the
  // plain grid before measuring, so a re-pack after images load starts clean.
  function packPrintColumns(root, pxPerMm) {
    const wrap = root.querySelector('.dp-groups.dp-2col');
    if (!wrap || !(pxPerMm > 0)) return;
    const paper = PRINT_PAPER[printPaperKey()];
    const pageH = (paper.h - 2 * PRINT_MARGIN_MM) * pxPerMm;
    const groups = [...wrap.querySelectorAll('.dp-group')];
    if (!groups.length) return;
    groups.forEach((g, i) => { if (g.dataset.order === undefined) g.dataset.order = String(i); });
    groups.sort((a, b) => a.dataset.order - b.dataset.order);
    wrap.classList.remove('dp-packed');
    wrap.querySelectorAll('.dp-page').forEach(p => p.remove());
    groups.forEach(g => wrap.appendChild(g));

    const sheet = wrap.closest('.print-fleet') || root;
    const top = wrap.getBoundingClientRect().top - sheet.getBoundingClientRect().top;
    const items = groups.map(el => ({
      el, cat: el.dataset.cat || '',
      h: el.getBoundingClientRect().height + (parseFloat(getComputedStyle(el).marginBottom) || 0),
    }));

    // A page reads down the left column, then the right, so its groups are one
    // ordered run cut in two. Groups join the page while some cut still fits both
    // columns; the cut used is the one that leaves the columns most even.
    const bestCut = (run, cap) => {
      const total = run.reduce((t, it) => t + it.h, 0);
      // From the far end, so a tie keeps more in the left column (a lone group
      // sits on the left, not alone on the right).
      let best = -1, bestTall = Infinity, left = total;
      for (let k = run.length; k >= 0; k--) {
        if (k < run.length) left -= run[k].h;
        const tall = Math.max(left, total - left);
        if (left <= cap && total - left <= cap && tall < bestTall) { best = k; bestTall = tall; }
      }
      return best;
    };
    const pages = [];
    const queue = items.slice();
    let cap = pageH - (top % pageH);
    while (queue.length) {
      const run = [];
      for (;;) {
        if (!queue.length) break;
        let pick = bestCut([...run, queue[0]], cap) >= 0 ? 0 : -1;
        if (pick < 0) {
          // Fill the gap with a later group of the same weight class, the tallest that fits.
          for (let i = 1; i < queue.length && queue[i].cat === queue[0].cat; i++) {
            if (bestCut([...run, queue[i]], cap) >= 0 && (pick < 0 || queue[i].h > queue[pick].h)) pick = i;
          }
        }
        if (pick < 0) break;
        run.push(queue.splice(pick, 1)[0]);
      }
      if (!run.length) {
        // Nothing fits: a short first page moves on; a group taller than a whole
        // page takes one to itself and breaks inside.
        if (cap < pageH) { pages.push({ cols: [[], []] }); cap = pageH; continue; }
        run.push(queue.shift());
        pages.push({ cols: [run, []] });
      } else {
        const k = bestCut(run, cap);
        pages.push({ cols: [run.slice(0, k), run.slice(k)] });
      }
      cap = pageH;
    }

    wrap.classList.add('dp-packed');
    let first = true;
    pages.forEach(p => {
      if (!p.cols[0].length && !p.cols[1].length) return;
      const pg = document.createElement('div');
      pg.className = 'dp-page' + (first && p === pages[0] ? '' : ' dp-page-break');
      first = false;
      p.cols.forEach(col => {
        const d = document.createElement('div');
        d.className = 'dp-page-col';
        col.forEach(it => d.appendChild(it.el));
        pg.appendChild(d);
      });
      wrap.appendChild(pg);
    });
    // On screen, push each new page down to where the paper's page starts.
    wrap.querySelectorAll('.dp-page-break').forEach(pg => {
      pg.style.marginTop = '0px';
      const t = pg.getBoundingClientRect().top - sheet.getBoundingClientRect().top;
      const boundary = Math.ceil((t - 0.5) / pageH) * pageH;
      pg.style.setProperty('--pp-push', `${Math.max(0, boundary - t)}px`);
      pg.style.marginTop = '';
    });
  }

  function buildPrintContainer() {
    document.getElementById('print-container')?.remove();
    const fleet = fleetOnScreen();
    const units = !fleet && unitsOnScreen();
    if (!fleet && !units) return null;
    applyPrintPageSize();
    const printDiv = document.createElement('div');
    printDiv.id = 'print-container';
    printDiv.innerHTML = units ? unitsPrintHTML() : fleetPrintHTML(fleet);
    document.body.appendChild(printDiv);
    // Lay the sheet out off screen at the printed width and type size to measure
    // the groups for packing, then hand it back to the print stylesheet.
    if (printDiv.querySelector('.dp-2col')) {
      const paper = PRINT_PAPER[printPaperKey()];
      const widthMm = paper.w - 2 * PRINT_MARGIN_MM;
      printDiv.style.cssText = `display:block;position:absolute;left:-10000px;top:0;visibility:hidden;width:${widthMm}mm;font-size:10pt`;
      packPrintColumns(printDiv, printDiv.getBoundingClientRect().width / widthMm);
      printDiv.style.cssText = '';
    }
    return printDiv;
  }

  function doPrintNow() {
    if (!currentFleet && !unitsOnScreen()) return;
    // The preview overlay can stay open underneath; @media print hides it.
    buildPrintContainer();
    window.print();
    // Do NOT remove the container here: window.print() returns before the sheet is
    // rendered on WebKit and on Chrome's system-dialog path, which printed blank.
    // `afterprint` clears it instead.
  }

  // Always rebuild, so a browser that skipped `afterprint` last time can't print an
  // old fleet or old options.
  window.addEventListener('beforeprint', buildPrintContainer);
  window.addEventListener('afterprint', () => {
    document.getElementById('print-container')?.remove();
  });

  // Print Preview: choose the layout and options and see the sheet before sending
  // it to the browser's print dialog.
  function printFleet() {
    if (!currentFleet) return;
    openPrintPreview();
  }
  function openPrintPreview() {
    const unitsSheet = unitsOnScreen();
    if (!currentFleet && !unitsSheet) return;
    document.getElementById('print-preview-overlay')?.remove();
    const seg = (id, label, opts, current) => `<div class="pp-group" id="${id}" role="group" aria-label="${label}">
          <span class="pp-label">${label}</span>
          <span class="pp-seg">${opts.map(([v, l]) => `<button type="button" class="pp-seg-btn" data-value="${v}" aria-pressed="${v === current}">${l}</button>`).join('')}</span>
        </div>`;
    const ov = document.createElement('div');
    ov.id = 'print-preview-overlay';
    ov.className = 'print-preview-overlay';
    ov.innerHTML = `
      <div class="print-preview-bar">
        <span class="print-preview-title">Print preview</span>
        <span class="pp-pagecount" id="pp-pagecount"></span>
        ${seg('pp-layout', 'Layout', [['cards', 'Cards'], ['big', 'Big cards'], ['table', 'Table'], ['text', 'Text list']], printLayoutMode())}
        ${seg('pp-paper', 'Paper', [['a4', 'A4'], ['letter', 'Letter']], printPaperKey())}
        <label class="print-preview-opt" id="pp-colour-opt"><input type="checkbox" id="pp-colour" ${settings.printInk ? '' : 'checked'}> Colour</label>
        <label class="print-preview-opt" id="pp-rules-opt"><input type="checkbox" id="pp-rules" ${settings.printNoRules ? '' : 'checked'}> Rules text</label>
        <label class="print-preview-opt" id="pp-abil-opt"><input type="checkbox" id="pp-abil" ${settings.printNoAbilities ? '' : 'checked'}> Abilities</label>
        <label class="print-preview-opt" id="pp-obj-opt"><input type="checkbox" id="pp-obj" ${settings.printNoObjectives ? '' : 'checked'}> Secondary objectives</label>
        <span class="print-preview-spacer"></span>
        <button class="btn btn-outline btn-sm pp-close-btn" id="pp-close" type="button">Close</button>
        <button class="btn btn-primary btn-sm" id="pp-print" type="button">Print</button>
      </div>
      <div class="print-preview-scroll"><div class="print-preview-surface" id="pp-surface">${sheetPrintHTML()}</div></div>`;
    document.body.appendChild(ov);
    const closePreview = () => { ov.remove(); document.removeEventListener('keydown', onKey); syncBackGuard(); };
    const onKey = (e) => { if (e.key === 'Escape') closePreview(); };
    document.addEventListener('keydown', onKey);

    // Report the page count of the continuous "paper" surface. Print keeps certain blocks whole (CSS break-inside: avoid — a whole
    // group when it fits on a page, else each ship card; admiral cards, the launch
    // reference, the glossary), so a naive "every page height" split would draw
    // breaks the printer won't make. Instead we find those atomic blocks and, when
    // one would straddle a boundary, insert a spacer that pushes it to the next page
    // — how print resolves it — and counts that pushed space too.
    let pageTimer = null;
    const paginate = () => {
      const s = document.getElementById('pp-surface');
      const label = document.getElementById('pp-pagecount');
      if (!s) return;
      const paper = PRINT_PAPER[printPaperKey()];
      s.style.width = paper.w + 'mm';
      const cs = getComputedStyle(s);
      const padTop = parseFloat(cs.paddingTop) || 0;
      const padBot = parseFloat(cs.paddingBottom) || 0;
      const pxPerMm = s.getBoundingClientRect().width / paper.w;
      const pageContentPx = (paper.h - 2 * PRINT_MARGIN_MM) * pxPerMm;
      if (!(pageContentPx > 0)) return;
      try { packPrintColumns(s, pxPerMm); } catch (e) { /* the plain grid still prints */ }

      // 1-column layouts stack as a simple vertical run, so we can push straddling
      // blocks down. The roster table and 2-column grid don't, so they keep the plain
      // height estimate. Guarded so a measurement hiccup falls back, never blanks.
      const oneColumn = !s.querySelector('.roster-table, .dp-2col, .print-2col, .print-simple');
      let pushed = 0;              // space print leaves when it moves a block to the next page
      if (oneColumn) {
        try {
          const sTop = s.getBoundingClientRect().top;
          const measured = [];
          const add = (el, h, breakable) => {
            const r = el.getBoundingClientRect();
            measured.push({ el, top: r.top - sTop - padTop, h: h === undefined ? r.height : h, breakable: !!breakable });
          };
          s.querySelectorAll('.print-header, .launch-ref, .print-admiral-card, .print-section > .dp-ship').forEach(el => add(el));
          s.querySelectorAll('.dp-abilities, .dp-secobj').forEach(el => add(el, undefined, true));
          s.querySelectorAll('.dp-glossary').forEach(el => add(el));
          s.querySelectorAll('.dp-group').forEach(g => {
            const gh = g.getBoundingClientRect().height;
            if (gh < pageContentPx) { add(g); return; }
            // Too tall for one page: it breaks between ships, but the header stays
            // glued to its first ship.
            const head = g.querySelector('.dp-group-head');
            const ships = [...g.querySelectorAll(':scope > .dp-ship')];
            if (head && ships[0]) {
              add(head, ships[0].getBoundingClientRect().bottom - head.getBoundingClientRect().top);
              ships.slice(1).forEach(el => add(el));
            } else add(g, undefined, true);
          });
          const blocks = measured.filter(b => b.h > 0).sort((a, b) => a.top - b.top);
          let offset = 0;            // total spacer height added above the current block
          let pageLimit = pageContentPx;
          blocks.forEach(b => {
            const top = b.top + offset;
            const bottom = top + b.h;
            // A block that may break (the abilities table) or is taller than a whole
            // page just advances the boundary past it — print splits it inside.
            if (b.breakable || b.h >= pageContentPx) { while (pageLimit < bottom) pageLimit += pageContentPx; return; }
            if (bottom > pageLimit) {                 // would straddle → push to next page
              const gap = pageLimit - top;
              offset += gap;
              pageLimit += pageContentPx;
            }
          });
          pushed = offset;
        } catch (e) {
          pushed = 0;
        }
      }

      const contentPx = s.scrollHeight - padTop - padBot + pushed;
      const pages = Math.max(1, Math.ceil((contentPx - 1) / pageContentPx));
      if (label) label.textContent = pages === 1 ? '1 page' : `${pages} pages`;
    };
    const schedulePaginate = () => { clearTimeout(pageTimer); pageTimer = setTimeout(paginate, 60); };

    const refresh = () => {
      const s = document.getElementById('pp-surface');
      if (!s) return;
      s.innerHTML = sheetPrintHTML();
      paginate();
      // Re-run once art/fonts settle (image onerror removals change height).
      s.querySelectorAll('img').forEach(img => { img.addEventListener('load', schedulePaginate); img.addEventListener('error', schedulePaginate); });
      schedulePaginate();
    };
    // Only the options that change the chosen layout are offered: the Text list
    // takes paper and objectives, nothing else.
    const updateControls = () => {
      const layout = printLayoutMode();
      const text = layout === 'text' && !unitsSheet;
      ov.querySelector('#pp-colour-opt').hidden = text;
      ov.querySelector('#pp-rules-opt').hidden = text;
      ov.querySelector('#pp-abil-opt').hidden = text || unitsSheet;
      // A faction sheet has one layout and no fleet: no abilities or objectives.
      ov.querySelector('#pp-layout').hidden = unitsSheet;
      ov.querySelector('#pp-obj-opt').hidden = unitsSheet;
    };
    const onSeg = (id, apply) => {
      ov.querySelectorAll(`#${id} .pp-seg-btn`).forEach(btn => {
        btn.addEventListener('click', () => {
          ov.querySelectorAll(`#${id} .pp-seg-btn`).forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
          apply(btn.dataset.value);
          saveSettings(); updateControls(); refresh();
        });
      });
    };
    onSeg('pp-layout', v => {
      settings.printSimple = v === 'text';
      settings.printRoster = v === 'table';
      settings.printBig = v === 'big';
    });
    onSeg('pp-paper', v => { settings.printPaper = v; });
    ov.querySelector('#pp-colour').onchange = (e) => { settings.printInk = !e.target.checked; saveSettings(); refresh(); };
    ov.querySelector('#pp-rules').onchange = (e) => { settings.printNoRules = !e.target.checked; saveSettings(); refresh(); };
    ov.querySelector('#pp-abil').onchange = (e) => { settings.printNoAbilities = !e.target.checked; saveSettings(); refresh(); };
    ov.querySelector('#pp-obj').onchange = (e) => { settings.printNoObjectives = !e.target.checked; saveSettings(); refresh(); };
    ov.querySelector('#pp-close').addEventListener('click', closePreview);
    ov.querySelector('#pp-print').addEventListener('click', doPrintNow);
    // Click on the dark backdrop (outside the page surface) also closes.
    ov.querySelector('.print-preview-scroll').addEventListener('click', (e) => { if (e.target === e.currentTarget) closePreview(); });
    updateControls();
    // Initial pagination (the surface is already populated from innerHTML above).
    const surf0 = document.getElementById('pp-surface');
    if (surf0) surf0.querySelectorAll('img').forEach(img => { img.addEventListener('load', schedulePaginate); img.addEventListener('error', schedulePaginate); });
    schedulePaginate();
  }

  // ── Shared Fleet Viewer ──
  // One ship's ship card body for the shared-fleet preview: effective stats,
  // weapons (base + selected loadout), launch table, and special rules. Shared by
  // the battle-group ships AND famous-admiral flagships so the flagship lists its
  // full stats like the rest of the fleet.
  function sharedShipCard(fleet, ship, dbShip) {
    if (!dbShip) return '';
    let h = '';
    const eff = effectiveStats(dbShip, ship, fleet.faction);
    h += renderStatGrid(eff.stats, eff.mods);
    const wpns = [...(dbShip.weapons || [])];
    (dbShip.loadoutOptions || []).forEach((lo, i) => {
      const sel = (ship.loadouts && ship.loadouts[i] !== undefined) ? ship.loadouts[i] : 0;
      const opt = lo.options && lo.options[sel];
      if (opt && Array.isArray(opt.weapons)) wpns.push(...opt.weapons);
    });
    if (wpns.length > 0) h += '<div class="weapon-list">' + renderWeaponHeader() + wpns.map(renderWeaponRow).join('') + '</div>';
    const lt = renderLaunchTable(fleet.faction, dbShip, ship);
    if (lt) h += lt;
    const rules = dbShip.special_rules || [];
    if (rules.length > 0) {
      h += `<div class="special-rules">${rules.map(r => {
        const detail = (dbShip.specialRuleDetails || []).find(d => d.name === r);
        if (detail && detail.description) {
          const pgA = detail.page ? ` data-rule-page="${esc(detail.page)}"` : '';
          return `<span class="rule-chip has-tooltip" data-rule-desc="${esc(detail.description)}"${pgA} onclick="App.showRuleTooltip(event, this)">${esc(r)}</span>`;
        }
        return `<span class="rule-chip">${esc(r)}</span>`;
      }).join('')}</div>`;
    }
    return h;
  }

  function showSharedFleet(fleet) {
    document.querySelectorAll('#app > section').forEach(s => s.classList.add('hidden'));
    show('view-shared');

    const topContext = document.getElementById('topbar-context');
    topContext.textContent = 'Shared Fleet';
    document.getElementById('topbar-actions').innerHTML = '';

    const fName = (factionData[fleet.faction] || {}).name || fleet.faction.toUpperCase();
    const pts = calcFleetPoints(fleet);
    const sizeInfo = GAME_SIZES[fleet.gameSize] || GAME_SIZES.clash;
    const fIcon = FACTION_ICONS[fleet.faction];

    let html = `
      <div class="shared-fleet-header">
        <div class="shared-header-left">
          ${fIcon ? `<img src="${esc(fIcon)}" alt="${fName}" class="shared-faction-icon">` : ''}
          <div>
            <h1 class="shared-fleet-name">${esc(fleet.name)}</h1>
            <div class="shared-fleet-meta">
              <span class="badge badge-faction badge-${fleet.faction}">${fName}</span>
              <span class="badge badge-neutral">${sizeInfo.label}</span>
              <span class="shared-fleet-sublabel">${sizeInfo.desc}</span>
            </div>
          </div>
        </div>
        <div class="shared-header-right">
          <div class="shared-fleet-points">${pts}<span class="shared-fleet-pts-label"> / ${effMax(fleet)} pts</span></div>
          <div class="shared-fleet-actions">
            <button class="btn btn-primary" onclick="App.importSharedFleet()"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v9M4 7l4 4 4-4M2 13h12"/></svg> Import to My Fleets</button>
            <button class="btn btn-outline" onclick="location.hash='fleets'">My Fleets</button>
          </div>
        </div>
      </div>
    `;

    if (fleet.description) {
      html += `<div class="shared-desc">${esc(fleet.description)}</div>`;
    }

    // Composition summary
    const compCounts = {};
    fleet.battleGroups.forEach(g => {
      g.ships.forEach(s => {
        const ton = s.tonnage || 'Unknown';
        compCounts[ton] = (compCounts[ton] || 0) + 1;
      });
    });
    const COMP_ORDER = ['Light', 'Medium', 'Heavy', 'Super Heavy', 'Colossal'];
    const compParts = COMP_ORDER.filter(t => compCounts[t]).map(t =>
      `<span class="shared-comp-tag shared-comp-${t.toLowerCase().replace(/\s+/g, '-')}">${compCounts[t]} ${t}</span>`
    );
    if (compParts.length > 0) {
      html += `<div class="shared-comp">${compParts.join('')}</div>`;
    }

    if (fleet.admirals && fleet.admirals.length > 0) {
      html += `<div class="shared-section">
        <div class="shared-section-title">Admiral${fleet.admirals.length > 1 ? 's' : ''}</div>
        ${fleet.admirals.map(a => {
          // Build ability chips: innate (gold border) + chosen table picks
          let abHtml = '';
          if (a.type !== 'Generic') {
            const fdb = shipDB[fleet.faction];
            let innate = [];
            if (fdb && a.type === 'Famous' && a.shipKey) {
              innate = fdb.groups?.famous_admirals?.ships?.[a.shipKey]?.special_abilities || [];
            } else if (fdb && a.admiralId) {
              const admDef = (fdb.admirals || []).find(x => x.id === a.admiralId);
              innate = admDef?.abilities || [];
            }
            const selected = Array.isArray(a.selectedAbilities) ? a.selectedAbilities : [];
            const chips = [
              ...innate.map(ab => `<span class="shared-ability-chip shared-ability-chip--innate">${esc(ab.name)}</span>`),
              ...selected.map(n => `<span class="shared-ability-chip">${esc(n)}</span>`)
            ];
            if (chips.length) abHtml = `<div class="shared-admiral-abilities">${chips.join('')}</div>`;
          }
          let admiralHtml = `<div class="shared-admiral-card${abHtml ? ' shared-admiral-card--stacked' : ''}">
            <div class="shared-admiral-main">
              <div class="shared-admiral-info">
                <span class="shared-admiral-name">${esc(a.name)}</span>
                ${a.type === 'Famous' ? '<span class="ship-badge ship-badge-unique">Famous</span>' : ''}
                <span class="shared-admiral-level">Level ${a.level || '?'}</span>
              </div>
              <span class="shared-admiral-pts">${a.points} pts</span>
            </div>
            ${abHtml}
          </div>`;
          // Famous admirals fly a flagship — show its full ship card like the rest
          // of the fleet (stats/weapons/launch/rules), not just the admiral line.
          if (a.type === 'Famous' && a.shipKey) {
            const fdb = findShipInDB(fleet.faction, 'famous_admirals', a.shipKey);
            if (fdb) {
              const fimg = shipArtPath(fdb.ship_name || fdb.name) || fdb.image;
              admiralHtml += `<div class="shared-ship-card">
                <div class="shared-ship-top">
                  ${fimg ? `<div class="shared-ship-art"><img src="${esc(thumbUrl(fimg))}" alt="${esc(fdb.ship_name || fdb.name)}" loading="lazy" onerror="this.style.display='none'"></div>` : ''}
                  <div class="shared-ship-info">
                    <div class="shared-ship-name">${flagshipLabel(fdb, true, true) || esc(fdb.name)}</div>
                    <div class="shared-ship-type">${esc(tonLabel(fdb.tonnage) || '')}${fdb.className ? ', ' + esc(fdb.className) : ''}</div>
                  </div>
                </div>
                ${sharedShipCard(fleet, a, fdb)}
              </div>`;
            }
          }
          return admiralHtml;
        }).join('')}
      </div>`;
    }

    if (fleet.spaceStation) {
      const ss = fleet.spaceStation;
      html += `<div class="shared-section">
        <div class="shared-section-title">Space Station</div>
        <div class="shared-admiral-card">
          <span class="shared-admiral-name">${esc(ss.name)}</span>
          <span class="shared-admiral-pts">${ss.cost} pts</span>
        </div>
      </div>`;
    }

    fleet.battleGroups.forEach((g, i) => {
      const gPts = g.ships.reduce((t, s) => t + (s.points || 0), 0);
      const shipCount = g.ships.length;
      html += `<div class="shared-section">
        <div class="shared-section-title">${esc(g.name)} <span class="text-caption">${shipCount} ship${shipCount !== 1 ? 's' : ''}, ${gPts} pts</span></div>
        <div class="shared-group-ships">`;

      // Group ships by profile
      const profiles = {};
      g.ships.forEach(s => {
        const key = s.groupCategory + '/' + s.shipKey;
        if (!profiles[key]) profiles[key] = { ship: s, count: 0 };
        profiles[key].count++;
      });

      Object.values(profiles).forEach(({ ship, count }) => {
        const dbShip = findShipInDB(fleet.faction, ship.groupCategory, ship.shipKey);
        const name = dbShip ? dbShip.name : ship.shipKey;
        const tonnage = dbShip ? tonLabel(dbShip.tonnage) : '';
        const cat = CATEGORY_LABELS[ship.groupCategory] || ship.groupCategory;
        const img = shipArtPath(name);

        html += `<div class="shared-ship-card">`;
        html += `<div class="shared-ship-top">`;
        if (img) html += `<div class="shared-ship-art"><img src="${esc(thumbUrl(img))}" alt="${esc(name)}" loading="lazy" onerror="this.style.display='none'"></div>`;
        html += `<div class="shared-ship-info">
            <div class="shared-ship-name">${count > 1 ? count + '× ' : ''}${esc(name)}</div>
            <div class="shared-ship-type">${esc(tonnage)}, ${cat}</div>
          </div>
          <div class="shared-ship-pts">${ship.points * count}<span class="shared-ship-pts-label"> pts</span></div>
        </div>`;

        // Show stats if available
        if (dbShip) html += sharedShipCard(fleet, ship, dbShip);

        html += `</div>`;
      });

      html += `</div></div>`;
    });

    const container = document.getElementById('shared-fleet-content');
    container.innerHTML = html;

    // Store temporarily for import
    window._sharedFleet = fleet;
  }

  function importSharedFleet() {
    const fleet = window._sharedFleet;
    if (!fleet) return;

    // Clone and give fresh IDs
    const imported = JSON.parse(JSON.stringify(fleet));
    imported.id = uuid();
    imported.name = fleet.name + ' (imported)';
    imported.createdAt = Date.now();
    imported.updatedAt = Date.now();
    imported.battleGroups.forEach(g => {
      g.id = uuid();
      g.ships.forEach(s => s.id = uuid());
    });

    fleets.push(imported);
    saveFleets();
    showToast('Fleet imported!');
    navigate('builder', imported.id);
  }

  function shareFleet() {
    if (!currentFleet) return;
    const url = getShareURL(currentFleet);
    const text = generateFleetText(currentFleet);

    const body = document.getElementById('share-body');
    // Default share = the simple army list (New Recruit style), so it leads here.
    body.innerHTML = `
      <div class="settings-group">
        <div class="settings-group-title">Army List</div>
        <textarea class="share-text-export" readonly onclick="this.select()">${esc(text)}</textarea>
        <button class="btn btn-primary btn-sm" style="margin-top:var(--sp-sm)" onclick="App.copyShareText()">Copy army list</button>
      </div>
      <div class="settings-group">
        <div class="settings-group-title">Share Link</div>
        <div class="share-url-row">
          <input type="text" class="share-url-input" value="${esc(url)}" readonly id="share-url-input" onclick="this.select()">
          <button class="btn btn-outline btn-sm" onclick="App.copyShareURL()">Copy</button>
        </div>
        <p class="text-caption" style="margin-top:var(--sp-sm)">A link anyone can open to view and import the exact fleet.</p>
      </div>
      <div class="settings-group">
        <div class="settings-group-title">JSON Export</div>
        <p class="text-caption" style="margin-bottom:var(--sp-sm)">Copy the fleet as JSON data. Paste into another browser's Import to transfer fleets between devices.</p>
        <button class="btn btn-outline btn-sm" onclick="App.copyShareJSON()"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v12M12 2v12M4 6h8M4 10h8"/></svg> Copy JSON</button>
      </div>
    `;
    openModal('modal-share');
  }

  function copyShareURL() {
    const input = document.getElementById('share-url-input');
    if (input && navigator.clipboard) {
      navigator.clipboard.writeText(input.value).then(() => showToast('Share link copied!'));
    } else if (input) {
      input.select();
      document.execCommand('copy');
      showToast('Share link copied!');
    }
  }

  function copyShareText() {
    if (!currentFleet) return;
    const text = generateFleetText(currentFleet);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => showToast('Fleet text copied!'));
    } else {
      prompt('Copy your fleet list:', text);
    }
  }

  function copyShareJSON() {
    if (!currentFleet) return;
    const json = JSON.stringify(currentFleet, null, 2);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(json).then(() => showToast('Fleet JSON copied!'));
    } else {
      prompt('Copy fleet JSON:', json);
    }
  }

  // Open a manual paste modal. Reading the clipboard programmatically is blocked
  // by iOS Safari outside a synchronous gesture (it shows a native paste bubble
  // + denial), so a paste-it-yourself textarea is the reliable cross-platform UX.
  // We still try a best-effort clipboard pre-fill, ignoring any failure silently.
  function importFleetFromClipboard() {
    const ta = document.getElementById('import-text');
    if (ta) ta.value = '';
    openModal('modal-import');
    if (ta) setTimeout(() => ta.focus(), 50);
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText()
        .then(text => { if (ta && !ta.value && text && text.trim()) ta.value = text.trim(); })
        .catch(() => {}); // denial is expected on mobile, no toast, the textarea handles it
    }
  }

  function doImportFromText() {
    const ta = document.getElementById('import-text');
    const text = ta ? ta.value.trim() : '';
    if (!text) { showToast('Paste a share link or fleet code first'); return; }
    if (importFleetFromText(text)) closeModal('modal-import');
  }

  // Parse + import from a raw string (share URL, single-fleet JSON, or a backup
  // array). Returns true on success. Shared by the manual paste flow.
  function importFleetFromText(text) {
    // 1. A share link (#share/<code>).
    const urlMatch = text.match(/[?#]share\/([A-Za-z0-9+/=_-]+)/);
    if (urlMatch) {
      const fleet = decodeFleet(urlMatch[1]);
      if (fleet) { importSingleFleet(fleet); return true; }
    }
    // 2. Raw JSON (our own export / array of fleets).
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        let count = 0;
        parsed.forEach(f => { if (f && f.faction && f.battleGroups) { importSingleFleet(f, true); count++; } });
        if (count > 0) { renderFleetList(); showToast(`Imported ${count} fleet${count > 1 ? 's' : ''}`); return true; }
        showToast('No valid fleets found in data');
        return false;
      }
      if (parsed && parsed.faction && parsed.battleGroups) { importSingleFleet(parsed); return true; }
    } catch (e) { /* not JSON — try the plain-text army list below */ }
    // 3. A plain-text army list (New Recruit style, or our own simple export).
    const al = parseArmyListText(text);
    if (al) return importArmyList(al);
    showToast('Could not read that — paste a share link, fleet code, or army list');
    return false;
  }

  // Find a buildable ship by name across every category (not famous admirals).
  // Tolerant of singular/plural and a trailing class word, since pasted lists name
  // the ship's class (e.g. "Medea Strike Carrier" vs our "Medea Strike Carriers").
  function findShipAnyCategory(factionKey, name) {
    const f = shipDB[factionKey];
    if (!f || !f.groups) return null;
    const lc = String(name || '').trim().toLowerCase();
    if (!lc) return null;
    let fuzzy = null;
    for (const [cat, grp] of Object.entries(f.groups)) {
      if (cat === 'famous_admirals' || !grp.ships) continue;
      for (const [key, ship] of Object.entries(grp.ships)) {
        const sn = (ship.name || '').toLowerCase();
        if (sn === lc || sn === lc + 's' || lc === sn + 's') return { key, category: cat, ship };
        if (!fuzzy && sn.length > 3 && (sn.startsWith(lc) || lc.startsWith(sn))) fuzzy = { key, category: cat, ship };
      }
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

  // Section header (with or without our own "##"), tolerant of a comma-joined first
  // entry, e.g. "Heavy Groups [235pts],Sarpedon Battleship [235pts]: …".
  const NR_SECT = /^#{0,2}\s*(Light|Medium|Heavy|Super ?heavy|Colossal|Payload|Space Station)s?(?:\s+Groups?)?\s*\[\s*(\d+)\s*pts?\s*\]\s*,?\s*(.*)$/i;
  const NR_ADM  = /^#{0,2}\s*(?:Famous\s+)?Admirals?\s*\[\s*(\d+)\s*pts?\s*\]\s*,?\s*(.*)$/i;
  const NR_TON  = { light:'light', medium:'medium', heavy:'heavy', superheavy:'colossal', colossal:'colossal', payload:'payload', spacestation:'station' };

  // Parse a New-Recruit (or our own) plain-text army list into a structure. Returns
  // null if it doesn't look like an army list. Captures a tentative faction (from the
  // header — importArmyList re-votes by ship names), game size, total, admirals
  // (name/level/pts) and each group's ships (name/count/points/loadout-names).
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
      // faction/title line: "Faction - name - [pts]" before any section
      if (curTon === null && /[-–].*\[\s*\d+\s*pts\s*\]/.test(line) && !/:/.test(line)) continue;
      handleEntry(line);
    }
    if (!groups.length) return null;
    return { faction, name, size, totalPts, admirals, groups };
  }

  // Best faction for a parsed list: vote by which roster the ship names belong to
  // (fixes e.g. Bioficer lists whose header reads "Post-Human"/"Bioficers"). Needs
  // every faction loaded first. Falls back to the header guess.
  function voteFactionFromGroups(parsed) {
    const names = [];
    (parsed.groups || []).forEach(g => g.ships.forEach(s => names.push(s.name)));
    let best = parsed.faction, bestN = -1;
    for (const fac of Object.keys(shipDB)) {
      if (!shipDB[fac] || !shipDB[fac].groups) continue;
      let n = 0; for (const nm of names) if (findShipAnyCategory(fac, nm)) n++;
      if (n > bestN) { bestN = n; best = fac; }
    }
    return best || parsed.faction;
  }

  // Resolve a parsed weapon/load-name list into the builder's loadout selection map
  // { optGroupIdx: chosenOptionIdx }. Picks the option whose name / weapons / loads
  // best matches the names New Recruit listed; defaults to option 0.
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

  // Find a space station by name within a faction's spaceStations list.
  function findStationByName(factionKey, name) {
    const list = (shipDB[factionKey] && shipDB[factionKey].spaceStations) || [];
    const lc = String(name || '').trim().toLowerCase();
    return list.find(st => (st.name || '').toLowerCase() === lc || (st.name || '').toLowerCase() === lc + 's' || lc === (st.name || '').toLowerCase() + 's') || null;
  }

  const IMPORT_FACTIONS = ['ucm', 'phr', 'scourge', 'shaltari', 'bioficer', 'resistance'];

  function importArmyList(al) {
    // Load every roster so we can vote the faction by ship names (handles lists whose
    // header faction differs from their ships, e.g. Bioficer).
    Promise.all(IMPORT_FACTIONS.map(f => ensureFactionLoaded(f).catch(() => {}))).then(() => {
      const faction = voteFactionFromGroups(al);
      if (!faction || !shipDB[faction]) { showToast('Could not recognise that faction'); return; }

      const warnings = { ships: [], loadouts: [], admirals: [], stations: [] };
      const battleGroups = [];
      let spaceStation = null;

      al.groups.forEach(g => {
        if (g.tonnage === 'station') {                 // Space Stations section
          g.ships.forEach(sh => {
            const st = findStationByName(faction, sh.name);
            if (st && !spaceStation) spaceStation = { name: st.name, cost: st.cost || 0, stats: st.stats, weapons: st.weapons, specialRules: st.specialRules, systems: [] };
            else if (!st) warnings.stations.push(sh.name);
          });
          return;
        }
        g.ships.forEach(sh => {
          const found = findShipAnyCategory(faction, sh.name);
          if (!found) { warnings.ships.push(sh.name); return; }
          const sel = resolveLoadoutSelections(found.ship, sh.loadouts);
          // Flag a configurable ship whose listed weapons we couldn't place on any option.
          if ((found.ship.loadoutOptions || []).length && sh.loadouts.length && !Object.values(sel).some(v => v > 0)) {
            // only warn when the ship actually has a non-default choice available
            if ((found.ship.loadoutOptions || []).some(lo => (lo.options || []).length > 1))
              warnings.loadouts.push(`${found.ship.name} (${sh.loadouts.join(', ')})`);
          }
          const ships = [];
          for (let i = 0; i < (sh.count || 1); i++) {
            ships.push({ id: uuid(), shipKey: found.key, groupCategory: found.category, points: found.ship.points || sh.pts || 0, loadouts: { ...sel } });
          }
          battleGroups.push({ id: uuid(), name: found.ship.name, ships });
        });
      });
      if (!battleGroups.length) { showToast('No ships matched — could not import that list'); return; }

      const size = al.size || (al.totalPts != null ? bracketForPoints(al.totalPts) : 'clash');
      const gs = GAME_SIZES[size] || GAME_SIZES.clash;
      const admirals = (al.admirals || []).map(a => resolveAdmiral(faction, a, warnings)).filter(Boolean);

      const fleet = {
        id: uuid(), name: al.name + ' (imported)', faction,
        gameSize: size, pointsLimit: (al.totalPts && al.totalPts !== gs.max) ? al.totalPts : gs.max,
        maxGroups: gs.groups, admirals, battleGroups, spaceStation,
        createdAt: Date.now(), updatedAt: Date.now()
      };
      // Sanity check: if our recomputed total is well off the list's stated total,
      // something was dropped/merged (common with single-line collapsed pastes).
      const computed = calcFleetPoints(fleet);
      if (al.totalPts && Math.abs(computed - al.totalPts) > 15) {
        warnings.points = `List states ${al.totalPts} pts, imported total is ${computed} pts — a ship or upgrade may be missing.`;
      }
      fleets.push(fleet);
      saveFleets();
      renderFleetList();
      showImportReport(fleet, warnings);
    });
    return true;
  }

  // Map a parsed admiral {name, level, pts} to a fleet admiral. Famous → matched by
  // name with its flagship; named rank → faction admiral (uses our cost/level);
  // bare "Admiral (Lvl N)" → generic admiral at that level.
  function resolveAdmiral(faction, a, warnings) {
    const fdb = shipDB[faction];
    const nm = (a.name || '').toLowerCase();
    // Famous admiral (carries a flagship)
    const fam = fdb.groups && fdb.groups.famous_admirals && fdb.groups.famous_admirals.ships;
    if (fam) {
      for (const [id, fa] of Object.entries(fam)) {
        // Match on the PERSON: an imported army list names the admiral, and the
        // entry's `name` is now the ship they fly.
        if ((fa.admiralName || '').toLowerCase() === nm) return { id: uuid(), shipKey: id, name: fa.admiralName, points: fa.points || 0, level: fa.level || 1, type: 'Famous', selectedAbilities: [] };
      }
    }
    // Named faction rank (Captain, Vice Director, Artificer, …)
    const rank = (fdb.admirals || []).find(x => !x.isFamous && (x.name || '').toLowerCase() === nm);
    if (rank) return { id: uuid(), admiralId: rank.id, name: rank.name, points: rank.cost || 0, level: rank.level || a.level || 1, type: 'Faction', selectedAbilities: [] };
    // Generic "Admiral (Lvl N)"
    if (a.level) return { id: uuid(), name: `Level ${a.level} Admiral`, points: a.pts || 0, level: a.level, type: 'Generic', selectedAbilities: [] };
    if (a.name) warnings.admirals.push(a.name);
    return null;
  }

  // After an army-list import, show what came in and (transparently) anything we
  // couldn't map 1:1, with a button to open the new fleet.
  let lastImportedFleetId = null;
  function showImportReport(fleet, warnings) {
    lastImportedFleetId = fleet.id;
    closeModal('modal-import');
    const shipCount = (fleet.battleGroups || []).reduce((t, g) => t + g.ships.length, 0);
    const pts = calcFleetPoints(fleet);
    const w = warnings || { ships: [], loadouts: [], admirals: [], stations: [] };
    const clean = !w.ships.length && !w.loadouts.length && !w.admirals.length && !w.stations.length && !w.points;
    const section = (title, items, note) => items && items.length
      ? `<div style="margin-top:var(--sp-md)"><div class="text-caption" style="font-weight:600">${title}</div>`
        + (note ? `<div class="text-caption" style="opacity:.7;margin-bottom:4px">${note}</div>` : '')
        + `<ul style="margin:4px 0 0;padding-left:18px;font-size:var(--text-sm)">${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`
      : '';
    const body = document.getElementById('import-report-body');
    if (body) {
      body.innerHTML =
        `<div style="font-size:var(--text-md)"><strong>${esc(fleet.name)}</strong></div>`
        + `<div class="text-caption" style="margin-top:2px">${(factionData[fleet.faction] || {}).name || fleet.faction}, ${shipCount} ship${shipCount === 1 ? '' : 's'}, ${pts} pts</div>`
        + (clean
          ? `<div style="margin-top:var(--sp-md);color:var(--success,#2e7d32)">Imported cleanly — everything mapped.</div>`
          : `<div style="margin-top:var(--sp-md)">Imported, with a few things to check:</div>`)
        + section('Ships not found (skipped)', w.ships, 'Not in this faction’s roster, or renamed.')
        + section('Loadouts set to default', w.loadouts, 'Couldn’t match the listed weapons to an option — pick manually.')
        + section('Admirals to re-check', w.admirals)
        + section('Space stations not found', w.stations)
        + (w.points ? `<div style="margin-top:var(--sp-md)"><div class="text-caption" style="font-weight:600">Points mismatch</div><div class="text-caption" style="opacity:.7">${esc(w.points)}</div></div>` : '');
    }
    openModal('modal-import-report');
  }
  function openLastImported() {
    closeModal('modal-import-report');
    if (lastImportedFleetId) navigate('builder', lastImportedFleetId);
  }

  // Smallest bracket whose max covers the points (for lists with no explicit size).
  function bracketForPoints(pts) {
    const order = ['skirmish', 'clash', 'battle', 'reconquest'];
    for (const k of order) { if (pts <= (GAME_SIZES[k].max)) return k; }
    return 'reconquest';
  }

  function importSingleFleet(fleet, skipRender) {
    const imported = JSON.parse(JSON.stringify(fleet));
    imported.id = uuid();
    if (!imported.name) imported.name = 'Imported Fleet';
    // Don't double-tag
    if (!imported.name.endsWith('(imported)')) {
      imported.name += ' (imported)';
    }
    imported.createdAt = Date.now();
    imported.updatedAt = Date.now();
    if (imported.battleGroups) {
      imported.battleGroups.forEach(g => {
        g.id = uuid();
        if (g.ships) g.ships.forEach(s => s.id = uuid());
      });
    }
    if (imported.admirals) imported.admirals.forEach(a => { a.id = uuid(); });

    fleets.push(imported);
    saveFleets();
    if (!skipRender) {
      renderFleetList();
      showToast(`Imported "${imported.name}"`);
    }
  }

  // New-Recruit-style plain-text army list (the "simple army list"): a header with
  // the total, then sections (Famous Admirals, then groups by tonnage Colossal→Light,
  // then Space Station), each with its points subtotal. Multi-ship groups read
  // "• Nx Name [per-ship pts]"; single ships read "• Name [pts]". Loadout/system/feature
  // picks are indented sub-lines only when present.
  function generateFleetText(fleet) {
    const total = calcFleetPoints(fleet);
    const name = fleet.name || 'Fleet';
    const factionInfo = shipDB[fleet.faction];
    let out = `# ++ ${name} ++ [${total} pts]\n`;

    const admirals = fleet.admirals || [];
    if (admirals.length) {
      const admPts = admirals.reduce((t, a) => t + (a.points || 0), 0);
      const anyFamous = admirals.some(a => a.type === 'Famous' || a.type === 'Faction');
      out += `\n## ${anyFamous ? 'Famous Admirals' : 'Admirals'} [${admPts} pts]\n`;
      admirals.forEach(a => {
        const fsp = (a.shipKey && factionInfo && factionInfo.groups && factionInfo.groups.famous_admirals && factionInfo.groups.famous_admirals.ships[a.shipKey]) || null;
        if (fsp) {
          const flagName = flagshipLabel(fsp, true);
          const flagCost = fsp.ship_cost || 0;
          out += `• 1x ${a.name} [${(a.points || 0) - flagCost} pts]\n`;
          out += `• 1x ${flagName} [${flagCost} pts]\n`;
        } else {
          out += `• 1x ${a.name} [${a.points || 0} pts]\n`;
        }
        if (a.type !== 'Generic') {
          let innate = fsp ? (fsp.special_abilities || []) : [];
          if (!fsp && a.admiralId && factionInfo) {
            const admDef = (factionInfo.admirals || []).find(x => x.id === a.admiralId);
            innate = admDef?.abilities || [];
          }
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
      const secPts = groups.reduce((t, g) => t + g.ships.reduce((tt, s) => tt + (s.points || 0), 0), 0);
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
          const db = findShipInDB(fleet.faction, s.groupCategory, s.shipKey);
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

  // ── Play Mode ──────────────────────────────────────────────────────────────
  // Per-fleet play state in localStorage under 'dfc_play_{fleetId}'.
  // Hull max always re-derived from live shipDB so refits stay reflected.

  let playFleet = null;
  let playState = null;

  const PLAY_ORDERS = ['General Quarters', 'Silent Running', 'Weapons Free', 'Course Change', 'Max Thrust', 'Damage Control'];
  const PLAY_ORDER_RULES = {
    'General Quarters':  'Remove two Spikes from the Group at the beginning of its activation. The Group may turn up to 45 degrees and then must move between half and full Thrust. Each Ship may attack with up to half of its listed Weapons rounded up (a Ship with three Weapons could fire two of them). Each Ship may launch Assets at the end of its Group\'s activation.',
    'Silent Running':    'Remove all Spikes from the Group at the beginning of its activation. The Group may not turn and must move between half and full Thrust. The Group cannot attack with any Weapons. Each Ship may launch Assets at the end of its Group\'s activation. If it does not, reduce its Signature to 0" until its next activation.',
    'Weapons Free':      'The Group cannot turn and must move between half and full Thrust. Each Ship may attack with any number of its Weapon Systems. Each Ship may then launch Assets, then the Group gains two Spikes at the end of its activation.',
    'Course Change':     'The Group may turn up to 45 degrees, must move up to half its Thrust, then make an additional turn up to 45 degrees. Each Ship may only attack with a single Weapon. The Group may forgo one of its allowed turns (either the first or second) to launch Assets at the end of its activation. The Group gains a Spike at the end of its activation.',
    'Max Thrust':        'The Group may not turn and must move between full and twice its Thrust. The Group cannot attack with any Weapons. The Group gains two Spikes at the end of its activation and cannot launch Assets.',
    'Damage Control':    'Each Ship recovers 1 lost Hull Point. Ships of H and C tonnage recover D3 lost Hull Points instead. The Group may turn up to 45 degrees, then must move up to half its Thrust. Each Ship may only attack with a single Close Action Weapon. The Group may not Launch Assets. At the end of this Group\'s activation, it rolls to repair as if it was the Repair step of the End Phase, then attempts to repel boarders. Roll either a Backup save or a roll of a 6+ for each enemy Battalion aboard each Ship in the Group and remove an enemy Battalion from that Ship for each successful dice',
  };
  const PLAY_STORAGE_PREFIX = 'dfc_play_';
  // Rulebook 7.3.6: only Medium/Heavy/Colossal are Capital Ships — Light (frigates) never crip.
  // Data uses 'C' for Colossal/Super-Heavy (not 'S').
  const PLAY_CAPITAL = new Set(['M', 'H', 'C']);
  const CAT_TON_CODE = { light: 'L', medium: 'M', heavy: 'H', colossal: 'C', payload: 'P' };
  // db.tonnage can be a single-letter code ('M') OR the full category word
  // ('Medium') depending on whether the ship carries its own stats.tonnage
  // (see the ship-DB builder ~line 550 and dpHullTrack). Normalise to a code so
  // capital detection, tonnage borders, and badges work in both cases.
  function playTonCode(t) {
    const s = String(t || '').trim().toUpperCase();
    if (!s) return '';
    if (s.length === 1) return s;
    if (s[0] === 'S') return 'C';        // Super-Heavy → Colossal code
    return s[0];                          // Light/Medium/Heavy/Colossal/Payload
  }
  // LAUNCH_RULES + launchRuleKey (verbatim asset-activation rules) already exist
  // below, defined alongside the launch-table renderer; Play Mode reuses them.

  // Crippling effects (2D6 table, rulebook 7.3.6). Fire is stackable; others are boolean.
  // Official token art, cut from TTCombat's downloadable token sheet by
  // scripts/extract-tokens.py. Deliberately full colour rather than a themed glyph:
  // these are the counters sitting on the table, so recognising one should not
  // require reading its label.
  function tokenImg(name, cls) {
    return `<img class="tok${cls ? ' ' + cls : ''}" src="assets/tokens/${name}.svg" alt="" loading="lazy">`;
  }

  const CRIP_EFFECTS = [
    { key: 'fire',        label: 'On Fire',             stackable: true,
      icon: tokenImg('status-fire'),
      color: 'err', title: '1 damage per token at start of End Phase. Repairable on 3+.' },
    { key: 'defSysOff',   label: 'Def. Sys. Offline',   stackable: false,
      icon: tokenImg('status-defence-systems-offline'),
      color: 'warn', title: 'All saves -1. Can be targeted as Focused ignoring Formation. Repairable 4+.' },
    { key: 'scannersOff', label: 'Scanners Offline',     stackable: false,
      icon: tokenImg('status-scanners-offline'),
      color: 'warn', title: 'Scan reduced to 1". Repairable on 4+.' },
    { key: 'weaponsOff',  label: 'Weapons Offline',      stackable: false,
      icon: tokenImg('status-weapons-offline'),
      color: 'warn', title: 'Cannot use Weapons or launch Assets. Repairable on 4+.' },
    { key: 'navOff',      label: 'Nav. Offline',         stackable: false,
      icon: tokenImg('status-navigation-offline'),
      color: 'warn', title: 'Movement capped at 2". Cannot turn or change Orbital Layer. Repairable on 4+.' },
    { key: 'orbDecay',    label: 'Orbital Decay',        stackable: false,
      icon: tokenImg('status-orbital-decay'),
      color: 'err', title: 'Falls into Atmosphere. Cannot return to Orbit. Repairable on 5+.' },
  ];

  function loadPlayState(fleetId) {
    try { const r = localStorage.getItem(PLAY_STORAGE_PREFIX + fleetId); return r ? JSON.parse(r) : null; } catch { return null; }
  }
  function savePlayState() {
    if (!playFleet || !playState) return;
    try { localStorage.setItem(PLAY_STORAGE_PREFIX + playFleet.id, JSON.stringify(playState)); } catch {}
  }

  // A famous admiral's flagship lives on the admiral entry (fleet.admirals), NOT in
  // fleet.battleGroups — the builder renders it as its own overview card. Play Mode
  // walks battleGroups, so without this the flagship never reached the table. Wrap
  // each famous admiral in a synthetic group so hull, orders, spikes and activation
  // persist in playState exactly like a real group's. Ids are derived from shipKey
  // (one famous admiral per fleet) so they stay stable across sessions.
  //
  // Usually one hull, but not always: the G stat is the group size, and the Twins of
  // Aaru are a G-2 pair of Amber Cruisers — 200 pts for two 100-pt hulls, Hull 9 each.
  // One card there would leave the second ship with nowhere to record damage, so the
  // group carries one ship per point of G. Ship 0 keeps the original unsuffixed id so
  // damage already tracked against a flagship survives this change.
  function playFlagshipGroups(fleet) {
    return (fleet.admirals || []).map(a => {
      if (a.type !== 'Famous' || !a.shipKey) return null;
      const db = findShipInDB(fleet.faction, 'famous_admirals', a.shipKey);
      if (!db) return null;
      const count = Math.max(1, parseInt(db.g, 10) || 1);
      return {
        id: 'flagship-' + a.shipKey,
        name: flagshipLabel(db),
        isFlagship: true,
        admiral: a,
        db,
        ships: Array.from({ length: count }, (_, i) => ({
          id: 'flagship-ship-' + a.shipKey + (i ? '-' + i : ''),
          shipKey: a.shipKey,
          groupCategory: 'famous_admirals',
          loadouts: a.loadouts || {},
          systems: a.systems || []
        }))
      };
    }).filter(Boolean);
  }

  // Everything that is a Group on the table, in the same order the overview lists
  // them: the fleet's battlegroups, then famous-admiral flagships.
  function playAllGroups(fleet) {
    return [...(fleet.battleGroups || []), ...playFlagshipGroups(fleet)];
  }

  // Play-mode running order. Held as a list of Group ids in playState, so it is a
  // per-game arrangement and the fleet's own list order is never touched. A group the
  // order has no entry for (added after the order was set) falls in at the end.
  function playOrderedGroups(fleet) {
    const all = playAllGroups(fleet);
    const order = (playState && playState.order) || [];
    if (!order.length) return all;
    const rank = new Map(order.map((id, i) => [id, i]));
    return all
      .map((bg, i) => ({ bg, r: rank.has(bg.id) ? rank.get(bg.id) : order.length + i }))
      .sort((a, b) => a.r - b.r)
      .map(x => x.bg);
  }

  // Payload Ships (Bioficer Cells, Genitor Towers) are not a Group that activates:
  // they may not activate until detached, and once detached they activate as part of
  // their Porter's activation and always follow General Quarters. So they keep a card
  // for hull tracking but lose the Activate button and the Orders row, and they stay
  // out of both the activation tally and the Pass-token maths.
  function playIsPayload(fleet, bg) {
    return !bg.isFlagship && isPayloadGroup(fleet, bg);
  }

  function initPlayState(fleet, faction) {
    const ex = loadPlayState(fleet.id) || {};
    playState = { round: ex.round || 1, vp: ex.vp || 0, oppVp: ex.oppVp || 0, battlegroups: ex.battlegroups || {}, ships: ex.ships || {}, order: ex.order || [] };
    for (const bg of playAllGroups(fleet)) {
      if (!playState.battlegroups[bg.id]) playState.battlegroups[bg.id] = { order: 'Standard', activated: false, spikes: 0 };
      else if (playState.battlegroups[bg.id].spikes === undefined) playState.battlegroups[bg.id].spikes = 0;
      for (const ship of (bg.ships || [])) {
        const db = findShipInDB(faction, ship.groupCategory, ship.shipKey);
        const hull = db ? (parseInt(effectiveStats(db, ship, faction).stats.hull) || 1) : 1;
        if (!playState.ships[ship.id]) {
          playState.ships[ship.id] = { cur: hull, fire: 0, defSysOff: false, scannersOff: false, weaponsOff: false, navOff: false, orbDecay: false };
        } else {
          const ss = playState.ships[ship.id];
          if (ss.onFire !== undefined) { if (!ss.fire) ss.fire = ss.onFire ? 1 : 0; delete ss.onFire; }
          if (ss.powerOut !== undefined) { if (ss.weaponsOff === undefined) ss.weaponsOff = ss.powerOut; delete ss.powerOut; }
          CRIP_EFFECTS.forEach(e => { if (!e.stackable && ss[e.key] === undefined) ss[e.key] = false; });
          if (ss.fire === undefined) ss.fire = 0;
        }
      }
    }
    savePlayState();
  }

  function openPlayMode() {
    if (!currentFleet) return;
    playFleet = currentFleet;
    ensureFactionLoaded(playFleet.faction).then(() => {
      initPlayState(playFleet, playFleet.faction);
      navigate('play', playFleet.id);
    });
  }

  function showPlayPassInfo(event) {
    showRuleTooltip(event, event.currentTarget);
  }

  // Every Ability this fleet can use (fleetAbilityGroups, the same list the
  // printed sheet carries), so the admirals' Abilities are at hand mid-game.
  function playAbilitiesHtml(f) {
    return fleetAbilityGroups(f).map(g => `<section class="play-abil-group">
      <h3 class="play-abil-label">${esc(g.label)}</h3>
      ${g.rows.map(r => `<div class="play-abil-row">
        <span class="admiral-pick-head"><span class="admiral-ability-name">${esc(r.name)}</span>${r.cost ? `<span class="admiral-ability-cost">${esc(r.cost)}</span>` : ''}</span>
        ${r.effect ? `<span class="admiral-ability-effect">${ruleHtml(r.effect)}</span>` : ''}
      </div>`).join('')}
    </section>`).join('');
  }
  function openPlayAbilities() {
    if (!playFleet) return;
    const body = document.getElementById('play-abilities-body');
    if (!body) return;
    body.innerHTML = playAbilitiesHtml(playFleet);
    openModal('modal-play-abilities');
  }

  // The two Secondary Objectives chosen in the builder, in view during the game
  // (issue #12). Names stay on show when folded; the fold is remembered per device.
  let _playObjFolded = false;
  try { _playObjFolded = localStorage.getItem('dfc_play_obj_folded') === '1'; } catch (e) {}
  function playObjectivesHtml() {
    const sel = (playFleet && playFleet.secondaryObjectives) || [];
    const chosen = ((rawFleetData && rawFleetData.secondaryObjectives) || []).filter(o => sel.includes(o.name));
    if (!chosen.length) return '';
    return `<details class="play-objectives"${_playObjFolded ? '' : ' open'} ontoggle="App.playObjFold(!this.open)">
      <summary class="play-obj-summary"><span class="play-obj-label">Secondary Objectives</span>${chosen.map(o => `<span class="play-obj-chip">${esc(o.name)}</span>`).join('')}</summary>
      <div class="play-obj-list">${chosen.map(o => `<div class="play-obj-item"><div class="play-obj-name">${esc(o.name)}</div><div class="play-obj-desc">${esc(o.description)}</div></div>`).join('')}</div>
    </details>`;
  }
  function playObjFold(folded) {
    _playObjFolded = !!folded;
    try { localStorage.setItem('dfc_play_obj_folded', folded ? '1' : '0'); } catch (e) {}
  }
  function renderPlayMode() {
    const el = document.getElementById('view-play');
    if (!playFleet || !playState) { el.innerHTML = '<div class="play-empty">No fleet loaded.</div>'; return; }

    const allBgs = playOrderedGroups(playFleet);
    const actBgs = allBgs.filter(bg => !playIsPayload(playFleet, bg));
    const myGroups = actBgs.length;
    // Pass tokens are worked out at the table from BOTH fleets, which the app cannot
    // see — the old auto-calc needed an "Opp Groups" counter nobody set. Just the
    // rules, behind one info button.
    const passInfoDesc = escAttr('Determine how many Groups each player has on the table, plus any the Scenario states may deploy this turn. If a player has two fewer Groups than the player with the most, they generate a Pass token. For each additional Group fewer, they generate another Pass token. Pass tokens do not persist after the Activation Phase.');
    const passInfoBtn = `<button class="play-pass-info-btn" data-rule-desc="${passInfoDesc}" onclick="App.showPlayPassInfo(event)" title="Pass token rules">Pass tokens ⓘ</button>`;

    const vp = playState.vp || 0;
    const oppVp = playState.oppVp || 0;
    const activatedCount = actBgs.filter(bg => playState.battlegroups[bg.id]?.activated).length;
    const bgCards = allBgs.map((bg, i) => renderPlayBgCard(bg, playFleet.faction, i, allBgs.length)).join('');
    const anyOpen = allBgs.some(bg => !(playState.battlegroups[bg.id] || {}).collapsed);
    const toolbar = `<div class="play-toolbar">
      <button class="play-tool-btn${_playReorder ? ' play-tool-on' : ''}" onclick="App.playToggleReorder()">${_playReorder ? 'Done reordering' : 'Reorder'}</button>
      <button class="play-tool-btn" onclick="App.playCollapseAll()">${anyOpen ? 'Collapse all' : 'Expand all'}</button>
    </div>`;

    el.innerHTML = `
      <div class="play-header">
        <div class="play-header-top">
          <div class="play-round-ctrl">
            <button class="play-round-btn" onclick="App.playChangeRound(-1)" aria-label="Previous round">&minus;</button>
            <div class="play-round-block">
              <span class="play-round-label">Round</span>
              <span class="play-round-num">${playState.round}<span class="play-round-of">/6</span></span>
            </div>
            <button class="play-round-btn" onclick="App.playChangeRound(1)" aria-label="Next round">+</button>
          </div>
          <div class="play-act-count" title="Battlegroups activated this round">
            <span class="play-round-label">Activated</span>
            <span class="play-act-num">${activatedCount}/${myGroups}</span>
          </div>
          <div class="play-score-ctrl">
            <span class="play-score-label">My VP</span>
            <button class="play-score-btn" onclick="App.playChangeVP(-1)">&minus;</button>
            <span class="play-score-num">${vp}</span>
            <button class="play-score-btn" onclick="App.playChangeVP(1)">+</button>
          </div>
          <div class="play-score-ctrl">
            <span class="play-score-label">Opp VP</span>
            <button class="play-score-btn" onclick="App.playChangeOppVP(-1)">&minus;</button>
            <span class="play-score-num">${oppVp}</span>
            <button class="play-score-btn" onclick="App.playChangeOppVP(1)">+</button>
          </div>
          ${passInfoBtn}
          <button class="play-pass-info-btn" onclick="App.openPlayAbilities()">Abilities</button>
          <div class="play-header-spacer"></div>
          <button class="play-end-round-btn" onclick="App.playEndRound()">End Round</button>
        </div>
      </div>
      ${playObjectivesHtml()}
      ${toolbar}
      <div class="play-bgs">${bgCards}</div>`;
  }

  // Reorder is a transient editing mode, not part of the saved game state.
  let _playReorder = false;
  function playToggleReorder() { _playReorder = !_playReorder; renderPlayMode(); }
  function playMoveGroup(bgId, delta) {
    if (!playState || !playFleet) return;
    const ids = playOrderedGroups(playFleet).map(bg => bg.id);
    const i = ids.indexOf(bgId), j = i + delta;
    if (i < 0 || j < 0 || j >= ids.length) return;
    ids.splice(j, 0, ids.splice(i, 1)[0]);
    playState.order = ids;
    savePlayState(); renderPlayMode();
  }
  function playBgState(bgId) {
    return playState.battlegroups[bgId] || (playState.battlegroups[bgId] = { order: 'Standard', activated: false, spikes: 0 });
  }
  function playToggleCollapse(bgId) {
    if (!playState) return;
    const b = playBgState(bgId);
    b.collapsed = !b.collapsed;
    savePlayState(); renderPlayMode();
  }
  function playCollapseAll() {
    if (!playState || !playFleet) return;
    const groups = playAllGroups(playFleet);
    const collapse = groups.some(bg => !(playState.battlegroups[bg.id] || {}).collapsed);
    groups.forEach(bg => { playBgState(bg.id).collapsed = collapse; });
    savePlayState(); renderPlayMode();
  }

  function renderPlayBgCard(bg, faction, idx, total) {
    const bgs = playState.battlegroups[bg.id] || { order: 'Standard', activated: false, spikes: 0 };
    const spikes = bgs.spikes || 0;
    const isPayload = playIsPayload(playFleet, bg);
    const collapsed = !!bgs.collapsed;

    // Some profiles (the Genitor Tower, several famous-admiral flagships) carry an
    // empty `tonnage` but a real category, so the badge falls back to the category.
    let tonCode = 'M';
    if (bg.ships && bg.ships.length) {
      const db0 = bg.isFlagship ? bg.db : findShipInDB(faction, bg.ships[0].groupCategory, bg.ships[0].shipKey);
      tonCode = (db0 && playTonCode(db0.tonnage)) || CAT_TON_CODE[bg.ships[0].groupCategory] || 'M';
    }
    const tonLabels = { L: 'Light', M: 'Medium', H: 'Heavy', C: 'Super-Heavy', P: 'Payload' };

    // Generic/Faction admirals are attached to a group via assignedGroupId (set by
    // assignAdmiralShip); a famous admiral flies the synthetic flagship group.
    let admiralStr = '';
    const bgAdmiral = bg.isFlagship ? bg.admiral : (playFleet.admirals || []).find(a => a.assignedGroupId === bg.id);
    if (bgAdmiral) {
      // The Level shown is the one the game uses: base Level plus the Command
      // Ship-X of the hull they are aboard.
      const lvl = admiralEffectiveLevel(playFleet, bgAdmiral);
      const boost = lvl - (bgAdmiral.level || 0);
      admiralStr = ` <button class="play-bg-admiral" onclick="App.openPlayAbilities()">${esc(bgAdmiral.name || 'Admiral')} (L${lvl}${boost > 0 ? `, Lv${bgAdmiral.level || 0} +${boost} Command Ship` : ''})</button>`;
    }

    const spikeCtrl = playSpikeCtrl(bg.id, spikes);

    // Order chips: tap to set, hold to read the rules (see playOrderDown/Up).
    const orderChips = PLAY_ORDERS.map(o => {
      const isActive = bgs.order === o;
      const desc = escAttr(PLAY_ORDER_RULES[o] || '');
      const bid = escAttr(bg.id), oo = escAttr(o);
      return `<button class="play-order-chip${isActive ? ' play-order-sel' : ''}" data-rule-desc="${desc}" oncontextmenu="return false" onpointerdown="App.playOrderDown(event,'${bid}','${oo}')" onpointermove="App.playOrderMove(event)" onpointerup="App.playOrderUp(event,'${bid}','${oo}')" onpointercancel="App.playOrderCancel()" onpointerleave="App.playOrderCancel()">${esc(o)}</button>`;
    }).join('');

    // A flagship is an ordinary ship profile here; the only extra is its proper
    // name, e.g. "Fortune's Fancy", shown ahead of the class. Not every famous
    // admiral's ship is named — then the class alone is the title. On a G-2 pair
    // the proper name belongs to the one vessel, so only the first card takes it.
    const shipsHtml = (bg.ships || []).map((ship, i) =>
      renderPlayShip(ship, faction, (bg.isFlagship && i === 0) ? (bg.db.flagshipName || null) : null, isPayload ? 'General Quarters' : bgs.order)
    ).join('');
    const actDone = bgs.activated;

    // A collapsed card still carries everything needed to pick the next activation --
    // the Order, the Spike count and every hull track. Only the controls fold away.
    let miniHtml = '';
    if (collapsed) {
      const hulls = (bg.ships || []).map(ship => {
        const db = bg.isFlagship ? bg.db : findShipInDB(faction, ship.groupCategory, ship.shipKey);
        if (!db) return '';
        const hullMax = parseInt(effectiveStats(db, ship, faction).stats.hull) || 1;
        const ss = playState.ships[ship.id] || {};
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

    const reorderHtml = _playReorder
      ? `<div class="play-reorder">
          <button class="play-reorder-btn" onclick="App.playMoveGroup('${escAttr(bg.id)}',-1)"${idx === 0 ? ' disabled' : ''} aria-label="Move up">▲</button>
          <button class="play-reorder-btn" onclick="App.playMoveGroup('${escAttr(bg.id)}',1)"${idx === total - 1 ? ' disabled' : ''} aria-label="Move down">▼</button>
        </div>` : '';

    const actHtml = isPayload
      ? '<span class="play-payload-tag">With Porter</span>'
      : `<button class="play-act-btn${actDone ? ' play-done' : ''}" onclick="App.playToggleActivation('${escAttr(bg.id)}')">${actDone ? '✓ Activated' : 'Activate'}</button>`;

    const bodyHtml = collapsed ? miniHtml : `
      <div class="play-spike-row">
        <span class="play-spike-label">Spikes</span>
        <span class="play-spike-sig">${spikes ? `+${spikes * 3}" Sig` : ''}</span>
        ${spikeCtrl}
      </div>
      ${isPayload
        ? `<div class="play-payload-note">${esc(PAYLOAD_ACTIVATION_NOTE)}</div>`
        : `<div class="play-orders-row">${orderChips}</div>`}
      <div class="play-ships">${shipsHtml}</div>`;

    return `<div class="play-bg-card play-ton-card-${tonCode}${actDone ? ' play-activated' : ''}${collapsed ? ' play-bg-collapsed' : ''}${isPayload ? ' play-bg-payload' : ''}">
      <div class="play-bg-header">
        ${reorderHtml}
        <button class="play-collapse-btn" onclick="App.playToggleCollapse('${escAttr(bg.id)}')" aria-expanded="${!collapsed}" aria-label="${collapsed ? 'Expand' : 'Collapse'} group">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="transform:rotate(${collapsed ? -90 : 0}deg)"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        <span class="play-ton-badge play-ton-${tonCode}">${tonLabels[tonCode] || tonCode}</span>
        <span class="play-bg-name">${esc(bg.name || 'Unnamed battlegroup')}${admiralStr}</span>
        ${actHtml}
      </div>
      ${bodyHtml}
    </div>`;
  }

  const PAYLOAD_ACTIVATION_NOTE = 'Payload Ships do not activate on their own. They detach and activate as part of their Porter\'s activation, and always follow General Quarters.';

  // What an active Order allows a ship to fire this activation (rulebook 2.3.1).
  // Returns null for the "Standard"/unset default (no restriction shown). canFire
  // decides whether a given weapon row is greyed out; tone drives the note colour.
  function playOrderWeaponRule(order, n) {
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

  // Build a name -> description lookup from a ship's OWN special rules (and any
  // loadout-option rules). Many weapon specials name a ship-specific rule whose
  // text lives on the ship (e.g. "Advanced Artillery", "Bombardment Spine",
  // "Explosive") rather than in the shared glossary, so the weapon-chip lookup
  // can fall back to this. Keyed case-insensitively.
  function playLocalRuleMap(db, ship) {
    const map = {};
    const add = arr => (Array.isArray(arr) ? arr : []).forEach(r => {
      if (!r) return;
      const name = typeof r === 'string' ? r : r.name;
      const desc = typeof r === 'string' ? '' : (r.description || '');
      if (name && desc) map[name.toLowerCase()] = { description: desc, page: (r && r.page) || '' };
    });
    // specialRuleDetails is where the built ship DB keeps rule objects with text —
    // `specialRules` only ever exists on a Space Station, and `features` on a ship
    // never existed at all, so this map was always empty. Loadout options grant
    // rules by NAME (`gainRules`), which carry no local text; those resolve through
    // the shared glossary in the caller.
    if (db) add(db.specialRuleDetails);
    return map;
  }

  // Split a weapon/launch "special" string into individually tappable rule chips.
  // localRules (optional) is a name->{description} map of the ship's own rules,
  // tried when the shared glossary has no entry for a keyword.
  function playSpecialChips(str, localRules) {
    const parts = String(str || '').split(',').map(x => x.trim()).filter(x => x && x !== '-');
    if (!parts.length) return '<span class="play-wt-rule-none">-</span>';
    return parts.map(p => {
      const full = lookupRuleFull(p) || (localRules && localRules[p.toLowerCase()]);
      if (full && full.description) {
        return `<span class="play-wt-rule" data-rule-desc="${escAttr(full.description)}" onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">${esc(p)}</span>`;
      }
      return `<span class="play-wt-rule-plain">${esc(p)}</span>`;
    }).join(' ');
  }

  // Order chips: tap to set the order, hold (~400ms) to preview its rules without
  // changing the selection. Pointer events so touch + mouse share one path; a move
  // past 10px cancels (it was a scroll, not a press).
  let _orderPress = null;
  function playOrderDown(ev, bgId, order) {
    const chip = ev.currentTarget;
    _orderPress = { bgId, order, held: false, x: ev.clientX, y: ev.clientY, chip };
    _orderPress.timer = setTimeout(() => {
      if (!_orderPress) return;
      _orderPress.held = true;
      showRuleTooltip({ stopPropagation() {} }, chip);
    }, 400);
  }
  function playOrderMove(ev) {
    if (!_orderPress) return;
    if (Math.abs(ev.clientX - _orderPress.x) > 10 || Math.abs(ev.clientY - _orderPress.y) > 10) {
      clearTimeout(_orderPress.timer); _orderPress = null;
    }
  }
  function playOrderUp(ev, bgId, order) {
    if (!_orderPress) return;
    clearTimeout(_orderPress.timer);
    const held = _orderPress.held;
    _orderPress = null;
    if (held) return;              // long-press already showed the rules; don't set
    playSetOrder(bgId, order);     // tap: set the order and re-render
  }
  function playOrderCancel() {
    if (_orderPress) { clearTimeout(_orderPress.timer); _orderPress = null; }
  }

  function renderPlayShip(ship, faction, flagshipName, order) {
    const db = findShipInDB(faction, ship.groupCategory, ship.shipKey);
    if (!db) return '';
    const eff = effectiveStats(db, ship, faction);
    const s = eff.stats;
    const isCapital = PLAY_CAPITAL.has(playTonCode(db.tonnage) || CAT_TON_CODE[ship.groupCategory] || 'M');
    const ss = playState.ships[ship.id] || { cur: parseInt(s.hull) || 1, fire: 0 };
    const hullMax = parseInt(s.hull) || 1;
    const cur = Math.max(0, Math.min(hullMax, ss.cur));
    const dmgTaken = hullMax - cur;
    // Rulebook 7.3.6: crippled when damage reduces a Capital Ship to BELOW half its
    // starting Hull. cripThresh is the highest Hull value that still counts as crippled
    // (Hull 8 -> 3, Hull 9 -> 4). Being crippled triggers one 2D6 Crippling Effect roll;
    // it does NOT modify the ship's weapon profiles.
    const cripThresh = Math.ceil(hullMax / 2) - 1;
    const isCrippled = isCapital && cur > 0 && cur <= cripThresh;
    const isDestroyed = cur === 0;

    // Ship name: flagship override shows the famous admiral's ship name, then class in muted text.
    const nameHtml = flagshipName
      ? `${esc(flagshipName)} <span class="play-ship-class">${esc(db.name)}</span>`
      : esc(db.name);

    // Hull pips (up to 20): empty = healthy, filled = hit taken. Fill left→right as damage accumulates.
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

    // Compact stat line, each cell led by its icon from the shared icon language.
    const statCells = [
      { k: 'thrust', l: 'Thrust' }, { k: 'scan', l: 'Scan' }, { k: 'sig', l: 'Sig' },
      { k: 'es', l: 'ES' }, { k: 'ks', l: 'KS' }, { k: 'bs', l: 'BS' }
    ].filter(c => s[c.k] && s[c.k] !== '-' && s[c.k] !== '--').map(c => {
      const meta = STAT_META[c.k] || {};
      const cls = meta.cssClass ? ' ' + meta.cssClass : '';
      return `<div class="play-stat${cls}" title="${escAttr(meta.title || c.l)}">${STAT_ICONS[c.k] ? `<span class="play-stat-icon">${STAT_ICONS[c.k]}</span>` : ''}<span class="play-stat-val">${esc(String(s[c.k]))}</span><span class="play-stat-lbl">${c.l}</span></div>`;
    }).join('');

    // Effective weapons (base + selected loadout).
    const wpns = Array.isArray(db.weapons) ? [...db.weapons] : [];
    (Array.isArray(db.loadoutOptions) ? db.loadoutOptions : []).forEach((lo, i) => {
      const sel = (ship.loadouts && ship.loadouts[i] !== undefined) ? ship.loadouts[i] : 0;
      const opt = lo.options && lo.options[sel];
      if (opt && Array.isArray(opt.weapons)) wpns.push(...opt.weapons);
    });

    // Ship's own rules, so a weapon/launch special that names a ship-specific
    // rule (Advanced Artillery, Bombardment Spine, Explosive...) is still tappable.
    const localRules = playLocalRuleMap(db, ship);

    let weaponsHtml = '';
    if (wpns.length) {
      const fireRule = isDestroyed ? null : playOrderWeaponRule(order, wpns.length);
      const rows = wpns.map(w => {
        const canFire = !fireRule || fireRule.canFire(w);
        const attRaw = parseInt(w.attack || w.att || 0);
        const attDisplay = attRaw || '-';
        const dmgType = w.type || w.t || '';
        const dmg = w.damage || w.dmg || '-';
        const arc = w.arc || '';
        const arcCell = ARC_ICONS[arc]
          ? `<span class="play-arc-ico" title="${escAttr(ARC_LABELS[arc] || arc)}">${ARC_ICONS[arc]}<span class="play-arc-lbl">${esc(arc)}</span></span>`
          : esc(arc || '-');
        return `<tr class="${canFire ? '' : 'play-wt-off'}">
          <td class="play-wt-name">${esc(w.name)}</td>
          <td class="play-wt-arc">${arcCell}</td>
          <td class="play-wt-num">${attDisplay}</td>
          <td class="play-wt-num">${esc(w.lock || w.lk || '-')}</td>
          <td class="play-wt-num play-dmg-${dmgType}">${esc(String(dmg))}${dmgType ? `<span style="font-size:9px;opacity:.7">${dmgType}</span>` : ''}</td>
          <td class="play-wt-special">${playSpecialChips(w.special || w.sp, localRules)}</td>
        </tr>`;
      }).join('');
      const noteHtml = fireRule ? `<div class="play-order-note play-order-note-${fireRule.tone}">${esc(fireRule.note)}</div>` : '';
      weaponsHtml = `${noteHtml}<div class="play-weapons-wrap"><table class="play-weapons">
        <thead><tr><th>Weapon</th><th>Arc</th><th>Att</th><th>Lk</th><th>Dmg</th><th>Special</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
    }

    // Launch assets, as the same full stat table the ship card shows (Launch / Load /
    // Range / Thrust / Att / Lock / Dmg / Special) - the old row gave only a name and a
    // launch value, so fighter, bomber and torpedo profiles meant leaving the game sheet
    // to look them up. renderLaunchTable also picks up bays granted by the selected
    // loadout and systems, which that row missed entirely. Max Thrust and Damage Control
    // forbid launching, so the block greys out with a note under those orders.
    const launchTable = renderLaunchTable(faction, db, ship);
    let launchHtml = '';
    if (launchTable) {
      const canLaunch = !isDestroyed && order !== 'Max Thrust' && order !== 'Damage Control';
      const offNote = canLaunch ? '' : `<div class="play-launch-off-note">Cannot launch (${esc(order)})</div>`;
      launchHtml = `<div class="play-launch-block${canLaunch ? '' : ' play-launch-off'}">${offNote}${launchTable}</div>`;
    }

    // Special rules — clickable chips. The built ship DB stores these as
    // `special_rules` (names) with the text in `specialRuleDetails`; this used to
    // read `specialRules`, which only Space Stations have, so no ship ever showed
    // a rule chip here. Rules granted by the selected loadout (a Faust's Cloaking
    // Keel gives Stealth and Cloak-2) are named on the option and join the list.
    const rules = [
      ...(db.special_rules || (db.specialRuleDetails || []).map(r => r && r.name)),
      ...loadoutGainedRuleNames(db, ship)
    ].map(r => (typeof r === 'string' ? r : r && r.name)).filter(Boolean);
    let rulesHtml = '';
    if (rules.length) {
      const seenRule = new Set();
      const chips = rules.filter(r => !seenRule.has(r) && seenRule.add(r)).map(rname => {
        // Ship-specific rules (Advanced Artillery, Bombardment Spine) carry their
        // text on the ship rather than in the shared glossary — check both.
        const fullRule = lookupRuleFull(rname) || localRules[rname.toLowerCase()];
        if (fullRule && fullRule.description) {
          return `<span class="play-rule-chip has-tooltip" data-rule-desc="${escAttr(fullRule.description)}" onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">${esc(rname)}</span>`;
        }
        return `<span class="play-rule-chip">${esc(rname)}</span>`;
      }).join('');
      rulesHtml = `<div class="play-status-tokens">${chips}</div>`;
    }

    // Crippling effects — Capital Ships only, tucked behind a "Crippled" toggle
    // next to the HP pill so a healthy ship isn't cluttered with trackers. The
    // toggle glows red once the ship is actually crippled, and carries a dot when
    // effects are tracked while the panel is collapsed (so nothing is forgotten).
    const cripOpen = !!ss.cripOpen;
    const hasActiveCrip = isCapital && CRIP_EFFECTS.some(e => e.stackable ? (ss[e.key] || 0) > 0 : !!ss[e.key]);
    let cripToggle = '';
    if (isCapital && !isDestroyed) {
      cripToggle = `<button class="play-crip-toggle${isCrippled ? ' play-crip-toggle-crip' : ''}${cripOpen ? ' play-crip-toggle-open' : ''}" onclick="App.playToggleCripPanel('${escAttr(ship.id)}')" aria-expanded="${cripOpen}" title="Crippling effects">Crippled${hasActiveCrip && !cripOpen ? '<span class="play-crip-toggle-dot"></span>' : ''}</button>`;
    }
    let cripHtml = '';
    if (isCapital && cripOpen) {
      const effs = CRIP_EFFECTS.map(ef => {
        if (ef.stackable) {
          const count = ss[ef.key] || 0;
          return `<div class="play-crip-counter${count ? ' play-crip-on play-crip-' + ef.color : ''}">
            <button class="play-crip-adj" onclick="App.playCripChange('${escAttr(ship.id)}','${ef.key}',-1)">&minus;</button>
            <span class="play-crip-icon">${ef.icon}</span>
            <span class="play-crip-badge-lbl">${esc(ef.label)}</span>
            <span class="play-crip-count">${count}</span>
            <button class="play-crip-adj" onclick="App.playCripChange('${escAttr(ship.id)}','${ef.key}',1)">+</button>
          </div>`;
        }
        const on = !!ss[ef.key];
        return `<button class="play-crip-tok${on ? ' play-crip-on play-crip-' + ef.color : ''}" onclick="App.playCripToggle('${escAttr(ship.id)}','${ef.key}')" title="${escAttr(ef.title)}">
          <span class="play-crip-icon">${ef.icon}</span>
          <span class="play-crip-badge-lbl">${esc(ef.label)}</span>
        </button>`;
      }).join('');
      cripHtml = `<div class="play-crip-row">${effs}</div>`;
    }

    // Corruptor counter (Bioficer ships).
    const hasCorruptor = rules.some(r => /corruptor/i.test(r)) || /corruptor/i.test(s.special || '');
    let corruptorHtml = '';
    if (hasCorruptor) {
      const cc = ss.corruptor || 0;
      corruptorHtml = `<div class="play-status-tokens"><div class="play-corruptor-ctrl">
        <button class="play-corruptor-btn" onclick="App.playCorruptorChange('${escAttr(ship.id)}',-1)">&minus;</button>
        <span class="play-corruptor-label">Corruptor &times;${cc}</span>
        <button class="play-corruptor-btn" onclick="App.playCorruptorChange('${escAttr(ship.id)}',1)">+</button>
      </div></div>`;
    }

    return `<div class="play-ship${isDestroyed ? ' play-ship-destroyed' : ''}">
      <div class="play-ship-nameline">
        <span class="play-ship-name">${nameHtml}</span>
      </div>
      <div class="play-hull-row">
        <div class="play-hull-pips">${hullPipHtml}${hullNum}</div>
        <div class="play-hull-dmg">
          <button class="play-hull-minus" onclick="App.playHullChange('${escAttr(ship.id)}',-1)" title="Take 1 damage">&minus;</button>
          <span class="play-hull-dmg-lbl">HP</span>
          <button class="play-hull-plus" onclick="App.playHullChange('${escAttr(ship.id)}',1)" title="Repair 1 hull">+</button>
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

  function playChangeRound(delta) {
    if (!playState) return;
    playState.round = Math.max(1, Math.min(6, playState.round + delta));
    savePlayState(); renderPlayMode();
  }
  // End Round closes the round: every Group may activate again and the counter
  // moves on (issue #11: it used to clear activations and leave the round where it was).
  // Round 6 is the last, so it stays there.
  function playEndRound() {
    if (!playState) return;
    Object.values(playState.battlegroups).forEach(b => { b.activated = false; });
    playState.round = Math.min(6, (playState.round || 1) + 1);
    savePlayState(); renderPlayMode();
  }
  function playChangeVP(delta) {
    if (!playState) return;
    playState.vp = Math.max(0, (playState.vp || 0) + delta);
    savePlayState(); renderPlayMode();
  }
  function playChangeOppVP(delta) {
    if (!playState) return;
    playState.oppVp = Math.max(0, (playState.oppVp || 0) + delta);
    savePlayState(); renderPlayMode();
  }
  function playSetOrderAndShow(event, bgId, order) {
    playSetOrder(bgId, order);
    showRuleTooltip(event, event.currentTarget);
  }
  // The Spike counter is one token that fills from the bottom, a band per Spike,
  // matching the physical counter. Click the token to add a Spike, the minus to take
  // one back; 4 is the app's ceiling, so the + greys out there.
  function playSpikeCtrl(bgId, spikes) {
    const id = escAttr(bgId);
    const art = tokenImg('spike-' + Math.max(1, Math.min(4, spikes)), 'play-spike-art');
    return `<div class="play-spike-ctrl">
      <button class="play-spike-btn" onclick="App.playSpikeChange('${id}',-1)"${spikes ? '' : ' disabled'} title="Remove a Spike">&minus;</button>
      <button class="play-spike-token${spikes ? '' : ' play-spike-none'}" onclick="App.playSpikeChange('${id}',1)" title="${spikes} Spike${spikes === 1 ? '' : 's'} (+${spikes * 3}&quot; Sig). Click to add one">
        ${art}<span class="play-spike-count">${spikes}</span>
      </button>
      <button class="play-spike-btn" onclick="App.playSpikeChange('${id}',1)"${spikes >= 4 ? ' disabled' : ''} title="Add a Spike (+3&quot; Sig)">+</button>
    </div>`;
  }
  function playSpikeChange(bgId, delta) {
    if (!playState) return;
    const bg = playState.battlegroups[bgId] || (playState.battlegroups[bgId] = { order: 'Standard', activated: false, spikes: 0 });
    bg.spikes = Math.max(0, Math.min(4, (bg.spikes || 0) + delta));
    savePlayState(); renderPlayMode();
  }
  function playSetOrder(bgId, order) {
    if (!playState) return;
    if (!playState.battlegroups[bgId]) playState.battlegroups[bgId] = { order: 'Standard', activated: false, spikes: 0 };
    playState.battlegroups[bgId].order = order;
    savePlayState(); renderPlayMode();
  }
  function playToggleActivation(bgId) {
    if (!playState) return;
    if (!playState.battlegroups[bgId]) playState.battlegroups[bgId] = { order: 'Standard', activated: false, spikes: 0 };
    playState.battlegroups[bgId].activated = !playState.battlegroups[bgId].activated;
    savePlayState(); renderPlayMode();
  }
  function playHullChange(shipId, delta) {
    if (!playState) return;
    const ss = playState.ships[shipId];
    if (!ss) return;
    // Must walk every group on the table, flagships included — a group this misses
    // keeps hullMax at 1, which silently clamps the ship to 1 Hull.
    let hullMax = 1;
    if (playFleet) {
      outer: for (const bg of playAllGroups(playFleet)) {
        for (const ship of (bg.ships || [])) {
          if (ship.id === shipId) {
            const db = findShipInDB(playFleet.faction, ship.groupCategory, ship.shipKey);
            if (db) hullMax = parseInt(effectiveStats(db, ship, playFleet.faction).stats.hull) || 1;
            break outer;
          }
        }
      }
    }
    ss.cur = Math.max(0, Math.min(hullMax, ss.cur + delta));
    savePlayState(); renderPlayMode();
  }
  function playCripChange(shipId, key, delta) {
    if (!playState || !playState.ships[shipId]) return;
    const ss = playState.ships[shipId];
    ss[key] = Math.max(0, (ss[key] || 0) + delta);
    savePlayState(); renderPlayMode();
  }
  function playCripToggle(shipId, key) {
    if (!playState || !playState.ships[shipId]) return;
    playState.ships[shipId][key] = !playState.ships[shipId][key];
    savePlayState(); renderPlayMode();
  }
  function playToggleCripPanel(shipId) {
    if (!playState || !playState.ships[shipId]) return;
    playState.ships[shipId].cripOpen = !playState.ships[shipId].cripOpen;
    savePlayState(); renderPlayMode();
  }
  // Legacy shims kept so any bookmarked links / old saves don't break.
  function playToggleFire(shipId) { playCripChange(shipId, 'fire', playState?.ships[shipId]?.fire ? -1 : 1); }
  function playTogglePower(shipId) { playCripToggle(shipId, 'weaponsOff'); }
  function playCorruptorChange(shipId, delta) {
    if (!playState || !playState.ships[shipId]) return;
    const ss = playState.ships[shipId];
    ss.corruptor = Math.max(0, (ss.corruptor || 0) + delta);
    savePlayState(); renderPlayMode();
  }

  // ── Settings ──
  // Curated "What's New" log. TTCombat doesn't publish an official changelog, so
  // this is the maintainer's best-effort interpretation of edition changes plus
  // the builder's own feature history. Newest first.
  const CHANGELOG = [
    { date: '2026-12-09', title: 'Fewer lines', items: [
      'Play mode cards drop the lines under the name, Spikes and orders, and the box around the weapons and launch tables.',
      'The phone ship screen and Interactive Rules section headings lose their extra underlines; space separates them now.'
    ] },
    { date: '2026-12-09', title: 'TTCombat FAQ in Interactive Rules', items: [
      'Interactive Rules: a new FAQ section after chapter 14 holds the 21 answers TTCombat added in FAQ v1.4 that the rulebook and cards don’t already give.',
      'Left out: answers from earlier FAQ editions, ones TTCombat has struck through, 12 the rulebook or a card already gives, and 7 the 2.4.1 rulebook now contradicts.'
    ] },
    { date: '2026-12-09', title: 'End Round, objectives in Play mode, Overcharge in the side calculator', items: [
      'Play mode: End Round moves the round counter on, up to 6. It used to clear the activations and leave the round where it was.',
      'Play mode: your two Secondary Objectives sit above the Groups, in full. Click the bar to fold them down to their names.',
      'Calculator: a weapon with Overcharge has an Overcharging tick in the builder\u2019s side calculator, which doubles its Damage. Sustained Fire weapons get a Sustaining tick the same way.'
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
    { date: '2026-11-15', title: 'Civilian Ships in Collection, and a flagship that counts', items: [
      'Collection has a Civilian Ships tab for the mercenary and civilian ships any fleet can take, so you count them once instead of under every faction. Counts you already recorded move across.',
      'A famous admiral picked on a phone now counts its flagship toward Heavy points here too. An Agency fleet could go over the Heavy limit by the Bastion’s 225 points.',
      'A flagship sits in its own weight class in the fleet overview, and that class adds it to its group count and points.',
      'The Nephilim and Raum lore no longer start with the tail of their ship names.'
    ] },
    { date: '2026-11-15', title: 'Imminent, Backline and Staggered in the Mission Maker', items: [
      'The Mission Maker can pick Imminent, Backline or Staggered as the Approach, the three deployment types from Scenario Expansion 1. Every player uses the one you pick, and it reads as round by round steps. Random still rolls the rulebook table.'
    ] },
    { date: '2026-11-08', title: 'Admiral abilities in Play mode, and photos of your models', items: [
      'AP per turn counts only your highest-level Admiral (rulebook 4.2.1). With two Admirals it added their Levels together. Thanks to RidelasTyren for spotting it.',
      'Play mode has an Abilities button with every Ability your fleet can use: your Admirals’ own and their picks, then ship rules and the Core Abilities. Clicking an Admiral’s name on a group opens it too. Thanks to RazorWing for asking.',
      'Add a photo of your own model to any ship in Collection with the camera button. It replaces the ship art there and on the printed sheet, so the sheet lines up with the models on the table. Photos stay in the browser you add them in.',
      'Long ship names on Collection cards show in full. Washington Supercarrier and London Dreadnought were cut off.'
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
      'A ship’s chosen Deployable Feature now prints its own rules and spells out its specials, such as Aegis-4, under the feature on the printed sheet.',
      'A feature’s torpedoes join the launch asset table at the top of the sheet. The Torpedo Platform’s Medium Torpedo prints with its full stats.',
      'A ship carrying two features prints a line for each, and a feature’s own Calibre and Critical text no longer prints beside the rulebook’s.',
      'The feature and its rules close the ship’s card. A ship that already has Aegis explains it once when it carries an Aegis Platform.',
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
    { date: '2026-10-30', title: 'Unit Reference: Civilian Ships tab', items: [
      'Civilian and mercenary ships that any fleet can take now have their own Civilian Ships tab after Resistance, instead of repeating in every faction.',
      'The Palatine Command Barge and the Kalium ships stay with their factions.'
    ] },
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
    { date: '2026-09-14', title: 'Famous admirals: flagship, group count and AP', items: [
      'A famous admiral’s flagship counts as a group, so Helena of Asgard’s Pompeius is your third Heavy group and counts against the game size.',
      'A fleet last saved on the phone app no longer loses its famous flagship here, on screen or on the printed sheet.',
      'AP per turn is one plus your Admiral’s Level (rulebook 6.1). It had left out the one.',
    ]},
    { date: '2026-09-13', title: 'No WarLore footer on phones', items: [
      'The big WarLore footer no longer appears on the phone app, or on this app at phone widths. The small credits footer stays.',
    ]},
    { date: '2026-09-13', title: 'Unit Reference card preview', items: [
      'The Unit Reference card on the home screen fades in a picture of the reference on hover, like the other cards.',
    ]},
    { date: '2026-09-13', title: 'Scenario Generator: Location', items: [
      'A rolled scenario can say where the battle is fought: one of 37 orbital places from the Commander Universe lore, from Earth Orbit and the Moon to Styx, the Tlalocan Moons and the Colonies, each with a short account of what happened there.',
      'Pick any place from the list on the scenario, or turn Location off beside Competitive. The place prints with the scenario and travels in its Share Link.',
    ]},
    { date: '2026-09-13', title: 'Scenarios: printouts match the screen', items: [
      'Printed scenarios use the same type as the screen: the scenario name in Roboto Slab capitals, section headings in Roboto Slab, named rules on the gold highlighter (red and blue for each side), bold run-in terms, and body text at 9pt with every other size in the screen’s proportions.',
      'Paper keeps its own rules: labels print black, the players box, Variant button and weapon rule chips print as plain text, and weapon lists and ship stats use banded rows instead of lines.',
      'A rolled scenario from the Scenario Generator prints at an 8pt body so a typical roll stays on one landscape page. A long one continues on a second page with its sections, tables and map kept whole.',
    ]},
    { date: '2026-09-13', title: 'Phone app: Unit Reference', items: [
      'The phone app has the Unit Reference too (Settings, under Interactive Rules), with every ship card and a whole-faction PDF. Unit Reference links open the same ship on a phone.',
    ]},
    { date: '2026-09-13', title: 'Unit Reference: print a whole faction', items: [
      'Print on the Unit Reference opens the print preview with every ship card of that faction, two to a row by weight class: stats, weapons (loadout guns marked with their loadout and price), launch, loadout options, Ship Rules and flagship abilities.',
      'After the cards come the faction’s hardpoint lists, its Deployable Features and the space station armaments, once each, then every rule on the sheet in full. A search or a weight-class filter narrows what prints.',
    ]},
    { date: '2026-09-13', title: 'Unit Reference', items: [
      'A new Unit Reference on the home screen, next to Interactive Rules: every ship each faction fields, faction by faction, grouped Light, Medium, Heavy, Colossal (and Payload for the Bioficers), with the famous admirals’ flagships, the Misc ships and the space stations.',
      'Open any ship for its full ship card: points, stats, weapons, launch table, every loadout option with its guns, the hardpoint list, the Deployable Features a carrier can take, the Ship Rules and the full text of every rule it uses. Search finds ships by name, weapon or rule.',
      'Each faction and each ship has its own link (#units/ucm, #units/ucm/new-york) you can share.',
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
      'The searchable, linked rulebook on the home screen is now called Interactive Rules. Links to the old page still open it.',
    ]},
    { date: '2026-09-14', title: 'Famous admirals: their flagship counts', items: [
      'A famous admiral’s flagship counts toward the group tally and its weight class, the way it does on the table. A Heavy flagship read as two Heavy groups instead of three, and the fleet looked one group under the cap.',
      'A fleet built or edited on the phone app keeps its flagship here: it is back in the group list and on the printed and exported sheet, instead of vanishing with the admiral left behind.',
      'AP per turn counts the Ability Point you generate anyway, so it reads Admiral’s Level + 1 (rulebook 6.1).',
    ]},
    { date: '2026-09-13', title: 'Print preview: ability names wrap', items: [
      'On a narrow screen the print preview’s Abilities table keeps its rows, so each name wraps beside its AP cost instead of being cut off.',
    ]},
    { date: '2026-09-13', title: 'Nothing scrolls sideways on a narrow window', items: [
      'The builder, ship picker, admiral and station pickers, play mode, print preview, Interactive Rules, the scenario list and the faction quick references all fit a narrow screen instead of scrolling sideways.',
    ]},
    { date: '2026-09-13', title: 'Phone app: nothing scrolls sideways', items: [
      'On the phone app the ship picker filters and Collection faction tabs wrap onto more lines, and Interactive Rules tables fit the screen.',
    ]},
    { date: '2026-09-13', title: 'Phone app: credits stay in view', items: [
      'On the phone app’s fleet list the credits line rides just above the Create Fleet bar, and settles above the WarLore footer when you reach it.',
    ]},
    { date: '2026-09-13', title: 'WarLore footer on the phone app', items: [
      'The phone app’s fleet list ends with the WarLore footer too. It does not appear on any other phone screen.',
    ]},
    { date: '2026-09-13', title: 'Fuller printed pages, rulebook section numbers', items: [
      'Cards print two columns that fill each page: groups run down the left column then the right, the two kept even, and a later group of the same weight class fills a gap at the bottom of a page. No more space beside a tall card or a blank half page before a break. The preview shows the same page breaks.',
      'Rules on the printed sheet end with their rulebook section number in small grey type (Aegis-X 14.1.1, Penetrator 14.2.24) in place of a page number after the name. Rules that are only in a faction’s stats have no rulebook section and show none.',
      'The credits footer stays at the bottom of the screen as you scroll, and settles above the WarLore footer when you reach it.',
    ]},
    { date: '2026-09-13', title: 'Printed Abilities table: group names down the side', items: [
      'Each group in the printed Abilities table (your admiral’s, Core Abilities) is named down the left edge beside its own rows, with a rule between groups, instead of a grey heading row. The table no longer has an Abilities title above it.',
    ]},
    { date: '2026-09-13', title: 'Crit values on every printed sheet', items: [
      'The crit value (2 over Lock, for weapons whose rules use criticals) now prints in the Table layout too. It was only on Cards and Big cards.',
      'Launch assets show their crit value, on screen and on the sheet, when the asset or its bay has a rule that uses criticals, such as Penetrator torpedoes.',
      'Printing from the phone app now shows crit values on weapons and launch assets.',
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
    { date: '2026-09-12', title: 'Fleets open again', items: [
      'Opening a fleet had stopped showing the builder: the fleet list stayed on screen. Fixed.',
    ]},
    { date: '2026-09-12', title: 'Lore: hull length and displacement', items: [
      'The Armstrong Destroyer, Aldrin Colony Ship, Collins Support Carrier, Helium Voidflyer, Harpocrates Guerrilla Lighter, Hiruko Boarding Cutter, Seneca Detonator, Newton Kill-Sat, Galileo Orbital Telescope and Pungari Thresher Hive Ship show their Length and Displacement under their lore, and the Pungari its Beam and Height too.',
    ]},
    { date: '2026-09-12', title: 'Interactive Rules: four tables put back together', items: [
      'Four rulebook tables that had come through as loose lines are proper tables again: the Tonnage restrictions, the core Ability costs, the Game Round phases, and the Battalion deployment targets. Same words as the book, in their grid.',
    ]},
    { date: '2026-09-12', title: 'Print: every Ability you can use', items: [
      'The printed Abilities table lists everything your fleet can use: each admiral’s own Abilities and chosen picks, Command Abilities from ships like the Rotterdam and Venice, ship Abilities like Fully Fuelled and Battalion Support, and the Core Abilities.',
      'While an admiral still has picks to make, the rest of its Abilities Table prints with tick boxes.',
      'Core Abilities print even without an admiral, and their text now matches the rulebook word for word.',
      'The print preview has an Abilities switch, and Abilities keep their full text when Rules text is off.',
      'A group of identical ships prints as one card, with its name, weight class, points and hull number said once.',
      'In Cards the picture, stats and hull boxes sit side by side, stat numbers are bigger, and all the text on the sheet is black.',
      'No divider lines, left bars, dashed page lines or clickable chips on the print sheet.',
      'Cards always print in two columns. The one-column option is gone: Big cards already covers a single wide card per ship.',
      'Five Famous Admiral bonuses missing from the ship cards were added from the official stats: Cull the Weak (Helena of Asgard), Doomed (Enslaver), Death Mistress (Baba Yaga), Godray Lightvice (Atom) and Twins (Twins of Aaru).',
    ]},
    { date: '2026-09-12', title: 'Print: clear controls and a complete sheet', items: [
      'The print preview has plain controls: Layout (Cards, Big cards, Table, Text list), Columns, Paper, Colour, Rules text and Secondary objectives. Options that don’t apply to a layout aren’t shown.',
      'Paper is a real setting: A4 or Letter sets the printed page size and the page count.',
      'Famous flagships print as full ship cards, with hull boxes (two tracks for the Twins of Aaru), launch, refit and rules.',
      'Space stations print their chosen armaments and upgrades, and every rule in full.',
      'Big cards show the Refit line again, and with Rules text off every card still names its rules.',
      'The Table layout prints systems, deployable features and refits.',
      'Dark mode no longer turns text pale on the printout, and printing from a screen with no fleet open prints that screen instead of an old fleet.',
      'A shared fleet link can no longer put markup or script onto the print sheet.',
      'Keywords like Fusillade-2 no longer split across lines, and faint labels are darker.',
    ]},
    { date: '2026-09-11', title: 'Interactive Rules: a centred read, and the Dropsite icons', items: [
      'The rulebook now reads as a centred column down the middle of the page, with the chapter list out in the left margin.',
      'The Dropsites table shows each type’s icon, the S, M and L station discs and the city blocks, lifted from the rulebook page.',
    ]},
    { date: '2026-09-11', title: 'Scenarios: every published scenario, and a separate generator', items: [
      'A Scenarios page lists every published Dropfleet scenario by book. Open one to see its map with every rule it names explained word for word, and keep score with the round and VP tracker.',
      'Hover or tap a station, city, Feature, Large Object or named Civilian ship on a scenario map to see its stats. The rulebook’s six small maps are redrawn crisp.',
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
      'Hover or tap a Micrometeor Cloud, Dense Debris Field, Planetary Ring or Large Object, on a map or in the scenery text, to read its rules. That text is now the rulebook’s own, word for word: Large Objects had been reworded, and bold the book does not print had been added.',
      'Orbital Support’s map shows the Medium Space Station with its Military Outposts. Turn its Variant on and they become Hangars on the map, stats included.',
    ]},
    { date: '2026-09-11', title: 'Interactive Rules: the whole rulebook, on one page', items: [
      'Interactive Rules now carries the entire Dropfleet Commander rulebook, verbatim, not just a legend and a glossary. Every chapter, section and table is there to read in the app.',
      'A chapter list runs down the left, the way a style guide reads. Pick a chapter to jump to it; the list follows you as you scroll.',
      'Chapter 1 opens with the example ship card from page 5 and the legend that names every stat, arc, damage type and tonnage letter on it.',
      'The book’s diagrams are in too: Base Contact, Coherency, the weapon Arcs, Move and the Explosion chain, each sitting with the rule it illustrates.',
      'The Tokens section now explains the Launch assets too, Fighters, Bombers, Fire Ships, Torpedoes, Mines and Battalions, plus the Activation and Pass tokens, each with the real counter beside it.',
      'It cross-links like the book does. Every section number, rule name and keyword in the text is a link to where it is defined, and the Back button takes you straight back to where you were reading.',
    ]},
    { date: '2026-09-09', title: 'Interactive Rules: the tokens, as they look on the table', items: [
      'Interactive Rules has a new Tokens section showing every counter off the official downloadable token sheet: Spikes, the six Crippling Effects, the Atmosphere marker, and the Dropsite Features and City.',
      'Each Crippling Effect shows the 2D6 result that causes it, so you can read the whole table off the pictures.',
      'They are the real tokens, traced as vector from the official sheet, so they are the same shapes sitting in front of you.',
    ]},
    { date: '2026-09-01', title: 'Interactive Rules: a searchable special-rules reference', items: [
      'A new Interactive Rules tool on the home screen. It opens a Card Breakdown legend, what every stat, arc, damage type and tonnage letter on a ship card means, and a searchable list of every special rule, each with its rulebook page.',
      'Type in the search box to filter the rules instantly, or use the numbered section jumps at the top.',
      'For the full rules, each section links straight to the official Dropfleet Commander rulebook, a free download from TTCombat.',
    ]},
    { date: '2026-09-01', title: 'Sign in with Google', items: [
      'You can now sign in with Google instead of carrying a six-word Sync Token between devices. Sign in on your computer, sign in with the same account on your phone, and your fleets are there. Nothing to type, nothing to copy.',
      'The Sync Token has not gone anywhere. It is still there under the sign-in button, for anyone who wants sync without an account, and every token already in use keeps working exactly as before.',
      'If you had a token before signing in, the panel offers to bring those fleets into your account. It combines the two lists the same way entering a token always has, so nothing is overwritten. The token itself is left alone, so another device still holding it carries on.',
      'Signing out leaves every fleet on the device and leaves your online copy alone, so signing back in picks up where you left off.',
    ]},
    { date: '2026-08-31', title: 'Printing, Command Ship AP, and finding the Sync Token', items: [
      'Printing from anywhere other than the Print button in the app sent a blank sheet. The print stylesheet hides every part of the page except the sheet it builds, and the File > Print in your browser, a Ctrl+P the app did not catch, or a Share > Print on a phone never asked it to build one. The sheet is now built for whoever starts the print. Ctrl+P inside Print Preview prints as well, instead of rebuilding the preview, and the sheet is no longer torn down before slower browsers have finished rendering it.',
      'Command Ship-X now raises the Level of the admiral aboard that hull, which is what the rule says: "Increase the Level of any Admiral assigned to this Ship by X." The bonus follows the Aboard assignment, so a second admiral on a second Command Ship earns their own, and a famous admiral finally gets it: Magellan flies a Command Ship-2 Coloniser and had been showing Level 3 instead of 5. The fleet card, Play Mode and the printed sheet all show the raised Level and where it came from.',
      'Sync now has a button on the fleet list beside Import and New Fleet. It was only behind the Settings gear, which is not where you look on a fresh device with a Sync Token in hand. The field you paste the token into is labelled "Enter a Sync Token from another device" rather than "Already have one?".',
      'New Mombasa lore said two light torpedoes; its ship card carries one Medium Torpedo. The lore now matches the card.',
    ]},
    { date: '2026-08-30', title: 'Fleet totals pinned to the top of the list', items: [
      'The points total, Groups used against the cap, and a per-weight-class count (Light, Medium, Heavy, Colossal) now sit in a bar pinned to the top of the fleet, so they stay in view as you scroll through your groups.',
      'Colossal shows against its limit and the tally turns red if you go over a cap.',
      'The numbers are the same ones the tracker and composition bar already use, so nothing drifts between them.',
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
    { date: '2026-08-15', title: 'Famous admirals\' flagships are proper hero units now', items: [
      'Reported by LeoDrael: with a named admiral in the fleet, their ship never appeared in the Play Mode ship list. It does now — as its own Group, with hull tracking, spikes, orders and an Activate button like any other, counted in the activation tally and the pass-token maths.',
      'Pulling on that thread found the reason. The app had been treating a famous admiral as "a line ship with a character aboard", when a flagship is really its own hero unit. 22 of the 24 differ from the class they are named after: Typhoon Vasquez\'s Heavy Cruiser is 75 points as a line ship and 113 as hers, with better Scan and both saves and two special rules the line ship has never had. Flagships are now built exactly like every other ship in the game, from their own profile, so their real stats show up everywhere the app shows a ship.',
      'The clearest symptom: six flagships were displaying their namesake\'s upgrade rules as their own. Agency offered a Torpedo Upgrade, Baba Yaga a Cloaking Keel, Mergen a Drive Augmentation — none of which those hero units can buy. Typhoon Vasquez and Magellan were told they "must take five/eight options from the Systems list" when their profiles offer no systems at all. All six now show only their own rules.',
      'Ship special rules were missing from every ship card in Play Mode, not just flagships — the screen was reading a field that ships do not have, so the rules row was always empty. Rules are back, tappable for their full text, including ones granted by a loadout you picked (a Faust with the Cloaking Keel now shows Stealth and Cloak-2).',
      'A flagship could not be repaired in Play Mode. Damage went in, but the healing button clamped it to 1 Hull, because the code looked for the ship among your battlegroups and a flagship is not in there.',
      'Sharing a fleet quietly dropped the flagship\'s loadout choice while still charging for it, so Havelock arrived at the other end with the standard drive at the refit\'s price. The printed sheet had the same blind spot, printing his base Thrust of 6" next to the 9" the app showed. Both now carry the choice, and so does mobile, which was discarding it on import even though it cannot pick one itself.',
      'Thirteen flagships carry no tonnage of their own, which showed a Dreadnought as Medium and denied it a crippling tracker. They read from their weight class now: the Zenith is Super-Heavy again.',
      'The Twins of Aaru are two Amber Cruisers — 200 points for two 100-point hulls, Group size 2, Hull 9 each — and Play Mode gave them a single damage track, so the second ship had nowhere to record hits. They now get one hull track each.',
      'An admiral you assign to one of your own Capital ships was meant to have their name and level on that group\'s header in Play Mode. That had never worked. It does now.',
    ]},
    { date: '2026-08-13', title: 'The app threw you out of your fleet once a minute on Firefox for iOS', items: [
      'Reported by a reader on an iPhone: "every 1-2 minutes it will almost refresh the whole thing, taking me out of the list, clearing and reloading to the list page." It was a loop the app built for itself. Every 60 seconds it asked whether a new version had been published; the answer arrived as a new worker that took over the page immediately, and taking over triggered a reload. On browsers that decide the file has not changed nothing happens and nobody notices. On Firefox for iOS the answer came back "new" nearly every time, so it reloaded once a minute, forever, out of whatever you were building.',
      'On mobile it ran twice over: the page asked for updates once in its own markup and again in the mobile script, so there were two reload handlers and two timers racing on one screen. Mobile is where the report came from.',
      'Nothing reloads the page any more. It was never needed to stay current — the app already fetches its own code and data fresh whenever you are online, so an open tab is running the live version regardless. The version check itself stays, because it is what keeps the offline copy working, but every half hour instead of every minute. On a phone that check is a radio wake-up.',
    ]},
    { date: '2026-08-11', title: 'Add Admiral moved into the fleet overview', items: [
      'The Admiral slot used to live on the left rail. On a narrow screen that rail folds down into a bottom sheet behind a small handle, which put Add Admiral hundreds of pixels below the fold with no ordinary way to scroll to it: on a phone in desktop view it looked as though the app simply had no admirals. It now sits in the middle panel directly above Space Station and scrolls with everything else, at every width.',
      'The Battle Groups and Space Station headings are gone. The Add Group and Add Space Station buttons underneath them already said what they were, and the fleet reads more quietly without the extra rules and labels.',
    ]},
    { date: '2026-08-11', title: 'Dropzone armies were turning up in your fleet list', items: [
      'The Dropzone Commander builder is a page on type37.github.io and so is this one, so a browser treats them as one site and hands them one pile of storage, and both were syncing to the same place under the same name. Turning sync on in either app turned it on in the other, on the same token, and the two games were merged into a single list: armies appeared here as fleets with no ships, and fleets appeared over there as armies with no Groups. Sync carries your list without ever looking inside it, which is exactly why it could not tell one game from the other. That app now has keys and a sync document of its own, so nothing more can cross over. Any armies that already reached your fleet list are removed the first time this app opens, and removed from your synced copy the first time it syncs, so they do not come back on your other devices either. Your token still works and nothing about your fleets changes.',
    ]},
    { date: '2026-08-11', title: 'My Collection comes to mobile', items: [
      'Mobile now has the Collection tracker: record how many of each ship you own, per faction, and the ship picker shows an "in collection" chip plus an In-collection filter. It reads and writes the same saved collection as desktop, so what you record on one shows up on the other.',
    ]},
    { date: '2026-08-11', title: 'Mobile catches up: army-list import, backups, model links', items: [
      'Mobile can now import a New Recruit army list. Paste one into Import and it resolves the faction by ship names, matches loadouts to the weapons listed, and reports anything it could not map rather than importing silently.',
      'Mobile gained "Back up all fleets", which downloads every fleet as one JSON file. Both apps can now restore a backup: pasting the whole file into Import adds its fleets instead of replacing what you already have.',
      'Ship cards on mobile now show their buyable model versions and alternate sculpts, linked to the TTCombat store, on the 19 ships that have them.',
    ]},
    { date: '2026-08-11', title: 'Mobile: Torpedoes and Boarding Pods are separate again', items: [
      'On mobile, a ship card showed one merged "Torpedoes / Boarding Pods" chip. Those are different things: torpedoes attack, boarding pods board. 67 ships read wrongly because of it, including 18 that carry only Boarding Pods yet looked like they could throw torpedoes, and 43 the other way round. Mobile now lists each launch type on its own chip, matching desktop.',
      'Mobile also merged Fighters with Bombers, and Dropships with Drop Pods and Bulk Landers. Those are split too, so the Thebes now correctly reads Boarding Pods, Bulk Landers and Drop Pods.',
      'The Zenith and Zodiac Dreadnoughts claimed a Torpedo launch on mobile that they only get from an optional system. Ships with fixed launches no longer advertise optional extras.',
      'New icons for Bombardment, Group size and Fire Ships. The old Bombardment glyph was near-identical to the "Other launch asset" one, and Group size was two dots that read as an ellipsis.',
      'Mobile\'s footer now links to the Dropzone builder, as desktop\'s does.',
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
      'Settings now has an Offline use section (Offline use... in the menu on mobile). One button downloads every faction, rule and ship image, about 28 MB, so the app works at a table with no signal. Before, only pages you had already opened were saved.',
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
    { date: '2026-07-16', title: 'UCM city mini-maps + Siam namesake', items: [
      'UCM ship lore panels now show a small 90x110px vector map pinpointing each ship\'s namesake city on the globe. The Siam Battlecruiser\'s map highlights the approximate Siamese dominion at its greatest extent in 1805, following the Burmese-Siamese War.',
      'Rewrote the Siam Battlecruiser namesake to explain that "Siam" is an exonym, the internal name Ayutthaya, the Prathet Thai renaming in 1939, the layered meaning of Thai ("free"), and the ethnostate complexity.',
      'Santiago Corvette namesake updated: notes that the Pinochet dictatorship moved the national Congress to Valparaiso in an attempt to decentralise political power.',
    ]},
    { date: '2026-07-16', title: 'Admiral abilities in shared lists', items: [
      'Shared fleet links now show admiral abilities. Innate abilities appear with a gold border; chosen table picks appear below them. Generic admirals (who have no ability table) are unaffected.',
      'Copied army list text now includes abilities as sub-bullets under each admiral line (innate marked "(innate)", chosen picks listed plain).',
    ]},
    { date: '2026-07-15', title: 'Atlas + activation counter', items: [
      'Bioficer admiral Atlas now shows his passive One Upsmanship rule (roll on 4+ to gain 1AP when opponent uses an Ability) alongside Emergency Reattachment Protocol. It was named in the data but never surfaced in the UI.',
      'Play Mode: "Activated X/Y" counter in the header shows at a glance how many of your battlegroups have activated this round. Resets on End Round.',
    ]},
    { date: '2026-07-14', title: 'Play Mode: weapon rules always readable', items: [
      'Every weapon Special in Play Mode is now a tappable rule chip with its verbatim text. If a weapon carries a ship-specific rule (Advanced Artillery, Bombardment Spine, Explosive...) whose text lives on the ship rather than in the shared glossary, tapping it now shows that rule too, instead of leaving it as plain unreadable text. Both apps.',
    ]},
    { date: '2026-07-09', title: 'Play Mode improvements', items: [
      'Crippling effects (On Fire, systems offline, orbital decay) are now tucked behind a "Crippled" toggle next to the HP pill, so a healthy ship is not cluttered with trackers. The toggle glows red once the ship is actually crippled, and shows a dot if you have effects logged while the panel is collapsed.',
      'Fixed (desktop): crippling never triggered for Medium/Heavy ships whose data has no explicit tonnage stat -- they were read as non-capital, so no crippled state, halved dice, or tonnage colours ever showed. Now normalised so both data formats work.',
      'Orders: tap a chip to set it (instant), hold it to read the full rules without changing your pick. No more rules popup on every tap.',
      'Launch assets are now interactive: tap an asset name (Fighters & Bombers, Torpedo, etc.) for its verbatim activation rules, and its specials (Limited, Penetrator, Alt) are tappable too. Under Max Thrust and Damage Control the launch row greys out with a "cannot launch" note, since those orders forbid launching.',
      'Every weapon in the Special column is now a tappable rule chip (Burnthrough, Focused, Fusillade...), matching the ship rules and the builder.',
      'Orders now DO something: picking an order greys out the weapons that cannot fire under it and shows a note (Silent Running / Max Thrust = no weapons; Weapons Free = all; General Quarters = up to half; Course Change = 1; Damage Control = 1 Close Action weapon only).',
      'Stat symbols added: Thrust, Scan, Sig and the Energy/Kinetic/Backup save shields now show their icons, matching the rest of the app.',
      'Firing-arc glyphs added to the weapon table (the little arc-on-a-disc diagrams), so you can read an arc at a glance instead of decoding "F/S".',
      'Hull control fixed: the buttons now read as HP. − takes a point of damage (red), + repairs a hull point (green). No more backwards polarity.',
      'VP tracking: My VP and Opp VP counters in the play header. Opp Groups counter auto-calculates your Pass tokens (rulebook 4.3.1).',
      'Orders now correct per rulebook 2.3.1: General Quarters, Silent Running, Weapons Free, Course Change, Max Thrust, Damage Control. Tap any order chip to set it AND read its full verbatim rules.',
      'Battlegroup cards get a coloured left-border accent by tonnage class (green=Light, blue=Medium, amber=Heavy, red=Super-Heavy).',
      'Weapon table scrolls horizontally on narrow screens instead of spilling off the edge.',
      'Hull tracker: buttons replaced with compact "−DMG+" pill. − removes damage, + adds it.',
      'Hull tracker redesigned: pips fill left-to-right as damage accumulates (orange = below cripple, red = past it).',
      'Crippled badge now correctly appears for Colossal/Super-Heavy (Dreadnoughts) -- previously missing due to wrong tonnage code.',
      'Activate button now says "Activated" once clicked.',
      'Pass token (i) button opens full pass-token rules on click.',
      'Launch assets (drop/assault) are now shown on ships that carry them (e.g. Orpheus Assault Troopship).',
      'Famous-admiral flagship names (e.g. "Red Notice") shown as primary with ship class in muted parentheses.',
      'Spike Sig text (+3" Sig) always reserves its width -- no layout jump when spikes change.',
      'Special rules chips now correctly appear for all ships (was broken due to wrong field name).',
    ] },
    { date: '2026-07-09', title: 'Play Mode', items: [
      'New Play button in the fleet builder topbar opens a compact in-game companion for your fleet.',
      'Per-ship hull pips (filled/empty dots) for instant damage readout, plus numeric tracker with +/- buttons. Crippled only triggers on Medium/Heavy/Colossal ships (rulebook 7.3.6) -- Light tonnage frigates are never crippled.',
      'When a Capital Ship drops below half hull, a cripple threshold mark appears on the pips.',
      'Spike tracker per battlegroup: 4 large diamond pips. Each filled Spike shows its +3" Sig penalty.',
      'Full crippling effects panel per Capital Ship: On Fire counter (stackable), Defence Systems Offline, Scanners Offline, Weapons Offline, Navigation Offline, Orbital Decay -- each with icon and rules summary on hover.',
      'Special rules are tappable chips that open the full in-game rule description.',
      'Orders picker, Activate button that dims the battlegroup card once activated.',
      'Round counter (1-6), Pass token pips with tap-for-rules button, End Round resets activations and pass tokens.',
      'Bioficer ships get a Corruptor counter.',
      'All state persists in localStorage per fleet.',
    ] },
    { date: '2026-07-09', title: 'Quieter ship class next to named flagships', items: [
      'A named famous-admiral flagship (e.g. "Fortune\'s Fancy") now shows its ship class in a smaller, muted aside on the same line, e.g. Fortune\'s Fancy (Tribune Battlecruiser), rather than the class competing at full size with the flagship\'s proper name.',
    ] },
    { date: '2026-07-09', title: 'Six Bioficer ships were missing their Class', items: [
      'Sluice, Source, Syntax, Synthesis, Sierra and Shade showed only a single-word name with no ship Class, unlike every other ship in the roster. Fixed to Sluice Supercruiser, Source Battlecruiser, Syntax Pocket Battleship, Synthesis Pocket Battleship, Sierra Pocket Battleship and Shade Pocket Battleship, matching the official stats sheet.',
      'Also filled in missing tonnage codes and group-size fields for the same six ships, and fixed Shade\'s Torpedo load (was misnamed "Torpedoes", which meant it silently missed its Corruptor-2 stat).',
    ] },
    { date: '2026-07-09', title: 'Bioficer Torpedo missing Corruptor-2', items: [
      'The Bioficer Torpedo launch asset was missing its Corruptor-2 special rule, so any ship carrying a Torpedo load (e.g. the Bastion Battleship) showed it without that stat. Fixed to match the official stats sheet.',
    ] },
    { date: '2026-07-09', title: 'Battlegroup reordering fixed (was broken on touch)', items: [
      'Drag-to-reorder battlegroups was built on native browser drag-and-drop, which iOS Safari never fires for touch at all and Android handles inconsistently, so it silently didn\'t work on phones and felt fragile with a mouse. Rebuilt it on Pointer Events instead, which behave identically for mouse, touch and pen.',
      'The insertion indicator, same-weight-class-only restriction and drag-to-reorder behaviour are unchanged, just far more reliable to actually grab and use.',
    ] },
    { date: '2026-07-08', title: 'Namesake pronunciations: 12 more ships, search, admiral bios', items: [
      'Wrote and added the 12 namesakes that were missing a pronunciation guide: Melusine, Rusalka, Nereid, Fossegrim, Kikimora and Scipio, Myrmidon, Vicarius (shown under "Also available as" for their counts-as variant), plus Aaru (Aaru Emerald/Aaru Basalt).',
      'Ship search now also matches a ship\'s Namesake text, so searching a mythological or folklore name finds its ship even if that word isn\'t in the ship\'s own name.',
      'For three Shaltari/Resistance famous admirals whose own CHARACTER name is the hard one to say (not their flagship\'s class), the pronunciation now weaves into the first mention of their name in their own Admiral bio instead: Quetzalcoatl, Mergen the Learned, Nguen.',
    ] },
    { date: '2026-07-08', title: 'How do you say it? Namesake pronunciations', items: [
      'Ships named after hard-to-pronounce people, places and creatures now carry a pronunciation guide in the Lore panel, woven into the Namesake line at the first mention, e.g. "Namesake: Theseus (THEE-syoos) was the legendary king and founding hero of Athens...".',
      'Tap the respelling to hear it spoken aloud.',
      'Covers the trickiest namesakes across every faction (PHR Greek myth, Scourge folklore, Shaltari minerals, plus place and admiral names like Kyiv, Reykjavik and Yi Sun-sin), leaning toward the source-language pronunciation where two are commonly accepted.',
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
      'Launch bays now add up: a ship with two Fighters & Bombers Launch 2 bays reads as Launch 4, rather than "Launch 2 x2". Applies everywhere launch assets are shown, including the printed sheet, where two identical loads previously printed as separate, unmerged lines.',
      'High Power is no longer listed as a standing special rule just because a weapon can Overcharge. It only matters when a weapon is actually Overcharged, so it now lives inside the Overcharge rule text instead of on every card.',
      'Corrected the group sizes of three more Additional ships whose printed range disagreed with what the builder allowed: LKS Dredger (1 to 2), T-Type Tugboat (1 to 4) and Argonaut (1 to 2).',
    ] },
    { date: '2026-07-04', title: 'Mobile Resistance Fast Play fix', items: [
      'Brought the mobile Resistance Fast Play sheet to parity with desktop: it now builds the correct modular Cruiser, Strike Carrier and Heavy Frigate hulls with systems pre-selected and their proper sheet names, instead of unequipped generic cruisers.',
    ] },
    { date: '2026-07-02', title: 'Bastion ship-stats fix', items: [
      'Fixed the buildable Bioficer Bastion Battleship: it is 225 pts with BS 5+ (it had wrongly carried the Agency flagship Bastion\'s 245 pts and BS 4+). Its main gun reads Gravitic Hyperlance (Arrest-2) again, and the Torpedo is an optional +20 upgrade. The Agency flagship Bastion is unchanged and remains correct.',
    ] },
    { date: '2026-07-02', title: 'Print, reordering & rules fixes', items: [
      'Battlegroup reordering: each group card now shows a drag handle (whenever its weight class holds two or more groups), so you can drag to reorder groups within a class. The handle previously never rendered.',
      'Print and Print Preview: a battlegroup heading no longer prints alone at the foot of a page while its ship card flows onto the next.',
      'Rules text no longer splits mid-sentence across a page break, in both Big mode and the compact Roster layout.',
      'The Argonaut\'s "Mind of its Own" is now enforced when building a list: no Admiral can be assigned to it, and its points do not count toward your Medium-tonnage allowance (rulebook 4.2 Light/Heavy limits).',
    ] },
    { date: '2026-07-01', title: 'New civilian ships', items: [
      'Two new ships from the latest Civilian Ships & Scenarios update: the EX-7 Packet Runner (UCM courier, 57 pts) and the Argonaut (a space-dwelling astrofauna, 112 pts). Both can be taken in any fleet.',
      'Find them under the "Additional ships" toggle in the picker, with full stats, rules, art and lore.',
    ] },
    { date: '2026-06-29', title: 'Fleet sorting, abilities table & fixes', items: [
      'Battlegroups now auto-order by weight class (Colossal first, then Heavy, Medium, Light). Drag the grip handle on a group to reorder groups within the same weight class.',
      'Printed and exported sheets list one consolidated table of every Admiral Ability you can use that match (with AP cost), and follow the same group order as the builder.',
      'Print Preview page-break markers now reflect how cards actually stay together on a page, so the page count is accurate.',
      'Slimmer Settings panel; all print options now live in Print Preview.',
      'Fixed the buildable Zenith Dreadnought: it no longer comes with preselected hardpoint weapons.',
    ] },
    { date: '2026-06-26', title: 'New rules editions + heroes', items: [
      'Scourge updated to the latest edition: Oculus Beam Array Attack 2→3 (Shadow, Umbra, Banshee, Akuma, Flayer), Shadow & Umbra points changes, and a reworked Oculus Booster rule.',
      'Eight new Scourge ships: Nereid, Rusalka, Nixie, Gloam, Kikimora, Bannik, Melusine, Fossegrim.',
      'Three new Scourge Deployable Features: Skybane Halo, Shrouding Platform, Infestation Bastion.',
      'New hero ships: Avram Bei (PHR, the Subatomic) and Rhiannon Major (UCM, the Leaden Triad).',
      'Famous-admiral flagship Porter abilities now count toward your fleet Payload capacity.',
      'Sharper, higher-resolution ship art thumbnails.',
    ] },
    { date: '2026-06-25', title: 'Ship-stats accuracy pass', items: [
      'Audited every famous-admiral flagship against the official Combined Fleet Stats PDFs and fixed missing or wrong weapons, stats and points (Havelock, Enslaver, Hagen, Vasquez, Magellan, Claudia Rhee, Twins of Aaru, plus Bioficer Agency & Ascendant).',
      'Fixed missing Alt-fire weapon modes and several weapon stat errors.',
      'Restored 14 ships’ full lore and corrected scrambled lore order on 16 ships; fixed the UCM Defence Hangar / Munitions Platform art swap.',
    ] },
    { date: '2026-06', title: 'Earlier highlights', items: [
      'New Recruit list import.',
      'Exact-odds combat damage calculator on ship/weapon cards.',
      'Collection tracker: record the ships you own and filter the picker to what you can build.',
      'Print overhaul: per-ship thumbnails, ink-saver and density toggles, page-break preview.',
      'Name your battlegroups (names persist, share and print).',
    ] },
  ];
  // "Updated October 2026 with Civilian_Ships_Scenarios_261001": the newest TTCombat
  // file the data was built from, written by scripts/auto-update.py.
  function editionLabel() {
    const e = rawFleetData && rawFleetData.edition;
    return e ? `Updated ${e.month} with ${e.file}` : "What's New";
  }
  function openChangelog() {
    const body = document.getElementById('changelog-body');
    body.innerHTML = `
      <p class="changelog-disclaimer">TTCombat has not kept the changelog updated or made it public, so this is my interpretation. No promises!</p>
      ${CHANGELOG.map(e => `
        <div class="changelog-entry">
          <div class="changelog-date">${esc(e.date)}${e.title ? `: <span class="changelog-title">${esc(e.title)}</span>` : ''}</div>
          <ul class="changelog-list">${e.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>
        </div>`).join('')}
    `;
    openModal('modal-changelog');
  }

  function openSettings() {
    const body = document.getElementById('settings-body');
    // Fleet description is edited in the overview "Add fleet notes" field; no need
    // to duplicate it here.
    // Compact, single-line toggles (full descriptions live in the hover tooltip).
    // Print options are NOT here — they all live in Print Preview.
    const tog = (key, name, desc) => `<label class="settings-toggle" title="${esc(desc).replace(/"/g, '&quot;')}">
          <span class="settings-toggle-name">${esc(name)}</span>
          <input type="checkbox" ${settings[key] ? 'checked' : ''} onchange="App.toggleSetting('${key}', this.checked)">
          <span class="settings-toggle-switch"></span>
        </label>`;
    body.innerHTML = `
      <div class="settings-group">
        <div class="settings-group-title">Appearance</div>
        ${renderThemeSwitch()}
      </div>
      <div class="settings-group">
        <div class="settings-group-title">Builder Display</div>
        ${tog('compactView', 'Compact view', 'Hide weapon tables and launch assets in the fleet builder for a denser overview')}
        ${tog('autoExpandLore', 'Auto-expand lore', 'Automatically show flavour text on ship cards instead of requiring a click')}
        ${tog('showCollection', 'Collection', 'Show an "in collection" chip on ship cards and an In-collection filter, using counts from the Collection tab')}
      </div>
      <div class="settings-group">
        <div class="settings-group-title">Offline use</div>
        <div id="offline-panel" class="offline-panel"><p class="settings-note">Checking…</p></div>
      </div>
      <div class="settings-group">
        <div class="settings-group-title">Sync</div>
        <p class="settings-note">${window.FleetSync && FleetSync.enabled()
          ? 'Syncing is on for this device.'
          : 'Keep the same fleets on your phone and your computer.'}</p>
        <div class="settings-actions">
          <button class="btn btn-outline btn-sm" onclick="App.closeModal('modal-settings'); App.openSyncModal()"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5A8 8 0 0 0 6.3 6.3L4 8.5M4 12.5a8 8 0 0 0 13.7 5.2l2.3-2.2"/><path d="M4 4.5v4h4M20 19.5v-4h-4"/></svg> Sync Fleets Online</button>
        </div>
      </div>
      <div class="settings-group">
        <div class="settings-actions">
          <button class="btn btn-outline btn-sm" onclick="App.exportAllFleets()" title="Download all your fleets as a JSON backup"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v9M4 7l4 4 4-4M2 13h12"/></svg> Export fleets</button>
          <a class="btn btn-outline btn-sm" href="${FEEDBACK_HREF}"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h12v8H2zM2 4l6 5 6-5"/></svg> Feedback</a>
          <a class="btn btn-outline btn-sm" href="${BUG_HREF}" target="_blank" rel="noopener" title="Opens GitHub, where you can paste a screenshot straight into the report"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3a3 3 0 0 1 3 3v3a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM2 7h3M11 7h3M2.5 11h2.8M10.7 11h2.8M5.5 4.2 4 2.8M10.5 4.2 12 2.8"/></svg> Report a bug</a>
          <button class="btn btn-outline btn-sm" style="white-space:normal;overflow-wrap:anywhere;text-align:left;height:auto" onclick="App.closeModal('modal-settings'); App.openChangelog()"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1v14M1 8h14"/></svg> ${esc(editionLabel())}</button>
        </div>
      </div>
    `;
    openModal('modal-settings');
    renderOfflinePanel();
  }

  /* ── Sync fleets online ──────────────────────────────────────
   * Opt-in cross-device sync. There is no account and no password: the Sync
   * Token IS the credential, and the copy says so plainly because anyone holding
   * it can read and change the fleets. Engine and merge rules live in
   * js/fleet-sync.js, shared with the mobile app.
   *
   * Merge behaviour is deliberately additive. Entering a token shows the counts
   * first and then combines both lists, so nobody loses an evening's work to a
   * surprise overwrite. */
  function syncBusy(on, label) {
    const el = document.getElementById('sync-busy');
    if (el) { el.textContent = on ? (label || 'Working…') : ''; el.hidden = !on; }
    document.querySelectorAll('#sync-body button, #sync-body input').forEach(b => { b.disabled = !!on; });
  }
  function syncError(msg) {
    const el = document.getElementById('sync-error');
    if (el) { el.textContent = msg || ''; el.hidden = !msg; }
  }

  function openSyncModal() {
    renderSyncPanel();
    openModal('modal-sync');
  }

  function renderSyncPanel() {
    const body = document.getElementById('sync-body');
    if (!body) return;
    if (!window.FleetSync || !FleetSync.supported()) {
      body.innerHTML = `<p class="settings-note">This browser cannot sync fleets online.</p>`;
      return;
    }

    const acct = window.FleetAuth && FleetAuth.user();
    body.innerHTML = syncAccountHTML() +
      (FleetSync.enabled() && FleetSync.mode() ? syncOnHTML() : syncOffHTML());

    // Google's rendered button, mounted lazily: the GIS script only loads when
    // this panel is actually opened, never on app start.
    const slot = document.getElementById('sync-google-btn');
    if (slot && window.FleetAuth && FleetAuth.configured() && !acct) {
      FleetAuth.mountGoogleButton(slot, { theme: settings.theme === 'dark' ? 'filled_black' : 'outline' })
        .then(async () => {
          syncBusy(true, 'Loading your fleets…');
          try {
            await FleetSync.sync();
            renderSyncPanel();
            showToast('Signed in, your fleets are syncing');
          } catch (e) {
            syncBusy(false);
            renderSyncPanel();
            syncError(e.message || 'Signed in, but the first sync failed.');
          }
        })
        .catch(e => { if (e && e.message) syncError(e.message); });
    }
    const out = document.getElementById('sync-signout');
    if (out) out.onclick = syncSignOut;
    const dIn = document.getElementById('sync-discord');
    if (dIn) dIn.onclick = () => {
      try { localStorage.setItem('dfc_tip_discord_seen', '1'); } catch {}
      syncBusy(true, 'Opening Discord…');
      FleetSync.discordSignIn();
    };
    const dOut = document.getElementById('sync-discord-out');
    if (dOut) dOut.onclick = syncDiscordSignOut;
    const adopt = document.getElementById('sync-adopt');
    if (adopt) adopt.onclick = syncAdoptToken;

    const gen = document.getElementById('sync-generate');
    if (gen) gen.onclick = syncGenerate;
    const confirm = document.getElementById('sync-confirm');
    if (confirm) confirm.onclick = syncJoinFromInput;
    const input = document.getElementById('sync-input');
    if (input) input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); syncJoinFromInput(); } };
    const copy = document.getElementById('sync-copy');
    if (copy) copy.onclick = syncCopyToken;
    const now = document.getElementById('sync-now');
    if (now) now.onclick = syncNow;
    const stopBtn = document.getElementById('sync-stop');
    if (stopBtn) stopBtn.onclick = syncStop;
    const del = document.getElementById('sync-delete');
    if (del) del.onclick = syncDeleteRemote;
  }

  /* Account block. Google sign-in is the easy road (nothing to carry between
   * devices); the Sync Token below it stays for anyone who wants sync without an
   * account. When the build has no client ID configured yet, this renders
   * nothing at all, so the token flow is exactly what it was. */
  function syncAccountHTML() {
    const google = !!(window.FleetAuth && FleetAuth.configured());
    const discord = FleetSync.discordConfigured();
    if (!google && !discord) return '';
    const d = FleetSync.discordUser();
    if (d) {
      return `<div class="sync-account sync-account-on">
        <div class="sync-account-row">
          ${d.avatar ? `<img class="sync-avatar" src="${esc(d.avatar)}" alt="" referrerpolicy="no-referrer">` : ''}
          <div class="sync-account-who">
            <div class="sync-account-name">${esc(d.name)}</div>
            <div class="sync-account-mail">Discord</div>
          </div>
          <button class="btn btn-outline btn-sm" id="sync-discord-out">Sign out</button>
        </div>
      </div>`;
    }
    const u = google ? FleetAuth.user() : null;
    if (!u) {
      return `<div class="sync-account">
        <p>Sign in and your fleets follow you to every device you use, with no phrase to type.</p>
        ${discord ? `<button class="sync-discord-btn" id="sync-discord">${DISCORD_ICON} Sign in with Discord</button>` : ''}
        ${google ? `<div id="sync-google-btn" class="sync-google-btn"></div>` : ''}
      </div>
      <div class="sync-or"><span>or</span></div>`;
    }
    // Signed in, and this device still holds a token: offer the one-time fold-in.
    const tok = FleetSync.token();
    const adopt = tok ? `<div class="settings-actions">
        <button class="btn btn-outline btn-sm" id="sync-adopt">Bring your Sync Token fleets in</button>
      </div>` : '';
    return `<div class="sync-account sync-account-on">
      <div class="sync-account-row">
        ${u.picture ? `<img class="sync-avatar" src="${esc(u.picture)}" alt="" referrerpolicy="no-referrer">` : ''}
        <div class="sync-account-who">
          <div class="sync-account-name">${esc(u.name)}</div>
          ${u.email ? `<div class="sync-account-mail">${esc(u.email)}</div>` : ''}
        </div>
        <button class="btn btn-outline btn-sm" id="sync-signout">Sign out</button>
      </div>
      ${adopt}
    </div>`;
  }

  // The NOTE is not softened anywhere: it is the one thing a user must read
  // before opting in, since a shared token is a shared fleet list.
  function syncNoteHTML() {
    return `<p class="sync-note"><strong>NOTE:</strong> This is not an account, there is no password.
      The token is the only key. Anyone you give it to can read and change your fleets.</p>`;
  }

  function syncOffHTML() {
    return `
      <p>You can sync your fleets across devices. (Your fleets stay on your device as well.)
        Opting in gives you a <strong>Sync Token</strong>.</p>
      <p>Put this phrase into any device and it will load and sync your current fleets.</p>
      ${syncNoteHTML()}
      <div class="settings-actions">
        <button class="btn btn-primary btn-sm" id="sync-generate">Generate a Sync Token</button>
      </div>
      <div class="sync-existing">
        <div class="settings-group-title">Enter a Sync Token from another device</div>
        <div class="sync-join-row">
          <input type="text" id="sync-input" class="sync-input" placeholder="Enter your Sync Token…"
                 autocapitalize="none" autocorrect="off" spellcheck="false" aria-label="Sync Token">
          <button class="btn btn-primary btn-sm" id="sync-confirm">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5 11-11"/></svg> Confirm
          </button>
        </div>
      </div>
      <p class="sync-status" id="sync-busy" hidden></p>
      <p class="sync-error" id="sync-error" hidden></p>`;
  }

  function syncOnHTML() {
    const last = FleetSync.lastSync();
    const when = last ? new Date(last).toLocaleString() : 'not yet';
    const account = FleetSync.mode() === 'account' || !!FleetSync.discordUser();
    // In account mode (Google or Discord) there is no "stop syncing here":
    // signing out is that button, in the account block. The phrase shows only
    // when there is one to share: a Discord device still carries the Sync Token
    // it had before signing in, and other devices can keep using it.
    const phrase = syncPhrase();
    const tokenPart = !phrase ? '' : `
      <div class="settings-group-title">Your Sync Token</div>
      <div class="sync-token-row">
        <code class="sync-token" id="sync-token-text">${esc(phrase)}</code>
        <button class="btn btn-outline btn-sm" id="sync-copy">Copy</button>
      </div>
      <p class="sync-hint">Put this phrase into any device and it will load and sync your current fleets.</p>
      ${syncNoteHTML()}`;
    const stopBtn = account ? '' :
      `<button class="btn btn-outline btn-sm" id="sync-stop" title="Keeps your fleets on this device and leaves the online copy alone">Stop syncing here</button>`;
    return `
      <p class="sync-on-state"><strong>Syncing is on for this device.</strong>
        ${fleets.length} fleet${fleets.length === 1 ? '' : 's'}, last synced ${esc(when)}.</p>
      ${tokenPart}
      <div class="settings-actions">
        <button class="btn btn-primary btn-sm" id="sync-now">Sync now</button>
        ${stopBtn}
        <button class="btn btn-outline btn-sm sync-danger" id="sync-delete" title="Removes the online copy. Your fleets on this device are kept">Delete online copy</button>
      </div>
      <p class="sync-status" id="sync-busy" hidden></p>
      <p class="sync-error" id="sync-error" hidden></p>`;
  }

  /* Signing out leaves every fleet on the device. The account's cloud copy is
   * untouched, so signing back in picks up exactly where it left off. */
  function syncSignOut() {
    confirmAction('Sign out?', 'Your fleets stay on this device, and your online copy is kept. Sign in again any time to sync them.',
      () => { FleetAuth.signOut(); renderSyncPanel(); showToast('Signed out'); },
      { label: 'Sign out', danger: false });
  }

  const DISCORD_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>';

  // The six-word phrase this device can hand to another one, if any.
  function syncPhrase() {
    if (FleetSync.discordUser()) return FleetSync.linkedToken();
    if (FleetSync.mode() === 'account') return null;
    return FleetSync.token();
  }

  function syncDiscordSignOut() {
    confirmAction('Sign out?', 'Your fleets stay on this device, and your online copy is kept. Sign in with Discord again any time to sync them.',
      () => { FleetSync.discordSignOut(); renderSyncPanel(); showToast('Signed out'); },
      { label: 'Sign out', danger: false });
  }

  async function syncAdoptToken() {
    syncError('');
    syncBusy(true, 'Combining your fleets…');
    try {
      const r = await FleetSync.adoptToken();
      renderSyncPanel();
      renderFleetList();
      showToast(r.total === 1 ? '1 fleet in your account' : r.total + ' fleets in your account');
    } catch (e) {
      syncBusy(false);
      syncError(e.message || 'Could not combine those fleets.');
    }
  }

  async function syncGenerate() {
    syncError('');
    syncBusy(true, 'Creating your Sync Token…');
    try {
      const r = await FleetSync.start();
      renderSyncPanel();
      showToast(r.total === 1 ? '1 fleet is now syncing' : r.total + ' fleets are now syncing');
    } catch (e) {
      syncBusy(false);
      syncError(e.message || 'Could not create a Sync Token.');
    }
  }

  /* Shows the counts before merging, which is the promise the copy makes: you
   * find out what you are about to combine before it happens. */
  async function syncJoinFromInput() {
    const input = document.getElementById('sync-input');
    if (!input) return;
    const raw = input.value;
    syncError('');
    if (!FleetSync.looksLikeToken(raw)) {
      syncError('That does not look like a Sync Token. It should be six words.');
      return;
    }
    syncBusy(true, 'Looking up that token…');
    let info;
    try {
      info = await FleetSync.preview(raw);
    } catch (e) {
      syncBusy(false);
      syncError(e.message || 'Could not reach the sync service.');
      return;
    }
    syncBusy(false);

    const proceed = () => syncDoJoin(raw);
    if (!info.exists) {
      confirmAction('Start a new sync?',
        'That token has no fleets saved against it yet. Your ' + info.localCount +
        ' fleet' + (info.localCount === 1 ? '' : 's') + ' on this device will be uploaded to it.',
        proceed, { label: 'Start syncing', danger: false });
    } else {
      confirmAction('Combine these fleets?',
        'That token has ' + info.remoteCount + ' fleet' + (info.remoteCount === 1 ? '' : 's') +
        '. This device has ' + info.localCount + '. Both sets are kept, giving you ' +
        (info.remoteCount + info.localCount) + ' at most (fleets already shared between them are not duplicated).',
        proceed, { label: 'Combine fleets', danger: false });
    }
  }

  async function syncDoJoin(raw) {
    syncError('');
    syncBusy(true, 'Loading fleets…');
    try {
      const r = await FleetSync.join(raw);
      loadFleets();
      renderFleetList();
      renderSyncPanel();
      showToast(r.total + ' fleet' + (r.total === 1 ? '' : 's') + ' now syncing');
    } catch (e) {
      syncBusy(false);
      syncError(e.message || 'Could not load that token.');
    }
  }

  async function syncNow() {
    syncError('');
    syncBusy(true, 'Syncing…');
    try {
      const r = await FleetSync.sync();
      loadFleets();
      renderFleetList();
      renderSyncPanel();
      showToast(r && r.changed ? 'Fleets updated' : 'Already up to date');
    } catch (e) {
      syncBusy(false);
      syncError(e.message || 'Sync failed.');
    }
  }

  async function syncCopyToken() {
    try {
      await navigator.clipboard.writeText(syncPhrase());
      showToast('Sync Token copied');
    } catch (e) {
      // Clipboard can be blocked; select the text so it can be copied by hand.
      const el = document.getElementById('sync-token-text');
      if (el) {
        const r = document.createRange();
        r.selectNodeContents(el);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      }
      showToast('Select and copy the token');
    }
  }

  function syncStop() {
    confirmAction('Stop syncing on this device?',
      'Your fleets stay on this device, and the online copy is left alone. You can rejoin any time with the same token.',
      () => { FleetSync.stop(); renderSyncPanel(); showToast('Syncing stopped on this device'); },
      { label: 'Stop syncing', danger: false });
  }

  function syncDeleteRemote() {
    confirmAction('Delete the online copy?',
      'This removes the synced fleets from the server. Your fleets on THIS device are kept. Other devices still holding the token keep their own copies.',
      async () => {
        syncError('');
        syncBusy(true, 'Deleting…');
        try {
          await FleetSync.deleteRemote();
          renderSyncPanel();
          showToast('Online copy deleted');
        } catch (e) {
          syncBusy(false);
          syncError(e.message || 'Could not delete the online copy.');
        }
      }, { label: 'Delete online copy' });
  }

  /* ── Offline use ─────────────────────────────────────────────
   * Downloads every faction, rule and ship thumbnail so the app works with no
   * signal at a table. The size is stated up front and the download only ever
   * starts when the user asks for it (or auto-refreshes an existing bundle on
   * wifi) — nobody should discover a 28 MB pull on tournament data.
   */
  async function renderOfflinePanel() {
    const el = document.getElementById('offline-panel');
    if (!el) return;
    if (!window.OfflineSync || !OfflineSync.supported) {
      el.innerHTML = `<p class="settings-note">This browser cannot store data for offline use.</p>`;
      return;
    }
    if (OfflineSync.isRunning()) return; // a download is driving the panel

    const s = await OfflineSync.status();
    const conn = s.connection;
    const sizeText = s.totalText || 'unknown';

    const state = s.downloaded
      ? `<p class="offline-state offline-state-ok"><strong>Ready to use offline.</strong> ${s.storedText}, updated ${s.lastSyncText}.</p>`
      : `<p class="offline-state">Click to download all the factions, rules, stats, etc. locally, so you can use this site offline.</p>`;

    // Only warn when there is something to warn about. Wifi and unknown
    // connections get no line at all.
    const connNote = conn === 'offline'
      ? `<p class="offline-warn">You are offline. Reconnect to download.</p>`
      : (conn === 'cellular' || conn === 'metered')
        ? `<p class="offline-warn">On mobile data. This uses ${sizeText}.</p>`
        : '';

    el.innerHTML = `
      ${state}
      ${connNote}
      <div class="settings-actions">
        <button class="btn btn-primary btn-sm" id="offline-sync-btn" ${conn === 'offline' ? 'disabled' : ''}>
          ${s.downloaded ? 'Update data' : `Download for offline use (${sizeText})`}
        </button>
        ${s.downloaded ? `<button class="btn btn-outline btn-sm" id="offline-del-btn">Delete downloaded data</button>` : ''}
      </div>
      <div id="offline-progress" class="offline-progress" hidden>
        <div class="offline-bar"><div class="offline-bar-fill" id="offline-bar-fill"></div></div>
        <p class="settings-note" id="offline-progress-text"></p>
      </div>
    `;

    const syncBtn = document.getElementById('offline-sync-btn');
    if (syncBtn) syncBtn.onclick = runOfflineSync;
    const delBtn = document.getElementById('offline-del-btn');
    if (delBtn) delBtn.onclick = deleteOfflineData;
  }

  async function runOfflineSync() {
    const box = document.getElementById('offline-progress');
    const fill = document.getElementById('offline-bar-fill');
    const text = document.getElementById('offline-progress-text');
    const btn = document.getElementById('offline-sync-btn');
    const del = document.getElementById('offline-del-btn');
    if (box) box.hidden = false;
    if (btn) { btn.disabled = true; btn.textContent = 'Downloading…'; }
    if (del) del.disabled = true;

    try {
      const r = await OfflineSync.sync(p => {
        if (fill) fill.style.width = p.percent + '%';
        if (text) text.textContent = `${p.done} of ${p.total} files (${OfflineSync.formatBytes(p.bytes)} of ${OfflineSync.formatBytes(p.totalBytes)})`;
      });
      // Partial failures are reported, not swallowed: a fleet list that is
      // quietly missing three ships is worse than being told about it.
      showToast(r.failed.length
        ? `Downloaded ${r.files} of ${r.total} files. ${r.failed.length} failed, try again on a better connection.`
        : `Ready to use offline. ${r.files} files stored.`);
    } catch (e) {
      showToast(e.message || 'Download failed.');
    } finally {
      if (box) box.hidden = true;
      renderOfflinePanel();
    }
  }

  async function deleteOfflineData() {
    // The fleets reassurance belongs here, at the only moment it is in doubt.
    if (!confirm('Delete the downloaded offline data?\n\nYour saved fleets are not affected.')) return;
    const r = await OfflineSync.remove();
    showToast(r.freed ? `Deleted ${r.freedText} of offline data.` : 'Offline data deleted.');
    renderOfflinePanel();
  }

  function updateFleetDescription() {
    if (!currentFleet) return;
    const textarea = document.getElementById('settings-fleet-desc');
    if (!textarea) return;
    currentFleet.description = textarea.value.trim();
    saveFleets();
    showToast('Description updated');
  }

  function exportAllFleets() {
    const data = JSON.stringify(fleets, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dropfleet-fleets-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Fleets exported!');
  }

  function saveSettings() {
    try { localStorage.setItem('dfc_settings', JSON.stringify(settings)); } catch (e) {}
  }

  // Dark mode: only the colour tokens flip (data-theme on <html>); print stays light.
  // The switch lives in Settings (a two-button Light/Dark control), not a standalone
  // topbar icon — applyTheme() just keeps its active state and the browser chrome
  // colour in sync wherever it's currently rendered.
  const THEME_MOON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>';
  const THEME_SUN_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  function renderThemeSwitch() {
    const dark = settings.theme === 'dark';
    return `<div class="theme-switch" role="group" aria-label="Theme">
      <button type="button" class="theme-switch-btn${dark ? '' : ' active'}" data-theme-choice="light" onclick="App.setTheme('light')">${THEME_SUN_SVG}<span>Light</span></button>
      <button type="button" class="theme-switch-btn${dark ? ' active' : ''}" data-theme-choice="dark" onclick="App.setTheme('dark')">${THEME_MOON_SVG}<span>Dark</span></button>
    </div>`;
  }
  function applyTheme(theme) {
    const dark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.querySelectorAll('.theme-switch-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.themeChoice === (dark ? 'dark' : 'light'));
    });
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#161a1f' : '#1b3a5c');
  }
  function setTheme(theme) {
    settings.theme = theme === 'dark' ? 'dark' : 'light';
    saveSettings();
    applyTheme(settings.theme);
  }
  function toggleSetting(key, value) {
    settings[key] = value;
    saveSettings();
    showToast(value ? 'Setting enabled' : 'Setting disabled');
    // Re-render if display-affecting settings changed
    if (key === 'compactView' || key === 'autoExpandLore' || key === 'altStatBlock') renderBuilder();
  }

  function loadSettings() {
    try {
      const saved = localStorage.getItem('dfc_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        Object.assign(settings, parsed);
        // "Skip rules/obj." used to hide the objectives too; it is two toggles now,
        // so anyone who had it on keeps both hidden.
        if (parsed.printNoObjectives === undefined && parsed.printNoRules) settings.printNoObjectives = true;
      }
      // One-time reset: misc/additional ships default OFF. Clears any stale "on"
      // left from earlier testing; future toggles still persist normally.
      if (localStorage.getItem('dfc_misc_off_v1') !== '1') {
        settings.showAdditionalShips = false;
        localStorage.setItem('dfc_misc_off_v1', '1');
        localStorage.setItem('dfc_settings', JSON.stringify(settings));
      }
      // One-time switch to the new default print card (Option A / "Big mode").
      // Forces it on once for existing users; their later toggle still persists.
      if (localStorage.getItem('dfc_bigmode_default_v1') !== '1') {
        settings.printBig = true;
        localStorage.setItem('dfc_bigmode_default_v1', '1');
        localStorage.setItem('dfc_settings', JSON.stringify(settings));
      }
    } catch(e) {}
  }

  // ── Modals ──
  function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
      modal.style.removeProperty('opacity');
      modal.style.removeProperty('visibility');
      modal.style.removeProperty('pointer-events');
      modal.offsetHeight;
      modal.classList.add('active');
      document.body.style.overflow = 'hidden';
      // Ship picker keeps the collapsed fleet-summary sheet peeking above it on
      // mobile, so running points/composition stay glanceable while browsing.
      if (id === 'modal-ship-select') document.body.classList.add('picker-open');
    }
    syncBackGuard();
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
      modal.classList.remove('active');
      document.body.style.overflow = '';
    }
    if (id === 'modal-ship-select') { pendingGroupCreation = false; document.body.classList.remove('picker-open'); }
    syncBackGuard();
  }

  // ── Browser Back button ──
  // Back is the natural "get me out of here" gesture on a phone, but with a
  // modal open it would leave the app entirely. While anything dismissible is
  // showing we park one extra history entry so Back closes the top layer
  // instead of navigating away; view-to-view Back still runs off the hash.
  let backGuardArmed = false;    // we pushed the entry ourselves (a reload leaves a stale one behind)
  let backGuardSelfPop = false;

  function topDismissible() {
    const tooltip = document.getElementById('rule-tooltip');
    if (tooltip) return () => tooltip.remove();
    const popover = document.getElementById('game-size-popover');
    if (popover) return () => popover.remove();
    const preview = document.getElementById('print-preview-overlay');
    if (preview) return () => document.getElementById('pp-close')?.click();
    const modals = document.querySelectorAll('.modal-overlay.active');
    if (modals.length) { const top = modals[modals.length - 1]; return () => closeModal(top.id); }
    return null;
  }

  function syncBackGuard() {
    const want = !!topDismissible();
    // A hash navigation while a layer was open buries our entry, so read the
    // browser's own state rather than trusting a flag.
    const have = backGuardArmed && !!(history.state && history.state.dfcGuard);
    if (want === have) return;
    if (want) {
      backGuardArmed = true;
      history.pushState({ dfcGuard: 1 }, '', location.href);
    } else {
      backGuardArmed = false;
      backGuardSelfPop = true;
      history.back();
    }
  }

  window.addEventListener('popstate', () => {
    // Our own unwind still needs a re-sync: a close-then-open flow can push the
    // next layer while the traversal is still queued.
    if (backGuardSelfPop) { backGuardSelfPop = false; syncBackGuard(); return; }
    const dismiss = topDismissible();   // null on a real view-to-view Back
    if (dismiss) dismiss();
    syncBackGuard();
  });

  /* `opts` = { label, danger }. This dialog started life as the delete confirmer,
   * so its button is hardcoded to a red "Delete" in index.html. Reusing it for
   * anything else asked the user to confirm "Combine these fleets?" with a red
   * Delete button, which reads like it is about to destroy the list. Callers that
   * are not deleting must pass a label and danger:false. Defaults keep every
   * existing delete call site behaving exactly as before. */
  function confirmAction(title, message, onConfirm, opts) {
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-message').textContent = message;
    const btn = document.getElementById('confirm-action');
    const newBtn = btn.cloneNode(true);
    newBtn.textContent = (opts && opts.label) || 'Delete';
    const danger = !opts || opts.danger !== false;
    newBtn.classList.toggle('btn-danger', danger);
    newBtn.classList.toggle('btn-primary', !danger);
    btn.parentNode.replaceChild(newBtn, btn);
    newBtn.addEventListener('click', () => {
      closeModal('modal-confirm');
      onConfirm();
    });
    openModal('modal-confirm');
  }

  // ── Sidebar Toggle (mobile) ──
  function toggleSidebar() {
    const sidebar = document.getElementById('builder-sidebar');
    sidebar.classList.toggle('expanded');
  }

  // iOS-style drag on the mobile bottom sheet. Attached once to the persistent
  // sheet element, so swipe-to-collapse works in EVERY state (including while the
  // ship picker is open, since the sheet floats above it). Swipe down collapses,
  // swipe up expands; the sheet follows the finger and snaps on release.
  function initBottomSheetGestures() {
    const sheet = document.getElementById('builder-sidebar');
    if (!sheet || sheet._gesturesInit) return;
    sheet._gesturesInit = true;
    const handle = () => sheet.querySelector('.sidebar-handle');
    let startY = 0, lastY = 0, dragging = false, moved = false, baseExpanded = false, collapsedY = 0;

    sheet.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) return;
      if (getComputedStyle(sheet).position !== 'fixed') return;  // desktop: no-op
      const t = e.touches[0];
      startY = lastY = t.clientY;
      baseExpanded = sheet.classList.contains('expanded');
      const onHandle = handle() && handle().contains(e.target);
      const atTop = sheet.scrollTop <= 0;
      // Drag when grabbing the handle, when collapsed (peek), or when expanded &
      // scrolled to the top (so content can still scroll otherwise).
      dragging = !!onHandle || !baseExpanded || (baseExpanded && atTop);
      moved = false;
      collapsedY = sheet.offsetHeight - 48;
    }, { passive: true });

    sheet.addEventListener('touchmove', e => {
      if (!dragging) return;
      const dy = e.touches[0].clientY - startY;
      lastY = e.touches[0].clientY;
      if (Math.abs(dy) < 4) return;
      if (baseExpanded && dy < 0) { dragging = false; return; }  // let content scroll up
      moved = true;
      const baseY = baseExpanded ? 0 : collapsedY;
      const ty = Math.max(0, Math.min(collapsedY, baseY + dy));
      sheet.style.transition = 'none';
      sheet.style.transform = `translateY(${ty}px)`;
      e.preventDefault();
    }, { passive: false });

    const end = () => {
      if (!dragging) return;
      dragging = false;
      sheet.style.transition = '';
      sheet.style.transform = '';
      if (!moved) return;                         // a tap, let onclick toggle
      const dy = lastY - startY;
      if (dy > 50) sheet.classList.remove('expanded');       // swipe down → collapse
      else if (dy < -50) sheet.classList.add('expanded');    // swipe up → expand
    };
    sheet.addEventListener('touchend', end, { passive: true });
    sheet.addEventListener('touchcancel', end, { passive: true });
  }

  // ── Toast ──
  let _toastTimer = null;
  function showToast(message) {
    let toast = document.getElementById('app-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'app-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.pointerEvents = 'none'; // never intercept taps (mobile)
    // Show immediately — don't depend on rAF (throttled/unreliable on mobile).
    toast.style.transform = 'translateX(-50%) translateY(0)';
    // A single tracked timer so rapid toasts don't leave one stuck visible.
    if (_toastTimer) clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => {
      toast.style.transform = 'translateX(-50%) translateY(100px)';
      _toastTimer = null;
    }, 2500);
  }

  // ── Launch Asset Reference ──
  // Collects all unique launch asset profiles needed by ships in a group.
  // Splits compound load names like "Fighters & Bombers" into individual
  // asset lookups against the faction's launch asset table.
  // Launch asset profiles a single ship can deploy (base loads + the loads on
  // its currently-selected loadout options). Compound names like
  // "Fighters & Bombers" are split into individual asset lookups.
  function collectShipLaunchAssets(factionKey, dbShip, ship) {
    const factionInfo = shipDB[factionKey];
    if (!factionInfo || !factionInfo.launchAssets || factionInfo.launchAssets.length === 0) return [];
    if (!dbShip) return [];

    const assetsByName = {};
    factionInfo.launchAssets.forEach(a => { assetsByName[a.name.toLowerCase()] = a; });

    const allLoads = [...(dbShip.loads || [])];
    (dbShip.loadoutOptions || []).forEach((lo, loIdx) => {
      const selIdx = (ship && ship.loadouts && ship.loadouts[loIdx] !== undefined) ? ship.loadouts[loIdx] : 0;
      const selOpt = lo.options[selIdx];
      if (selOpt && selOpt.loads) allLoads.push(...selOpt.loads);
    });

    const needed = new Set();
    const result = [];
    allLoads.forEach(load => {
      if (!load.name) return;
      load.name.split(/\s*&\s*/).forEach(part => {
        const key = part.trim().toLowerCase();
        if (!needed.has(key) && assetsByName[key]) {
          needed.add(key);
          result.push(assetsByName[key]);
        }
      });
    });
    return result;
  }

  // One combined launch table per unit: Launch | Load | Thrust | Att | Lock | Dmg
  // | Special. The Launch count (from the ship's load) spans that load's
  // component assets (e.g. "Fighters & Bombers 5" → one Launch-5 cell over the
  // Bombers and Fighters rows), each shown with its own stat profile.
  // Deployment range for Battalion/Feature-deploying Assets. Not stored in the
  // ship data — these are fixed rulebook constants (Rulebook 2.3.1 §7.4).
  // Combat assets (torpedoes/bombers/mines/fighters) use the universal 6"
  // launch placement and are intentionally omitted. Some ships carry a special
  // rule overriding these (e.g. UCM "launch Dropships/Drop Pods at 6\"").
  // Battalion-deploying Assets and their listed deploy ranges (Rulebook §7.4.1).
  // Everything NOT in this map is a standard Asset that uses the general 6" rule.
  const DEPLOY_RANGE = {
    'bulk landers': '6"', 'bulk lander': '6"',
    'dropships': '3"', 'dropship': '3"',
    'boarding pods': '3"', 'boarding pod': '3"',
    'drop pods': '3"', 'drop pod': '3"'
  };
  // Verbatim launch-placement rules. Standard Assets use the general 6" rule;
  // battalion-deployers (the DEPLOY_RANGE entries above) have their own targets
  // and ranges, so the Range column carries one of these two tooltips.
  const LAUNCH_RANGE_TIP = 'When you launch Assets, place those Assets up to their Launch Value within 6" of their Carrier (measured from the stem of the carrier to the center of the token) divided up as you wish. This placement counts as moving through scenery when placed through or onto scenery.';
  const BATTALION_RANGE_TIP = 'Battalions are deployed by launching their associated Asset. Each of these have different targets for their Battalions. These resolve immediately so do not need tokens, place 1 Battalion on their target for each Asset being launched at it. These Assets may only be launched at targets within their range, measured from the launching Carrier\'s stem to the center of the targeted site.\n\nWhen you deploy Battalions to Dropsites, you may instead deploy them to a specific Feature on that Dropsite, dividing the total Battalions deployed as you choose between Dropsite and Feature.';

  // Verbatim activation rules (Rulebook §8.3.x) behind each launch asset's NAME.
  // Tap/click the Load name to read these; <b> marks the book's bold. Fire Ships
  // are Bombers, so they reproduce the Bomber activation after their own note.
  const _BOMBER_ACTIVATION = 'When a player activates Bombers, follow these steps in order\nA. Form Wings\nB. Bomber Movement\nC. Bomber Attacks\nD. Remove Attackers\n\nAssets perform each step simultaneously; form all Wings before moving and move all Wings before attacking.\n\n<b>Form Wings</b>\nDuring this step, you may form your Bombers into Wings and divide into Wings.\n\n<b>Bomber Movement</b>\nFor each of your Bomber Wings, move them in a straight line up to their Thrust value in any direction.\n\n<b>Bomber Attacks</b>\nBombers in base contact with a Ship or Space Station may be used to attack that Ship or Space Station. Bombers cannot attack a Space Station with friendly Battalions or friendly Ships. Only Bombers with the Bombardment special rule may attack Descent Groups in Atmosphere or Cities, treating its template as a base. When you attack with a Wing, All Bombers in that Wing contribute to the attack. Declare the use of all Bombers you wish to attack with before proceeding.\n\nDeclare all Bomber attacks before rolling any dice.\n\nBombers attack as if they were a weapon with the stats in their profile, following the attack sequence from 7.3.3 Roll to Hit onwards. <b>Each type of Bomber attacking the same target combines into a single roll for that type of Bomber</b>, counting as a separate Weapon System.\n\nDamage from a Wing is only allocated to the Ship it attacked. Any excess damage from the attack is lost.\n\n<b>Remove Attackers</b>\nAfter completing an attack with Bombers, remove the attacking Bombers from play.';
  const LAUNCH_RULES = {
    fighters: { title: 'Activating Fighters', text: 'When a player activates Fighters, follow these steps in order:\nA. Form Wings\nB. Fighter Movement\nC. Fighter Attacks\n\nAssets perform each step simultaneously; form all Wings before moving and move all Wings before attacking.\n\n<b>Form Wings</b>\nDuring this step, you may form your Fighters into Wings and divide into Wings.\n\n<b>Fighter Movement</b>\nFor each of your Fighter Wings, move them in a straight line up to their Thrust value in any direction.\n\n<b>Fighter Attacks</b>\nFighters in base contact with an enemy Fighter or Bomber Wing may attack one of those Wings. Declare the use of all Fighters you wish to attack with before proceeding.\n\nIf attacking a Bomber Wing, remove the attacking Fighters and defending Bombers equally until only one of those Wings remains.\n\nIf attacking a Fighter Wing, remove all the Fighters in the smaller Wing and the same number of Fighters in the larger.\n\nOnce all their attacks have been resolved, the Fighter’s activation is over. Any remaining Fighters can activate again in the next round' },
    bombers: { title: 'Activating Bombers', text: _BOMBER_ACTIVATION },
    fireships: { title: 'Fire Ships', text: 'Fire Ships are a type of Bomber and follow the above rules for Activating Bombers.\n\n' + _BOMBER_ACTIVATION },
    torpedoes: { title: 'Activating Torpedoes', text: 'First, move your Torpedoes in a straight line in any direction up to their Thrust.\n\nThey may then attack any Ship or Space Station they are in base contact with. <b>Only Torpedoes with the Bombardment special rule may attack Cities or attack Descent Groups in Atmosphere</b>. Torpedoes attack as if they were a Weapon with the stats in their profile. <b>Torpedoes can only damage the attacked Ship</b>. Declare the use of all Torpedoes you wish to attack with before proceeding.\n\n<b>When a Torpedo attacks, remove the attacking Torpedo from play after completing the attack.</b>' },
    mines: { title: 'Mines', text: '<b>Mines cannot move or be moved once launched</b>. Instead, whenever an enemy Ship in Orbit moves through a Mine’s Thrust, you may have that Mine attack that Ship.\n\nMines attack as if they were a weapon with the stats in their profile. Every Mine attacking the same target combines into one roll. Remove a Mine after completing an attack with it. Roll for this attack when the Ship completes its movement, choosing a point within the Mine’s Thrust as the enemy Ship’s position and Orbital Layer for this attack, even if it ends its movement out of range and on a different Orbital Layer. Use this point for any explosion effects due to this attack. <b>Mines can only damage the attacked Ship.</b>\n\nMines may be used against torpedoes that move through the Mines’ Thrust. Mines used this way ignore the penalties for attacking Torpedoes.' },
    // Battalion-deployers: clicking the name shows their verbatim Target (where the
    // Battalion is placed). The Range column still carries the general deploy rule.
    bulklanders: { title: 'Bulk Landers', text: '<b>Target:</b> Dropsites on any orbital layer. If that Dropsite or its Features have enemy Battalions on them, 2 Bulk Landers are needed to place 1 Battalion.' },
    dropships: { title: 'Dropships', text: '<b>Target:</b> Dropsites on the same orbital layer.' },
    boardingpods: { title: 'Boarding Pods', text: '<b>Target:</b> Space Stations and enemy Ships in the same Orbital Layer.' },
    droppods: { title: 'Drop Pods', text: '<b>Target:</b> Cities.' }
  };
  // Map an asset name to its rule key (null = no tooltip). Combat assets show their
  // activation rules; battalion-deployers show their Target.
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

  // Build a launch-asset stat table for a list of loads (each load = {name, launch,
  // special}; the name may be "A & B" → one row per sub-asset). Resolves each asset's
  // full stats (Thrust/Att/Lock/Dmg/Special) from the faction's launchAssets. Reused
  // by the ship launch table AND by modular pickers so every launch option shows its
  // full statblock. `compact` tightens it for an inline option sheet.
  function buildLaunchTable(factionKey, allLoads, compact) {
    const factionInfo = shipDB[factionKey];
    if (!factionInfo || !allLoads || !allLoads.length) return '';
    const assetsByName = {};
    (factionInfo.launchAssets || []).forEach(a => { assetsByName[a.name.toLowerCase()] = a; });
    // Consolidate identical loads (e.g. two "Fighters & Bombers" launch bays from two
    // hardpoints) into ONE block. Launch capacity ADDS UP, so two Launch 2 bays read as
    // a single "Launch 4" — never "Launch 2 ×2". Loads are keyed by name+special (not
    // launch value) so different-rated copies still merge and sum. A "×N" count is only
    // kept as a fallback for loads whose launch value isn't numeric (can't be summed).
    const grouped = [];
    const byKey = new Map();
    allLoads.forEach(load => {
      if (!load.name) return;
      const key = `${load.name}|${load.special ?? ''}`;
      const n = parseInt(load.launch, 10);
      if (byKey.has(key)) {
        const g = byKey.get(key);
        if (Number.isFinite(n) && Number.isFinite(g._launchNum)) { g._launchNum += n; g.launch = String(g._launchNum); }
        else g.count++;
      } else {
        const g = { ...load, count: 1, _launchNum: Number.isFinite(n) ? n : null };
        byKey.set(key, g); grouped.push(g);
      }
    });
    let body = '';
    grouped.forEach(load => {
      if (!load.name) return;
      const parts = load.name.split(/\s*&\s*/).map(p => p.trim()).filter(Boolean);
      const loadSpecial = (load.special && load.special !== '-') ? load.special : '';
      const countTag = load.count > 1 ? `<span class="lt-count" title="${load.count} sets">×${load.count}</span>` : '';
      const launchCell = `<td class="lt-launch" rowspan="${parts.length}">${esc(String(load.launch ?? '-'))}${countTag}${loadSpecial ? `<span class="lt-launch-note">${renderWeaponSpecialChips(loadSpecial)}</span>` : ''}</td>`;
      parts.forEach((part, i) => {
        const a = assetsByName[part.toLowerCase()] || { name: part };
        const hasStats = a.attack !== undefined;
        const dmg = hasStats
          ? `${esc(String(a.damage ?? ''))}${a.type ? `<span class="dmg-type dmg-type-${esc(a.type)}">${esc(a.type)}</span>` : ''}`
          : '-';
        let special = '-';
        if (a.special && a.special !== '-') special = renderWeaponSpecialChips(a.special);
        else if (a.ksReroll !== undefined) special = closeProtectionChip(a.ksReroll);
        const drKey = part.toLowerCase();
        const isBattalion = DEPLOY_RANGE[drKey] !== undefined;
        const range = isBattalion ? DEPLOY_RANGE[drKey] : '6"';
        const rangeTip = isBattalion ? BATTALION_RANGE_TIP : LAUNCH_RANGE_TIP;
        const rangeCell = `<td class="lt-range has-tooltip" data-rule-desc="${escAttr(rangeTip)}" onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">${esc(range)}</td>`;
        const lrKey = launchRuleKey(part);
        const loadCell = lrKey
          ? `<td class="lt-load lt-load-rule has-tooltip" data-rule-desc="${escAttr(LAUNCH_RULES[lrKey].text)}" onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">${esc(part)}</td>`
          : `<td class="lt-load">${esc(part)}</td>`;
        body += `<tr>
          ${i === 0 ? launchCell : ''}
          ${loadCell}
          ${rangeCell}
          <td>${esc(String(a.thrust ?? '-'))}</td>
          <td>${hasStats ? esc(String(a.attack)) : '-'}</td>
          <td>${hasStats ? esc(String(a.lock)) : '-'}${hasStats && critOnFor(a, loadSpecial) ? `<span class="weapon-col-crit">crit ${esc(critOnFor(a, loadSpecial))}</span>` : ''}</td>
          <td>${dmg}</td>
          <td class="lt-special">${special}</td>
        </tr>`;
      });
    });
    return `<div class="launch-table-wrap${compact ? ' sys-opt-sheet' : ''}">
      <table class="launch-table">
        <thead><tr><th>Launch</th><th>Load</th><th>Range</th><th>Thrust</th><th>Att</th><th>Lock</th><th>Dmg</th><th>Special</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
  }

  function renderLaunchTable(factionKey, dbShip, ship) {
    const factionInfo = shipDB[factionKey];
    if (!factionInfo || !dbShip) return '';
    const allLoads = [...(dbShip.loads || [])];
    (dbShip.loadoutOptions || []).forEach((lo, loIdx) => {
      const selIdx = (ship && ship.loadouts && ship.loadouts[loIdx] !== undefined) ? ship.loadouts[loIdx] : 0;
      const selOpt = lo.options[selIdx];
      if (selOpt && selOpt.loads) allLoads.push(...selOpt.loads);
    });
    // Launch from selected systems/hardpoints (Resistance modular ships build their
    // launch entirely from chosen options), so those assets show their stats too.
    if (ship && Array.isArray(ship.systems) && ship.systems.length) {
      const list = systemsListFor(dbShip, factionKey);
      if (list) ship.systems.forEach(name => { const o = findSystemOption(list, name); if (o && o.loads) allLoads.push(...o.loads); });
    }
    return buildLaunchTable(factionKey, allLoads);
  }

  // Group-wide dedup across all ships (kept for callers that need it).
  function collectGroupLaunchAssets(group, factionKey) {
    const needed = new Set();
    const result = [];
    group.ships.forEach(ship => {
      const dbShip = findShipInDB(factionKey, ship.groupCategory, ship.shipKey);
      collectShipLaunchAssets(factionKey, dbShip, ship).forEach(a => {
        const key = a.name.toLowerCase();
        if (!needed.has(key)) { needed.add(key); result.push(a); }
      });
    });
    return result;
  }

  // Renders the full launch asset reference panel — stat table for each
  // asset type the group's ships can launch.
  function renderLaunchAssetReference(assets, plain) {
    if (!assets || assets.length === 0) return '';

    // One aligned table: offensive assets carry full stats; fighters (defensive)
    // leave the combat columns blank and show Close Protection in the Special col,
    // so every column lines up under one set of headers.
    const offensive = assets.filter(a => a.attack);
    const defensive = assets.filter(a => a.ksReroll !== undefined && !a.attack);
    if (!offensive.length && !defensive.length) return '';

    // Deploy (launch) range: assets launch within 6" of the carrier by default;
    // Dropships / Boarding Pods / Drop Pods are 3" (rulebook 8). The assets in this
    // reference (Fighters/Bombers/Torpedoes/Mines/Fire Ships) are all 6".
    const launchRange = name => /dropship|drop\s*pod|boarding\s*pod/i.test(name || '') ? '3"' : '6"';
    const offRow = a => {
      const typeLabel = WEAPON_TYPE_LABELS[a.type] || a.type || '';
      const typeCell = a.type ? `<span class="dmg-type dmg-type-${esc(a.type)}">${esc(a.type)}</span>` : '';
      const special = (a.special && a.special !== '-') ? (plain ? specialKeywordsHtml(a.special) : renderWeaponSpecialChips(a.special)) : '';
      return `<tr>
        <td class="lar-name">${esc(a.name)}</td>
        <td>${esc(launchRange(a.name))}</td>
        <td>${esc(a.thrust || '')}</td>
        <td>${a.attack || ''}</td>
        <td>${a.lock || ''}${weaponCritOn(a) ? `<span class="dp-w-crit">crit ${esc(weaponCritOn(a))}</span>` : ''}</td>
        <td>${a.damage || ''}</td>
        <td class="lar-type" title="${esc(typeLabel)}">${typeCell}</td>
        <td class="lar-special">${special}</td>
      </tr>`;
    };
    const defRow = a => `<tr>
      <td class="lar-name">${esc(a.name)}</td>
      <td>${esc(launchRange(a.name))}</td>
      <td>${esc(a.thrust || '')}</td>
      <td></td><td></td><td></td><td></td>
      <td class="lar-special">${plain ? `Close Protection (re-roll ${esc(String(a.ksReroll))})` : closeProtectionChip(a.ksReroll)}</td>
    </tr>`;

    return `<div class="launch-ref">
      <table class="launch-ref-table">
        <thead><tr>
          <th class="lar-name">Asset</th><th title="Launch range from the carrier">Launch</th><th>Thrust</th><th>Att</th><th>Lk</th><th>Dmg</th><th>Type</th><th class="lar-special">Special</th>
        </tr></thead>
        <tbody>${offensive.map(offRow).join('')}${defensive.map(defRow).join('')}</tbody>
      </table>
    </div>`;
  }

  // ── Helpers ──
  function findShipInDB(factionKey, category, shipKey) {
    const faction = shipDB[factionKey];
    if (!faction || !faction.groups) return null;
    const group = faction.groups[category];
    if (!group || !group.ships) return null;
    return group.ships[shipKey] || null;
  }

  function esc(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = String(str);
    return div.innerHTML;
  }

  // esc() leaves quotes intact (fine for text nodes); for an HTML ATTRIBUTE value
  // wrapped in double quotes we must also escape " (e.g. inch marks in rules text).
  function escAttr(str) { return esc(str).replace(/"/g, '&quot;'); }

  // Rule/description text: escape everything, then re-allow our own <b> emphasis
  // (rules text stores verbatim bold via <b> tags) and turn newlines into breaks.
  function ruleHtml(str) { return esc(str).replace(/&lt;(\/?)b&gt;/g, '<$1b>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>'); }

  // Fighters' defensive value is the Close Protection re-roll count (per faction).
  // Render it as a tooltip chip carrying the verbatim §8.3.3.1 rule. Note: the
  // re-rolls apply to Kinetic OR Energy saves, so the label deliberately omits "KS".
  function closeProtectionChip(rerolls) {
    const cp = lookupRuleFull('Close Protection') || { description: '', page: '' };
    return `<span class="rule-chip rule-chip-sm has-tooltip" data-rule-desc="${esc(cp.description)}" data-rule-page="${esc(cp.page || '')}" onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">Close Protection (re-roll ${esc(String(rerolls))})</span>`;
  }

  // Lore/namesake text may carry markdown links: [label](https://...). Convert
  // those to safe new-tab links; everything else is escaped (XSS-safe — only
  // http(s) URLs are turned into links, all other text is escaped).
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

  // Render the "Recorded ships of the class" list. Entries may carry a trailing
  // sub-faction tag, e.g. "Equatorial (Independents)" / "Purgatory (Kalium)". When
  // present, the tag marks the end of that sub-faction's run, so the flat list is
  // split into separate underlined-header columns instead of one mixed list.
  // A trailing "(label)" in a famousShips entry only opens a sub-faction column when
  // the label is an actual faction/operator. Anything else — a descriptive note like
  // "(Manticore class)" or a markdown link's "(url)" — stays inline as part of the name.
  const FAMOUS_COL_TAG = /^(UCM|PHR|Scourge|Shaltari|Resistance|Bioficers?|Independents?|Kalium|Vega Scrapfleet)$/i;

  function renderFamousShips(prefix, famousShips) {
    // famousShips is normally an array; tolerate a legacy "A, B, C" string too.
    if (typeof famousShips === 'string') famousShips = famousShips ? famousShips.split(', ') : [];
    if (!famousShips || famousShips.length === 0) return '';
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
    const head = `<strong>${esc(prefix || 'Known ships of the class:')}</strong>`;
    if (!tagged || groups.length < 2) {
      const flat = (groups.length ? groups.flatMap(g => g.ships) : famousShips.map(String));
      return `<div class="lore-famous-ships">${head}<ul>${flat.map(s => `<li>${loreLinks(s)}</li>`).join('')}</ul></div>`;
    }
    const cols = groups.map(g =>
      `<div class="lore-famous-col">${g.label ? `<span class="lore-famous-subhead">${esc(g.label)}</span>` : ''}<ul>${g.ships.map(s => `<li>${loreLinks(s)}</li>`).join('')}</ul></div>`
    ).join('');
    return `<div class="lore-famous-ships">${head}<div class="lore-famous-cols">${cols}</div></div>`;
  }

  // A variant's famousShips may be a legacy "A, B, C" string or an array (the newer
  // faction-column form). Normalise to the array formatLore expects, carrying the
  // variant's own prefix (falling back to a generic label).
  function variantFamous(v) {
    const ships = Array.isArray(v.famousShips) ? v.famousShips
      : (v.famousShips ? String(v.famousShips).split(', ') : []);
    return { ships, prefix: v.famousShipsPrefix || (ships.length ? 'Famous ships of the class:' : '') };
  }

  function formatLore(loreText, famousShipsPrefix, famousShips) {
    if (!loreText && (!famousShips || famousShips.length === 0)) return '';
    let html = '';
    if (loreText) {
      html += loreText.split(/\n\n+/).map(p => `<p>${loreLinks(p.trim())}</p>`).join('');
    }
    html += renderFamousShips(famousShipsPrefix, famousShips);
    return html;
  }

  function formatTimeAgo(date) {
    const now = Date.now();
    const diff = now - date.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo ago`;
    return `${Math.floor(months / 12)}y ago`;
  }

  // ── Ship Detail Modal ──
  // Hero art carousel: primary art + alternate resin sculpt(s) + counts-as variant
  // art, switchable from the top of the detail (arrows on desktop, swipe/dots on
  // mobile). State is reset each time the detail opens.
  let detailHeroArts = [];
  let detailHeroIdx = 0;
  // Per-card hero-art state for the BUILDER detail panel (keyed by ship.id), so
  // each ship card cycles its alternate sculpts independently of the modal.
  const builderHeroArts = {};
  const builderHeroIdx = {};
  function cycleBuilderArt(shipId, delta) {
    const arts = builderHeroArts[shipId];
    if (!arts || arts.length < 2) return;
    const idx = ((builderHeroIdx[shipId] || 0) + delta + arts.length) % arts.length;
    builderHeroIdx[shipId] = idx;
    const cur = arts[idx];
    const wrap = document.querySelector(`.ship-card-image[data-ship-art="${shipId}"]`);
    if (!wrap) return;
    const im = wrap.querySelector('img'); if (im) { im.src = cur.src; im.alt = cur.label; }
    const label = wrap.querySelector('.hero-art-label'); if (label) label.textContent = cur.label;
    wrap.querySelectorAll('.hero-art-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
    // Persist the chosen sculpt on the ship so it sticks (and shows on the
    // overview card art too); re-render the overview to reflect it.
    if (currentFleet) {
      for (const g of currentFleet.battleGroups) {
        const sh = g.ships.find(s => s.id === shipId);
        if (sh) { sh.artIdx = idx; saveFleets(); break; }
      }
      renderOverviewPanel();
    }
  }
  function cycleShipArt(delta) {
    if (detailHeroArts.length < 2) return;
    detailHeroIdx = (detailHeroIdx + delta + detailHeroArts.length) % detailHeroArts.length;
    const cur = detailHeroArts[detailHeroIdx];
    const wrap = document.querySelector('#detail-ship-body .detail-hero-image');
    if (!wrap) return;
    const img = wrap.querySelector('img'); if (img) { img.src = cur.src; img.alt = cur.label; }
    const label = wrap.querySelector('.hero-art-label'); if (label) label.textContent = cur.label;
    wrap.querySelectorAll('.hero-art-dot').forEach((d, i) => d.classList.toggle('active', i === detailHeroIdx));
  }

  // `ref` = the Unit Reference is asking: the same ship card, plus everything a
  // player could take on it (launch table, every loadout option's guns and
  // launch, the hardpoint list, the Deployable Features, the Ship Rules text and
  // the full rules of all of it). The picker's modal keeps its shorter card.
  function openShipDetail(faction, category, shipKey, addable, ref) {
    const dbShip = findShipInDB(faction, category, shipKey);
    if (!dbShip) return;

    // A flagship's title is the ship: its proper name and class if it has one
    // ("Fortune's Fancy (Tribune Battlecruiser)"), the class alone otherwise. The
    // admiral is named on the Admiral Abilities block further down.
    document.getElementById('detail-ship-name').textContent =
      category === 'famous_admirals' ? flagshipLabel(dbShip, true) : dbShip.name;
    const body = document.getElementById('detail-ship-body');

    const img = dbShip.image;
    const tonnage = tonLabel(dbShip.tonnage) || CATEGORY_LABELS[category] || category;
    const badges = [];
    if (dbShip.isUnique) badges.push('<span class="ship-badge ship-badge-unique">Unique</span>');
    else if (dbShip.isRare) badges.push('<span class="ship-badge ship-badge-rare">Rare</span>');
    if (dbShip.groupMax > 1) badges.push(`<span class="ship-badge ship-badge-group">${dbShip.groupMin || 1}–${dbShip.groupMax}</span>`);

    const statsHtml = renderStatGrid(dbShip);

    // Weapons
    const wpns = dbShip.weapons || [];
    let weaponsHtml = '';
    if (wpns.length > 0) {
      weaponsHtml = '<div class="weapon-list">' + renderWeaponHeader() + wpns.map(renderWeaponRow).join('') + '</div>';
    }

    // Loadout options
    let loadoutsHtml = '';
    const loadoutOpts = dbShip.loadoutOptions || [];
    if (loadoutOpts.length > 0) {
      loadoutsHtml = '<div class="detail-section-label">Loadout Options</div>';
      loadoutsHtml += loadoutOpts.map(lo => {
        const items = lo.options.map(opt => {
          const costLabel = opt.cost > 0 ? ` (+${opt.cost} pts)` : opt.cost < 0 ? ` (${opt.cost} pts)` : ' (free)';
          const optWpns = opt.weapons || [];
          let wpnDetail = '';
          if (optWpns.length > 0) {
            wpnDetail = '<div class="weapon-list" style="margin-top:var(--sp-xs)">' + renderWeaponHeader() + optWpns.map(renderWeaponRow).join('') + '</div>';
          }
          if (ref && opt.loads && opt.loads.length) wpnDetail += buildLaunchTable(faction, opt.loads, true);
          if (ref && opt.gainRules && opt.gainRules.length) wpnDetail += `<div class="special-rules">${renderWeaponSpecialChips(opt.gainRules.join(', '))}</div>`;
          const redundant = optWpns.length && optWpns.every(w => w.name === opt.name);
          return `<div class="detail-loadout-option">
            <div class="detail-loadout-name">${redundant ? costLabel.replace(/^ \(|\)$/g, '').trim() || 'Included' : esc(opt.name) + costLabel}</div>
            ${wpnDetail}
          </div>`;
        }).join('');
        return `<div class="detail-loadout-group">
          <div class="detail-loadout-title">${esc(lo.name)}</div>
          ${items}
        </div>`;
      }).join('');
    }

    // Launch assets. Launch capacity adds up: merge identical launch bays (name+special)
    // and sum their numeric launch values, so two "Fighters & Bombers" Launch 2 bays read
    // as a single Launch 4 row, not two "Launch 2" rows.
    const loads = [];
    const _loadKeys = new Map();
    (dbShip.loads || []).forEach(l => {
      if (!l || !l.name) return;
      const n = parseInt(l.launch, 10);
      const key = Number.isFinite(n) ? `${l.name}|${l.special ?? ''}` : null;
      if (key && _loadKeys.has(key)) { const g = _loadKeys.get(key); g._n += n; g.launch = String(g._n); }
      else { const g = { ...l, _n: Number.isFinite(n) ? n : null }; if (key) _loadKeys.set(key, g); loads.push(g); }
    });
    let loadsHtml = '';
    if (ref) {
      loadsHtml = buildLaunchTable(faction, dbShip.loads || []);
    } else if (loads.length > 0) {
      loadsHtml = loads.map(l =>
          `<div class="load-row"><span class="load-row-name">${esc(l.name)}</span>
          <div class="weapon-row-stats"><span class="weapon-stat-chip">Launch ${l.launch}</span>
          ${l.special && l.special !== '-' ? `<span class="weapon-stat-chip">${esc(l.special)}</span>` : ''}
          </div></div>`
        ).join('');
    }

    // Special rules with full descriptions
    const ruleDetails = dbShip.specialRuleDetails || [];
    const ruleRows = ruleDetails.map(r => ({ name: r.name, page: r.page, desc: r.description }));
    // High Power is intentionally NOT auto-listed here just because a weapon carries
    // Overcharge. It only matters situationally (when a weapon is actually Overcharged),
    // so it is folded into the Overcharge chip's own tooltip instead of being surfaced
    // as if the ship natively has the rule.
    let rulesHtml = '';
    if (ref) {
      const gloss = renderShipRulesGlossary(dbShip, null, { faction });
      rulesHtml = gloss ? `<div class="detail-section-label">Special Rules</div>${gloss}` : '';
    } else if (ruleRows.length > 0) {
      rulesHtml = '<div class="detail-section-label">Special Rules</div><div class="detail-rules-list">' +
        ruleRows.map(r => {
          const page = r.page ? ` <span class="detail-rule-page">p.${esc(r.page)}</span>` : '';
          return `<div class="detail-rule-entry">
            <span class="detail-rule-name">${esc(r.name)}${page}</span>
            ${r.desc ? `<span class="detail-rule-desc">${ruleHtml(r.desc)}</span>` : ''}
          </div>`;
        }).join('') + '</div>';
    }

    // Famous-admiral abilities — the unique abilities this admiral grants, plus how
    // many they pick from the faction Abilities Table. Only for famous admirals.
    let admiralHtml = '';
    if (category === 'famous_admirals') {
      const abils = dbShip.special_abilities || [];
      const picks = dbShip.ability_picks || 0;
      let inner = abils.map(ab =>
        `<div class="detail-rule-entry"><span class="detail-rule-name">${esc(ab.name || '')}${ab.cost ? ` <span class="detail-ability-cost">${esc(ab.cost)}</span>` : ''}</span>${ab.effect ? `<span class="detail-rule-desc">${esc(ab.effect)}</span>` : ''}</div>`
      ).join('');
      if (picks) inner += `<div class="detail-ability-picks">Also chooses <b>${picks}</b> from the faction Abilities Table (each Ability only once per list).</div>`;
      if (inner) {
        admiralHtml = `<div class="detail-section-label">${esc(dbShip.admiralName || 'Admiral')}${dbShip.level ? ` <span class="detail-rule-page">Level ${esc(dbShip.level)}</span>` : ''}</div><div class="detail-rules-list">${inner}</div>`;
      }
    }

    // Variants
    let variantsHtml = '';
    if (dbShip.variants && dbShip.variants.length > 0) {
      variantsHtml = `<div class="detail-lore">
        <div class="detail-section-label">Also available as</div>
        ${dbShip.variants.map(v => { const vf = variantFamous(v); const vNamesake = namesakeDiv(v.namesake, v.name); return `<div style="margin-bottom:var(--sp-md);display:flex;gap:var(--sp-md);align-items:flex-start">
          ${v.image ? `<img src="${esc(v.image)}" alt="${esc(v.name)}" loading="lazy" style="height:80px;width:auto;object-fit:contain;border-radius:var(--radius-sm)" onerror="this.style.display='none'">` : ''}
          <div style="flex:1;min-width:0">
            <div style="font-weight:var(--weight-semibold)">${esc(v.name)}</div>
            <div class="text-muted" style="font-size:var(--text-sm)">${esc(v.note)}</div>
            ${v.lore ? `<div class="text-rules" style="margin-top:var(--sp-xs)">${formatLore(v.lore, vf.prefix, vf.ships)}</div>` : ''}
            ${vNamesake}
            ${specsDiv(v.specs)}
          </div>
        </div>`; }).join('')}
      </div>`;
    }

    // Lore
    let loreHtml = '';
    const detailNamesake = namesakeDiv(dbShip.namesake, dbShip.name);
    if (dbShip.lore || detailNamesake) {
      loreHtml = `<div class="detail-lore">
        <div class="detail-section-label">Lore</div>
        <div class="text-rules">${formatLore(dbShip.lore, dbShip.famousShipsPrefix, dbShip.famousShips)}${detailNamesake}${specsDiv(dbShip.specs)}${crewDiv(dbShip.crew)}${cityMapHtml(dbShip.name)}</div>
      </div>`;
    }

    // Hero art = primary + alternate resin sculpt(s) + counts-as variant art,
    // switchable from the top (this toggle replaces the old static bottom image).
    const altArt = shipAltArt(dbShip.name);
    detailHeroArts = [];
    if (img) detailHeroArts.push({ src: img, label: 'Standard sculpt' });
    altArt.forEach(a => detailHeroArts.push({ src: a, label: 'Resin sculpt' }));
    (dbShip.variants || []).forEach(v => { if (v.image) detailHeroArts.push({ src: v.image, label: v.name }); });
    detailHeroIdx = 0;
    const multiArt = detailHeroArts.length > 1;

    body.innerHTML = `
      <div class="detail-hero">
        ${img ? `<div class="detail-hero-image${multiArt ? ' has-alts' : ''}">
          ${shopLinkImg(dbShip.name, `<img src="${esc(img)}" alt="${esc(dbShip.name)}" loading="lazy" onerror="this.style.display='none'">`, dbShip)}
          ${multiArt ? `<button class="hero-art-arrow hero-art-prev" onclick="event.preventDefault();event.stopPropagation();App.cycleShipArt(-1)" aria-label="Previous sculpt">‹</button><button class="hero-art-arrow hero-art-next" onclick="event.preventDefault();event.stopPropagation();App.cycleShipArt(1)" aria-label="Next sculpt">›</button><div class="hero-art-meta"><span class="hero-art-label">${esc(detailHeroArts[0].label)}</span><span class="hero-art-dots">${detailHeroArts.map((_, i) => `<span class="hero-art-dot${i === 0 ? ' active' : ''}"></span>`).join('')}</span></div>` : ''}
        </div>` : ''}
        <div class="detail-hero-info">
          <div class="detail-hero-tonnage ship-tonnage-label ship-tonnage-${category}">${esc(tonnage)}</div>
          <div class="detail-hero-cost">${dbShip.points} pts</div>
          ${badges.length > 0 ? `<div class="flex gap-xs">${badges.join('')}</div>` : ''}
          ${statsHtml}
          ${addable ? (category === 'famous_admirals'
            ? `<button class="btn btn-primary detail-add-btn" onclick="App.closeModal('modal-ship-detail'); App.addFamousAdmiralFromPicker('${shipKey}')">+ Add Admiral</button>`
            : `<button class="btn btn-primary detail-add-btn" onclick="App.addShipToGroup('${shipKey}','${category}'); App.closeModal('modal-ship-detail')">+ Add to fleet</button>`) : ''}
        </div>
      </div>
      ${admiralHtml}
      ${weaponsHtml}
      ${loadoutsHtml}
      ${loadsHtml}
      ${ref ? renderSystemsPicker(null, dbShip, '', faction, true) : ''}
      ${ref ? renderFeatureCarrierBlock(null, dbShip, '', { faction }) : ''}
      ${ref && dbShip.rulesText ? `<div class="ship-rules-block">
        <div class="ship-rules-block-label">Ship Rules</div>
        <div class="ship-rules-block-text">${esc(dbShip.rulesText)}</div>
      </div>` : ''}
      ${rulesHtml}
      ${ref ? renderShipModels(dbShip) : ''}
      ${loreHtml}
      ${variantsHtml}
    `;

    openModal('modal-ship-detail');
  }

  // ── Unit Reference ─────────────────────────────────────────────────────────
  // Every ship a faction can field, browsable without building a fleet: line
  // ships by weight class (the picker's own buckets and order), famous admirals'
  // flagships under their flagship's class (their own profile, never the line
  // ship's), Misc ships with the picker's Misc tag, and the space stations. The
  // grid is the ship picker's card and a ship opens the picker's ship card with
  // `ref` set, so the reference cannot drift from what the builder shows.
  // Routes: #units, #units/<faction>, #units/<faction>/<ship>.
  let unitsState = { faction: 'ucm', search: '', cat: 'all' };
  let unitsBuilt = '';
  let unitsDetailHash = '';   // the #units/<faction>/<ship> address of the open ship card
  const UNIT_CAT_ORDER = [...CATEGORY_ORDER, 'station'];
  const unitCatLabel = c => c === 'station' ? 'Space Stations' : (CATEGORY_LABELS[c] || c);
  const unitSlug = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // Civilian Ships tab: the cross-faction Misc ships, shown once after Resistance
  // instead of inside every faction. Every faction file carries its own copy;
  // UCM's has them all. Palatine and the Kalium KNCs are Resistance ships that
  // happen to be flagged Misc, so they stay with their factions.
  const UNITS_TABS = [...Object.keys(FACTION_LABELS), 'civilian'];
  const UNITS_LABELS = { ...FACTION_LABELS, civilian: 'Civilian Ships' };
  const UNITS_COLORS = { ...FACTION_COLORS, civilian: '#8a8f98' };
  const FACTION_OWNED_MISC = new Set(['39f3-e983-5400-5b03', '675e-18e1-0e9c-c3f1', '5554-9f7d-880e-8f1f']);
  function unitsDb(fk) { return fk === 'civilian' ? 'ucm' : fk; }
  const isCivilianShip = (key, data) => !!data.additional && !FACTION_OWNED_MISC.has(key);

  // One entry per thing on the screen, each with a URL slug that stays put: line
  // ships claim theirs first, then flagships (by admiral name), then stations.
  function unitEntries(fk) {
    const fdb = shipDB[unitsDb(fk)];
    if (!fdb) return [];
    const civ = fk === 'civilian';
    const out = [];
    const used = new Set();
    const slugFor = (name, alt) => {
      let s = unitSlug(name);
      if (used.has(s)) s = unitSlug(name + ' ' + alt);
      const base = s;
      for (let n = 2; used.has(s); n++) s = `${base}-${n}`;
      used.add(s);
      return s;
    };
    CATEGORY_ORDER.forEach(cat => {
      Object.entries((fdb.groups[cat] || {}).ships || {}).forEach(([key, data]) => {
        if (data.type === 'launch_asset') return;
        if (isCivilianShip(key, data) !== civ) return;
        out.push({ kind: 'ship', key, data, category: cat, slug: slugFor(data.name, 'ship') });
      });
    });
    if (civ) return out;
    Object.entries((fdb.groups.famous_admirals || {}).ships || {}).forEach(([key, data]) => {
      out.push({ kind: 'famous', key, data, category: data.shipCategory || 'medium', slug: slugFor(data.admiralName || data.name, 'flagship') });
    });
    (fdb.spaceStations || []).forEach(ss => {
      out.push({ kind: 'station', key: ss.id, data: ss, category: 'station', slug: slugFor(ss.name, 'station') });
    });
    return out;
  }

  function unitHaystack(e) {
    const d = e.data;
    const bits = [d.name, d.admiralName, d.flagshipName, d.namesake, d.special,
      ...(d.special_rules || []), ...(d.specialRules || []).map(r => r.name),
      ...(d.special_abilities || []).map(a => a.name), ...(d.stationRules || []).map(r => r.name)];
    const wpn = w => { bits.push(w.name, w.special); };
    (d.weapons || []).forEach(wpn);
    (d.loads || []).forEach(l => bits.push(l.name, l.special));
    (d.loadoutOptions || []).forEach(lo => {
      bits.push(lo.name);
      (lo.options || []).forEach(o => { bits.push(o.name, ...(o.gainRules || [])); (o.weapons || []).forEach(wpn); (o.loads || []).forEach(l => bits.push(l.name)); });
    });
    return bits.filter(Boolean).join(' ').toLowerCase();
  }

  function unitsFiltered(fk) {
    const q = unitsState.search.trim().toLowerCase();
    return unitEntries(fk).filter(e =>
      (unitsState.cat === 'all' || e.category === unitsState.cat) && (!q || unitHaystack(e).includes(q)));
  }

  const unitPoints = e => e.kind === 'station' ? (e.data.cost || 0) : (e.data.points || 0);

  // A station on the grid, in the picker card's own markup.
  function renderStationRefCard(e, fk) {
    const ss = e.data;
    const art = stationArtPath(fk, ss);
    const rules = (ss.specialRules || []).map(r => r.name).filter(Boolean);
    const open = `App.openUnit('${fk}','${esc(e.slug)}')`;
    return `<div class="ship-card" onclick="${open}" onkeydown="if(event.key==='Enter'){${open}}" tabindex="0">
      <div class="ship-card-top">
        ${art ? `<div class="ship-card-image"><img src="${esc(thumbUrl(art))}" alt="${esc(ss.name)}" loading="lazy" onerror="this.style.display='none'"></div>` : ''}
        <div class="ship-card-info">
          <div class="ship-card-name">${esc(ss.name)}</div>
          <div class="ship-card-type">Space Station</div>
        </div>
        <div class="ship-card-cost">${ss.cost || 0}<span style="font-size:var(--text-sm);font-weight:var(--weight-regular)"> pts</span></div>
      </div>
      ${renderStatGrid(ss.stats || {})}
      ${rules.length ? `<div class="special-rules">${rules.map(n => {
        const r = (ss.specialRules || []).find(x => x.name === n);
        const full = (r && r.description) ? r : lookupRuleFull(n);
        return full && full.description
          ? `<span class="rule-chip has-tooltip" data-rule-desc="${esc(full.description)}" onclick="event.stopPropagation(); App.showRuleTooltip(event, this)">${esc(n)}</span>`
          : `<span class="rule-chip">${esc(n)}</span>`;
      }).join('')}</div>` : ''}
    </div>`;
  }

  async function renderUnits(param) {
    const el = document.getElementById('view-units');
    if (!el) return;
    const parts = String(param || '').split('/');
    const fk = UNITS_LABELS[parts[0]] ? parts[0] : unitsState.faction;
    if (fk !== unitsState.faction) unitsState = { faction: fk, search: '', cat: 'all' };
    await ensureFactionLoaded(unitsDb(fk));
    if (unitsBuilt !== fk) {
      const tabs = UNITS_TABS.map(k => `<button type="button" class="units-tab${k === fk ? ' active' : ''}" style="--acc:${UNITS_COLORS[k]}" aria-pressed="${k === fk}" onclick="App.navigate('units','${k}')">
          ${FACTION_ICONS[k] ? `<img src="${FACTION_ICONS[k]}" alt="">` : ''}${esc(UNITS_LABELS[k])}</button>`).join('');
      el.innerHTML = `<div class="units-wrap" style="--acc:${UNITS_COLORS[fk]}">
        <div class="units-tabs">${tabs}</div>
        <div class="units-toolbar">
          <input class="units-search" type="search" placeholder="Search" aria-label="Search ships, weapons and rules" value="${esc(unitsState.search)}" oninput="App.unitsSearch(this.value)">
          <div class="units-chips" id="units-chips"></div>
          <button type="button" class="btn btn-outline btn-sm units-print" onclick="App.printUnits()">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6V2h8v4M4 12H2V7h12v5h-2"/><rect x="4" y="10" width="8" height="4"/></svg>
            Print</button>
        </div>
        <div id="units-groups"></div>
      </div>`;
      unitsBuilt = fk;
    }
    renderUnitsGrid();
    const slug = parts[1] ? decodeURIComponent(parts[1]) : '';
    if (slug) openUnitDetail(fk, slug);
    else if (document.getElementById('modal-ship-detail')?.classList.contains('active')) closeModal('modal-ship-detail');
  }

  function renderUnitsGrid() {
    const fk = unitsState.faction;
    const all = unitEntries(fk);
    const cats = UNIT_CAT_ORDER.filter(c => all.some(e => e.category === c));
    const chips = document.getElementById('units-chips');
    if (chips) chips.innerHTML = ['all', ...cats].map(c =>
      `<button type="button" class="units-chip${unitsState.cat === c ? ' active' : ''}" aria-pressed="${unitsState.cat === c}" onclick="App.unitsCat('${c}')">${c === 'all' ? 'All' : esc(unitCatLabel(c))}</button>`).join('');
    const list = unitsFiltered(fk);
    const box = document.getElementById('units-groups');
    if (!box) return;
    const html = cats.map(cat => {
      const inCat = list.filter(e => e.category === cat).sort((a, b) => unitPoints(a) - unitPoints(b) || (a.data.name || '').localeCompare(b.data.name || ''));
      if (!inCat.length) return '';
      return `<section class="units-group">
        <h2 class="units-group-head">${esc(unitCatLabel(cat))}</h2>
        <div class="units-grid">${inCat.map(e => e.kind === 'station'
          ? renderStationRefCard(e, fk)
          : renderShipSelectCard({ key: e.key, data: e.data, category: e.category }, { faction: fk, db: unitsDb(fk), slug: e.slug })).join('')}</div>
      </section>`;
    }).join('');
    box.innerHTML = html || `<p class="units-empty">No ships match “${esc(unitsState.search)}”.</p>`;
  }

  // A card was clicked: open its ship card and put it in the address without a
  // new history entry, so Back closes the card rather than replaying it.
  function openUnit(fk, slug) {
    history.replaceState(history.state, '', `#units/${fk}/${slug}`);
    openUnitDetail(fk, slug);
  }

  function openUnitDetail(fk, slug) {
    const e = unitEntries(fk).find(x => x.slug === slug || x.key === slug);
    if (!e) return;
    unitsDetailHash = location.hash;
    if (e.kind !== 'station') {
      openShipDetail(unitsDb(fk), e.kind === 'famous' ? 'famous_admirals' : e.category, e.key, false, true);
      return;
    }
    const ss = e.data;
    const art = stationArtPath(fk, ss);
    detailHeroArts = [];
    const rules = (ss.specialRules || []).filter(r => r && r.name).map(r => {
      const full = r.description ? r : (lookupRuleFull(r.name) || {});
      return `<div class="detail-rule-entry"><span class="detail-rule-name">${esc(r.name)}${full.page ? ` <span class="detail-rule-page">p.${esc(full.page)}</span>` : ''}</span>${full.description ? `<span class="detail-rule-desc">${ruleHtml(full.description)}</span>` : ''}</div>`;
    }).join('');
    const stationRules = (ss.stationRules || []).map(r =>
      `<div class="detail-rule-entry"><span class="detail-rule-name">${esc(r.name)}</span><span class="detail-rule-desc">${linkKeywords(r.effect || '')}</span></div>`).join('');
    const wpns = ss.weapons || [];
    const spec = stationArmamentSpec(ss);
    const specials = new Set();
    wpns.forEach(w => String(w.special || '').split(',').forEach(s => { s = s.trim(); if (s && s !== '-') specials.add(s); }));
    const wRules = [...specials].map(n => lookupRuleFull(n)).map((full, i) => full && full.description
      ? `<div class="detail-rule-entry"><span class="detail-rule-name">${esc([...specials][i])}${full.page ? ` <span class="detail-rule-page">p.${esc(full.page)}</span>` : ''}</span><span class="detail-rule-desc">${ruleHtml(full.description)}</span></div>` : '').join('');
    document.getElementById('detail-ship-name').textContent = ss.name;
    document.getElementById('detail-ship-body').innerHTML = `
      <div class="detail-hero">
        ${art ? `<div class="detail-hero-image"><img src="${esc(art)}" alt="${esc(ss.name)}" loading="lazy" onerror="this.style.display='none'"></div>` : ''}
        <div class="detail-hero-info">
          <div class="detail-hero-tonnage">Space Station</div>
          <div class="detail-hero-cost">${ss.cost || 0} pts</div>
          ${renderStatGrid(ss.stats || {})}
        </div>
      </div>
      ${wpns.length ? `<div class="weapon-list">${renderWeaponHeader()}${wpns.map(renderWeaponRow).join('')}</div>` : ''}
      ${renderLaunchTable(fk, ss, ss)}
      ${spec ? renderStationArmamentPicker(ss, spec, { faction: fk }) : ''}
      ${rules || stationRules || wRules ? `<div class="detail-section-label">Special Rules</div><div class="detail-rules-list">${rules}${stationRules}${wRules}</div>` : ''}`;
    openModal('modal-ship-detail');
  }

  function unitsSearch(v) { unitsState.search = v || ''; renderUnitsGrid(); }
  function unitsCat(c) { unitsState.cat = c; renderUnitsGrid(); }

  // THE WHOLE FACTION ON PAPER, as the Dropzone builder's Unit Reference prints.
  // It is the fleet sheet with the fleet taken out: the same print-fleet header,
  // dp- ship cards packed two-up by weight class, launch-asset reference, rules
  // glossary and print preview. It prints what the screen shows, so a search or a
  // weight-class chip narrows the sheet too. Every option a ship could take is on
  // its card: loadout weapons join the weapon table marked with their loadout and
  // price; hardpoint lists, Deployable Features and station armaments print once
  // each after the cards, since several ships share them.
  function unitsPrintHTML() {
    const fk = unitsState.faction;
    const fdb = shipDB[unitsDb(fk)];
    if (!fdb) return '';
    const entries = unitsFiltered(fk).sort((a, b) =>
      UNIT_CAT_ORDER.indexOf(a.category) - UNIT_CAT_ORDER.indexOf(b.category)
      || unitPoints(a) - unitPoints(b) || (a.data.name || '').localeCompare(b.data.name || ''));
    const gloss = new Map();
    const addGloss = (n, d, p) => { n = String(n || '').trim(); if (n && d && !gloss.has(n)) gloss.set(n, { description: d, page: p || '' }); };
    const addSpecials = s => String(s || '').split(',').map(t => t.trim()).filter(t => t && t !== '-')
      .forEach(t => { const r = lookupRuleFull(t); if (r && r.description) addGloss(t, r.description, r.page); });
    const cost = c => c > 0 ? `+${c} pts` : c < 0 ? `${c} pts` : 'free';
    const launchNames = new Set();
    // Launch capacity adds up: identical bays read as one Launch value, as on the fleet sheet.
    const loadsLine = loads => {
      const out = [], byKey = new Map();
      (loads || []).forEach(l => {
        if (!l || !l.name) return;
        launchNames.add(l.name); addSpecials(l.special);
        const n = parseInt(l.launch, 10);
        const k = Number.isFinite(n) ? `${l.name}|${l.special ?? ''}` : null;
        if (k && byKey.has(k)) { const g = byKey.get(k); g._n += n; g.launch = String(g._n); }
        else { const g = { ...l, _n: Number.isFinite(n) ? n : null }; if (k) byKey.set(k, g); out.push(g); }
      });
      return out.map(l => `${esc(String(l.name))} (${esc(String(l.launch))}${l.special && l.special !== '-' ? ', ' + esc(l.special) : ''})`).join('; ');
    };
    const listsUsed = new Set();
    let carriers = false, genericStations = false;

    const card = e => {
      const d = e.data;
      const cat = e.category;
      const catTag = ` <span class="dp-group-cat dp-group-cat-${esc(cat)}">${esc(cat === 'station' ? 'Space Station' : (CATEGORY_LABELS[cat] || cat))}</span>`;
      if (e.kind === 'station') {
        const art = stationArtPath(fk, d);
        (d.specialRules || []).forEach(r => addGloss(r.name, r.description || (lookupRuleFull(r.name) || {}).description, r.page));
        (d.stationRules || []).forEach(r => addGloss(r.name, r.effect));
        (d.weapons || []).forEach(w => addSpecials(w.special));
        const spec = stationArmamentSpec(d);
        if (spec) genericStations = true;
        const names = [...(d.specialRules || []), ...(d.stationRules || [])].map(r => r.name).filter(Boolean);
        const launch = loadsLine(d.loads);
        return `<div class="dp-group" data-cat="station"><div class="dp-ship">
          <div class="dp-ship-head"><span class="dp-name">${esc(d.name)}${catTag}</span><span class="dp-pts">${d.cost || 0} pts</span></div>
          <div class="dp-card-top">${art ? `<img class="dp-thumb" src="${esc(thumbUrl(art))}" alt="" onerror="this.remove()">` : ''}${dpStatLine(d.stats || {})}</div>
          ${names.length ? `<div class="dp-systems"><b>Rules:</b> ${names.map(esc).join(', ')}</div>` : ''}
          ${dpWeaponTable(d.weapons || [])}
          ${launch ? `<div class="dp-loads"><b>Launch:</b> ${launch}</div>` : ''}
          ${spec ? `<div class="dp-systems"><b>Modules:</b> ${esc(stationPickLine(d, spec, true))}</div>` : ''}
        </div></div>`;
      }
      const weapons = (d.weapons || []).map(w => ({ ...w }));
      const optLines = (d.loadoutOptions || []).map(lo => {
        const parts = (lo.options || []).map(o => {
          (o.weapons || []).forEach(w => weapons.push({ ...w, note: `${lo.name}, ${cost(o.cost)}` }));
          (o.gainRules || []).forEach(addSpecials);
          const launch = loadsLine(o.loads);
          const extra = [...(o.gainRules || []).map(esc), launch ? 'Launch ' + launch : ''].filter(Boolean);
          return `${esc(o.name)} (${cost(o.cost)})${extra.length ? ': ' + extra.join(', ') : ''}`;
        });
        return `<div class="dp-systems"><b>${esc(lo.name)}:</b> ${parts.join('; ')}</div>`;
      }).join('');
      weapons.forEach(w => addSpecials(w.special));
      (d.specialRuleDetails || []).forEach(r => { if (r.description) addGloss(r.name, r.description, r.page); else addSpecials(r.name); });
      addSpecials(d.special);
      const ruleNames = [], seenNames = new Set();
      [...(d.special_rules || []), ...String(d.special || '').split(',')].map(s => String(s).trim())
        .filter(s => s && s !== '-' && !/^(rare|unique)$/i.test(s))
        .forEach(n => { const k = n.toLowerCase(); if (!seenNames.has(k)) { seenNames.add(k); ruleNames.push(n); } });
      if (d.systemSelection) listsUsed.add(d.systemSelection.listName);
      if (isFeatureCarrier(d)) carriers = true;
      let name = esc(d.name), abil = '';
      if (e.kind === 'famous') {
        name = `${flagshipLabel(d, true, true)} <span class="dp-name-class">(${esc(d.admiralName)}, Level ${esc(d.level)})</span>`;
        const picks = d.ability_picks || 0;
        abil = `<div class="dp-rules">${(d.special_abilities || []).map(ab => printRuleSpan([`${ab.name}${ab.cost ? ' (' + ab.cost + ')' : ''}`, ab.effect || ''])).join('')}${picks ? `<span class="dp-rule">Also chooses <b>${picks}</b> from the faction Abilities Table (each Ability only once per list).</span>` : ''}</div>`;
      }
      const badge = `${d.isUnique ? ' <span class="dp-badge">Unique</span>' : d.isRare ? ' <span class="dp-badge">Rare</span>' : ''}${d.additional ? ' <span class="dp-badge">Misc</span>' : ''}`;
      const group = d.g ? ` <span class="dp-name-class">Group ${esc(d.g)}</span>` : '';
      const thumb = d.image ? `<img class="dp-thumb" src="${esc(thumbUrl(d.image))}" alt="" onerror="this.remove()">` : '';
      const launch = loadsLine(d.loads);
      return `<div class="dp-group" data-cat="${esc(cat)}"><div class="dp-ship">
        <div class="dp-ship-head"><span class="dp-name">${name}${catTag}${badge}${group}</span><span class="dp-pts">${d.points || 0} pts</span></div>
        <div class="dp-card-top">${thumb}${dpStatLine(d)}</div>
        ${ruleNames.length ? `<div class="dp-systems"><b>Rules:</b> ${ruleNames.map(esc).join(', ')}</div>` : ''}
        ${dpWeaponTable(weapons)}
        ${launch ? `<div class="dp-loads"><b>Launch:</b> ${launch}</div>` : ''}
        ${optLines}
        ${d.rulesText ? `<div class="dp-systems">${esc(d.rulesText)}</div>` : ''}
        ${abil}
      </div></div>`;
    };
    const cards = entries.map(card).join('');

    // An option list printed once: weapon options as one table, the rest as lines.
    const optionSection = (title, options, once) => {
      const wRows = [], lines = [];
      options.forEach(o => {
        const tag = `${o.category ? o.category + ', ' : ''}${cost(o.cost)}${o[once] ? ', max one' : ''}`;
        if (o.weapons && o.weapons.length) {
          o.weapons.forEach(w => { addSpecials(w.special); wRows.push({ ...w, name: w.name || o.name, note: tag }); });
          if (o.effect) lines.push(`<b>${esc(o.name)}:</b> ${esc(o.effect)}`);
          return;
        }
        const launch = loadsLine(o.loads);
        lines.push(`<b>${esc(o.name)}</b> (${esc(tag)})${launch ? ': Launch ' + launch : o.effect ? ': ' + ruleHtml(o.effect) : ''}`);
      });
      return `<div class="print-section"><div class="print-section-title">${esc(title)}</div>${dpWeaponTable(wRows)}${lines.length ? `<div class="dp-rules">${lines.map(t => `<span class="dp-rule">${t}</span>`).join('')}</div>` : ''}</div>`;
    };
    let sections = '';
    listsUsed.forEach(ln => {
      const list = (fdb.systemsLists || {})[ln];
      if (list && (list.options || []).length) sections += optionSection(ln, list.options, 'oncePerShip');
    });
    if (carriers && (fdb.deployableFeatures || []).length) {
      const rows = fdb.deployableFeatures.map(ft => {
        // A part named like its feature drops the repeat, as on the fleet sheet.
        const bits = (ft.features || []).map(x => { addSpecials(x.special); return ([x.name === ft.name ? '' : x.name, x.es ? `ES ${x.es}` : '', x.ks ? `KS ${x.ks}` : '', x.hull ? `Hull ${x.hull}` : ''].filter(Boolean).join(' ') + (x.special && x.special !== '-' ? `, ${x.special}` : '')).replace(/^, /, ''); }).filter(Boolean);
        (ft.weapons || []).forEach(w => { addSpecials(w.special); bits.push(`${w.name}: ${w.scan && w.scan !== '-' ? `Scan ${w.scan}, ` : ''}Att ${w.attack}, Lock ${w.lock}, Dmg ${w.damage}${w.type || ''}${w.special && w.special !== '-' ? ', ' + w.special : ''}`); });
        const launch = loadsLine(ft.loads);
        const rules = (ft.rules || []).map(r => printRuleSpan([r.name, r.description || ''])).join('');
        return `<span class="dp-rule"><b>${esc(ft.name)}</b> (${cost(ft.cost)})${bits.length ? ': ' + esc(bits.join('; ')) : ''}${launch ? `; Launch ${launch}` : ''}</span>${rules}`;
      }).join('');
      sections += `<div class="print-section"><div class="print-section-title">Deployable Features</div><div class="dp-rules">${rows}</div></div>`;
    }
    const SA = rawFleetData && rawFleetData.stationArmaments;
    if (genericStations && SA && (SA.options || []).length) sections += optionSection('Space Station Armaments', SA.options, 'oncePerStation');

    // Launch assets every card and list above can launch, stats once, at the top.
    const assets = [], seenAssets = new Set();
    launchNames.forEach(n => String(n).split(/\s*&\s*/).forEach(p => {
      const k = p.trim().toLowerCase();
      const a = (fdb.launchAssets || []).find(x => x.name.toLowerCase() === k);
      if (!a || seenAssets.has(k)) return;
      seenAssets.add(k); assets.push(a);
      addSpecials(a.special);
      if (a.ksReroll !== undefined) addSpecials('Close Protection');
    }));
    const launchRef = assets.length ? renderLaunchAssetReference(assets, true) : '';

    const glossEntries = collapsePrintGloss([...gloss.keys()].map(n => [n, gloss.get(n)]))
      .sort((a, b) => a[0].localeCompare(b[0]));
    const glossHtml = (!settings.printNoRules && glossEntries.length)
      ? `<div class="print-section dp-glossary"><div class="print-section-title">Rules</div><div class="dp-rules">${glossEntries.map(([n, def]) => printRuleSpan([n, def.description])).join('')}</div></div>`
      : '';

    const fName = fk === 'civilian' ? UNITS_LABELS.civilian : ((factionData[fk] || {}).name || FACTION_LABELS[fk]);
    const meta = ['Unit Reference', unitsState.cat !== 'all' ? unitCatLabel(unitsState.cat) : '',
      unitsState.search.trim() ? `“${unitsState.search.trim()}”` : ''].filter(Boolean).join(', ');
    return paperHTML(`<div class="print-fleet print-2col${settings.printInk ? ' pf-inksaver' : ''}" data-fleet-name="${escAttr(fName + ' Unit Reference')}">
      <div class="print-header">
        <div class="print-header-top">
          ${FACTION_ICONS[fk] ? `<img src="${FACTION_ICONS[fk]}" alt="" class="print-faction-icon">` : ''}
          <div class="print-header-text">
            <div class="print-fleet-name">${esc(fName)}</div>
            <div class="print-fleet-meta">${esc(meta)}</div>
          </div>
        </div>
      </div>
      ${launchRef}
      ${cards ? `<div class="dp-groups dp-2col">${cards}</div>` : ''}
      ${sections}
      ${glossHtml}
    </div>`);
  }

  function printUnits() { openPrintPreview(); }

  // ── Rule Tooltip ──
  function showRuleTooltip(event, el) {
    event.stopPropagation();
    // Remove any existing tooltip
    const existing = document.getElementById('rule-tooltip');
    if (existing) existing.remove();

    const desc = el.getAttribute('data-rule-desc');
    if (!desc) return;

    const tooltip = document.createElement('div');
    tooltip.id = 'rule-tooltip';
    tooltip.className = 'rule-tooltip-popup';
    const page = el.getAttribute('data-rule-page');
    const pageHtml = page ? `<span class="rule-tooltip-page">Rulebook p.${esc(page)}</span>` : '';
    tooltip.innerHTML = `<div class="rule-tooltip-title">${el.textContent}${pageHtml}</div><div class="rule-tooltip-body">${ruleHtml(desc)}</div>`;
    document.body.appendChild(tooltip);

    // Position near the chip
    const rect = el.getBoundingClientRect();
    const tooltipW = Math.min(380, window.innerWidth - 24);
    tooltip.style.width = tooltipW + 'px';

    let left = rect.left + rect.width / 2 - tooltipW / 2;
    if (left < 8) left = 8;
    if (left + tooltipW > window.innerWidth - 8) left = window.innerWidth - 8 - tooltipW;
    tooltip.style.left = left + 'px';

    let top = rect.bottom + 8;
    if (top + 200 > window.innerHeight) top = rect.top - tooltip.offsetHeight - 8;
    if (top < 8) top = 8;
    tooltip.style.top = top + 'px';

    // Dismiss on click anywhere
    function dismiss(e) {
      if (!tooltip.contains(e.target)) {
        tooltip.remove();
        document.removeEventListener('click', dismiss, true);
      }
    }
    setTimeout(() => document.addEventListener('click', dismiss, true), 10);
  }

  // ── Onboarding tips: one-time contextual nudges, desktop only ──────────────
  // `dfc_visit_count` increments once per page load (not per in-app navigation),
  // so "the Nth visit" means the Nth time the site was actually opened or
  // reloaded, not the Nth click around the SPA. Each tip fires at most once
  // per browser (its own localStorage flag) and only once conditions are met,
  // so it never nags on repeat.
  const VISIT_COUNT_KEY = 'dfc_visit_count';
  function bumpVisitCount() {
    try {
      const n = (parseInt(localStorage.getItem(VISIT_COUNT_KEY), 10) || 0) + 1;
      localStorage.setItem(VISIT_COUNT_KEY, String(n));
      return n;
    } catch { return 0; }
  }

  const TIP_RENAME_SEEN_KEY = 'dfc_tip_rename_seen';
  const TIP_RENAME_MIN_VISITS = 3;
  const TIP_RENAME_TEXT = 'Did you know that you can rename your individual ships? Click on the name of the group and you can rename it. If you’re looking for inspiration, check the ship’s lore on the right for some known ships of the class.';

  // Points at the group-rename pencil button the first time it's plausible the
  // player hasn't noticed it: desktop only (mobile's full-screen detail view
  // makes a pointing callout awkward, and .desktop-only already hides it under
  // 640px), starting from their 3rd visit so it doesn't compete with the very
  // first fleet-building session.
  function maybeShowRenameTip(anchorEl) {
    if (!anchorEl || window.innerWidth < 640) return;
    if (localStorage.getItem(TIP_RENAME_SEEN_KEY) === '1') return;
    const visits = parseInt(localStorage.getItem(VISIT_COUNT_KEY), 10) || 0;
    if (visits < TIP_RENAME_MIN_VISITS) return;
    if (!document.body.contains(anchorEl)) return;   // panel may have re-rendered since the delay was scheduled
    showOnboardingTip(anchorEl, TIP_RENAME_TEXT, 'desktop-only');
    try { localStorage.setItem(TIP_RENAME_SEEN_KEY, '1'); } catch {}
  }

  const TIP_OFFLINE_SEEN_KEY = 'dfc_tip_offline_seen';
  const TIP_OFFLINE_MIN_VISITS = 3;
  const TIP_OFFLINE_TEXT = 'Heading somewhere with no signal? Tap here to download all the factions, rules and ship art for offline use.';

  // Points at the (now-global) Settings button, nudging mobile players toward
  // the offline-download panel inside it. Mobile only — narrow phones never
  // reach this code at all (index.html redirects them to /mobile/ before
  // app.js loads); this only fires for the "View Desktop" escape hatch and any
  // other narrow-width visit, with .mobile-only as a second guard against a
  // stale check if the window is later widened. Same 3-visits gate and
  // one-time flag as the rename tip, so the two never compete for attention on
  // the very first session.
  // Once per device, for someone coming back (not a first visit), and never for
  // anyone already signed in with Discord. Tapping it opens the sync panel.
  const TIP_DISCORD_SEEN_KEY = 'dfc_tip_discord_seen';
  const TIP_DISCORD_TEXT = 'Did you know? You can now sync your fleets by signing in with Discord.';
  function maybeShowDiscordTip(anchorEl) {
    if (!anchorEl || !document.body.contains(anchorEl)) return false;
    if (!window.FleetSync || !FleetSync.discordConfigured() || FleetSync.discordUser()) return false;
    if (localStorage.getItem(TIP_DISCORD_SEEN_KEY) === '1') return false;
    const visits = parseInt(localStorage.getItem(VISIT_COUNT_KEY), 10) || 0;
    if (visits < 2) return false;
    showOnboardingTip(anchorEl, TIP_DISCORD_TEXT, '', openSyncModal);
    try { localStorage.setItem(TIP_DISCORD_SEEN_KEY, '1'); } catch {}
    return true;
  }

  function maybeShowOfflineTip(anchorEl) {
    if (!anchorEl || window.innerWidth >= 640) return;
    if (localStorage.getItem(TIP_OFFLINE_SEEN_KEY) === '1') return;
    const visits = parseInt(localStorage.getItem(VISIT_COUNT_KEY), 10) || 0;
    if (visits < TIP_OFFLINE_MIN_VISITS) return;
    if (!document.body.contains(anchorEl)) return;
    showOnboardingTip(anchorEl, TIP_OFFLINE_TEXT, 'mobile-only');
    try { localStorage.setItem(TIP_OFFLINE_SEEN_KEY, '1'); } catch {}
  }

  // Generic one-time callout bubble anchored to `anchorEl`, with an arrow that
  // tracks the anchor even when the bubble has to shift to stay on-screen.
  // `viewportClass` re-hides it if a resize crosses the 640px breakpoint after
  // it's already been created (e.g. 'desktop-only' or 'mobile-only').
  function showOnboardingTip(anchorEl, message, viewportClass, onTap) {
    const existing = document.getElementById('onboard-tip');
    if (existing) existing.remove();

    const tip = document.createElement('div');
    tip.id = 'onboard-tip';
    tip.className = 'onboard-tip' + (viewportClass ? ' ' + viewportClass : '');
    tip.innerHTML = `<div class="onboard-tip-body">${esc(message)}</div><button class="onboard-tip-close" aria-label="Dismiss tip">&times;</button>`;
    document.body.appendChild(tip);

    const rect = anchorEl.getBoundingClientRect();
    const tipW = Math.min(300, window.innerWidth - 24);
    tip.style.width = tipW + 'px';

    let left = rect.left + rect.width / 2 - tipW / 2;
    if (left < 8) left = 8;
    if (left + tipW > window.innerWidth - 8) left = window.innerWidth - 8 - tipW;
    tip.style.left = left + 'px';

    const spaceBelow = window.innerHeight - rect.bottom;
    const below = spaceBelow > 140 || spaceBelow > rect.top;
    if (below) {
      tip.classList.add('onboard-tip-below');
      tip.style.top = (rect.bottom + 10) + 'px';
    } else {
      tip.classList.add('onboard-tip-above');
      tip.style.bottom = (window.innerHeight - rect.top + 10) + 'px';
    }

    // Arrow tracks the anchor's horizontal center, clamped inside the bubble.
    const arrowLeft = Math.min(tipW - 22, Math.max(22, rect.left + rect.width / 2 - left));
    tip.style.setProperty('--tip-arrow-left', arrowLeft + 'px');

    anchorEl.classList.add('onboard-tip-target');

    function cleanup() {
      tip.remove();
      anchorEl.classList.remove('onboard-tip-target');
      document.removeEventListener('click', onDocClick, true);
      window.removeEventListener('resize', cleanup);
    }
    function onDocClick(e) { if (!tip.contains(e.target)) cleanup(); }
    tip.querySelector('.onboard-tip-close').addEventListener('click', cleanup);
    if (onTap) {
      const body = tip.querySelector('.onboard-tip-body');
      body.classList.add('onboard-tip-action');
      body.setAttribute('role', 'button');
      body.tabIndex = 0;
      const go = () => { cleanup(); onTap(); };
      body.addEventListener('click', go);
      body.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    }
    setTimeout(() => document.addEventListener('click', onDocClick, true), 10);
    window.addEventListener('resize', cleanup, { once: true });
  }

  // ── Group Enforcement: same ship per group ──
  // When adding a ship to a group that already has ships, check if the new
  // ship matches the existing ships. If the group already contains a different
  // ship type, auto-create a new group for it.
  function addShipToGroupEnforced(shipKey, category) {
    if (!currentFleet || !activeGroupId) return;
    const group = currentFleet.battleGroups.find(g => g.id === activeGroupId);
    if (!group) return;

    const dbShip = findShipInDB(currentFleet.faction, category, shipKey);
    if (!dbShip) return;

    // Check if the group already has ships of a different type
    if (group.ships.length > 0) {
      const firstShip = group.ships[0];
      if (firstShip.shipKey !== shipKey || firstShip.groupCategory !== category) {
        // Different ship — create a new group and add there
        if (countableGroups(currentFleet).length >= maxGroupsFor(currentFleet)) {
          showToast('Maximum groups reached');
          return;
        }
        const num = currentFleet.battleGroups.length + 1;
        const newGroup = { id: uuid(), name: dbShip.name, ships: [] };
        currentFleet.battleGroups.push(newGroup);
        activeGroupId = newGroup.id;
        const startQty = Math.max(1, dbShip.groupMin || 1);
        for (let i = 0; i < startQty; i++) addShipToGroupInner(newGroup, shipKey, category, dbShip);
        saveFleets();
        renderGroupsNav();
        renderActiveGroup();
        updatePoints();
        showToast(`Created new group for ${dbShip.name}`);
        return;
      }
    }

    // Check group size limit
    const maxSize = dbShip.groupMax || 12;
    if (group.ships.length >= maxSize) {
      showToast(`${group.name} is full (max ${maxSize})`);
      return;
    }

    // Same ship or empty group — add directly
    addShipToGroupInner(group, shipKey, category, dbShip);
    saveFleets();
    updatePoints();
    scheduleRender(renderGroupsNav, renderActiveGroup);
    showToast(`Added ${dbShip.name} to ${group.name}`);

    // Visual flash on the clicked card
    const cardEl = document.querySelector(`.ship-card[onclick*="'${shipKey}'"]`);
    if (cardEl) {
      cardEl.classList.add('ship-card-added');
      setTimeout(() => cardEl.classList.remove('ship-card-added'), 600);
    }
  }

  function addShipToGroupInner(group, shipKey, category, dbShip) {
    // A group is "×N of one identically-equipped ship". When a matching ship is
    // already in the group, clone its full config (loadouts/systems/feature/points)
    // so added copies inherit it instead of resetting to a bare base hull.
    const existing = group.ships.find(s => s.shipKey === shipKey && s.groupCategory === category);
    let entry;
    if (existing) {
      entry = { ...existing, id: uuid(), loadouts: { ...(existing.loadouts || {}) } };
      if (existing.systems) entry.systems = [...existing.systems];
    } else {
      const loadouts = {};
      let loadoutCost = 0;
      if (dbShip.loadoutOptions && dbShip.loadoutOptions.length > 0) {
        dbShip.loadoutOptions.forEach((lo, loIdx) => {
          loadouts[loIdx] = 0;
          loadoutCost += lo.options[0]?.cost || 0;
        });
      }
      entry = {
        id: uuid(),
        shipKey,
        groupCategory: category,
        points: (dbShip.points || 0) + loadoutCost,
        loadouts
      };
    }

    group.ships.push(entry);

    // Auto-name the group to match ship name if it's still a default name
    if (group.ships.length === 1 && /^Group \d+$/.test(group.name)) {
      group.name = dbShip.name;
    }
  }

  // Close modals on overlay click
  document.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-overlay') && e.target.classList.contains('active')) {
      e.target.classList.remove('active');
      document.body.style.overflow = '';
      pendingGroupCreation = false;
    }
  });

  // Safety net: tooltips and popovers are created/removed by many click handlers,
  // so re-check what's on top after every click rather than at each call site.
  document.addEventListener('click', () => queueMicrotask(syncBackGuard));

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    // Keyboard activation for focusable clickable divs (role="button")
    if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute &&
        e.target.getAttribute('role') === 'button' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      e.target.click();
      return;
    }

    // Escape: close modals, rule tooltips, popovers
    if (e.key === 'Escape') {
      const activeModals = document.querySelectorAll('.modal-overlay.active');
      if (activeModals.length > 0) {
        activeModals.forEach(m => m.classList.remove('active'));
        document.body.style.overflow = '';
        pendingGroupCreation = false;
        syncBackGuard();
        return;
      }
      // Dismiss rule tooltip
      const tooltip = document.getElementById('rule-tooltip');
      if (tooltip) { tooltip.remove(); syncBackGuard(); return; }
      // Dismiss game size popover
      const popover = document.getElementById('game-size-popover');
      if (popover) { popover.remove(); syncBackGuard(); return; }
    }

    // Ctrl/Cmd+P: open Print Preview from the builder. With the preview already
    // open it prints for real -- pressing Ctrl+P there used to rebuild the preview
    // and look like nothing happened. Anywhere else the browser's own print runs,
    // and the `beforeprint` hook builds the sheet for it.
    if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
      if (document.getElementById('print-preview-overlay')) {
        e.preventDefault();
        doPrintNow();
      } else if (currentFleet && !document.querySelector('.modal-overlay.active')) {
        e.preventDefault();
        printFleet();
      }
    }

    // Skip shortcuts if typing in an input/textarea
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (document.querySelector('.modal-overlay.active')) return;

    // N: new fleet (from fleet list)
    if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !currentFleet) {
      e.preventDefault();
      openNewFleetModal();
    }

    // A: add group (in builder)
    if (e.key === 'a' && !e.ctrlKey && !e.metaKey && currentFleet) {
      e.preventDefault();
      addGroup();
    }

    // O: fleet overview (in builder)
    if (e.key === 'o' && !e.ctrlKey && !e.metaKey && currentFleet) {
      e.preventDefault();
      selectGroup(null);
    }

    // 1-9: select group by number (in builder)
    if (currentFleet && e.key >= '1' && e.key <= '9') {
      const idx = parseInt(e.key, 10) - 1;
      if (idx < currentFleet.battleGroups.length) {
        e.preventDefault();
        selectGroup(currentFleet.battleGroups[idx].id);
      }
    }

    // ?: show keyboard shortcuts help
    if (e.key === '?') {
      e.preventDefault();
      showKeyboardHelp();
    }
  });

  function showKeyboardHelp() {
    const shortcuts = [
      ['?', 'Show this help'],
      ['Esc', 'Close modal / tooltip'],
      ['Ctrl+P', 'Print fleet'],
      ['N', 'New fleet (from fleet list)'],
      ['A', 'Add group (in builder)'],
      ['O', 'Fleet overview'],
      ['1–9', 'Select group by number']
    ];
    const body = document.getElementById('detail-ship-body');
    document.getElementById('detail-ship-name').textContent = 'Keyboard Shortcuts';
    body.innerHTML = `<div class="detail-rules-list" style="gap:var(--sp-md)">
      ${shortcuts.map(([key, desc]) =>
        `<div class="flex items-center gap-md" style="padding:var(--sp-xs) 0;border-bottom:1px dotted var(--stroke-light)">
          <kbd class="kbd">${key}</kbd>
          <span>${esc(desc)}</span>
        </div>`
      ).join('')}
    </div>`;
    openModal('modal-ship-detail');
  }

  // Init on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // ── Public API ──
  return {
    navigate, ensureFactionLoaded,
    jumpRules, filterRules,
    openUnit, unitsSearch, unitsCat, printUnits,
    // Data hooks for the Combat Calculator (Calc, js/calc-ui.js).
    getCalcData: () => ({ shipDB, factionData, FACTION_LABELS, CATEGORY_ORDER, CATEGORY_LABELS, currentFaction: currentFleet ? currentFleet.faction : null }),
    openNewFleetModal, createFleet, generateRandomFleet, deleteFleet, duplicateFleet, startFactionFleet, editFleetName, sortFleetList,
    loadDemoFleets, showFleetTab, collectionFaction: selectCollectionFaction, collectionAdjust, collectionPhoto, collectionPhotoRemove,loadFastplayFaction, selectFaction, selectGameSize, addGroup, selectGroup, selectFlagship, removeGroup, copyGroup, editGroupName, toggleFleetCardMenu,
    onGripPointerDown,
    openShipSelectModal, filterCategory, toggleShipFilter, toggleMiscShips, toggleBuildableFilter, clearShipFilters, searchShips, clearShipSearch, addShipToGroup, addSameShip, removeLastShip, removeShip, sortShips, changeLoadout, changeFlagshipLoadout, changeFeature, addSystem, removeSystem, toggleSystem,
    openAdmiralModal, addGenericAdmiral, addFactionAdmiral, addFamousAdmiral, addFamousAdmiralFromPicker, removeAdmiral, toggleAdmiralAbility, assignAdmiralShip,
    openStationModal, selectStation, removeStation, addStationSystem, removeStationSystem, openStationArmaments,
    openPlayMode, playToggleReorder, playMoveGroup, playToggleCollapse, playCollapseAll, showPlayPassInfo, openPlayAbilities, playChangeRound, playEndRound, playObjFold, playChangeVP, playChangeOppVP, playSpikeChange, playSetOrder, playSetOrderAndShow, playOrderDown, playOrderMove, playOrderUp, playOrderCancel, playToggleActivation, playHullChange, playCripChange, playCripToggle, playToggleCripPanel, playToggleFire, playTogglePower, playCorruptorChange,
    toggleSidebar, printFleet,
    shareFleet, copyShareURL, copyShareText, copyShareJSON, importSharedFleet, importFleetFromClipboard, doImportFromText, openLastImported,
    openSettings, openChangelog, toggleSetting, setTheme, updateFleetDescription, exportAllFleets,
    renderOfflinePanel, runOfflineSync, deleteOfflineData, openSyncModal, openModal, closeModal, showRuleTooltip, openGameSizeChanger, applyGameSize, setCustomMax, openShipDetail, sayName, cycleShipArt, cycleBuilderArt, saveFleetDesc, toggleSecondaryObjective, openSecondaryModal, openAdmiralAbilityModal
  };
})();
