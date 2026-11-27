#!/usr/bin/env node
/**
 * CLI helper for `agy-pin-projects` (`Project Pinboard`).
 * Allows AI skills and shell users to list, pin, unpin, manage groups, and customize project icons.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ProjectScanner } from '../sidecars/pinboard/scanner.mjs';
import {
  PinboardStore,
  VALID_ICON_STYLES,
  VALID_PALETTES,
  makeFolderProjectKey,
  normalizeFolderPath,
} from '../sidecars/pinboard/store.mjs';

const store = new PinboardStore();
const scanner = new ProjectScanner(store.appDataDir);

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          flags[token.slice(2)] = next;
          i += 1;
        } else {
          flags[token.slice(2)] = true;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { cmd: positional[0] || 'list', positional: positional.slice(1), flags };
}

function resolveTargetKey(flags, positional) {
  if (typeof flags.key === 'string' && flags.key.trim()) {
    return flags.key.trim();
  }
  const rawPath = flags.path || positional[0] || '';
  if (rawPath) {
    const norm = normalizeFolderPath(rawPath);
    if (norm && existsSync(norm)) {
      return makeFolderProjectKey(norm);
    }
    const state = store.getState();
    const { pinnedProjects, unpinnedProjects } = scanner.scanProjects(state);
    const needle = String(rawPath).trim().toLowerCase();
    const hit = [...pinnedProjects, ...unpinnedProjects].find(
      (p) =>
        p.key.toLowerCase() === needle ||
        p.displayName.toLowerCase() === needle ||
        p.defaultName.toLowerCase() === needle,
    );
    if (hit) return hit.key;
    if (norm) return makeFolderProjectKey(norm);
  }
  return '';
}

function findGroupByIdOrName(identifier) {
  const needle = String(identifier || '').trim().toLowerCase();
  if (!needle) return null;
  const state = store.getState();
  return (
    state.groups.find((g) => g.id.toLowerCase() === needle || g.name.toLowerCase() === needle) ||
    null
  );
}

const { cmd, positional, flags } = parseArgs(process.argv.slice(2));

if (cmd === 'list') {
  const state = store.getState();
  const result = scanner.scanProjects(state);
  console.log(
    JSON.stringify(
      {
        settings: state.settings,
        stats: result.stats,
        groups: result.groups,
        pinned: result.pinnedProjects.map((p) => ({
          key: p.key,
          displayName: p.displayName,
          primaryPath: p.primaryPath,
          groupId: p.groupId,
          groupName: p.groupName,
          icon: p.icon,
          activeCount: p.activeCount,
          totalConversations: p.totalConversations,
          latestConversationId: p.latestConversationId,
        })),
        unpinned: result.unpinnedProjects.map((p) => ({
          key: p.key,
          displayName: p.displayName,
          primaryPath: p.primaryPath,
          hasRepoLogo: p.hasRepoLogo,
          totalConversations: p.totalConversations,
        })),
      },
      null,
      2,
    ),
  );
} else if (cmd === 'group') {
  const sub = positional[0] || 'list';
  if (sub === 'list') {
    const result = scanner.scanProjects(store.getState());
    console.log(JSON.stringify({ ok: true, groups: result.groups }, null, 2));
  } else if (sub === 'create' || sub === 'add') {
    const name = flags.name || positional[1] || '';
    if (!name) {
      console.error('Usage: pinboard-cli.mjs group create --name <GroupName> [--color violet] [--icon 🧩]');
      process.exit(1);
    }
    const grp = store.ensureGroupByName(name, {
      color: typeof flags.color === 'string' ? flags.color : '',
      icon: typeof flags.icon === 'string' ? flags.icon : '',
    });
    console.log(JSON.stringify({ ok: true, group: grp }, null, 2));
  } else if (sub === 'update' || sub === 'rename') {
    const target = flags.id || flags.from || positional[1] || '';
    const grp = findGroupByIdOrName(target);
    if (!grp) {
      console.error(`Group not found: ${target}`);
      process.exit(1);
    }
    const updated = store.updateGroup(grp.id, {
      name: typeof flags.name === 'string' ? flags.name : positional[2],
      color: typeof flags.color === 'string' ? flags.color : undefined,
      icon: typeof flags.icon === 'string' ? flags.icon : undefined,
      collapsed:
        flags.collapse === true ? true : flags.expand === true ? false : undefined,
    });
    console.log(JSON.stringify({ ok: true, group: updated }, null, 2));
  } else if (sub === 'delete' || sub === 'rm') {
    const target = flags.id || flags.name || positional[1] || '';
    const grp = findGroupByIdOrName(target);
    if (!grp) {
      console.error(`Group not found: ${target}`);
      process.exit(1);
    }
    store.deleteGroup(grp.id, { unpinProjects: Boolean(flags.unpin) });
    console.log(JSON.stringify({ ok: true, deletedGroupId: grp.id, name: grp.name }, null, 2));
  } else {
    console.error('Usage: pinboard-cli.mjs group <list|create|update|delete> [options]');
    process.exit(1);
  }
} else if (cmd === 'pin') {
  const rawPath = flags.path || positional[0] || '';
  const key = resolveTargetKey(flags, positional);
  if (!key) {
    console.error(
      'Usage: pinboard-cli.mjs pin --path <folder-or-name> [--group GroupName] [--alias Name] [--emoji 🚀] [--svg rocket] [--image ./logo.svg] [--color indigo] [--style soft|solid|raw]',
    );
    process.exit(1);
  }

  if (key.startsWith('dir:') && rawPath) {
    const norm = key.slice(4);
    store.updateProjectMeta(key, { manualPaths: [norm] });
  }

  const iconPatch = {};
  if (typeof flags.emoji === 'string') {
    iconPatch.kind = 'emoji';
    iconPatch.value = flags.emoji;
  } else if (typeof flags.svg === 'string') {
    iconPatch.kind = 'svg';
    iconPatch.value = flags.svg;
  } else if (flags['repo-logo']) {
    iconPatch.kind = 'image';
    iconPatch.value = 'repo:auto';
  } else if (typeof flags.image === 'string') {
    const imgPath = resolve(flags.image);
    if (!existsSync(imgPath)) {
      console.error(`Icon file not found: ${imgPath}`);
      process.exit(1);
    }
    if (imgPath.toLowerCase().endsWith('.svg')) {
      const saved = store.saveCustomIconAsset({
        projectKey: key,
        svgText: readFileSync(imgPath, 'utf8'),
      });
      iconPatch.kind = 'image';
      iconPatch.value = saved;
    } else {
      const b64 = readFileSync(imgPath).toString('base64');
      const ext = imgPath.split('.').pop().toLowerCase();
      const mime = ext === 'png' ? 'png' : ext === 'webp' ? 'webp' : 'jpeg';
      const saved = store.saveCustomIconAsset({
        projectKey: key,
        dataUrl: `data:image/${mime};base64,${b64}`,
        extHint: `.${ext}`,
      });
      iconPatch.kind = 'image';
      iconPatch.value = saved;
    }
  } else if (flags.auto) {
    iconPatch.kind = 'auto';
    iconPatch.value = '';
  }

  if (typeof flags.color === 'string') {
    iconPatch.color = flags.color;
  }
  if (typeof flags.style === 'string' && VALID_ICON_STYLES.includes(flags.style)) {
    iconPatch.style = flags.style;
  }

  const groupLabel =
    typeof flags.group === 'string'
      ? flags.group
      : typeof flags.tag === 'string'
        ? flags.tag
        : undefined;

  store.updateProjectMeta(key, {
    ...(typeof flags.alias === 'string' ? { alias: flags.alias } : {}),
    ...(groupLabel !== undefined ? { groupName: groupLabel } : {}),
    ...(Object.keys(iconPatch).length > 0 ? { icon: iconPatch } : {}),
  });
  store.setPinned(key, true, flags.top ? 'top' : 'end');
  console.log(JSON.stringify({ ok: true, action: 'pinned', key, group: groupLabel || null }, null, 2));
} else if (cmd === 'unpin') {
  const key = resolveTargetKey(flags, positional);
  if (!key) {
    console.error('Usage: pinboard-cli.mjs unpin --path <folder-or-name>');
    process.exit(1);
  }
  store.setPinned(key, false);
  console.log(JSON.stringify({ ok: true, action: 'unpinned', key }, null, 2));
} else if (cmd === 'view') {
  const mode = positional[0] || flags.mode || 'list';
  const patch = {};
  if (mode === 'grid' || mode === 'list') patch.viewMode = mode;
  if (flags.grouped === true) patch.groupView = true;
  if (flags.flat === true) patch.groupView = false;
  const settings = store.updateSettings(patch);
  console.log(JSON.stringify({ ok: true, settings }, null, 2));
} else {
  console.log(`Project Pinboard CLI (agy-pin-projects)
Commands:
  list                                     List groups, pinned & discovered projects as JSON
  group list                               List all project groups
  group create --name <name> [--color c] [--icon 🧩]
  group update <id|name> [--name newName] [--color c] [--icon 🧩] [--collapse|--expand]
  group delete <id|name> [--unpin]
  pin --path <dir|name> [options]          Pin a project, assign group, and customize icon
  unpin --path <dir|name>                  Unpin a project
  view <list|grid> [--grouped|--flat]      Switch Pinboard layout

Options for 'pin':
  --group <name>     Assign to group (auto-creates group if it doesn't exist; "" removes from group)
  --svg <id>         Built-in vector icon (rocket, sparkles, plug, terminal, braces, cpu, star, layers...)
  --emoji <str>      Emoji or short monogram (e.g. 🚀, ⚡, AG)
  --image <file>     Local SVG/PNG/JPG/WebP image file
  --repo-logo        Use auto-detected repository logo (assets/logo.svg, icon.png, etc.)
  --color <palette>  ${VALID_PALETTES.join(' | ')} or #RRGGBB
  --style <mode>     soft | solid | raw
  --alias <name>     Custom display name
  --top              Insert at the very top of Pinned Projects`);
}
