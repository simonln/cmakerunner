# 树节点内联图标防误触实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让每个 Preset / Target 行只保留一个内联动作图标，其余动作改从右键菜单触发，消除相邻图标误触。

**Architecture:** 只调整 `package.json` 的 `contributes.menus["view/item/context"]` 分组；命令实现、视图 provider、图标资源全部不变。用 `test/manifest.test.ts` 直接断言菜单贡献，锁定每行唯一的 inline 命令和移出项的右键分组。

**Tech Stack:** VS Code Extension Manifest / TypeScript / Mocha。`npm test` = `tsc` 编译到 `out/` + `test/run-unit.js`。

**Spec:** `docs/superpowers/specs/2026-11-30-tree-inline-actions-design.md`

## Global Constraints

- 命令 ID、`when` 条件、图标资源保持不变。
- 不新增设置项，不修改 `src/` 下的任何源码。
- Preset 行唯一内联命令：`cmakerunner.buildPreset`（`inline@1`）。
- Target 行唯一内联命令：`cmakerunner.debugTarget`（`inline@1`）。
- 每条菜单命令只贡献一次，避免重复菜单项。

## Review Focus

- 每行是否真的只剩一个 inline 图标：测试按 `viewItem` 过滤并统计所有 `inline` 前缀分组。
- 移出 inline 的动作是否仍可从右键菜单到达：测试断言分组为 `1_actions@1` / `1_actions@2`。
- 动作是否出现在错误节点上：保留原有 `viewItem == preset` / `viewItem == target` 条件，测试不修改 `when`。
- 同一命令是否被重复贡献：测试按命令收集全部分组并断言恰好一个。
- 右键菜单顺序是否稳定：`1_actions@1` / `@2` 指定 Build 在 Run 之前。

---

### Task 1: 调整菜单分组并用 manifest 测试锁定

**Files:**
- Modify: `package.json:158-184`
- Test: `test/manifest.test.ts`

**Interfaces:**
- Consumes: 无
- Produces: 无（纯清单配置）

- [ ] **Step 1: 在 `test/manifest.test.ts` 写失败测试**

把 `packageJson` 的类型扩展为：

```ts
const packageJson = require('../../package.json') as {
  activationEvents?: string[];
  contributes?: {
    menus?: {
      'view/item/context'?: Array<{ command: string; when?: string; group?: string }>;
    };
  };
};
```

在 `describe('package manifest', ...)` 内新增：

```ts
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
```

- [ ] **Step 2: 运行定向测试确认失败**

Run: `npm run compile && node -r ./test/vscode-mock.js ./node_modules/mocha/bin/mocha --timeout 10000 'out/test/manifest.test.js'`

Expected: 两个新用例 FAIL；`inlineCommandsFor('preset')` 实际包含 Build + Rebuild，`inlineCommandsFor('target')` 实际包含 Build + Run + Debug。

- [ ] **Step 3: 修改 `package.json` 的菜单分组**

只改 `contributes.menus["view/item/context"]` 中的 `group`：

| 命令 | 新 group |
|------|----------|
| `cmakerunner.buildPreset` | `inline@1`（不变） |
| `cmakerunner.rebuildPreset` | `1_actions@1` |
| `cmakerunner.debugTarget` | `inline@1` |
| `cmakerunner.buildTarget` | `1_actions@1` |
| `cmakerunner.runTarget` | `1_actions@2` |

`when` 条件全部保持原样。

- [ ] **Step 4: 运行定向测试确认通过**

Run: `npm run compile && node -r ./test/vscode-mock.js ./node_modules/mocha/bin/mocha --timeout 10000 'out/test/manifest.test.js'`

Expected: PASS。

- [ ] **Step 5: 运行全量测试**

Run: `npm test`

Expected: 全绿，无回归。

- [ ] **Step 6: 提交**

```bash
git add package.json test/manifest.test.ts docs/superpowers/specs/2026-11-30-tree-inline-actions-design.md docs/superpowers/plans/2026-11-30-tree-inline-actions.md
git commit -m "fix(ui): keep a single inline action per tree row"
```
