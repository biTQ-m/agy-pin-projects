/**
 * Read-only Antigravity Project & Conversation Scanner for Project Pinboard (`agy-pin-projects`).
 *
 * Discovers projects, live session statuses, tech-stack hints, and repository logo files
 * with mtime-backed caching (<0.5ms on cache hit).
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { makeFolderProjectKey, normalizeFolderPath } from './store.mjs';

const DIR_GROUP_COLORS = ['indigo', 'ocean', 'emerald', 'violet', 'amber', 'cyan', 'orange', 'rose'];

function hashStringIdx(str, mod) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h % mod;
}

export function inferDirectoryGroup(primaryPath) {
  const norm = normalizeFolderPath(primaryPath);
  if (!norm) {
    return {
      id: 'dgrp:__remote__',
      name: '云端 / 远程项目',
      shortTitle: 'Remote',
      icon: '☁️',
      color: 'ocean',
      isTemp: false,
    };
  }

  if (
    norm === '/tmp' ||
    norm === '/private/tmp' ||
    norm.startsWith('/tmp/') ||
    norm.startsWith('/private/tmp/') ||
    norm.startsWith('/var/folders/') ||
    norm.startsWith('/private/var/folders/')
  ) {
    return {
      id: 'dgrp:__temp__',
      name: '临时与沙箱目录 (Temp)',
      shortTitle: 'Temp',
      icon: '🧪',
      color: 'slate',
      isTemp: true,
    };
  }

  const home = homedir().replace(/\/+$/, '');
  if (norm === home) {
    return {
      id: 'dgrp:~',
      name: '~/ (主目录)',
      shortTitle: 'Home',
      icon: '🏠',
      color: 'amber',
      isTemp: false,
    };
  }

  if (norm.startsWith(`${home}/`)) {
    const rel = norm.slice(home.length + 1);
    const parts = rel.split('/').filter(Boolean);
    const topSeg = parts[0] || 'Home';
    // If project sits directly at ~/foo (parts.length === 1), group under ~/ (顶层目录);
    // if nested like ~/AI/foo or ~/kingsoft/bar (parts.length >= 2), group under ~/AI or ~/kingsoft!
    if (parts.length === 1) {
      return {
        id: 'dgrp:~/root',
        name: '~/ 顶层项目',
        shortTitle: 'Home',
        icon: '📂',
        color: 'amber',
        isTemp: false,
      };
    }
    const label = `~/${topSeg}`;
    return {
      id: `dgrp:${label}`,
      name: label,
      shortTitle: topSeg,
      icon: '📂',
      color: DIR_GROUP_COLORS[hashStringIdx(topSeg.toLowerCase(), DIR_GROUP_COLORS.length)],
      isTemp: false,
    };
  }

  const parent = dirname(norm);
  return {
    id: `dgrp:${parent}`,
    name: parent,
    shortTitle: basename(parent) || 'System',
    icon: '📂',
    color: 'cyan',
    isTemp: false,
  };
}

const REPO_LOGO_CANDIDATES = [
  'assets/logo.svg',
  'assets/icon.svg',
  'assets/logo.png',
  'assets/icon.png',
  'assets/logo.webp',
  '.antigravity-plugin/logo.svg',
  '.antigravity-plugin/logo.png',
  'public/logo.svg',
  'public/favicon.svg',
  'public/icon.svg',
  'public/logo.png',
  'public/icon.png',
  'public/apple-touch-icon.png',
  'src/assets/logo.svg',
  'src/assets/logo.png',
  'logo.svg',
  'icon.svg',
  'logo.png',
  'icon.png',
];

const LOGO_EXT_MIMES = {
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
};

const PY_SUMMARIES_QUERY = `
import json, os, sqlite3, sys

db_path = sys.argv[1]
if not os.path.exists(db_path):
    print("[]")
    sys.exit(0)

conn = None
for suffix in ("mode=ro", "mode=ro&immutable=1"):
    try:
        uri = f"file:{db_path}?{suffix}"
        conn = sqlite3.connect(uri, uri=True, timeout=0.25)
        conn.execute("PRAGMA query_only = ON;")
        conn.execute("SELECT 1 FROM sqlite_master LIMIT 1;").fetchone()
        break
    except Exception:
        if conn:
            try:
                conn.close()
            except Exception:
                pass
        conn = None

if conn is None:
    print("[]")
    sys.exit(0)

try:
    cols = {row[1] for row in conn.execute("PRAGMA table_info(conversation_summaries);").fetchall()}
    if not cols or "conversation_id" not in cols:
        print("[]")
        sys.exit(0)

    wanted = [
        "conversation_id",
        "title",
        "preview",
        "status",
        "not_fully_idle",
        "parent_conversation_id",
        "workspace_uris",
        "project_id",
        "last_modified_time",
    ]
    select_exprs = [c if c in cols else f"'' AS {c}" for c in wanted]
    order_col = "last_modified_time" if "last_modified_time" in cols else "rowid"
    sql = f"SELECT {', '.join(select_exprs)} FROM conversation_summaries ORDER BY {order_col} DESC LIMIT 250;"
    rows = conn.execute(sql).fetchall()
    out = []
    for r in rows:
        out.append({
            "conversationId": str(r[0] or "").strip(),
            "title": str(r[1] or "").strip(),
            "preview": str(r[2] or "").strip(),
            "status": str(r[3] or "").strip(),
            "notFullyIdle": bool(r[4]),
            "parentConversationId": str(r[5] or "").strip(),
            "workspaceUrisRaw": str(r[6] or "").strip(),
            "projectId": str(r[7] or "").strip(),
            "lastModifiedRaw": r[8],
        })
    print(json.dumps(out, ensure_ascii=False))
except Exception:
    print("[]")
finally:
    try:
        conn.close()
    except Exception:
        pass
`.trim();

function parseTimestampMs(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Handle seconds vs milliseconds vs microseconds
    if (raw > 1e14) return Math.floor(raw / 1000);
    if (raw > 1e11) return Math.floor(raw);
    if (raw > 1e8) return Math.floor(raw * 1000);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) return parseTimestampMs(num);
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function parseWorkspaceUris(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) {
        return arr.map(normalizeFolderPath).filter(Boolean);
      }
    } catch {
      // fallback
    }
  }
  const single = normalizeFolderPath(trimmed);
  return single ? [single] : [];
}

function readAnnotationTitle(appDataDir, convId) {
  try {
    const p = join(appDataDir, 'annotations', `${convId}.pbtxt`);
    if (!existsSync(p)) return '';
    const txt = readFileSync(p, 'utf8');
    const m = /title:\s*"((?:\\.|[^"\\])*)"/.exec(txt);
    return m ? m[1].replace(/\\"/g, '"').trim() : '';
  } catch {
    return '';
  }
}

export function detectRepoProfile(folderPath) {
  const norm = normalizeFolderPath(folderPath);
  if (!norm || !existsSync(norm)) {
    return {
      exists: false,
      suggestedIcon: 'folder',
      suggestedColor: 'slate',
      stackLabel: '离线路径',
      repoLogoRelPath: '',
      pluginDisplayName: '',
    };
  }

  let repoLogoRelPath = '';
  let pluginDisplayName = '';

  // 1. Check Antigravity plugin.json first
  const pluginJsonPath = join(norm, 'plugin.json');
  if (existsSync(pluginJsonPath)) {
    try {
      const pj = JSON.parse(readFileSync(pluginJsonPath, 'utf8'));
      if (typeof pj?.displayName === 'string' && pj.displayName.trim()) {
        pluginDisplayName = pj.displayName.trim();
      }
      if (typeof pj?.logo === 'string' && pj.logo.trim()) {
        const rel = pj.logo.trim().replace(/^\.\//, '');
        const full = resolve(norm, rel);
        const ext = extname(full).toLowerCase();
        if (full.startsWith(norm + '/') && LOGO_EXT_MIMES[ext] && existsSync(full)) {
          repoLogoRelPath = rel;
        }
      }
    } catch {
      // ignore
    }
  }

  // 2. Check standard repo logo candidates
  if (!repoLogoRelPath) {
    for (const rel of REPO_LOGO_CANDIDATES) {
      const full = join(norm, rel);
      if (existsSync(full)) {
        repoLogoRelPath = rel;
        break;
      }
    }
  }

  // 3. Infer stack & suggested default vector icon + palette
  const has = (f) => existsSync(join(norm, f));
  const folderName = basename(norm).toLowerCase();

  let suggestedIcon = 'folder';
  let suggestedColor = 'indigo';
  let stackLabel = 'Workspace';

  if (has('plugin.json') || has('.antigravity-plugin/plugin.json')) {
    suggestedIcon = 'plug';
    suggestedColor = 'violet';
    stackLabel = 'AGY Plugin';
  } else if (folderName.startsWith('awesome-')) {
    suggestedIcon = 'star';
    suggestedColor = 'amber';
    stackLabel = 'Awesome List';
  } else if (has('Package.swift') || hasXcodeProj(norm)) {
    suggestedIcon = 'apple';
    suggestedColor = 'ocean';
    stackLabel = 'Swift / macOS';
  } else if (has('Cargo.toml')) {
    suggestedIcon = 'cpu';
    suggestedColor = 'orange';
    stackLabel = 'Rust';
  } else if (has('go.mod')) {
    suggestedIcon = 'terminal';
    suggestedColor = 'cyan';
    stackLabel = 'Go';
  } else if (has('pyproject.toml') || has('requirements.txt')) {
    suggestedIcon = 'sparkles';
    suggestedColor = 'emerald';
    stackLabel = 'Python';
  } else if (has('next.config.js') || has('next.config.mjs') || has('vite.config.ts') || has('vite.config.js')) {
    suggestedIcon = 'layout';
    suggestedColor = 'ocean';
    stackLabel = 'Web App';
  } else if (has('package.json') || has('tsconfig.json')) {
    suggestedIcon = 'braces';
    suggestedColor = 'indigo';
    stackLabel = 'TypeScript / Node';
  } else if (has('pom.xml') || has('build.gradle') || has('build.gradle.kts')) {
    suggestedIcon = 'layers';
    suggestedColor = 'amber';
    stackLabel = 'Java / JVM';
  } else if (has('README.md') || has('README_CN.md')) {
    suggestedIcon = 'book';
    suggestedColor = 'emerald';
    stackLabel = 'Docs / Repo';
  }

  return {
    exists: true,
    suggestedIcon,
    suggestedColor,
    stackLabel,
    repoLogoRelPath,
    pluginDisplayName,
  };
}

function hasXcodeProj(dir) {
  try {
    return readdirSync(dir).some((n) => n.endsWith('.xcodeproj') || n.endsWith('.xcworkspace'));
  } catch {
    return false;
  }
}

export function resolveSafeRepoLogo(folderPath, relHint = '') {
  const norm = normalizeFolderPath(folderPath);
  if (!norm || !existsSync(norm)) return null;
  let realRoot;
  try {
    realRoot = realpathSync(norm);
  } catch {
    return null;
  }

  const profile = detectRepoProfile(norm);
  const rel = relHint || profile.repoLogoRelPath;
  if (!rel) return null;

  const candidate = resolve(norm, rel);
  let realCandidate;
  try {
    if (!existsSync(candidate)) return null;
    realCandidate = realpathSync(candidate);
  } catch {
    return null;
  }

  if (realCandidate !== realRoot && !realCandidate.startsWith(`${realRoot}/`)) {
    return null;
  }

  const ext = extname(realCandidate).toLowerCase();
  const contentType = LOGO_EXT_MIMES[ext];
  if (!contentType) return null;

  try {
    const st = statSync(realCandidate);
    if (!st.isFile() || st.size > 3 * 1024 * 1024) return null;
    return {
      buffer: readFileSync(realCandidate),
      contentType,
      relPath: rel,
    };
  } catch {
    return null;
  }
}

export class ProjectScanner {
  constructor(appDataDir) {
    this.appDataDir = appDataDir;
    this.summariesDbPath = join(appDataDir, 'conversation_summaries.db');
    this.hudHelperStatusPath = join(appDataDir, 'plugin_data', 'agy-floating-hud', 'helper_status.json');
    this._dbCacheMtime = 0;
    this._dbCachedRows = [];
    this._repoProfileCache = new Map();
  }

  _getDbEffectiveMtime() {
    let mt = 0;
    try {
      if (existsSync(this.summariesDbPath)) {
        mt = Math.max(mt, statSync(this.summariesDbPath).mtimeMs);
      }
      const wal = `${this.summariesDbPath}-wal`;
      if (existsSync(wal)) {
        mt = Math.max(mt, statSync(wal).mtimeMs);
      }
    } catch {
      // ignore
    }
    return mt;
  }

  _readSummariesRows() {
    const mt = this._getDbEffectiveMtime();
    if (mt === 0) return [];
    if (mt === this._dbCacheMtime && this._dbCachedRows.length > 0) {
      return this._dbCachedRows;
    }

    try {
      const stdout = execFileSync('/usr/bin/python3', ['-c', PY_SUMMARIES_QUERY, this.summariesDbPath], {
        encoding: 'utf8',
        timeout: 2500,
        maxBuffer: 8 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout || '[]');
      if (Array.isArray(parsed)) {
        this._dbCachedRows = parsed;
        this._dbCacheMtime = mt;
        return parsed;
      }
    } catch {
      // fallback to previous cached rows
    }
    return this._dbCachedRows;
  }

  _readHudLiveMap() {
    const map = new Map();
    try {
      if (!existsSync(this.hudHelperStatusPath)) return map;
      const raw = JSON.parse(readFileSync(this.hudHelperStatusPath, 'utf8'));
      if (Array.isArray(raw?.sessions)) {
        for (const s of raw.sessions) {
          if (s?.id) {
            map.set(String(s.id), s);
          }
        }
      }
    } catch {
      // ignore
    }
    return map;
  }

  _getCachedRepoProfile(folderPath) {
    if (!folderPath) {
      return {
        exists: false,
        suggestedIcon: 'cloud',
        suggestedColor: 'ocean',
        stackLabel: 'Remote / Cloud',
        repoLogoRelPath: '',
        pluginDisplayName: '',
      };
    }
    const now = Date.now();
    const hit = this._repoProfileCache.get(folderPath);
    if (hit && now - hit.checkedAt < 12_000) {
      return hit.profile;
    }
    const profile = detectRepoProfile(folderPath);
    this._repoProfileCache.set(folderPath, { checkedAt: now, profile });
    return profile;
  }

  /**
   * Builds the merged list of Pinned and Unpinned Projects with resolved icons & recent sessions.
   */
  scanProjects(storeState, activeConversationId = '') {
    const rows = this._readSummariesRows();
    const hudMap = this._readHudLiveMap();
    const { settings, groups: userGroups = [], pinnedOrder, projectMeta } = storeState;
    const groupMap = new Map(userGroups.map((grp) => [grp.id, grp]));
    const pinnedSet = new Set(pinnedOrder);
    const maxSessions = settings.maxSessionsPerProject || 5;

    const buckets = new Map();

    const ensureBucket = (key, seed = {}) => {
      if (!buckets.has(key)) {
        buckets.set(key, {
          key,
          projectId: seed.projectId || '',
          paths: seed.paths ? [...seed.paths] : [],
          conversations: [],
          totalConversations: 0,
          activeCount: 0,
          lastUpdatedMs: 0,
          containsCurrentConv: false,
        });
      }
      const g = buckets.get(key);
      if (!g.projectId && seed.projectId && seed.projectId !== 'default-cli-project') {
        g.projectId = seed.projectId;
      }
      if (Array.isArray(seed.paths)) {
        for (const p of seed.paths) {
          if (p && !g.paths.includes(p)) g.paths.push(p);
        }
      }
      return g;
    };

    // 1. Group root conversations from conversation_summaries.db
    for (const row of rows) {
      if (!row.conversationId) continue;
      // Skip child subagent conversations so session counts & lists reflect user chats
      if (row.parentConversationId && row.parentConversationId !== row.conversationId) {
        continue;
      }

      const paths = parseWorkspaceUris(row.workspaceUrisRaw);
      const realProjectId =
        row.projectId && row.projectId !== 'default-cli-project' ? row.projectId : '';

      let groupKey = '';
      if (paths.length === 1) {
        groupKey = makeFolderProjectKey(paths[0]);
      } else if (paths.length > 1) {
        const sorted = [...paths].sort();
        groupKey = `dirs:${sorted.join('|')}`;
      } else if (realProjectId) {
        groupKey = `proj:${realProjectId}`;
      } else {
        // Unattached scratch / CLI conversations without workspace folder
        continue;
      }

      const group = ensureBucket(groupKey, { projectId: realProjectId, paths });
      group.totalConversations += 1;

      const hudSession = hudMap.get(row.conversationId);
      const isRunningFromDb =
        (row.status &&
          row.status !== 'CASCADE_RUN_STATUS_IDLE' &&
          row.status.includes('RUNNING')) ||
        Boolean(row.notFullyIdle && row.status !== 'CASCADE_RUN_STATUS_IDLE');
      const hudActive = Boolean(
        hudSession &&
          ['thinking', 'running_tool', 'streaming', 'waiting'].includes(hudSession.phase),
      );
      const isActive = hudActive || isRunningFromDb;

      if (isActive) {
        group.activeCount += 1;
      }
      if (activeConversationId && row.conversationId === activeConversationId) {
        group.containsCurrentConv = true;
      }

      const updatedMs =
        parseTimestampMs(row.lastModifiedRaw) ||
        parseTimestampMs(hudSession?.updatedAt) ||
        0;
      if (updatedMs > group.lastUpdatedMs) {
        group.lastUpdatedMs = updatedMs;
      }

      if (group.conversations.length < maxSessions) {
        const title =
          row.title ||
          hudSession?.conversationTitle ||
          readAnnotationTitle(this.appDataDir, row.conversationId) ||
          row.preview ||
          `会话 ${row.conversationId.slice(0, 8)}`;
        group.conversations.push({
          conversationId: row.conversationId,
          shortId: row.conversationId.slice(0, 8),
          title: title.slice(0, 100),
          isActive,
          phase: hudSession?.phase || (isActive ? 'thinking' : 'idle'),
          detailText: hudSession?.detailText || '',
          updatedMs,
          updatedAt: updatedMs ? new Date(updatedMs).toISOString() : null,
          isCurrent: Boolean(activeConversationId && row.conversationId === activeConversationId),
        });
      }
    }

    // 2. Merge manually registered or previously pinned projects (even if 0 conversations yet)
    const extraKeys = new Set([...pinnedOrder, ...Object.keys(projectMeta || {})]);
    for (const key of extraKeys) {
      if (buckets.has(key)) continue;
      const meta = projectMeta[key] || {};
      let paths = Array.isArray(meta.manualPaths) ? [...meta.manualPaths] : [];
      if (paths.length === 0 && key.startsWith('dir:')) {
        paths = [key.slice(4)];
      } else if (paths.length === 0 && key.startsWith('dirs:')) {
        paths = key.slice(5).split('|').filter(Boolean);
      }
      if (paths.length > 0 || meta.projectId || pinnedSet.has(key)) {
        ensureBucket(key, { projectId: meta.projectId || '', paths });
      }
    }

    // 3. Decorate every project with custom metadata, group, repo profile, and resolved icon spec
    const allProjects = [];
    for (const g of buckets.values()) {
      const meta = projectMeta[g.key] || {};
      const primaryPath = g.paths[0] || '';
      const profile = this._getCachedRepoProfile(primaryPath);

      const baseFolder = primaryPath ? basename(primaryPath) : '';
      const defaultName = primaryPath
        ? g.paths.length > 1
          ? `${baseFolder} (+${g.paths.length - 1})`
          : baseFolder
        : g.projectId
          ? `Project ${g.projectId.slice(0, 8)}`
          : g.key;

      const displayName = meta.alias || defaultName;
      const subtitle =
        meta.alias && primaryPath && meta.alias !== baseFolder
          ? baseFolder
          : profile.pluginDisplayName && profile.pluginDisplayName !== displayName
            ? profile.pluginDisplayName
            : '';

      const resolvedIcon = this._resolveEffectiveIcon(g.key, meta.icon, profile, settings);
      const grp = meta.groupId && groupMap.has(meta.groupId) ? groupMap.get(meta.groupId) : null;
      const dirGrp = inferDirectoryGroup(primaryPath);

      allProjects.push({
        key: g.key,
        pinned: pinnedSet.has(g.key),
        pinnedIndex: pinnedOrder.indexOf(g.key),
        projectId: g.projectId || meta.projectId || '',
        displayName,
        defaultName,
        alias: meta.alias || '',
        subtitle,
        groupId: grp ? grp.id : '',
        groupName: grp ? grp.name : '',
        groupColor: grp ? grp.color : '',
        groupIcon: grp ? grp.icon : '',
        dirGroupId: dirGrp.id,
        dirGroupName: dirGrp.name,
        dirGroupShortTitle: dirGrp.shortTitle,
        dirGroupIcon: dirGrp.icon,
        dirGroupColor: dirGrp.color,
        isTempProject: dirGrp.isTemp,
        tag: grp ? grp.name : meta.tag || '',
        notes: meta.notes || '',
        primaryPath,
        paths: g.paths,
        folderExists: profile.exists,
        stackLabel: profile.stackLabel,
        hasRepoLogo: Boolean(profile.repoLogoRelPath),
        repoLogoRelPath: profile.repoLogoRelPath,
        icon: resolvedIcon,
        rawIconConfig: meta.icon || { kind: 'auto', value: '', color: '', style: 'soft' },
        totalConversations: g.totalConversations,
        activeCount: g.activeCount,
        containsCurrentConv: g.containsCurrentConv,
        latestConversationId: g.conversations[0]?.conversationId || '',
        lastUpdatedMs: g.lastUpdatedMs,
        lastUpdatedAt: g.lastUpdatedMs ? new Date(g.lastUpdatedMs).toISOString() : null,
        conversations: g.conversations,
      });
    }

    const pinnedProjects = allProjects
      .filter((p) => p.pinned)
      .sort((a, b) => a.pinnedIndex - b.pinnedIndex);

    const unpinnedProjects = allProjects
      .filter((p) => !p.pinned)
      .sort((a, b) => {
        if (a.containsCurrentConv !== b.containsCurrentConv) {
          return a.containsCurrentConv ? -1 : 1;
        }
        if (b.activeCount !== a.activeCount) return b.activeCount - a.activeCount;
        if (b.lastUpdatedMs !== a.lastUpdatedMs) return b.lastUpdatedMs - a.lastUpdatedMs;
        return a.displayName.localeCompare(b.displayName);
      });

    const enrichedGroups = userGroups.map((grp) => {
      const members = pinnedProjects.filter((p) => p.groupId === grp.id);
      const unpinnedMembers = unpinnedProjects.filter((p) => p.groupId === grp.id);
      const allMembers = allProjects.filter((p) => p.groupId === grp.id);
      const activeInGroup = members.reduce((sum, p) => sum + (p.activeCount > 0 ? 1 : 0), 0);
      return {
        ...grp,
        pinnedCount: members.length,
        unpinnedCount: unpinnedMembers.length,
        totalCount: allMembers.length,
        activeProjectsCount: activeInGroup,
      };
    });

    // Build ordered Discovered Directory Groups for `其他已发现项目 · DISCOVERED`
    const dgrpMap = new Map();
    for (const p of unpinnedProjects) {
      if (!dgrpMap.has(p.dirGroupId)) {
        const collapsedState = storeState.collapsedDiscoveredGroups || {};
        const defaultCollapsed = p.isTempProject ? true : false;
        dgrpMap.set(p.dirGroupId, {
          id: p.dirGroupId,
          name: p.dirGroupName,
          shortTitle: p.dirGroupShortTitle,
          icon: p.dirGroupIcon,
          color: p.dirGroupColor,
          isTemp: p.isTempProject,
          collapsed:
            typeof collapsedState[p.dirGroupId] === 'boolean'
              ? collapsedState[p.dirGroupId]
              : defaultCollapsed,
          projectCount: 0,
          activeProjectsCount: 0,
          lastUpdatedMs: 0,
        });
      }
      const dg = dgrpMap.get(p.dirGroupId);
      dg.projectCount += 1;
      if (p.activeCount > 0) dg.activeProjectsCount += 1;
      if (p.lastUpdatedMs > dg.lastUpdatedMs) dg.lastUpdatedMs = p.lastUpdatedMs;
    }

    const customDgrpOrder = Array.isArray(storeState.discoveredGroupOrder)
      ? storeState.discoveredGroupOrder
      : [];
    const discoveredGroups = Array.from(dgrpMap.values()).sort((a, b) => {
      const idxA = customDgrpOrder.indexOf(a.id);
      const idxB = customDgrpOrder.indexOf(b.id);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      if (a.isTemp !== b.isTemp) return a.isTemp ? 1 : -1;
      if (b.activeProjectsCount !== a.activeProjectsCount) {
        return b.activeProjectsCount - a.activeProjectsCount;
      }
      return b.lastUpdatedMs - a.lastUpdatedMs;
    });

    const tags = Array.from(
      new Set(allProjects.map((p) => p.tag).filter((t) => typeof t === 'string' && t.trim())),
    ).sort();

    return {
      groups: enrichedGroups,
      discoveredGroups,
      pinnedProjects,
      unpinnedProjects,
      tags,
      stats: {
        pinnedCount: pinnedProjects.length,
        groupCount: enrichedGroups.length,
        discoveredGroupCount: discoveredGroups.length,
        totalProjects: allProjects.length,
        activeProjectsCount: allProjects.filter((p) => p.activeCount > 0).length,
      },
    };
  }

  _resolveEffectiveIcon(projectKey, iconCfg, profile, settings) {
    const cfg = iconCfg && typeof iconCfg === 'object' ? iconCfg : {};
    const kind = cfg.kind || 'auto';
    const color = cfg.color || profile.suggestedColor || 'indigo';
    const style = cfg.style || 'soft';

    if (kind === 'emoji' && cfg.value) {
      return {
        kind: 'emoji',
        value: cfg.value,
        color,
        style,
        source: 'custom',
      };
    }

    if (kind === 'svg' && cfg.value) {
      return {
        kind: 'svg',
        value: cfg.value,
        color,
        style,
        source: 'custom',
      };
    }

    if (kind === 'image' && cfg.value) {
      if (cfg.value === 'repo:auto' && profile.repoLogoRelPath) {
        return {
          kind: 'image',
          url: `/api/repo-logo?key=${encodeURIComponent(projectKey)}`,
          value: cfg.value,
          color,
          style: cfg.style || 'raw',
          source: 'repo',
        };
      }
      if (!cfg.value.startsWith('repo:')) {
        return {
          kind: 'image',
          url: `/api/icon?file=${encodeURIComponent(cfg.value)}`,
          value: cfg.value,
          color,
          style,
          source: 'upload',
        };
      }
    }

    // `auto` mode: use detected repository logo if enabled & available, else smart stack vector icon
    if (settings.autoUseRepoLogo && profile.repoLogoRelPath) {
      return {
        kind: 'image',
        url: `/api/repo-logo?key=${encodeURIComponent(projectKey)}`,
        value: 'repo:auto',
        color,
        style: cfg.style || 'soft',
        source: 'auto-repo',
      };
    }

    return {
      kind: 'svg',
      value: profile.suggestedIcon || 'folder',
      color,
      style,
      source: 'auto-stack',
    };
  }
}
