# 树节点内联图标防误触设计

**日期:** 2026-11-30
**状态:** 已批准（2026-11-30 对话确认）

## 背景

Presets 视图的每个 Preset 行有两个内联图标（Build Preset、Rebuild Preset），Targets 视图的每个 Target 行有三个内联图标（Build Target、Run Target、Debug Target）。VS Code TreeView API 不提供内联图标之间的间距、内边距或尺寸设置，图标只能相邻排列，容易点错。

本次改动只调整 `package.json` 中的菜单贡献，不修改命令实现、视图数据或图标资源。

## 目标

- Preset 行只保留 **Build Preset** 一个内联图标；**Rebuild Preset** 移到右键菜单。
- Target 行只保留 **Debug Target** 一个内联图标；**Build Target**、**Run Target** 移到右键菜单。
- 所有动作仍可通过右键菜单和命令面板访问，命令 ID 不变。

## 非目标

- 不新增设置项（例如“内联图标数量”开关）。
- 不实现 QuickPick 动作菜单。
- 不重绘或替换现有图标。
- 不改变 Source 节点的菜单行为。
- 不改变 `editor/title` 上的 Build Target From Current File 图标。

## 方案

考虑过三种方向：

1. **每行只留一个最常用内联图标，其余进右键菜单**（选中）：每行不再有相邻图标，误触从根上消除；代价是被移走的动作多一步右键。
2. **每行只留一个动作菜单图标，点开 QuickPick 选择动作**：图标最少且都有文字，但每个动作都多一次选择，并需要新增命令与代码。
3. **保留全部图标，只换图标/调顺序**：图标仍然相邻，无法真正解决误触，放弃。

用户明确选择方案 1，并指定保留项：Preset 行保留 Build，Target 行保留 Debug。

## 变更点

只改 `package.json` 的 `contributes.menus["view/item/context"]`：

| 视图 | 命令 | 变更后 group |
|------|------|--------------|
| Presets | `cmakerunner.buildPreset` | `inline@1`（不变） |
| Presets | `cmakerunner.rebuildPreset` | `1_actions@1`（原 `inline@2`） |
| Targets | `cmakerunner.debugTarget` | `inline@1`（原 `inline@3`） |
| Targets | `cmakerunner.buildTarget` | `1_actions@1`（原 `inline@1`） |
| Targets | `cmakerunner.runTarget` | `1_actions@2`（原 `inline@2`） |

所有 `when` 条件保持不变（`viewItem == preset` / `viewItem == target`）。

## 行为变化

- Preset 行悬停时只出现 Build 图标；Rebuild 通过右键菜单触发。
- Target 行悬停时只出现 Debug 图标；Build、Run 通过右键菜单触发。
- 命令面板、`cmakerunner.buildTargetFromCurrentFile` 编辑器标题按钮不受影响。

## 测试策略

- `npm test`（编译 + 全量 mocha 套件），确认无回归。
- F5 手动验证：
  - Preset 行只显示 Build 内联图标，右键菜单包含 Rebuild Preset。
  - Target 行只显示 Debug 内联图标，右键菜单包含 Build Target 与 Run Target。
  - 右键动作可正常执行，命令面板仍能搜索到全部命令。
