import * as assert from 'assert';

const packageJson = require('../../package.json') as {
  activationEvents?: string[];
  contributes?: {
    menus?: {
      'view/item/context'?: Array<{ command: string; when?: string; group?: string }>;
    };
  };
};

describe('package manifest', () => {
  it('activates for both CMake preset entry files and after startup', () => {
    const activationEvents = packageJson.activationEvents ?? [];

    assert.ok(activationEvents.includes('onWorkspaceContains:CMakePresets.json'));
    assert.ok(activationEvents.includes('onWorkspaceContains:CMakeUserPresets.json'));
    assert.ok(activationEvents.includes('onStartupFinished'));
  });

  const viewItemMenus = packageJson.contributes?.menus?.['view/item/context'] ?? [];
  const groupsFor = (command: string): string[] =>
    viewItemMenus.filter((entry) => entry.command === command).map((entry) => entry.group ?? '');
  const inlineCommandsFor = (viewItem: string): string[] =>
    viewItemMenus
      .filter((entry) => entry.group?.startsWith('inline') && entry.when?.includes(`viewItem == ${viewItem}`))
      .map((entry) => entry.command)
      .sort();

  it('shows a single inline action on preset rows', () => {
    assert.deepStrictEqual(inlineCommandsFor('preset'), ['cmakerunner.buildPreset']);
    assert.deepStrictEqual(groupsFor('cmakerunner.buildPreset'), ['inline@1']);
    assert.deepStrictEqual(groupsFor('cmakerunner.rebuildPreset'), ['1_actions@1']);
  });

  it('shows a single inline action on target rows', () => {
    assert.deepStrictEqual(inlineCommandsFor('target'), ['cmakerunner.debugTarget']);
    assert.deepStrictEqual(groupsFor('cmakerunner.debugTarget'), ['inline@1']);
    assert.deepStrictEqual(groupsFor('cmakerunner.buildTarget'), ['1_actions@1']);
    assert.deepStrictEqual(groupsFor('cmakerunner.runTarget'), ['1_actions@2']);
  });
});
