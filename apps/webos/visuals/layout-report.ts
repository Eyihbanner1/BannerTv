import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Layout } from './geometry';

type Box = Layout['boxes'][number];
type Pair = { label: string; reference: number[]; build: number[] | null; delta: number[] | null };
function match(name: string, ref: Layout, ui: Layout) {
  const tv = name.startsWith('tv-');
  const k = name.slice(name.indexOf('-') + 1);
  const get = (layout: Layout, id: RegExp) => layout.boxes.filter((b) => id.test(b.id));
  const original = (id: RegExp) => get(ref, id)[0];
  const live = (id: RegExp) => get(ui, id)[0];
  const rows: Pair[] = [];
  function add(label: string, expected?: Box, actual?: Box) {
    if (!expected) return;
    const reference = expected.rect;
    const build = actual?.rect ?? null;
    rows.push({ label, reference, build, delta: build?.map((n, i) => n - reference[i]!) ?? null });
  }
  if (k === 'edit') {
    add('Edit heading', original(/^h2$/), live(tv ? /^editTitle$/ : /^heading$/));
    add('Name field', original(/^editname$/), live(tv ? /^profile-name\|/ : /^input$/));
    if (tv) add('Profile avatar', original(/^bt-avatar\.p0/), live(/^avatar\.large/));
    // Phone order on Main is Back, six colour choices, Save, Cancel and PIN.
    const buttons = get(ui, /^button$/);
    add('Save', original(/^cta\.main/), tv ? live(/^profile-save\|/) : buttons[7]);
    add('Cancel', original(/^cta$/), tv ? live(/^profile-cancel\|/) : buttons[8]);
    return rows;
  }
  if (k === 'welcome') {
    const headings = get(ui, /^heading$/);
    add('Welcome heading', original(/^h1$/), tv ? live(/^title$/) : headings[headings.length - 1]);
    if (tv) add('Start browsing', original(/^cta\.main/), live(/^welcome-start\|/));
    return rows;
  }
  // Pair only by role. A nearby rectangle is never evidence of a match.
  if (original(/^m-cover$/)) {
    // These TV pages render a dedicated cover with a functional preview or form.
    const tvCover: Record<string, RegExp> = {
      event: /^art$/,
      styleSet: /^heading$/,
      install: /^installCover$/,
      lab: /^title$/,
    };
    add(
      'Cover frame',
      original(/^m-cover$/),
      tv
        ? get(ui, tvCover[k] ?? /^(cover|pageCover|sideCover|report-cover)(?:\||$)/i).pop()
        : live(/^page-cover/),
    );
    const target = get(ref, /^m-item\b/);
    const options = get(ui, tv ? /\|option\b/ : /^page-option/);
    // Several screens render their own controls rather than a generic menu.
    // Use each screen's roles. Conditional rows may legitimately have no counterpart.
    const named = (id: string, index = 0) =>
      ui.boxes.filter((b) => b.id.split('|')[0] === id)[index];
    const group = (...ids: string[]) => ids.map((id) => named(id));
    const action = (i = 0) => named('cover-action', i);
    const roles: Partial<Record<string, (Box | undefined)[]>> = {
      'tv-results': ['top', 'movie', 'series'].map(
        (role) => named('search-jump-' + role) ?? named('search-empty-' + role),
      ),
      'mob-results': group('search-kind-all', 'search-kind-movie', 'search-kind-series'),
      'tv-network': group('release-mode-trending', 'release-mode-popular', 'release-mode-picks'),
      'mob-network': get(ui, /^collection-mode/),
      'tv-fixtures': group('sports-day-0', 'sports-day-1', 'sports-day-2'),
      'mob-fixtures': get(ui, /^fixture-day/),
      'tv-event': group('event-watch', 'event-streams', 'event-stability'),
      'mob-event': [action(), action(1), action(2)],
      'tv-manage': group('profiles-main'),
      'mob-manage': [named('profile-choice')],
      'tv-profileOptions': group('colours', 'profile-kids'),
      'tv-kidSettings': group('settings-subtitle-style', 'settings-kids-switch'),
      'mob-kidSettings': [action(), action(1)],
      'tv-pinHelp': group('pin-help', 'pin-main', 'pin-account'),
      'mob-pinHelp': [action(), action(1), action(2)],
      'tv-install': group('install-field', 'install-phone', 'install-check'),
      'mob-install': group('manifest-input', 'install-check', 'install-catalogues'),
      'tv-account': group('account-create', 'account-join'),
      'mob-account': [action(), action(1)],
      'tv-join': group('account-code-field', 'account-join-continue'),
      'mob-join': [named('account-input'), action()],
      'tv-sync': group('account-status', 'account-sync', 'account-show-code'),
      'mob-sync': [named('account-status'), action(), action(1)],
      'tv-trakt': group('trakt-sign-in'),
      'mob-trakt': [action()],
      'tv-helper': group('pair-phone', 'pair-manual', 'helper-check'),
      'mob-helper': [action()],
      'tv-handoff': group('receive-title', 'receive-code', 'phone-watch-new'),
      'mob-handoff': [named('handoff-title'), named('tv-code'), action()],
      'tv-subdl': group('get-key', 'subdl-key', 'subdl-save'),
      'mob-subdl': [action(), named('subdl-input'), action(1)],
      'tv-rows': get(ui, /^home-choice/),
      'mob-rows': get(ui, /^home-choice/),
      'tv-languages': group('languages-audio', 'languages-subtitles', 'languages-when'),
      'mob-languages': [action(), action(1)],
      'tv-styleSet': get(ui, /^field$/),
      'mob-styleSet': [action(), action(1), action(2)],
      'tv-sharing': [named('menu-status'), ...options],
      'mob-servicesSet': [action(), action(1), action(2)],
      'mob-alerts': [action(), action(1), action(2)],
      'mob-updates': [action()],
      'tv-plays': group('play-summary'),
      'tv-dependencies': group('health-live', 'health-14', 'health-30'),
      'tv-report': group('trial-row-history', 'trial-row-identity', 'trial-row-catalog'),
      'tv-lab': group('lab-choose', 'lab-player', 'lab-fullscreen'),
      'mob-crash': [named('recovery-error'), action(), named('recovery-profile')],
    };
    const slots = roles[name] ?? options;
    for (const [i, item] of target.slice(0, 3).entries())
      add('Option slot ' + (i + 1), item, slots[i]);
    return rows;
  }
  if (original(/^sheetmenu$/)) {
    add('Menu', original(/^sheetmenu$/), tv ? live(/^backdrop$/) : live(/^menu-frame/));
    add(
      'Profile row',
      original(/^rowcard.userline/),
      tv ? live(/^viewer$|^rail-profile\|/) : live(/^menu-profile/),
    );
    add('Home row', original(/^rowcard$/), tv ? live(/^rail-home\|/) : live(/^page-option/));
    return rows;
  }
  if (original(/^m-dialog$/) || original(/^panel$/)) {
    add(
      'Player sheet',
      original(/^(m-dialog|panel)$/),
      tv ? live(/^panel\.(drawer|side|center)|^skipCard\|/) : live(/^player-(drawer|panel)/),
    );
    return rows;
  }
  if (original(/^playerimg$/) && !original(/^overcard/)) {
    const index = ui.boxes.findIndex((b) => b.id.startsWith('player-play|'));
    add(
      'Play / pause',
      original(/^circle\.main/),
      tv ? (index >= 0 ? ui.boxes[index + 1] : undefined) : live(/^transport-play/),
    );
    add('Seek track', original(/^track$/), tv ? live(/^bar$/) : live(/^seek-track/));
    add('More', original(/^door$/), tv ? live(/^more\b/) : live(/^player-more/));
    if (tv) add('Back', original(/^circle$/), live(/^player-back\|/));
    else add('Transport group', original(/^transports$/), live(/^transport$/));
    return rows;
  }
  if (original(/^overcard/)) {
    add(
      'Playback prompt',
      original(/^overcard/),
      tv ? live(/^upNext\||^panel\.center/) : live(/^playback-prompt/),
    );
    return rows;
  }
  if (tv && (k === 'tonight' || k === 'continue') && live(/^panel\.gallery/)) {
    // Only the foreground dialog is visible. Never score the rail or hero behind it.
    const panel = ui.boxes.slice(ui.boxes.findIndex((b) => b.id.startsWith('panel.gallery')));
    add(
      'Wordmark',
      original(/^bt-brand$/),
      panel.find((b) => b.id === 'logo'),
    );
    add(
      'Profile',
      original(/^user$/),
      panel.find((b) => b.id === 'avatar.corner'),
    );
    add(
      'Navigation rail',
      original(/^side$/),
      panel.find((b) => b.id === 'sections'),
    );
    add(
      'Heading',
      original(/^hd$/),
      panel.find((b) => (k === 'continue' ? /^(gridTitle|h1)$/.test(b.id) : b.id === 'h2')),
    );
    if (k === 'continue')
      add(
        'First history tile',
        original(/^tile$/),
        panel.find((b) => b.id.startsWith('home-continue-grid-0|')),
      );
    return rows;
  }
  if (tv && original(/^side$/)) {
    add('Wordmark', original(/^bt-brand$/), live(/^logo$/));
    add('Profile', original(/^user$/), live(/^avatar\.corner/));
    add('Navigation rail', original(/^side$/), live(/^sections$/));
    add('Heading', original(/^hd$/), live(k === 'services' ? /^h1$/ : /^title$/));
  }
  if (!tv) {
    // Date and genre strips can also expose a tab list. Only the last navigation bar is relevant.
    const index = ui.boxes.map((b) => b.id).lastIndexOf('tablist');
    // The tab list itself excludes the container's top and bottom safe padding.
    const surface =
      index >= 0
        ? ui.boxes
            .slice(0, index)
            .reverse()
            .find(
              (b) =>
                b.kind === 'surface' &&
                b.rect[0] === 0 &&
                b.rect[2] === ui.width &&
                b.rect[1]! + b.rect[3]! === ui.height &&
                b.rect[3]! < ui.height / 4,
            )
        : undefined;
    add(
      'Bottom navigation',
      original(/^bottombar$/),
      live(/^screen-navigation(?:\||$)/) ?? surface,
    );
  }
  if (k === 'episodes') {
    const targets = get(ref, /^tile$/);
    const stills = get(ui, tv ? /^thumb$/ : /^episode-still$/);
    for (const [i, target] of targets.slice(0, 6).entries())
      add('Episode slot ' + (i + 1), target, stills[i]);
  }
  if (tv && k === 'sources') {
    const targets = get(ref, /^rowcard/);
    const streams = get(ui, /^streams-item-/);
    for (const [i, target] of targets.slice(0, 5).entries())
      add('Stream slot ' + (i + 1), target, streams[i]);
  }
  if (k === 'settings') {
    const slots = get(ref, /^m-item\b/);
    const buttons = get(ui, /^button$/).filter((b) => b.rect[2]! > 130);
    add('First grid slot', slots[0], tv ? live(/^settings-stream-choice\|/) : buttons[0]);
    add('Second grid slot', slots[1], tv ? live(/^settings-profiles\|/) : buttons[1]);
  }
  if (k === 'home' || k === 'kids') {
    add('Billboard', original(/^billboard$/), tv ? live(/^art$/) : live(/^home-hero/));
    add('Hero actions', original(/^acts$/), tv ? live(/^actions$/) : live(/^hero-actions/));
    if (tv) {
      add(
        'Play',
        original(/^cta\.main/),
        live(k === 'kids' ? /^kids-request-play\|/ : /^home-hero-play\|/),
      );
      add('Details', original(/^cta$/), live(/^home-hero-details\|/));
      add(
        k === 'kids' ? 'Settings' : 'Home rows',
        original(/^door$/),
        live(k === 'kids' ? /^kids-settings\|/ : /^home-hero-rows\|/),
      );
      add('First shelf heading', original(/^section$/), live(/^title$/));
    }
  }
  if (k === 'movie' || k === 'series') {
    add('Billboard', original(/^billboard$/), tv ? live(/^art$/) : live(/^title-art/));
    add('Actions', original(/^acts$/), tv ? live(/^actions\b/) : live(/^title-actions/));
    if (tv) {
      add('Title options', original(/^door$/), live(/^details-tools\|/));
      add('Primary action', original(/^cta\.main/), live(/^details-(watch|start)\|/));
      add('Streams', original(/^cta$/), live(/^details-streams\|/));
      add('Cast portrait', original(/^portraitpic$/), live(/^face$/));
      add('Episode still', original(/^tile$/), live(/^thumb$/));
    }
  }
  if (k === 'sources')
    add('Poster', original(/^tile\.portrait/), tv ? live(/^poster$/) : live(/^source-poster/));
  if (k === 'search')
    add(
      'Search input',
      original(/^sbox/),
      tv ? live(/^field$/) : live(/^search-field$|^textbox$|^input$/),
    );
  return rows;
}
const exact = (row: Pair) => row.delta?.every((n) => n === 0);
function shapes(layout: Layout, ref: boolean) {
  const seen = new Set<string>();
  let boxes = layout.boxes;
  // Exclude earlier screens still mounted behind a modal.
  const start = boxes.findIndex((b) =>
    ref
      ? /^(morepanel|side-menu|m-float|veil|underlay)$/.test(b.id)
      : /^panel\..*\|dialog|^menu-frame|^page-frame|^player-(drawer|panel)/.test(b.id),
  );
  if (start >= 0) boxes = boxes.slice(start);
  return boxes.flatMap((b) => {
    const [x = 0, y = 0, w = 0, h = 0] = b.rect;
    if (w * h >= layout.width * layout.height * 0.99 || w < 3 || h < 3) return [];
    const id = b.id.split('|')[0]!;
    let kind = b.kind;
    if (
      /^(billboard|art|m-cover|cover|pageCover|page-cover|tile|portraitpic|thumb|home-hero|title-art|playerimg)(\.|$)/.test(
        id,
      ) &&
      w >= 70
    )
      kind = 'frame';
    else if (
      /^(panel|m-dialog|sheetmenu|side|bottombar|track|bar|player-drawer|player-panel|seek-track)(\.|$)/.test(
        id,
      )
    )
      kind = 'surface';
    else if (
      /^(tool|m-item|rowcard|cta|circle|door|chip|backtext|personfocus|user|active|time)(\.|$)/.test(
        id,
      )
    )
      kind = 'control';
    else if (kind === 'group') return [];
    if (kind === 'copy' || kind === 'icon') return [];
    const signature = kind + ':' + b.rect.join(',');
    if (seen.has(signature)) return [];
    seen.add(signature);
    return [[x, y, w, h, kind === 'frame' ? 0 : kind === 'control' ? 1 : 2]];
  });
}
export function layoutReport(dir: string) {
  const { comparisons, pending } = JSON.parse(
    readFileSync(resolve(dir, 'coverage.json'), 'utf8'),
  ) as { comparisons: { name: string; change: number }[]; pending: string[] };
  const pages = comparisons.map(({ name }) => {
    const load = (key: string): Layout =>
      JSON.parse(readFileSync(resolve(dir, key + '.json'), 'utf8')) as Layout;
    if (
      !existsSync(resolve(dir, name + '.json')) ||
      !existsSync(resolve(dir, 'ref-' + name + '.json'))
    )
      throw Error('Capture geometry for ' + name + ' before comparing.');
    const ref = load('ref-' + name),
      ui = load(name);
    if (ref.width !== ui.width || ref.height !== ui.height)
      throw Error('Viewport mismatch for ' + name);
    const rows = match(name, ref, ui);
    return {
      name,
      w: ref.width,
      h: ref.height,
      ref: shapes(ref, true),
      ui: shapes(ui, false),
      rows,
    };
  });
  const rows = pages.flatMap((p) => p.rows);
  const summary = {
    states: pages.length,
    pending,
    measured: rows.filter((r) => r.delta).length,
    aligned: rows.filter(exact).length,
    unpaired: rows.filter((r) => !r.delta).length,
    manual: pages.filter((p) => !p.rows.some((r) => r.delta)).map((p) => p.name),
  };
  writeFileSync(
    resolve(dir, 'layout.json'),
    JSON.stringify({ summary, pages: pages.map(({ name, rows }) => ({ name, rows })) }, null, 2),
  );
  writeFileSync(
    resolve(dir, 'layout.html'),
    template.replace('__LAYOUT__', () =>
      JSON.stringify({ pages, summary }).replace(/</g, '\\u003c'),
    ),
  );
}

const template = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>BannerTV · Cinematic layout review</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b0911;color:#faf8ff;font:15px/1.45 system-ui}main{width:min(94%,1840px);margin:30px auto}header,.row,nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header{justify-content:space-between}h1{font-size:clamp(23px,2vw,34px);letter-spacing:-.04em;margin:0}p{max-width:100ch;color:#c3bacf}.row{justify-content:space-between;margin:14px 0}a{color:#d6baff}nav{padding:12px 0;border-block:1px solid #302a3b}button,select{border:1px solid #403751;background:#1d1929;color:inherit;border-radius:10px;padding:9px 14px;font:inherit;max-width:100%}button{cursor:pointer}button[aria-pressed=true]{background:#dac7ff;color:#191125}button:hover{border-color:#c7b1ed}#panes{display:grid;grid-template-columns:1fr 1fr;gap:14px}#panes.over{grid-template-columns:1fr}figure{margin:0;text-align:center;background:#15121e;border-radius:12px;padding:12px}figcaption{color:#e4dcf8;margin:0 0 10px}canvas,img{max-width:100%;max-height:62vh;display:block;margin:auto}.r{color:#c7a0ff}.a{color:#57dddc}h2{font-size:20px;margin:6px 0}.good{color:#75dfbe}.bad{color:#ffc28a}table{width:100%;border-collapse:collapse;font-size:14px;white-space:nowrap;font-variant-numeric:tabular-nums}td,th{padding:8px 14px 8px 0;border-bottom:1px solid #302a3b;text-align:left}.scroller{overflow:auto}small{color:#b5acc6}#tips{max-width:120ch}kbd{background:#302741;padding:2px 6px;border-radius:3px} @media(max-width:600px){button,select{font-size:13px;padding:9px}figure{padding:4px}#panes{gap:4px}figcaption{font-size:12px}}</style>
<main><header><h1>BannerTV · Cinematic layout review</h1><a href="index.html">All original screenshots</a></header>
<p id="summary"></p>
<nav><select id="device" aria-label="Device"><option value="">Both devices</option><option value="tv-">TV</option><option value="mob-">Mobile</option></select><select id="status" aria-label="Landmark results"><option value="">All states</option><option value="delta">Measured differences</option><option value="unpaired">Unpaired items</option><option value="manual">No paired landmarks</option><option value="match">Mapped rectangles align</option></select><select id="which" aria-label="State"></select><button id="prev" aria-label="Previous state">←</button><button id="next" aria-label="Next state">→</button><small id="count"></small></nav>
<div class="row"><h2 id="title"></h2><nav style="border:0"><button data-mode="frame">Layout only</button><button data-mode="over">Overlay</button><button data-mode="full">Artwork &amp; content</button></nav></div>
<div id="panes"></div><p id="reason"></p>
<p id="tips"></p><h2>Measured landmarks</h2><p>Values are left, top, width and height in rounded CSS pixels. A zero delta applies only to that rectangle. Text, icon paths, shadows, colours and focus rings need separate visual review. A missing pair is specific to this screen state.</p>
<div class="scroller"><table><thead><tr><th>Landmark</th><th>Reference</th><th>Build</th><th>Build minus reference</th></tr></thead><tbody id="rows"></tbody></table></div>
<p>Video, artwork, titles, running times, profile names, languages, services and the number of available streams vary by fixture. Controls and clipping may also vary. The outlines include surface and control bounds inferred from the rendered pages. Nested boxes can overlap. Check the original images before classifying an unmatched region.</p>
<a href="layout.json">All measurements</a> · <a href="coverage.json">Capture log</a></main>
<script>
const {pages,summary}=__LAYOUT__, $=id=>document.getElementById(id), sel=$('which');
$('summary').textContent=summary.states+' states · '+summary.measured+' paired landmarks · '+summary.aligned+' aligned rectangles · '+summary.unpaired+' unpaired landmarks · '+summary.manual.length+' states with no paired measurements. No whole-screen match is inferred.';
let mode='frame';
const display=name=>(name.startsWith('tv-')?'TV':'Mobile')+' / '+name.split('-')[1].replace(/([A-Z])/g,' $1').replace(/^./,x=>x.toUpperCase());
function matches(p,filter){
const measured=p.rows.filter(r=>r.delta);
if(filter==='manual')return measured.length===0;
if(filter==='unpaired')return measured.length<p.rows.length;
if(filter==='delta')return measured.some(r=>r.delta.some(v=>v!==0));
if(filter==='match')return measured.length>0&&measured.length===p.rows.length&&measured.every(r=>r.delta.every(v=>v===0));
return true
}
function options(){const chosen=sel.value||location.hash.slice(1);sel.replaceChildren();for(const p of pages) if(p.name.startsWith($('device').value)&&matches(p,$('status').value))sel.add(new Option(display(p.name),p.name,false,p.name===chosen));const empty=sel.options.length===0;
for(const el of document.querySelectorAll('#which,#next,#prev,[data-mode]'))el.disabled=empty;
if(empty){
 $('count').textContent='0 states';
 $('title').textContent='No matching screens';
 $('reason').textContent=$('status').value==='delta'?'All paired rectangles align for this selection. Unpaired items still need a visual check.':'Choose a different device or result filter.';
 for(const id of ['panes','tips','rows'])$(id).replaceChildren();
 return
}
render()}
function render(){
 const p=pages.find(x=>x.name===sel.value); if(!p)return;
 $('count').textContent=(sel.selectedIndex+1)+' of '+sel.options.length;
 $('title').textContent=display(p.name)+' · '+p.w+' × '+p.h;
 const measured=p.rows.filter(r=>r.delta), drift=measured.filter(r=>r.delta.some(v=>v!==0)),missing=p.rows.length-measured.length;
 const changed=drift.map(r=>r.label);
 let note=measured.length? (drift.length?'Different geometry for '+changed.join(', ')+'.':'All paired rectangles line up.'):'Check the screen visually. No paired rectangles were found.';
 if(missing)note+=' '+missing+' reference '+(missing===1?'item has':'items have')+' no mapped counterpart.';
 if(drift.some(r=>r.label.startsWith('Option slot')&&r.delta[0]===0&&r.delta[1]!==0&&r.delta[2]===0&&r.delta[3]===0))note+=' The option rows have the same size and horizontal position. The number of available options can move a centred list vertically.';
 if(p.name.endsWith('-menu')||p.name.endsWith('-home'))note+=' Sports, continuation and profile shortcuts depend on the active profile and installed services.';
 if(p.name.endsWith('-quality'))note+=' The test stream offers 1080p and 720p. Neither 4K nor an adaptive stream is fabricated.';
 const context={
   'tv-style':'Each row retains direct selection and a sample. Reset is on its own row.',
   'tv-episodePlayer':'The season selector is above the episode list. Left from an episode returns to season selection.',
   'tv-versions':'The stream supplies two subtitle files. The build also shows the file details below the list.',
   'tv-switcher':'Filter, Sort and All streams are in the header. File details remain beside the menu.',
   'tv-kids':'Kids Play requests the full Details age check before opening a stream. Settings opens the child-safe section.',
   'tv-continue':'The build opens the full history grid from Home. Its number of tiles depends on saved progress.',
   'tv-tonight':'The recommendation panel has its own focusable navigation rail.',
   'mob-live':'The play control is centred. Ten-second time shifting stays accessible in the toolbar.',
   'mob-next':'This is the expanded next-episode prompt. Showing player controls moves its countdown to the toolbar.',
   'mob-seek':'A scene thumbnail requires a compatible Android stream. The web capture uses the timestamp fallback.',
   'mob-picture':'Zoom and two-finger movement have separate entries. Picture-in-picture remains a direct action.',
   'mob-phoneReport':'Playback links are excluded. Preview expands in place before sharing.'
 };
 if(context[p.name])note+=' '+context[p.name];
 if(p.name.endsWith('-settings'))note+=' The build retains direct settings shortcuts. Matching the first tiles does not verify the complete ordering.';
 if(p.name.endsWith('-home'))note+=' Signed-in history and enabled catalogues determine the first shelf and its tile format.';
 $('reason').textContent=note;
 const panes=$('panes');panes.replaceChildren();panes.className=mode;
 for(const el of document.querySelectorAll('[data-mode]'))el.setAttribute('aria-pressed',String(mode===el.dataset.mode));
 $('tips').innerHTML=mode==='full'?'Original captures with all content. Select either frame to open it at full size.':mode==='over'?'<span class="r">Violet shows the reference.</span> <span class="a">Teal shows the build.</span> Coincident edges appear lighter.':'Artwork and text pixels are excluded. <span class="a">Teal marks image bounds</span>, <span class="r">violet marks controls</span> and gray outlines show surfaces.';
 for(const target of mode==='over'?['over']:['ref','ui']){
 const f=document.createElement('figure');panes.append(f); const cap=document.createElement('figcaption');f.append(cap);cap.textContent=target==='over'?'Reference + build':target==='ref'?'Cinematic reference':'Local build';
 if(mode==='full'){const a=document.createElement('a'),img=new Image();img.alt=cap.textContent+' '+display(p.name);img.src=(target==='ref'?'ref-':'')+p.name+'.png';a.href=img.src;a.append(img);f.append(a);continue}
 const c=document.createElement('canvas');c.width=p.w;c.height=p.h;f.append(c);const ctx=c.getContext('2d');ctx.fillStyle='#090810';ctx.fillRect(0,0,p.w,p.h);
 for(const layer of target==='over'?['ref','ui']:[target]){
 ctx.lineWidth=p.w>900?4:1.5;ctx.globalCompositeOperation=target==='over'?'lighter':'source-over';
 for(const [x,y,w,h,t] of p[layer]){ctx.strokeStyle=target==='over'?(layer==='ref'?'#a05ee0':'#23b8b6'):['#57dddc','#c7a0ff','#625974'][t];ctx.globalAlpha=t===2?.7:.95;if(target!=="over"&&t!==2){ctx.fillStyle=t===0?"#173b43":"#39284d";ctx.globalAlpha=.45;ctx.fillRect(x,y,w,h);ctx.globalAlpha=.98}ctx.strokeRect(x+.5,y+.5,w-1,h-1)}
 }}
 $('rows').replaceChildren();
 for(const m of p.rows){
 const tr=document.createElement('tr');$('rows').append(tr);for(const v of [m.label,m.reference.join('  /  '),m.build?.join('  /  ')??'Unpaired',m.delta?.map(d=>d>0?'+'+d:d).join('  /  ')??'Review']){
 const td=document.createElement('td');td.textContent=v;tr.append(td)}
 tr.lastChild.className=m.delta?.every(x=>!x)?'good':'bad'}
 if(!p.rows.length)$('rows').innerHTML='<tr><td colspan=4>Manual review required. This state has no mapped landmarks.</td></tr>';
}
function move(dir){if(!sel.options.length)return;sel.selectedIndex=(sel.selectedIndex+dir+sel.options.length)%sel.options.length;render()}
$('device').onchange=options;$('status').onchange=options;sel.onchange=render;$('next').onclick=()=>move(1);$('prev').onclick=()=>move(-1);
document.querySelectorAll('[data-mode]').forEach(el=>el.onclick=()=>{mode=el.dataset.mode;render()});
document.addEventListener('keydown',e=>{if(e.target.tagName==='SELECT')return;if(e.key==='ArrowLeft')move(-1);if(e.key==='ArrowRight')move(1)});options();
</script></html>`;
