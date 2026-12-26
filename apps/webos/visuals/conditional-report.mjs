// Run from apps/webos after the standard review and the CINEMATIC_STATES=all pass.
// The screen and control identities are fixed before looking at geometry.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve('out/cinematic-review');
const read = (name) => JSON.parse(readFileSync(resolve(root, name + '.json'), 'utf8'));
const checks = [
  {
    ref: 'tv-mine',
    build: 'tv-state-mine',
    note: 'Three dated reminders on the active profile. TV keeps the section filters above the list. On mobile the options button and long press still open title actions.',
    targets: [
      { id: 28, label: 'F1 The Movie', key: 'release-card-0', index: 0, refKey: 'm-item', slot: 0 },
      {
        id: 29,
        label: 'The Wild Robot',
        key: 'release-card-1',
        index: 0,
        refKey: 'm-item',
        slot: 1,
      },
      { id: 30, label: 'Severance', key: 'release-card-2', index: 0, refKey: 'm-item', slot: 2 },
    ],
  },
  {
    ref: 'mob-mine',
    build: 'mob-state-mine',
    note: 'Three dated reminders on the active profile. TV keeps the section filters above the list. On mobile the options button and long press still open title actions.',
    targets: [
      { id: 31, label: 'F1 The Movie', key: 'upcoming-row', index: 0, refKey: 'm-item', slot: 0 },
      { id: 32, label: 'The Wild Robot', key: 'upcoming-row', index: 1, refKey: 'm-item', slot: 1 },
      { id: 33, label: 'Severance', key: 'upcoming-row', index: 2, refKey: 'm-item', slot: 2 },
    ],
  },
  {
    ref: 'tv-calendar',
    build: 'tv-state-calendar',
    note: 'Two followed series with separate episode dates in the next seven days. Each entry keeps its actual air date and episode number.',
    targets: [
      { id: 35, label: 'This week', key: 'calendar-window', index: 0, refKey: 'm-item', slot: 0 },
      {
        id: 36,
        label: 'Severance',
        key: 'library-calendar-0',
        index: 0,
        refKey: 'm-item',
        slot: 1,
      },
      { id: 37, label: 'The Bear', key: 'library-calendar-1', index: 0, refKey: 'm-item', slot: 2 },
    ],
  },
  {
    ref: 'mob-calendar',
    build: 'mob-state-calendar',
    note: 'Two followed series with separate episode dates in the next seven days. Each entry keeps its actual air date and episode number.',
    targets: [
      { id: 38, label: 'This week', key: 'calendar-window', index: 0, refKey: 'm-item', slot: 0 },
      { id: 39, label: 'Severance', key: 'calendar-entry', index: 0, refKey: 'm-item', slot: 1 },
      { id: 40, label: 'The Bear', key: 'calendar-entry', index: 1, refKey: 'm-item', slot: 2 },
    ],
  },
  {
    ref: 'tv-rating',
    build: 'tv-state-rating',
    note: 'An existing positive reaction makes Clear rating available.',
    targets: [
      {
        id: 55,
        label: 'Clear rating',
        key: 'details-rating-2',
        index: 0,
        refKey: 'm-item',
        slot: 2,
      },
    ],
  },
  {
    ref: 'tv-mark',
    build: 'tv-state-mark',
    note: 'The first episode has been marked watched. The action now reverses that choice. The app offers the applicable operation in each state.',
    targets: [
      {
        id: 56,
        label: 'Mark episode unwatched',
        key: 'details-marks-0',
        index: 0,
        refKey: 'm-item',
        slot: 2,
      },
    ],
  },
  {
    ref: 'tv-sources',
    build: 'tv-state-sources',
    note: 'Five test streams on a movie, sorted by quality. These rows measure the stream picker, not playback performance.',
    targets: [
      { id: 57, label: 'Stream 3', key: 'streams-item-2', index: 0, refKey: 'rowcard', slot: 2 },
      { id: 58, label: 'Stream 4', key: 'streams-item-3', index: 0, refKey: 'rowcard', slot: 3 },
      { id: 59, label: 'Stream 5', key: 'streams-item-4', index: 0, refKey: 'rowcard', slot: 4 },
    ],
  },
  {
    ref: 'tv-manage',
    build: 'tv-state-manage',
    note: 'Three local profiles. Jamie is a standard profile and Kids is limited to PG.',
    targets: [
      { id: 61, label: 'Jamie', key: 'profiles-guest4', index: 0, refKey: 'm-item', slot: 1 },
      { id: 62, label: 'Kids', key: 'profiles-kids23', index: 0, refKey: 'm-item', slot: 2 },
    ],
  },
  {
    ref: 'mob-manage',
    build: 'mob-state-manage',
    note: 'Three local profiles. Jamie is a standard profile and Kids is limited to PG.',
    targets: [
      { id: 64, label: 'Jamie', key: 'profile-choice', index: 1, refKey: 'm-item', slot: 1 },
      { id: 65, label: 'Kids', key: 'profile-choice', index: 2, refKey: 'm-item', slot: 2 },
    ],
  },
  {
    ref: 'tv-profileOptions',
    build: 'tv-state-profileOptions',
    note: 'Editing the existing Kids profile. The age limit is part of the Kids profile picker. PIN and deletion protections remain separate.',
    targets: [
      { id: 68, label: 'Age limit', key: 'profile-kids', index: 0, refKey: 'm-item', slot: 2 },
    ],
  },
  {
    ref: 'tv-kids',
    build: 'tv-state-kids',
    note: 'The prototype’s upper shortcut is Settings. Play passes through the child rating check. The approved test played and returned Home. A restricted title requested no streams.',
    targets: [
      { id: 77, label: 'Play', key: 'kids-request-play', index: 0, refKey: 'cta.main', slot: 0 },
      { id: 78, label: 'Settings', key: 'kids-settings', index: 0, refKey: 'door', slot: 0 },
    ],
  },
  {
    ref: 'tv-account',
    build: 'tv-state-account',
    note: 'Synthetic account created locally. The TV asks for confirmation that the code was saved. No real account was used.',
    targets: [
      {
        id: 92,
        label: 'Save recovery code',
        key: 'account-code-saved',
        index: 0,
        refKey: 'm-item',
        slot: 2,
      },
    ],
  },
  {
    ref: 'mob-account',
    build: 'mob-state-account',
    note: 'The first action copies a temporary test code. A separate confirmation and last-four check still follow.',
    targets: [
      {
        id: 95,
        label: 'Save recovery code',
        key: 'cover-action',
        index: 0,
        refKey: 'm-item',
        slot: 2,
      },
    ],
  },
  {
    ref: 'tv-join',
    build: 'tv-state-join',
    note: 'Valid code entered on a second test screen. Bringing the profiles preserves local data. Review both plans before joining.',
    targets: [
      {
        id: 98,
        label: 'Keep local profiles',
        key: 'account-bring',
        index: 0,
        refKey: 'm-item',
        slot: 2,
      },
    ],
  },
  {
    ref: 'mob-join',
    build: 'mob-state-join',
    note: 'The second phone has profiles of its own. The local and account choices are both visible, with a preview of affected profiles.',
    targets: [
      {
        id: 101,
        label: 'Keep local profiles',
        key: 'cover-action',
        index: 0,
        refKey: 'm-item',
        slot: 2,
      },
    ],
  },
  {
    ref: 'tv-trakt',
    build: 'tv-state-trakt-code',
    note: 'Pending device pairing through the simulated Trakt service.',
    targets: [
      {
        id: 109,
        label: 'Get a new code',
        key: 'trakt-sign-in',
        index: 0,
        refKey: 'm-item',
        slot: 1,
      },
    ],
  },
  {
    ref: 'tv-trakt',
    build: 'tv-state-trakt-sync',
    note: 'Pairing approved in the fake Trakt service. Sync is available after sign-in.',
    targets: [
      { id: 110, label: 'Sync now', key: 'trakt-sync', index: 0, refKey: 'm-item', slot: 2 },
    ],
  },
  {
    ref: 'mob-trakt',
    build: 'mob-state-trakt-code',
    note: 'Pending device pairing through the simulated Trakt service.',
    targets: [
      {
        id: 112,
        label: 'Get a new code',
        key: 'cover-action',
        index: 0,
        refKey: 'm-item',
        slot: 1,
      },
    ],
  },
  {
    ref: 'mob-trakt',
    build: 'mob-state-trakt-sync',
    note: 'The same flow after approval, with an account and sync status.',
    targets: [
      { id: 113, label: 'Sync now', key: 'cover-action', index: 0, refKey: 'm-item', slot: 2 },
    ],
  },
  {
    ref: 'tv-helper',
    build: 'tv-state-helper',
    note: 'Paired through a local test relay. Check again repeats the connection test.',
    targets: [
      {
        id: 116,
        label: 'Check connection',
        key: 'helper-check',
        index: 0,
        refKey: 'm-item',
        slot: 2,
      },
    ],
  },
  {
    ref: 'mob-helper',
    build: 'mob-state-helper',
    note: 'Android helper state supplied by a test bridge. The section label and editable code field precede the send button. No phone was paired.',
    targets: [
      {
        id: 118,
        label: 'Pair with your TV',
        key: 'helper-pair-title',
        index: 0,
        refKey: 'm-item',
        slot: 1,
      },
      { id: 119, label: 'Enter TV code', key: 'input', index: 0, refKey: 'm-item', slot: 2 },
    ],
  },
  {
    ref: 'tv-handoff',
    build: 'tv-state-handoff',
    note: 'The local relay issued a one-time code for handoff.',
    targets: [
      { id: 121, label: 'TV code', key: 'receive-code', index: 0, refKey: 'm-item', slot: 1 },
    ],
  },
  {
    ref: 'tv-languages',
    build: 'tv-state-languages',
    note: 'English selected as the preferred subtitle language.',
    targets: [
      {
        id: 142,
        label: 'Show subtitles',
        key: 'languages-when',
        index: 0,
        refKey: 'm-item',
        slot: 2,
      },
    ],
  },
  {
    ref: 'mob-languages',
    build: 'mob-state-languages',
    note: 'English selected as the preferred subtitle language.',
    targets: [
      {
        id: 145,
        label: 'Show subtitles',
        key: 'cover-action',
        index: 2,
        refKey: 'm-item',
        slot: 2,
      },
    ],
  },
  {
    ref: 'mob-updates',
    build: 'mob-state-updates-idle',
    note: 'The released-app capability is simulated in the mobile web build. Check is available in the idle state. No real update was requested.',
    targets: [
      {
        id: 160,
        label: 'Check for updates',
        key: 'cover-action',
        index: 1,
        refKey: 'm-item',
        slot: 1,
      },
    ],
  },
  {
    ref: 'mob-updates',
    build: 'mob-state-updates',
    note: 'Simulated download in progress. BannerTV downloads automatically after a check, so this row shows progress. It is not a second download button.',
    targets: [
      {
        id: 161,
        label: 'Download update',
        key: 'cover-action',
        index: 2,
        refKey: 'm-item',
        slot: 2,
      },
    ],
  },
  {
    ref: 'tv-plays',
    build: 'tv-state-plays',
    note: 'The local player decoded a test film. The report uses its first-frame engine and measured startup time. The engine name lasts for this app session only.',
    targets: [
      { id: 165, label: 'Player engine', key: 'play-engine', index: 0, refKey: 'm-item', slot: 1 },
      { id: 166, label: 'Startup', key: 'play-start', index: 0, refKey: 'm-item', slot: 2 },
    ],
  },
];
const cards = checks.map(({ ref, build, targets, note }) => {
  const reference = read('ref-' + ref),
    actual = read(build);
  const rows = targets.map(({ id, label, key, index, refKey, slot }) => {
    const target = reference.boxes.filter((b) => b.id === refKey || b.id.startsWith(refKey + '.'))[
      slot
    ];
    const found = actual.boxes.filter((b) => b.id.split('|')[0] === key)[index];
    if (!found || !target) throw Error('Missing element ' + id + ' on ' + build + ': ' + key);
    const delta = found.rect.map((n, i) => n - target.rect[i]);
    return {
      id,
      label,
      selector: key,
      index,
      reference: target.rect,
      build: found.rect,
      delta,
      aligned: delta.every((n) => n === 0),
    };
  });
  return { ref, build, note, rows };
});
const rows = cards.flatMap((c) => c.rows),
  aligned = rows.filter((r) => r.aligned).length;
// These are the entries that required different content or device states in
// the original review. Skip the already completed Main profile in each list.
const expected = [
  28, 29, 30, 31, 32, 33, 35, 36, 37, 38, 39, 40, 55, 56, 57, 58, 59, 61, 62, 64, 65, 68, 77, 78,
  92, 95, 98, 101, 109, 110, 112, 113, 116, 118, 119, 121, 142, 145, 160, 161, 165, 166,
];
if (
  rows
    .map((row) => row.id)
    .sort((a, b) => a - b)
    .join() !== expected.join()
)
  throw Error('The open element IDs changed');
const report = {
  count: rows.length,
  aligned,
  states: cards.length,
  screens: new Set(cards.map((c) => c.ref)).size,
  cards,
};
writeFileSync(resolve(root, 'review-42.json'), JSON.stringify(report, null, 2));
// An off-state control and its on-state counterpart are one landmark.
const base = read('layout');
const open = base.pages.flatMap((p) =>
  p.rows
    .filter((r) => !r.build)
    .map((r) => ({ name: p.name, role: r.label, reference: r.reference })),
);
const reconciled = open.map((r) => {
  const card = cards.find(
    (c) => c.ref === r.name && c.rows.some((t) => t.reference.join() === r.reference.join()),
  );
  const result = card?.rows.find((t) => t.reference.join() === r.reference.join());
  return { ...r, state: card?.build, match: result?.id, aligned: result?.aligned === true };
});
const extra = reconciled.filter((r) => r.aligned).length;
const combined = {
  states: base.summary.states,
  pairedInStandard: base.summary.measured,
  alignedInStandard: base.summary.aligned,
  additionalAligned: extra,
  aligned: base.summary.aligned + extra,
  total: base.summary.measured + open.length,
  visualOnly: base.summary.manual,
  remaining: reconciled.filter((r) => !r.aligned),
  reconciled,
};
writeFileSync(resolve(root, 'combined-layout.json'), JSON.stringify(combined, null, 2));
const link =
  '<p id="conditional"><a href="review-42.html">Check the 42 controls in their applicable states</a> · ' +
  extra +
  ' of ' +
  open.length +
  ' missing from the default captures matched in separate states. <a href="combined-layout.json">Combined measurements</a></p>';
for (const name of ['layout.html', 'index.html']) {
  const path = resolve(root, name);
  const page = readFileSync(path, 'utf8')
    .replace(/<p id="conditional">.*?<\/p>/, '')
    .replace(
      'A missing pair always stays open.',
      'A missing pair is specific to the captured state.',
    )
    .replace(
      'Unpaired items still need a visual check.',
      'See the conditional checks for controls in other states.',
    );
  writeFileSync(path, page.replace('</h1>', '</h1>' + link));
}
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BannerTV · Conditional states</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;background:#0a0911;color:#faf8ff;font:15px/1.5 "Segoe UI",sans-serif;max-width:2000px;padding:28px 4vw}header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}a{color:#d4bafa}a:hover{color:white}header strong{letter-spacing:3px;color:#bc9cf8}h1{font-size:clamp(25px,3.1vw,50px);margin:10px 0 4px;letter-spacing:-.04em}p{color:#c7c2d5;margin:5px 0 15px;max-width:96ch}nav{display:flex;flex-wrap:wrap;align-items:center;gap:9px;padding:12px 0;border-bottom:1px solid #ffffff25}button,select{background:#241d34;color:#fff;border:1px solid #56466f;font:inherit;padding:8px 14px;border-radius:9px}button{cursor:pointer}button:hover{background:#44345f}button:focus-visible,select:focus-visible{outline:3px solid #dbcafa}label{margin-left:auto;cursor:pointer}input{accent-color:#bd98ff}section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;margin-bottom:12px}section.phone{max-width:min(840px,76vh);margin:0 auto 18px}figure{margin:0}figcaption{font-weight:600;margin-bottom:8px}figure a{display:block;position:relative}img{display:block;width:100%;border-radius:10px}i{position:absolute;outline:2px solid #72edd2;background:rgba(114,237,210,.09);border-radius:6px}.off i{display:none}h2{margin:14px 0 2px;letter-spacing:-.02em}table{border-collapse:collapse;text-align:left;width:100%;font-variant-numeric:tabular-nums}td,th{border-bottom:1px solid #312942;padding:8px 5px}th{font-weight:500;color:#bbb2cd}td:last-child{color:#72edd2}#scroll{overflow-x:auto}.small{font-size:13px}footer{margin-top:22px;color:#ada6b9}@media(max-width:640px){body{padding:14px}label{margin:0}nav select{max-width:100%}section{gap:8px}figcaption,table{font-size:12px}}
</style><header><strong>BANNERTV / CINEMATIC</strong><div><a href="index.html">All screens</a> &nbsp; <a href="layout.html">Layout comparison</a> &nbsp; <a href="review-42.json">Measurements</a></div></header>
<h1>${aligned} of ${rows.length} elements match their reference bounds</h1><p>Compare ${report.states} app states across ${report.screens} TV and mobile screens. The check measures position, width and height in rounded CSS pixels. It does not establish pixel identity or native device behavior.</p>
<p class="small">Across both runs, ${combined.aligned} of ${combined.total} distinct rectangles align. The standard captures cover ${combined.pairedInStandard}, and the separate states add ${extra}. ${combined.visualOnly.length} screens have visual review only. <a href="combined-layout.json">See the combined measurements</a>.</p><nav><button id="prev" aria-label="Previous state">←</button><select aria-label="Screen and state" id="sel"></select><button id="next" aria-label="Next state">→</button><label><input id="outline" type="checkbox" checked> Outline measured controls</label></nav>
<h2 id="title"></h2><p id="note"></p><section id="shots"></section><div id="scroll"><table><thead><tr><th>Item</th><th>Control</th><th>Mockup</th><th>Build</th><th>Largest difference</th></tr></thead><tbody id="items"></tbody></table></div><footer>Coordinates show left, top, width and height. Select an image to open it at full size. Test codes, profiles, titles and play data belong to isolated browser sessions.</footer>
<script>
const cards=${JSON.stringify(cards)},el=id=>document.getElementById(id),sel=el('sel');
const pages={mine:'My upcoming',calendar:'Calendar',rating:'Rate a title',mark:'Watch status',sources:'Choose a stream',manage:'Manage profiles',profileOptions:'Profile options',kids:'Kids Home',account:'Recovery code',join:'Join preview','trakt-code':'Trakt pairing','trakt-sync':'Trakt sync',helper:'Stream helper',handoff:'Play from phone',languages:'Languages & picture','updates-idle':'About & updates · Idle',updates:'About & updates · Downloading',plays:'Playback reports'};
const name=c=>(c.ref.startsWith('tv-')?'TV':'Mobile')+' · '+pages[c.build.split('-state-')[1]];
cards.forEach((c,i)=>sel.add(new Option((i+1)+' / '+cards.length+'   '+name(c),i)));
function show(n){const i=(n+cards.length)%cards.length;sel.value=i;const c=cards[i],mob=c.ref.startsWith('mob-');el('title').textContent=name(c);el('note').textContent=c.note;el('shots').className=mob?'phone':'';el('shots').innerHTML=['reference','build'].map((key,j)=>{const url=(j?c.build:'ref-'+c.ref)+'.png',label=j?'Local build':'Cinematic mockup';return '<figure><figcaption>'+label+'</figcaption><a href="'+url+'"><img alt="'+label+'" src="'+url+'">'+c.rows.map(r=>{const [x,y,w,h]=r[key],W=mob?390:1920,H=mob?844:1080;return '<i style="left:'+100*x/W+'%;top:'+100*y/H+'%;width:'+100*w/W+'%;height:'+100*h/H+'%"></i>'}).join('')+'</a></figure>'}).join('');el('items').innerHTML=c.rows.map(r=>'<tr><td>'+r.id+'</td><td>'+r.label+'</td><td>'+r.reference.join(', ')+'</td><td>'+r.build.join(', ')+'</td><td>'+Math.max(...r.delta.map(Math.abs))+' px</td></tr>').join('');}
sel.onchange=()=>show(+sel.value);el('prev').onclick=()=>show(+sel.value-1);el('next').onclick=()=>show(+sel.value+1);el('outline').onchange=e=>document.body.classList.toggle('off',!e.target.checked);show(0);
</script></html>`;
writeFileSync(resolve(root, 'review-42.html'), html);
console.log('Compared', rows.length, 'controls in', cards.length, 'states.', aligned, 'aligned.');
if (aligned !== 42 || new Set(rows.map((row) => row.id)).size !== 42) {
  console.error(rows.filter((r) => !r.aligned));
  process.exitCode = 1;
}
import console from 'node:console';
import process from 'node:process';
