import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  ProjectScanner,
  detectRepoProfile,
  inferDirectoryGroup,
  resolveSafeRepoLogo,
} from '../sidecars/pinboard/scanner.mjs';
import { PinboardStore, makeFolderProjectKey } from '../sidecars/pinboard/store.mjs';

test('PinboardStore pins, reorders, moves, and persists custom icon styles', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'pinboard-test-'));
  try {
    const store = new PinboardStore(tmp);
    const k1 = store.addManualProject({ folderPath: '/tmp/proj-alpha', alias: 'Alpha' });
    const k2 = store.addManualProject({ folderPath: '/tmp/proj-beta', alias: 'Beta' });
    const k3 = store.addManualProject({ folderPath: '/tmp/proj-gamma', alias: 'Gamma' });

    // addManualProject inserts at top by default -> [k3, k2, k1]
    assert.deepEqual(store.getState().pinnedOrder, [k3, k2, k1]);

    // Move k1 up -> [k3, k1, k2]
    store.movePinned(k1, 'up');
    assert.deepEqual(store.getState().pinnedOrder, [k3, k1, k2]);

    // Reorder explicitly -> [k1, k2, k3]
    store.reorderPinned([k1, k2, k3]);
    assert.deepEqual(store.getState().pinnedOrder, [k1, k2, k3]);

    // Update custom SVG icon & custom hex color
    store.updateProjectMeta(k1, {
      icon: { kind: 'svg', value: 'rocket', color: '#ec4899', style: 'solid' },
    });
    const savedMeta = store.getState().projectMeta[k1];
    assert.equal(savedMeta.icon.kind, 'svg');
    assert.equal(savedMeta.icon.value, 'rocket');
    assert.equal(savedMeta.icon.color, '#ec4899');
    assert.equal(savedMeta.icon.style, 'solid');

    // Save custom raw SVG upload & read back
    const iconFile = store.saveCustomIconAsset({
      projectKey: k2,
      svgText: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>',
    });
    assert.ok(iconFile.endsWith('.svg'));
    const loaded = store.readUploadedIcon(iconFile);
    assert.ok(loaded);
    assert.match(loaded.contentType, /image\/svg\+xml/);

    // Unpin k2
    store.setPinned(k2, false);
    assert.deepEqual(store.getState().pinnedOrder, [k1, k3]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Project Groups: v1 tag migration, group CRUD, cross-group move, and safe deletion', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'pinboard-groups-'));
  try {
    // Seed a legacy v1 state file with `tag: "Plugin"`
    const legacyState = {
      version: 1,
      settings: { viewMode: 'grid', showUnpinned: false },
      pinnedOrder: ['dir:/tmp/p1', 'dir:/tmp/p2'],
      projectMeta: {
        'dir:/tmp/p1': { alias: 'P1', tag: 'Plugin', manualPaths: ['/tmp/p1'] },
        'dir:/tmp/p2': { alias: 'P2', tag: 'Plugin', manualPaths: ['/tmp/p2'] },
      },
    };
    writeFileSync(join(tmp, 'pinboard_state.json'), JSON.stringify(legacyState), 'utf8');

    const store = new PinboardStore(tmp);
    const migrated = store.getState();
    assert.equal(migrated.version, 2);
    assert.equal(migrated.groups.length, 1);
    assert.equal(migrated.groups[0].name, 'Plugin');
    const pluginGroupId = migrated.groups[0].id;
    assert.equal(migrated.projectMeta['dir:/tmp/p1'].groupId, pluginGroupId);

    // Create a second group and drag/assign a new project before P1
    const coreGroup = store.createGroup({ name: 'Core Work', icon: '🚀', color: 'indigo' });
    assert.equal(store.getState().groups.length, 2);

    const k3 = makeFolderProjectKey('/tmp/p3');
    store.updateProjectMeta(k3, { manualPaths: ['/tmp/p3'] });
    store.assignProjectGroup(k3, coreGroup.id, { ensurePinned: true, beforeKey: 'dir:/tmp/p1' });

    const afterAssign = store.getState();
    assert.equal(afterAssign.projectMeta[k3].groupId, coreGroup.id);
    assert.equal(afterAssign.pinnedOrder[0], k3);

    // Rename group updates synchronized tag
    store.updateGroup(pluginGroupId, { name: 'AGY Plugins', icon: '🧩', collapsed: true });
    assert.equal(store.getState().projectMeta['dir:/tmp/p1'].tag, 'AGY Plugins');
    assert.equal(store.getState().groups[0].collapsed, true);

    // Move Core Work group up to index 0
    store.moveGroup(coreGroup.id, 'up');
    assert.equal(store.getState().groups[0].id, coreGroup.id);

    // Drag-and-drop arbitrary group reorder (`reorderGroups`)
    const thirdGroup = store.createGroup({ name: 'Infra', icon: '⚙️', color: 'cyan' });
    store.reorderGroups([thirdGroup.id, pluginGroupId, coreGroup.id]);
    assert.deepEqual(
      store.getState().groups.map((g) => g.id),
      [thirdGroup.id, pluginGroupId, coreGroup.id],
    );
    store.deleteGroup(thirdGroup.id);
    store.reorderGroups([coreGroup.id, pluginGroupId]);

    // Scanner returns enriched group counts
    const scanner = new ProjectScanner(tmp);
    const scanned = scanner.scanProjects(store.getState());
    assert.equal(scanned.groups.length, 2);
    assert.equal(scanned.groups[0].pinnedCount, 1);
    assert.equal(scanned.groups[1].pinnedCount, 2);

    // Delete group keeps projects pinned under Ungrouped (`groupId: ''`)
    store.deleteGroup(pluginGroupId);
    const afterDel = store.getState();
    assert.equal(afterDel.groups.length, 1);
    assert.equal(afterDel.projectMeta['dir:/tmp/p1'].groupId, '');
    assert.ok(afterDel.pinnedOrder.includes('dir:/tmp/p1'));

    // Discovered Directory Grouping (`inferDirectoryGroup` + temp auto-collapse + batch pin)
    const tempGrp = inferDirectoryGroup('/private/var/folders/c6/abc/T/magpie-agy-models-123');
    assert.equal(tempGrp.id, 'dgrp:__temp__');
    assert.equal(tempGrp.isTemp, true);
    assert.equal(store.getState().collapsedDiscoveredGroups['dgrp:__temp__'], true);

    store.pinBatchIntoGroup({
      keys: ['dir:/tmp/p1', 'dir:/tmp/p2'],
      groupName: 'BatchGroup',
      color: 'emerald',
      icon: '📂',
    });
    assert.equal(store.getState().groups.some((g) => g.name === 'BatchGroup'), true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('detectRepoProfile & resolveSafeRepoLogo detect plugin logo and block path traversal', () => {
  const repoDir = mkdtempSync(join(tmpdir(), 'pinboard-repo-'));
  try {
    mkdirSync(join(repoDir, 'assets'), { recursive: true });
    writeFileSync(
      join(repoDir, 'assets', 'logo.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>',
      'utf8',
    );
    writeFileSync(
      join(repoDir, 'plugin.json'),
      JSON.stringify({
        name: 'demo-plugin',
        displayName: 'Demo Plugin',
        logo: 'assets/logo.svg',
      }),
      'utf8',
    );

    const profile = detectRepoProfile(repoDir);
    assert.equal(profile.exists, true);
    assert.equal(profile.stackLabel, 'AGY Plugin');
    assert.equal(profile.repoLogoRelPath, 'assets/logo.svg');
    assert.equal(profile.pluginDisplayName, 'Demo Plugin');

    const safeLogo = resolveSafeRepoLogo(repoDir);
    assert.ok(safeLogo);
    assert.match(safeLogo.contentType, /image\/svg\+xml/);

    const blocked = resolveSafeRepoLogo(repoDir, '../../etc/passwd');
    assert.equal(blocked, null);

    const dataDir = mkdtempSync(join(tmpdir(), 'pinboard-data-'));
    try {
      const store = new PinboardStore(dataDir);
      store.addManualProject({ folderPath: repoDir, groupName: 'Plugins', pin: true });
      const scanner = new ProjectScanner(dataDir);
      const scanned = scanner.scanProjects(store.getState());
      assert.equal(scanned.pinnedProjects.length, 1);
      assert.equal(scanned.pinnedProjects[0].groupName, 'Plugins');
      assert.equal(scanned.pinnedProjects[0].hasRepoLogo, true);
      assert.equal(scanned.pinnedProjects[0].icon.kind, 'image');
      assert.equal(scanned.pinnedProjects[0].icon.source, 'auto-repo');
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(repoDir, { recursive: true, force: true });
  }
});
