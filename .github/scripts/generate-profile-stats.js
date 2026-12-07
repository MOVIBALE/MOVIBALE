const fs = require("fs");
const path = require("path");

const token = process.env.GITHUB_TOKEN;
const localSnapshot = process.env.LOCAL_SNAPSHOT_PATH;
const user = process.env.GITHUB_REPOSITORY_OWNER || "MOVIBALE";
const orgName = "lumina-layer-studio";

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatNumber(value) {
  return new Intl.NumberFormat("en-US").format(value || 0);
}

async function fetchGraphQL(query, variables = {}) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "user-agent": "MOVIBALE-swiss-tui-generator",
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub GraphQL failed: ${response.status} ${body}`);
  }

  const payload = await response.json();
  if (payload.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(payload.errors)}`);
  }
  return payload.data;
}

async function fetchRest(pathname) {
  const headers = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "MOVIBALE-swiss-tui-generator",
  };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(`https://api.github.com${pathname}`, { headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub REST ${pathname} failed: ${response.status} ${body}`);
  }
  return response.json();
}

async function fetchReposViaRest() {
  const [userReposRaw, orgReposRaw] = await Promise.all([
    fetchRest(`/users/${user}/repos?type=owner&per_page=100`),
    fetchRest(`/orgs/${orgName}/repos?type=public&per_page=100`),
  ]);

  const mapRepoWithLangs = async (r) => {
    const langsObj = await fetchRest(`/repos/${r.owner.login}/${r.name}/languages`);
    return {
      name: r.name,
      description: r.description,
      stargazerCount: r.stargazers_count,
      forkCount: r.forks_count,
      primaryLanguage: r.language ? { name: r.language } : null,
      languages: {
        edges: Object.entries(langsObj).map(([name, size]) => ({
          size,
          node: { name },
        })),
      },
    };
  };

  const [ownedNodes, orgNodes] = await Promise.all([
    Promise.all(userReposRaw.filter((r) => !r.fork).map(mapRepoWithLangs)),
    Promise.all(orgReposRaw.filter((r) => !r.fork).map(mapRepoWithLangs)),
  ]);

  return {
    ownedRepos: { totalCount: ownedNodes.length, nodes: ownedNodes },
    orgRepos: { totalCount: orgNodes.length, nodes: orgNodes },
  };
}

async function loadProfileData() {
  const cacheFile = path.join(__dirname, "telemetry-cache.json");
  const cached = fs.existsSync(cacheFile)
    ? JSON.parse(fs.readFileSync(cacheFile, "utf8"))
    : null;

  if (localSnapshot && fs.existsSync(localSnapshot)) {
    const raw = JSON.parse(fs.readFileSync(localSnapshot, "utf8"));
    const data = raw.data || raw;
    fs.writeFileSync(cacheFile, JSON.stringify(data, null, 2));
    return data;
  }

  // Always fetch live public repos & stars for both MOVIBALE and lumina-layer-studio via REST (no read:org scope needed)
  const { ownedRepos, orgRepos } = await fetchReposViaRest();

  // Fetch live 53-week contribution calendar via user-only GraphQL query
  let contributionsCollection = cached?.user?.contributionsCollection || {
    totalCommitContributions: 1466,
    totalPullRequestContributions: 209,
    contributionCalendar: { totalContributions: 1704, weeks: [] },
  };

  if (token) {
    const userCalendarQuery = `
      query($login: String!) {
        user(login: $login) {
          contributionsCollection {
            totalCommitContributions
            totalPullRequestContributions
            totalRepositoryContributions
            contributionCalendar {
              totalContributions
              weeks {
                contributionDays {
                  contributionCount
                  contributionLevel
                  date
                }
              }
            }
          }
        }
      }
    `;
    try {
      const gqlData = await fetchGraphQL(userCalendarQuery, { login: user });
      if (gqlData?.user?.contributionsCollection) {
        contributionsCollection = gqlData.user.contributionsCollection;
      }
    } catch (err) {
      console.warn("User contribution GraphQL fallback to cache:", err.message);
    }
  }

  const combined = {
    user: {
      contributionsCollection,
      repositories: ownedRepos,
    },
    org: {
      repositories: orgRepos,
    },
  };

  fs.writeFileSync(cacheFile, JSON.stringify(combined, null, 2));
  return combined;
}

function getTheme(mode) {
  if (mode === "dark") {
    return {
      mode: "dark",
      card: "#10141b",
      win: "#0b0e14",
      bar: "#151b24",
      pill: "#171f2b",
      border: "#252e3d",
      grid: "#1a222e",
      fg: "#f0f6fc",
      sub: "#94a3b8",
      dim: "#596577",
      emerald: "#10b981",
      snakeHead: "#6ee7b7",
      blue: "#3b82f6",
      purple: "#a855f7",
      amber: "#f59e0b",
      cyan: "#06b6d4",
      heat: ["#171e28", "#11382b", "#125a3f", "#138257", "#10b981"],
    };
  }
  return {
    mode: "light",
    card: "#fafafa",
    win: "#f1f5f9",
    bar: "#f3f4f6",
    pill: "#ffffff",
    border: "#e2e8f0",
    grid: "#eceff3",
    fg: "#0f172a",
    sub: "#475569",
    dim: "#94a3b8",
    emerald: "#059669",
    snakeHead: "#047857",
    blue: "#2563eb",
    purple: "#7c3aed",
    amber: "#d97706",
    cyan: "#0891b2",
    heat: ["#ebedf0", "#a7f3d0", "#6ee7b7", "#34d399", "#059669"],
  };
}

const MONO = "ui-monospace, SFMono-Regular, 'JetBrains Mono', Menlo, Consolas, monospace";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";

function svgWrap(width, height, defs, content) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img">
  <defs>
    <style>
      @keyframes pulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.38; }
      }
      @keyframes blink {
        0%, 49% { opacity: 1; }
        50%, 100% { opacity: 0; }
      }
      .pulse { animation: pulse 2.4s ease-in-out infinite; }
      .cursor { animation: blink 1.1s steps(1) infinite; }
    </style>
    ${defs}
  </defs>
${content}
</svg>
`;
}

// 1. HERO SVG (860 x 206) — Personal signature + TUI fastfetch
function renderHero(stats, c) {
  const gridId = `grid-${c.mode}`;
  const gradId = `fade-${c.mode}`;
  const maskId = `mask-${c.mode}`;

  const defs = `
    <pattern id="${gridId}" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="${c.grid}" stroke-width="1"/>
    </pattern>
    <radialGradient id="${gradId}" cx="38%" cy="48%" r="65%">
      <stop offset="0%" stop-color="white" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="white" stop-opacity="0"/>
    </radialGradient>
    <mask id="${maskId}">
      <rect x="0" y="34" width="860" height="140" fill="url(#${gradId})"/>
    </mask>
  `;

  const body = `
  <rect x="0.5" y="0.5" width="859" height="205" rx="12" fill="${c.card}" stroke="${c.border}"/>
  <path d="M1 12 A11 11 0 0 1 12 1 H848 A11 11 0 0 1 859 12 V34 H1 Z" fill="${c.bar}"/>
  <line x1="1" y1="34" x2="859" y2="34" stroke="${c.border}"/>
  <circle cx="20" cy="17" r="4.5" fill="${c.border}"/>
  <circle cx="35" cy="17" r="4.5" fill="${c.border}"/>
  <circle cx="50" cy="17" r="4.5" fill="${c.emerald}" class="pulse"/>
  <text x="70" y="21" fill="${c.dim}" font-size="12" font-family="${MONO}">movibale@github: ~</text>
  <text x="840" y="21" text-anchor="end" fill="${c.dim}" font-size="12" font-family="${MONO}">UTC+8</text>

  <rect x="1" y="34" width="858" height="140" fill="url(#${gridId})" mask="url(#${maskId})"/>
  <g stroke="${c.dim}" stroke-width="1" opacity="0.4">
    <path d="M16 48h8M20 44v8 M836 48h8M840 44v8 M16 160h8M20 156v8 M836 160h8M840 156v8"/>
  </g>

  <!-- Left Column -->
  <text x="38" y="95" fill="${c.fg}" font-size="36" font-weight="800" letter-spacing="-0.8" font-family="${SANS}">MOVIBALE</text>
  <text x="38" y="131" fill="${c.sub}" font-size="15" font-weight="500" letter-spacing="0.4" font-family="${SANS}">灌注大胖肥猫谢谢喵</text>

  <line x1="532" y1="48" x2="532" y2="160" stroke="${c.border}"/>

  <!-- Right Column: Fastfetch TUI -->
  <g font-family="${MONO}" font-size="12.5">
    <text x="556" y="66" fill="${c.dim}">id    ::</text>
    <text x="624" y="66" fill="${c.fg}">大胖肥猫</text>

    <text x="556" y="89" fill="${c.dim}">org   ::</text>
    <text x="624" y="89" fill="${c.sub}">lumina-layer-studio</text>

    <text x="556" y="112" fill="${c.dim}">work  ::</text>
    <text x="624" y="112" fill="${c.fg}">Lumina Studio</text>

    <text x="556" y="135" fill="${c.dim}">site  ::</text>
    <text x="624" y="135" fill="${c.emerald}">luminastudio.com.cn</text>

    <text x="556" y="158" fill="${c.emerald}">❯</text>
    <rect x="570" y="147" width="7.5" height="13.5" fill="${c.emerald}" class="cursor"/>
  </g>

  <!-- Bottom Tmux Status Bar -->
  <path d="M1 174 H859 V194 A11 11 0 0 1 848 205 H12 A11 11 0 0 1 1 194 Z" fill="${c.bar}"/>
  <line x1="1" y1="174" x2="859" y2="174" stroke="${c.border}"/>
  <rect x="12" y="180" width="68" height="19" rx="4" fill="${c.emerald}"/>
  <text x="46" y="193" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="700" font-family="${MONO}">NORMAL</text>
  <text x="94" y="193" fill="${c.sub}" font-size="12" font-family="${MONO}">main  ·  @lumina-layer-studio</text>
  <text x="844" y="193" text-anchor="end" fill="${c.dim}" font-size="12" font-family="${MONO}">UTF-8</text>`;

  return svgWrap(860, 206, defs, body);
}

// 2. NAVIGATION PILL SVGs (height = 30)
function renderNavPill(label, width, c, isPrimary = false) {
  const strokeCol = isPrimary ? c.emerald : c.border;
  const dotCol = isPrimary ? c.emerald : c.dim;
  const textCol = isPrimary ? c.fg : c.sub;
  const body = `
  <rect x="0.5" y="0.5" width="${width - 1}" height="29" rx="7" fill="${c.card}" stroke="${strokeCol}"/>
  <circle cx="15" cy="15" r="3" fill="${dotCol}"/>
  <text x="25" y="19" fill="${textCol}" font-size="12" font-weight="${isPrimary ? "600" : "500"}" font-family="${MONO}">${escapeXml(label)}</text>
  <text x="${width - 13}" y="19" text-anchor="end" fill="${c.dim}" font-size="12" font-family="${MONO}">↗</text>`;
  return svgWrap(width, 30, "", body);
}

let cachedSplashUris = null;
function getSplashLayerUris() {
  if (cachedSplashUris) return cachedSplashUris;
  const splashDir = path.join(__dirname, "splash-art");
  const layers = [];
  for (let i = 1; i <= 10; i++) {
    const file = path.join(splashDir, `B${String(i).padStart(2, "0")}.png`);
    const b64 = fs.readFileSync(file).toString("base64");
    layers.push(`data:image/png;base64,${b64}`);
  }
  const clipPathD = fs.readFileSync(path.join(splashDir, "l_clip_path.txt"), "utf8").trim();
  cachedSplashUris = {
    layers,
    clipPathD,
  };
  return cachedSplashUris;
}

// 3. MAIN PINNED REPO CARD: Lumina-Layers (860 x 178) — Minimal English Pinned + Compact Vertical Logo
function renderFlagshipLumina(stats, c) {
  const { layers, clipPathD } = getSplashLayerUris();
  const dur = "14s";
  const silhouetteFill = c.mode === "dark" ? "#161d27" : "#eef2f7";
  const silhouetteStroke = c.mode === "dark" ? "#222c3c" : "#d8e0ea";

  let waveClips = `<clipPath id="lclip-${c.mode}">
      <path d="${clipPathD}"/>
    </clipPath>`;
  let layerImages = `<path d="${clipPathD}" fill="${silhouetteFill}" stroke="${silhouetteStroke}" stroke-width="1.4"/>
      <image href="${layers[9]}" width="150" height="207" opacity="0.08" style="image-rendering:pixelated"/>`;
  let rippleRings = "";

  for (let i = 0; i < 10; i++) {
    const t0 = Number((i * 0.078).toFixed(4));
    const tMid = Number((t0 + 0.024).toFixed(4));
    const t1 = Number((t0 + 0.056).toFixed(4));

    if (i === 0) {
      waveClips += `
    <clipPath id="lw-${c.mode}-${i}">
      <circle cx="0" cy="207" r="0">
        <animate attributeName="r" values="0;270;270;0;0" keyTimes="0;${t1.toFixed(4)};0.9680;0.9720;1" calcMode="spline" keySplines="0.22 1 0.36 1;0 0 1 1;0 0 1 1;0 0 1 1" dur="${dur}" repeatCount="indefinite"/>
      </circle>
    </clipPath>`;
    } else {
      waveClips += `
    <clipPath id="lw-${c.mode}-${i}">
      <circle cx="0" cy="207" r="0">
        <animate attributeName="r" values="0;0;270;270;0;0" keyTimes="0;${t0.toFixed(4)};${t1.toFixed(4)};0.9680;0.9720;1" calcMode="spline" keySplines="0 0 1 1;0.22 1 0.36 1;0 0 1 1;0 0 1 1;0 0 1 1" dur="${dur}" repeatCount="indefinite"/>
      </circle>
    </clipPath>`;
    }

    if (i < 9) {
      const tHideStart = Number(((i + 1) * 0.078 + 0.056).toFixed(4));
      const tHideEnd = Number((tHideStart + 0.001).toFixed(4));
      layerImages += `\n      <image href="${layers[i]}" width="150" height="207" clip-path="url(#lw-${c.mode}-${i})" style="image-rendering:pixelated"><animate attributeName="opacity" values="1;1;0;0;1;1" keyTimes="0;${tHideStart.toFixed(4)};${tHideEnd.toFixed(4)};0.9720;0.9730;1" dur="${dur}" repeatCount="indefinite"/></image>`;
    } else {
      layerImages += `\n      <image href="${layers[i]}" width="150" height="207" clip-path="url(#lw-${c.mode}-${i})" style="image-rendering:pixelated"/>`;
    }

    const rKeyTimes = i === 0
      ? `0;${tMid.toFixed(4)};${t1.toFixed(4)};1`
      : `0;${t0.toFixed(4)};${tMid.toFixed(4)};${t1.toFixed(4)};1`;
    const rRadiusVals = i === 0 ? `0;155;272;272` : `0;0;155;272;272`;
    const rTrailVals = i === 0 ? `-14;141;258;258` : `-14;-14;141;258;258`;
    const opVeil = i === 0 ? `0;0.38;0;0` : `0;0;0.38;0;0`;
    const opShade = i === 0 ? `0;0.32;0;0` : `0;0;0.32;0;0`;
    const opGlint = i === 0 ? `0;0.82;0;0` : `0;0;0.82;0;0`;

    rippleRings += `
        <circle cx="0" cy="207" r="0" fill="none" stroke="#e2ecfa" stroke-width="22" opacity="0">
          <animate attributeName="r" values="${rTrailVals}" keyTimes="${rKeyTimes}" dur="${dur}" repeatCount="indefinite"/>
          <animate attributeName="opacity" values="${opVeil}" keyTimes="${rKeyTimes}" dur="${dur}" repeatCount="indefinite"/>
        </circle>
        <circle cx="0" cy="207" r="0" fill="none" stroke="#28406e" stroke-width="6" opacity="0">
          <animate attributeName="r" values="${rRadiusVals}" keyTimes="${rKeyTimes}" dur="${dur}" repeatCount="indefinite"/>
          <animate attributeName="opacity" values="${opShade}" keyTimes="${rKeyTimes}" dur="${dur}" repeatCount="indefinite"/>
        </circle>
        <circle cx="0" cy="207" r="0" fill="none" stroke="#ffffff" stroke-width="3" opacity="0">
          <animate attributeName="r" values="${rRadiusVals}" keyTimes="${rKeyTimes}" dur="${dur}" repeatCount="indefinite"/>
          <animate attributeName="opacity" values="${opGlint}" keyTimes="${rKeyTimes}" dur="${dur}" repeatCount="indefinite"/>
        </circle>`;
  }

  const body = `
  <rect x="0.5" y="0.5" width="859" height="177" rx="12" fill="${c.card}" stroke="${c.border}"/>

  <text x="36" y="34" fill="${c.dim}" font-size="12" font-family="${MONO}">pinned</text>

  <text x="36" y="67" fill="${c.sub}" font-size="20" font-weight="500" font-family="${MONO}">
    lumina-layer-studio / <tspan fill="${c.fg}" font-size="22" font-weight="800">Lumina-Layers</tspan>
  </text>

  <text x="36" y="101" fill="${c.sub}" font-size="14" font-family="${SANS}">
    Full-color planar FDM 3D printing via calibrated filament layer mixing.
  </text>

  <line x1="36" y1="131" x2="680" y2="131" stroke="${c.border}"/>
  <circle cx="41" cy="150" r="4" fill="${c.blue}"/>
  <text x="52" y="154" fill="${c.sub}" font-size="12" font-family="${MONO}">
    Python   ·   <tspan fill="${c.amber}" font-weight="700">★ ${escapeXml(formatNumber(stats.luminaStars))}</tspan>   ·   <tspan fill="${c.fg}">⑂ ${escapeXml(formatNumber(stats.luminaForks))}</tspan>   ·   AGPL-3.0
  </text>

  <!-- Right Column: Compact Vertical Logo Ripple Synthesis (90 x 124) -->
  <line x1="712" y1="22" x2="712" y2="156" stroke="${c.border}"/>
  <g transform="translate(741, 26.9) scale(0.60)">
    ${layerImages}
    <g clip-path="url(#lclip-${c.mode})">${rippleRings}
    </g>
  </g>`;

  return svgWrap(860, 178, waveClips, body);
}

// 4. SUPPORTING PINNED REPO CARD (278 x 126) — Minimal English GitHub Pinned style
function renderModuleCard(mod, c) {
  const dotColor = c[mod.colorKey] || c.purple;
  const body = `
  <rect x="0.5" y="0.5" width="277" height="125" rx="10" fill="${c.card}" stroke="${c.border}"/>
  <text x="20" y="26" fill="${c.dim}" font-size="12" font-family="${MONO}">${escapeXml(mod.scope)}</text>

  <text x="20" y="50" fill="${c.fg}" font-size="15" font-weight="700" font-family="${MONO}">${escapeXml(mod.name)}</text>
  <text x="20" y="74" fill="${c.sub}" font-size="12.5" font-family="${SANS}">${escapeXml(mod.line1)}</text>
  <text x="20" y="92" fill="${c.sub}" font-size="12.5" font-family="${SANS}">${escapeXml(mod.line2)}</text>

  <line x1="20" y1="104" x2="258" y2="104" stroke="${c.border}" stroke-dasharray="2 3"/>
  <circle cx="24.5" cy="115" r="3.8" fill="${dotColor}"/>
  <text x="34" y="119" fill="${c.dim}" font-size="12" font-family="${MONO}">${escapeXml(mod.stack)}</text>
  <text x="258" y="119" text-anchor="end" fill="${c.sub}" font-size="12" font-family="${MONO}">↗</text>`;

  return svgWrap(278, 126, "", body);
}

function levelIndex(levelStr) {
  switch (levelStr) {
    case "FOURTH_QUARTILE": return 4;
    case "THIRD_QUARTILE": return 3;
    case "SECOND_QUARTILE": return 2;
    case "FIRST_QUARTILE": return 1;
    default: return 0;
  }
}

// 5A. STATIC TELEMETRY SVG (Option 1: Languages + Static 53-Week Calendar, 860 x 206)
function renderFullTelemetry(stats, c) {
  const langColors = {
    Python: c.blue,
    TypeScript: c.emerald,
    "C++": c.purple,
    JavaScript: c.amber,
    MDX: c.cyan,
  };

  const barX = 32;
  const barW = 796;
  let curX = barX;
  const barSegs = stats.topLanguages.map((item) => {
    const w = Math.max((item.pct / 100) * barW, 4);
    const col = langColors[item.lang] || c.dim;
    const rect = `<rect x="${curX.toFixed(1)}" y="42" width="${Math.max(w - 2, 2).toFixed(1)}" height="8" rx="2.5" fill="${col}"/>`;
    curX += w;
    return rect;
  }).join("\n  ");

  const legendItems = stats.topLanguages.slice(0, 5).map((item, idx) => {
    const lx = 32 + idx * 162;
    const col = langColors[item.lang] || c.dim;
    return `<circle cx="${lx + 5}" cy="69" r="4" fill="${col}"/>
    <text x="${lx + 15}" y="73" fill="${c.fg}" font-size="12" font-family="${MONO}">${escapeXml(item.lang)} <tspan fill="${c.dim}">${item.pct}%</tspan></text>`;
  }).join("\n  ");

  const weeks = stats.weeks.slice(-53);
  const cell = 8.6;
  const gap = 2.5;
  let heatRects = "";
  weeks.forEach((wk, wi) => {
    wk.contributionDays.forEach((day, di) => {
      const x = (32 + wi * (cell + gap)).toFixed(1);
      const y = (110 + di * (cell + gap)).toFixed(1);
      const fill = c.heat[levelIndex(day.contributionLevel)];
      heatRects += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2" fill="${fill}"/>`;
    });
  });

  const body = `
  <rect x="0.5" y="0.5" width="859" height="205" rx="12" fill="${c.card}" stroke="${c.border}"/>

  <text x="32" y="28" fill="${c.dim}" font-size="12" font-family="${MONO}">languages (MOVIBALE + lumina-layer-studio)</text>
  <text x="828" y="28" text-anchor="end" fill="${c.dim}" font-size="12" font-family="${MONO}">${escapeXml(stats.updatedAt)}</text>

  <rect x="${barX}" y="42" width="${barW}" height="8" rx="4" fill="${c.pill}"/>
  ${barSegs}
  ${legendItems}

  <line x1="32" y1="90" x2="828" y2="90" stroke="${c.border}"/>

  <g>${heatRects}</g>

  <line x1="638" y1="106" x2="638" y2="188" stroke="${c.border}"/>
  <text x="658" y="126" fill="${c.dim}" font-size="12" font-family="${MONO}">last 52 weeks</text>
  <text x="658" y="155" fill="${c.fg}" font-size="24" font-weight="800" font-family="${MONO}">${escapeXml(formatNumber(stats.totalContributions))}</text>
  <text x="658" y="178" fill="${c.sub}" font-size="12" font-family="${MONO}">${escapeXml(formatNumber(stats.commits))} commits · ${escapeXml(formatNumber(stats.prs))} PRs</text>`;

  return svgWrap(860, 206, "", body);
}

// 5B. COMPACT LANGUAGES & STATS BAR (Paired above the Eating Snake, 860 x 104)
function renderCompactTelemetry(stats, c) {
  const langColors = {
    Python: c.blue,
    TypeScript: c.emerald,
    "C++": c.purple,
    JavaScript: c.amber,
    MDX: c.cyan,
  };

  const barX = 32;
  const barW = 540;
  let curX = barX;
  const barSegs = stats.topLanguages.map((item) => {
    const w = Math.max((item.pct / 100) * barW, 4);
    const col = langColors[item.lang] || c.dim;
    const rect = `<rect x="${curX.toFixed(1)}" y="44" width="${Math.max(w - 2, 2).toFixed(1)}" height="8" rx="2.5" fill="${col}"/>`;
    curX += w;
    return rect;
  }).join("\n  ");

  const legendItems = stats.topLanguages.slice(0, 4).map((item, idx) => {
    const lx = 32 + idx * 138;
    const col = langColors[item.lang] || c.dim;
    return `<circle cx="${lx + 5}" cy="74" r="4" fill="${col}"/>
    <text x="${lx + 14}" y="78" fill="${c.fg}" font-size="12" font-family="${MONO}">${escapeXml(item.lang)} <tspan fill="${c.dim}">${item.pct}%</tspan></text>`;
  }).join("\n  ");

  const body = `
  <rect x="0.5" y="0.5" width="859" height="103" rx="12" fill="${c.card}" stroke="${c.border}"/>
  <text x="32" y="28" fill="${c.dim}" font-size="12" font-family="${MONO}">languages (MOVIBALE + lumina-layer-studio)</text>

  <rect x="${barX}" y="44" width="${barW}" height="8" rx="4" fill="${c.pill}"/>
  ${barSegs}
  ${legendItems}

  <line x1="600" y1="18" x2="600" y2="88" stroke="${c.border}"/>
  <text x="622" y="33" fill="${c.dim}" font-size="12" font-family="${MONO}">last 52 weeks</text>
  <text x="622" y="59" fill="${c.fg}" font-size="22" font-weight="800" font-family="${MONO}">${escapeXml(formatNumber(stats.totalContributions))}</text>
  <text x="622" y="80" fill="${c.sub}" font-size="12" font-family="${MONO}">${escapeXml(formatNumber(stats.commits))} commits · ${escapeXml(formatNumber(stats.prs))} PRs</text>`;

  return svgWrap(860, 104, "", body);
}

// Helper: Compute collision-free BFS Snake path that eats 100% of green cells
function solveSnakePath(weeks) {
  const SNAKE_LEN = 6;
  const food = new Map();
  let firstActiveWeek = 0;
  let foundFirst = false;

  weeks.forEach((wk, w) => {
    wk.contributionDays.forEach((day, r) => {
      const lvl = levelIndex(day.contributionLevel);
      if (lvl > 0) {
        food.set(`${w},${r}`, { w, r, lvl });
        if (!foundFirst) {
          firstActiveWeek = w;
          foundFirst = true;
        }
      }
    });
  });

  const startW = Math.max(0, firstActiveWeek - 1);
  const startR = 3;
  const path = [];
  for (let i = SNAKE_LEN - 1; i >= 0; i--) {
    path.push([startW - i, startR]);
  }

  const eatenAt = new Map();
  const initKey = `${startW},${startR}`;
  if (food.has(initKey)) {
    eatenAt.set(initKey, path.length - 1);
    food.delete(initKey);
  }

  function bfsNextStep(currPath, targetW, targetR) {
    const [sx, sy] = currPath[currPath.length - 1];
    const bodyBlocked = new Set(
      currPath
        .slice(-(SNAKE_LEN - 1))
        .slice(0, -1)
        .map((p) => `${p[0]},${p[1]}`),
    );

    const queue = [[sx, sy, null]];
    const visited = new Set([`${sx},${sy}`]);

    while (queue.length > 0) {
      const [cx, cy, firstStep] = queue.shift();
      if (cx === targetW && cy === targetR) {
        return firstStep;
      }

      const dirs = [
        [1, 0],
        [0, 1],
        [0, -1],
        [-1, 0],
      ];
      dirs.sort((a, b) => {
        const ka = `${cx + a[0]},${cy + a[1]}`;
        const kb = `${cx + b[0]},${cy + b[1]}`;
        return (food.has(kb) ? 1 : 0) - (food.has(ka) ? 1 : 0);
      });

      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= weeks.length || ny < 0 || ny > 6) continue;
        const key = `${nx},${ny}`;
        if (visited.has(key)) continue;
        if (firstStep === null && bodyBlocked.has(key)) continue;
        visited.add(key);
        queue.push([nx, ny, firstStep || [nx, ny]]);
      }
    }
    return null;
  }

  let guard = 0;
  while (food.size > 0 && guard++ < 2500) {
    const [hx, hy] = path[path.length - 1];
    let best = null;
    let bestScore = Infinity;

    for (const item of food.values()) {
      const dist = Math.abs(hx - item.w) + Math.abs(hy - item.r);
      const backPenalty = hx > item.w ? (hx - item.w) * 4.0 : 0;
      const score = dist + item.w * 0.5 + backPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = item;
      }
    }

    const next = bfsNextStep(path, best.w, best.r);
    if (!next) break;
    path.push(next);
    const k = `${next[0]},${next[1]}`;
    if (food.has(k)) {
      eatenAt.set(k, path.length - 1);
      food.delete(k);
    }
  }

  // Walk cleanly off the right edge of the grid
  const [lastX, lastY] = path[path.length - 1];
  for (let x = lastX + 1; x <= weeks.length + SNAKE_LEN + 1; x++) {
    path.push([x, lastY]);
  }

  return { path, eatenAt, SNAKE_LEN };
}

// 5C. REAL CELL-EATING SNAKE SVG (860 x 168)
function renderEmeraldSnake(stats, c) {
  const weeks = stats.weeks.slice(-53);
  const cell = 11.4;
  const gap = 3.5;
  const startX = 35;
  const startY = 44;
  const boardW = 53 * cell + 52 * gap;
  const boardH = 7 * cell + 6 * gap;

  const { path, eatenAt, SNAKE_LEN } = solveSnakePath(weeks);
  const moveTicks = path.length - SNAKE_LEN;
  const holdTicks = Math.max(22, Math.ceil(moveTicks * 0.08));
  const totalTicks = moveTicks + holdTicks;
  const dur = "22s";

  const emptyFill = c.heat[0];
  let gridMarkup = "";

  weeks.forEach((wk, wi) => {
    wk.contributionDays.forEach((day, di) => {
      const x = (startX + wi * (cell + gap)).toFixed(1);
      const y = (startY + di * (cell + gap)).toFixed(1);
      const lvl = levelIndex(day.contributionLevel);
      const fill = c.heat[lvl];
      const key = `${wi},${di}`;

      if (lvl > 0 && eatenAt.has(key)) {
        const eatTick = eatenAt.get(key) - (SNAKE_LEN - 1);
        const tEat = Math.max(0.002, eatTick / totalTicks);
        const tPre = Math.max(0.0005, tEat - 0.0012);
        gridMarkup += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${fill}">` +
          `<animate attributeName="fill" values="${fill};${fill};${emptyFill};${emptyFill};${fill}" keyTimes="0;${tPre.toFixed(4)};${tEat.toFixed(4)};0.9750;1" dur="${dur}" repeatCount="indefinite"/>` +
          `</rect>`;
      } else {
        gridMarkup += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${fill}"/>`;
      }
    });
  });

  // Build animated snake segments (tail first so head renders on top)
  let snakeMarkup = "";
  for (let s = SNAKE_LEN - 1; s >= 0; s--) {
    const xs = [];
    const ys = [];
    for (let t = 0; t <= totalTicks; t++) {
      const idx = Math.min(path.length - 1 - s, SNAKE_LEN - 1 + t - s);
      const [gx, gy] = path[Math.max(0, idx)];
      xs.push((startX + gx * (cell + gap)).toFixed(1));
      ys.push((startY + gy * (cell + gap)).toFixed(1));
    }
    const isHead = s === 0;
    const opacity = isHead ? "1" : (1 - s * 0.13).toFixed(2);
    const segFill = isHead ? c.snakeHead : c.emerald;
    const rx = isHead ? "3.2" : "2.5";

    snakeMarkup += `
    <rect width="${cell}" height="${cell}" rx="${rx}" fill="${segFill}" opacity="${opacity}">
      <animate attributeName="x" values="${xs.join(";")}" dur="${dur}" repeatCount="indefinite"/>
      <animate attributeName="y" values="${ys.join(";")}" dur="${dur}" repeatCount="indefinite"/>
    </rect>`;
  }

  const clipId = `snake-board-${c.mode}`;
  const defs = `
    <clipPath id="${clipId}">
      <rect x="${startX - 2}" y="${startY - 2}" width="${(boardW + 4).toFixed(1)}" height="${(boardH + 4).toFixed(1)}" rx="4"/>
    </clipPath>
  `;

  const body = `
  <rect x="0.5" y="0.5" width="859" height="167" rx="12" fill="${c.card}" stroke="${c.border}"/>
  <text x="35" y="28" fill="${c.dim}" font-size="12" font-family="${MONO}">contributions</text>
  <text x="825" y="28" text-anchor="end" fill="${c.dim}" font-size="12" font-family="${MONO}">${escapeXml(stats.updatedAt)}</text>

  <g>${gridMarkup}</g>
  <g clip-path="url(#${clipId})">${snakeMarkup}</g>`;

  return svgWrap(860, 168, defs, body);
}

async function main() {
  const data = await loadProfileData();
  const ownedRepos = data.user.repositories.nodes;
  const orgRepos = data.org.repositories.nodes;
  const luminaRepo = orgRepos.find((r) => r.name === "Lumina-Layers") || {
    stargazerCount: 1260,
    forkCount: 168,
  };

  const personalStars = ownedRepos.reduce((s, r) => s + (r.stargazerCount || 0), 0);
  const orgStars = orgRepos.reduce((s, r) => s + (r.stargazerCount || 0), 0);

  const langBytes = {};
  for (const repo of [...ownedRepos, ...orgRepos]) {
    const edges = repo.languages?.edges || [];
    for (const edge of edges) {
      const lname = edge.node.name;
      langBytes[lname] = (langBytes[lname] || 0) + edge.size;
    }
  }
  const totalBytes = Object.values(langBytes).reduce((a, b) => a + b, 0) || 1;
  const topLanguages = Object.entries(langBytes)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([lang, size]) => ({
      lang,
      pct: Number(((size / totalBytes) * 100).toFixed(1)),
    }));

  const cc = data.user.contributionsCollection;
  const stats = {
    orgPublicRepos: data.org.repositories.totalCount || orgRepos.length,
    luminaStars: luminaRepo.stargazerCount,
    luminaForks: luminaRepo.forkCount,
    totalStars: personalStars + orgStars,
    commits: cc.totalCommitContributions,
    prs: cc.totalPullRequestContributions,
    totalContributions: cc.contributionCalendar.totalContributions,
    weeks: cc.contributionCalendar.weeks,
    topLanguages,
    updatedAt: new Date().toISOString().slice(0, 10),
  };

  const navItems = [
    { key: "website", label: "luminastudio.com.cn", width: 196, primary: true },
    { key: "wiki", label: "Wiki", width: 96, primary: false },
    { key: "org", label: "@lumina-layer-studio", width: 196, primary: false },
    { key: "bilibili", label: "Bilibili · 大胖肥猫", width: 184, primary: false },
    { key: "afdian", label: "爱发电", width: 104, primary: false },
  ];

  const repoMeta = (list, repoName, baseLang) => {
    const r = list.find((item) => item.name === repoName);
    const stars = r?.stargazerCount || 0;
    const forks = r?.forkCount || 0;
    const parts = [baseLang];
    if (stars > 0) parts.push(`★ ${formatNumber(stars)}`);
    if (forks > 0) parts.push(`⑂ ${formatNumber(forks)}`);
    return parts.join("  ·  ");
  };

  const modules = [
    {
      key: "svgcore",
      scope: "lumina-layer-studio",
      name: "lumina-svg-core",
      line1: "Native SVG geometry engine",
      line2: "for 3D print workflows.",
      colorKey: "purple",
      stack: repoMeta(orgRepos, "lumina-svg-core", "C++"),
    },
    {
      key: "metadata",
      scope: "MOVIBALE",
      name: "fatcat-metadata",
      line1: "Standalone metadata composer",
      line2: "for 3MF slicer projects.",
      colorKey: "purple",
      stack: repoMeta(ownedRepos, "fatcat-metadata", "C++"),
    },
    {
      key: "esp32",
      scope: "MOVIBALE",
      name: "esp32-timelapse-box",
      line1: "Klipper layer-triggered BLE",
      line2: "camera timelapse controller.",
      colorKey: "purple",
      stack: repoMeta(ownedRepos, "esp32-timelapse-box", "C++"),
    },
  ];

  const assetsDir = path.join(process.cwd(), "assets");
  fs.mkdirSync(assetsDir, { recursive: true });

  for (const mode of ["dark", "light"]) {
    const c = getTheme(mode);
    const files = {
      [`hero-${mode}.svg`]: renderHero(stats, c),
      [`flagship-lumina-${mode}.svg`]: renderFlagshipLumina(stats, c),
      [`telemetry-full-${mode}.svg`]: renderFullTelemetry(stats, c),
      [`telemetry-compact-${mode}.svg`]: renderCompactTelemetry(stats, c),
      [`snake-emerald-${mode}.svg`]: renderEmeraldSnake(stats, c),
    };

    for (const nav of navItems) {
      files[`nav-${nav.key}-${mode}.svg`] = renderNavPill(nav.label, nav.width, c, nav.primary);
    }

    for (const mod of modules) {
      files[`mod-${mod.key}-${mode}.svg`] = renderModuleCard(mod, c);
    }

    for (const [filename, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(assetsDir, filename), content);
    }
  }

  console.log(`Generated ${fs.readdirSync(assetsDir).length} SVG assets successfully.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
