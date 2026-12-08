// Builds the profile README cards from GitHub's GraphQL API.
// Usage: GITHUB_TOKEN=... node scripts/cards.mjs <login> <outDir>
//        node scripts/cards.mjs <login> <outDir> --sample   (fake data, for previewing locally)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [login = 'Raghavendrapara', outDir = 'dist', flag] = process.argv.slice(2);
const SAMPLE = flag === '--sample';

const QUERY = `query($login: String!) {
  user(login: $login) {
    repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, first: 100) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 10, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } }
      }
    }
    pullRequests(states: MERGED) { totalCount }
    contributionsCollection {
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    }
  }
}`;

async function fetchData() {
  if (SAMPLE) return sampleData();
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN is not set');
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query: QUERY, variables: { login } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json));
  return json.data.user;
}

function sampleData() {
  const days = [];
  const start = new Date(Date.UTC(2025, 11, 7));
  for (let i = 0; i < 364; i++) {
    const d = new Date(start.getTime() + i * 864e5);
    const ramp = i > 300 ? 6 : i > 200 ? 3 : 1;
    const n = Math.random() < 0.45 ? 0 : Math.floor(Math.random() * 4 * ramp);
    days.push({ date: d.toISOString().slice(0, 10), contributionCount: n });
  }
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) weeks.push({ contributionDays: days.slice(i, i + 7) });
  const lang = (name, color, size) => ({ size, node: { name, color } });
  return {
    repositories: { totalCount: 18, nodes: [
      { stargazerCount: 3, languages: { edges: [lang('Java', '#b07219', 520000), lang('TypeScript', '#3178c6', 90000)] } },
      { stargazerCount: 1, languages: { edges: [lang('Python', '#3572A5', 410000), lang('Shell', '#89e051', 12000)] } },
      { stargazerCount: 0, languages: { edges: [lang('Go', '#00ADD8', 160000), lang('HTML', '#e34c26', 30000)] } },
    ] },
    pullRequests: { totalCount: 41 },
    contributionsCollection: { contributionCalendar: { totalContributions: days.reduce((a, d) => a + d.contributionCount, 0), weeks } },
  };
}

// ---------- numbers ----------
function analyse(u) {
  const cal = u.contributionsCollection.contributionCalendar;
  const days = cal.weeks.flatMap((w) => w.contributionDays);
  let longest = 0, run = 0;
  for (const d of days) { run = d.contributionCount > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  // Current streak: count back from the latest day; an empty "today" doesn't break it.
  let current = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].contributionCount > 0) current++;
    else if (i === days.length - 1) continue;
    else break;
  }
  const active = days.filter((d) => d.contributionCount > 0).length;
  const stars = u.repositories.nodes.reduce((a, r) => a + r.stargazerCount, 0);

  const langMap = new Map();
  // Markup and tooling files say little about what someone programs in.
  const SKIP = new Set(['HTML', 'CSS', 'SCSS', 'Jupyter Notebook', 'Dockerfile', 'Makefile', 'Procfile', 'Batchfile', 'PowerShell', 'Mustache', 'HCL']);
  for (const r of u.repositories.nodes) for (const e of r.languages.edges) {
    if (SKIP.has(e.node.name)) continue;
    const k = e.node.name;
    const prev = langMap.get(k) ?? { name: k, color: e.node.color ?? '#8b949e', size: 0 };
    prev.size += e.size; langMap.set(k, prev);
  }
  const all = [...langMap.values()].sort((a, b) => b.size - a.size);
  const total = all.reduce((a, l) => a + l.size, 0) || 1;
  let langs = all.slice(0, 6).map((l) => ({ ...l, pct: (l.size / total) * 100 }));
  const rest = all.slice(6).reduce((a, l) => a + l.size, 0);
  if (rest > 0) langs.push({ name: 'Other', color: '#8b949e', pct: (rest / total) * 100 });

  return {
    total: cal.totalContributions, current, longest, active,
    repos: u.repositories.totalCount, prs: u.pullRequests.totalCount, stars,
    weeks: cal.weeks.map((w) => ({ start: w.contributionDays[0].date, count: w.contributionDays.reduce((a, d) => a + d.contributionCount, 0) })),
    langs,
  };
}

// ---------- drawing ----------
const THEMES = {
  light: { text: '#1f2328', muted: '#59636e', faint: '#8c959f', border: '#d1d9e0', grid: '#eff2f5', accent: '#2563eb', fill: '#2563eb' },
  dark: { text: '#f0f6fc', muted: '#9198a1', faint: '#656c76', border: '#3d444d', grid: '#21262d', accent: '#60a5fa', fill: '#60a5fa' },
};
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = (n) => n.toLocaleString('en-US');
const W = 880;

function overview(s, t) {
  const stats = [
    [fmt(s.total), 'contributions, last 12 months'],
    [`${s.current}d`, 'current streak'],
    [`${s.longest}d`, 'longest streak'],
    [fmt(s.active), 'active days'],
    [fmt(s.repos), 'public repositories'],
    [fmt(s.prs), 'merged pull requests'],
  ];
  const H = 218;
  const colW = 128;
  const statSvg = stats.map(([v, l], i) => {
    const x = 28 + (i % 3) * colW, y = 74 + Math.floor(i / 3) * 78;
    return `<text x="${x}" y="${y}" class="v">${esc(v)}</text><text x="${x}" y="${y + 22}" class="l">${esc(l.split(', ')[0])}</text>${l.includes(', ') ? `<text x="${x}" y="${y + 38}" class="l">${esc(l.split(', ')[1])}</text>` : ''}`;
  }).join('');

  // language bar + legend on the right
  const lx = 470, lw = W - lx - 28;
  let acc = 0;
  const bar = s.langs.map((l) => {
    const w = (l.pct / 100) * lw; const r = `<rect x="${(lx + acc).toFixed(1)}" y="72" width="${Math.max(w - 2, 1).toFixed(1)}" height="10" rx="2" fill="${l.color}"/>`;
    acc += w; return r;
  }).join('');
  const legend = s.langs.map((l, i) => {
    const x = lx + (i % 2) * (lw / 2), y = 118 + Math.floor(i / 2) * 26;
    return `<circle cx="${x + 5}" cy="${y - 4}" r="5" fill="${l.color}"/><text x="${x + 18}" y="${y}" class="t">${esc(l.name)}</text><text x="${x + lw / 2 - 16}" y="${y}" class="l" text-anchor="end">${l.pct.toFixed(1)}%</text>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="GitHub activity: ${s.total} contributions in the last year, ${s.current} day current streak, ${s.longest} day longest streak">
<style>text{font-family:${FONT}} .h{font-size:12px;font-weight:600;letter-spacing:.08em;fill:${t.muted}} .v{font-size:26px;font-weight:600;fill:${t.text}} .l{font-size:12.5px;fill:${t.muted}} .t{font-size:13px;fill:${t.text}}
.in{opacity:0;animation:f .6s ease-out forwards} @keyframes f{to{opacity:1}}</style>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="10" fill="none" stroke="${t.border}"/>
<text x="28" y="36" class="h">GITHUB AT A GLANCE</text>
<text x="${lx}" y="36" class="h">LANGUAGES IN PUBLIC REPOS</text>
<line x1="${lx - 28}" y1="24" x2="${lx - 28}" y2="${H - 24}" stroke="${t.grid}"/>
<g class="in">${statSvg}</g>
<g class="in" style="animation-delay:.15s">${bar}${legend}</g>
</svg>`;
}

function activity(s, t) {
  const H = 220, padL = 40, padR = 24, top = 52, bottom = 36;
  const cw = W - padL - padR, ch = H - top - bottom;
  const vals = s.weeks.map((w) => w.count);
  const max = Math.max(4, ...vals);
  const nice = Math.ceil(max / 4) * 4;
  const x = (i) => padL + (i / (vals.length - 1)) * cw;
  const y = (v) => top + ch - (v / nice) * ch;
  // smoothed line (Catmull-Rom → cubic Bézier)
  const pts = vals.map((v, i) => [x(i), y(v)]);
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, Math.min(top + ch, p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, Math.min(top + ch, p2[1] - (p3[1] - p1[1]) / 6)];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  const area = `${d} L${x(vals.length - 1).toFixed(1)},${top + ch} L${padL},${top + ch} Z`;
  const grid = [0, 1, 2, 3, 4].map((k) => {
    const v = (nice / 4) * k, yy = y(v);
    return `<line x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}" stroke="${t.grid}"/><text x="${padL - 10}" y="${yy + 4}" class="a" text-anchor="end">${v}</text>`;
  }).join('');
  const months = []; let last = '';
  s.weeks.forEach((w, i) => {
    const m = new Date(w.start + 'T00:00:00Z').toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    if (m !== last && i > 0) months.push(`<text x="${x(i)}" y="${H - 12}" class="a" text-anchor="middle">${m}</text>`);
    last = m;
  });
  const peak = vals.indexOf(Math.max(...vals));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weekly contributions over the last 12 months">
<style>text{font-family:${FONT}} .h{font-size:12px;font-weight:600;letter-spacing:.08em;fill:${t.muted}} .a{font-size:11px;fill:${t.faint}} .p{font-size:11.5px;fill:${t.text};font-weight:600}
.ln{stroke-dasharray:3000;stroke-dashoffset:3000;animation:dr 2.2s ease-out forwards} .ar{opacity:0;animation:fi 1.2s .6s ease-out forwards}
@keyframes dr{to{stroke-dashoffset:0}} @keyframes fi{to{opacity:1}}</style>
<defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${t.fill}" stop-opacity=".28"/><stop offset="1" stop-color="${t.fill}" stop-opacity="0"/></linearGradient></defs>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="10" fill="none" stroke="${t.border}"/>
<text x="28" y="32" class="h">WEEKLY CONTRIBUTIONS · LAST 12 MONTHS</text>
${grid}${months.join('')}
<path d="${area}" fill="url(#g)" class="ar"/>
<path d="${d}" fill="none" stroke="${t.accent}" stroke-width="2" stroke-linejoin="round" class="ln"/>
<g class="ar"><circle cx="${x(peak)}" cy="${y(vals[peak])}" r="4" fill="${t.accent}"/><text x="${Math.min(x(peak), W - padR - 40)}" y="${y(vals[peak]) - 10}" class="p" text-anchor="middle">${vals[peak]}</text></g>
</svg>`;
}

const data = analyse(await fetchData());
mkdirSync(outDir, { recursive: true });
for (const [name, t] of Object.entries(THEMES)) {
  writeFileSync(join(outDir, `overview-${name}.svg`), overview(data, t));
  writeFileSync(join(outDir, `activity-${name}.svg`), activity(data, t));
}
console.log(`cards written to ${outDir}: ${data.total} contributions, streak ${data.current}/${data.longest}, ${data.langs.length} languages`);
