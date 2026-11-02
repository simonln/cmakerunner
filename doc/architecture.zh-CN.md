# C++ CMake Runner 插件架构设计文档

> 适用版本：V0.5.2

## 1. 插件概述

本插件旨在为基于 CMake 的 C++ 项目提供围绕 Preset 和目标的“配置 - 构建 - 运行 - 调试”体验。当前实现主要依赖 `CMakePresets.json` 和 CMake File API 元数据来展示构建预设、识别受支持目标（`EXECUTABLE`、`SHARED_LIBRARY`、`UTILITY`）及其源码文件，并提供基于 VS Code 原生 Tasks API、Testing API 与 Debug API 的工作流。

## 2. 核心功能特性

- **智能按需激活**：在包含 `CMakePresets.json` 或 `CMakeUserPresets.json` 的工作区激活；VS Code 启动完成后也会完成激活（`onStartupFinished`），让测试资源管理器集成提前可用。
- **惰性初始化**：Preset 与 Target 只在视图可见、命令执行或测试资源管理器请求时才加载，避免拖慢 VS Code 启动。
- **预设解析与过滤**：解析 `include` / `inherits`，以 `cmake --list-presets` 的结果作为可见性白名单。
- **源码到目标映射**：基于 CMake File API 返回的 target `sources` 建立 `<源码文件 -> 目标>` 映射。
- **侧边栏视图联动**：通过 TreeView 展示 Preset 与 Target，并与当前编辑器联动。
- **原生任务与调试集成**：使用 VS Code Tasks API 执行 configure / build / run，并通过 Debug API 动态发起调试会话（不写入 `launch.json`）。
- **GoogleTest 支持**：从已发现的可执行目标中筛选文件名匹配 `cmakerunner.gtests.executablePatterns` 的目标（默认 `test*`，大小写不敏感），通过 `--gtest_list_tests` 探测用例，注册到 VS Code Test Explorer，支持单用例超时与取消。
- **可配置命令模板**：通过 `settings.json` 定制 configure、build、run 命令。

## 3. 架构分层设计

```text
┌──────────────────────────────────────────────────────────────┐
│ Composition Root    src/extension.ts                         │
├──────────────────────────────────────────────────────────────┤
│ App / 状态层        app/sessionStore · app/sessionLoader     │
│                     app/commandGuards · app/commands/*       │
├──────────────────────────────────────────────────────────────┤
│ UI 层               ui/presetsView · ui/targetsView          │
│                     ui/targetPicker · ui/*TreeDataProvider   │
│                     ui/filterMatcher                         │
├──────────────────────────────────────────────────────────────┤
│ 核心服务层          presetProvider · mappingEngine           │
│                     workflowManager · testController         │
│                     debugSessionManager · buildDirectoryCleaner │
├──────────────────────────────────────────────────────────────┤
│ 执行与集成层        taskExecutionEngine · processRunner      │
│                     configurationManager · windowsTooling    │
│                     gtestParser · gtestSourceLocator         │
│                     outputLogger                             │
└──────────────────────────────────────────────────────────────┘
```

### 3.1 Composition Root：`extension.ts`

`extension.ts` 只负责组装：创建服务、视图与命令上下文，注册命令与可见性触发器，本身不保存业务状态。业务状态全部位于 `SessionStore`。

### 3.2 App / 状态层

- **SessionStore**（`src/app/sessionStore.ts`）：唯一状态源，持有 `presets`、`currentPreset`、`mapping`（targets + sourceToTargets）、`activeSourcePath`，并通过 `onDidChangePresets` / `onDidChangeTargets` / `onDidChangeActiveSource` 发布变化。当前 preset 的记忆通过 `workspaceState` 持久化，也由 `SessionStore` 托管。
- **SessionLoader**（`src/app/sessionLoader.ts`）：惰性初始化（`ensureInitialized()` 以 Promise 去重）、刷新 preset、重建 target，并通过 generation 与 preset 身份守卫丢弃过期结果。
- **commandGuards**（`src/app/commandGuards.ts`）：命令前置检查，如 `ensurePreset`、`ensureRunnableTarget`，以及 target 类型判断（`isRunnableTarget`）。
- **commands/**（`src/app/commands/`）：命令处理器，按领域拆分为 `presetCommands.ts`、`targetCommands.ts`、`viewCommands.ts`，共享 `types.ts` 中的 `CommandContext`。

### 3.3 UI 交互层

- **PresetsView / TargetsView**（`src/ui/presetsView.ts`、`src/ui/targetsView.ts`）：各自创建 TreeView、持有 provider，并订阅 `SessionStore` 事件。Targets 的过滤状态、`cmakerunner.targetsFilterActive` context key、target reveal 与 active source reveal 都封装在 `TargetsView` 中。
- **TreeDataProvider**
  - `PresetTreeDataProvider`（`src/ui/presetTreeDataProvider.ts`）：展示 configure preset，当前项使用 `check` 图标
  - `TargetTreeDataProvider`（`src/ui/targetTreeDataProvider.ts`）：展示 target 及其源码文件
- **TargetPicker**（`src/ui/targetPicker.ts`）：封装 target QuickPick 与正则输入，数据来自 `SessionStore.getTargets()` / `findTargetsBySource()`。
- **FilterMatcher**（`src/ui/filterMatcher.ts`）：`createFilterMatcher` 提供大小写不敏感的子串/正则匹配；`getRegexFilterError` 供过滤 QuickPick 校验正则，非法输入不会写回过滤器。
- **TestController**（由 `GTestTestController` 通过 VS Code Testing API 注册）：负责 GoogleTest 的 Test Explorer 集成。

### 3.4 核心服务层

- **PresetProvider**（`src/services/presetProvider.ts`）：解析 `CMakePresets.json` / `CMakeUserPresets.json`，处理 `include`、`inherits`、`binaryDir` 等变量，并把 configure preset 与 build preset 关联起来。
- **MappingEngine**（`src/services/mappingEngine.ts`）：无状态地读取 CMake File API codemodel，提取受支持目标、推断可执行文件路径，建立源码到目标映射。
- **WorkflowManager**（`src/services/workflowManager.ts`）：串联 configure、build、run、debug 生命周期，统一处理失败通知与耗时统计。
- **GTestTestController**（`src/services/testController.ts`）：发现 GoogleTest 用例，处理 Test Explorer 的 run / debug 请求，并执行超时与取消。
- **GTestParser**（`src/services/gtestParser.ts`）：解析 `--gtest_list_tests` 输出为 suite / case 列表。
- **GTestSourceLocator**（`src/services/gtestSourceLocator.ts`）：扫描目标源码中的 `TEST / TEST_F / TEST_P / TYPED_TEST(_P)` 宏，把用例映射到文件与行列。
- **DebugSessionManager**（`src/services/debugSessionManager.ts`）：跟踪通过 `startDebugging` 启动的调试会话及其终端，会话结束后清理。
- **BuildDirectoryCleaner**（`src/services/buildDirectoryCleaner.ts`）：`rebuildPreset` 的清理逻辑，清空构建目录但保留 `compile_commands.json`，使下一次 configure 完整重新生成。

### 3.5 执行与集成层

- **TaskExecutionEngine**（`src/services/taskExecutionEngine.ts`）：构造并执行 `vscode.Task`（ShellExecution），接入 problem matcher，处理 Windows 与 POSIX 的命令包装，返回退出码。
- **ProcessRunner**（`src/services/processRunner.ts`）：统一的子进程执行器，提供超时与取消，并负责杀进程树（见 §9.3）。用于 GoogleTest 发现与运行。
- **ConfigurationManager**（`src/services/configurationManager.ts`）：读取 `cmakerunner.*` 设置，完成模板变量替换，解析调试程序与调试器配置。
- **WindowsTooling**（`src/services/windowsTooling.ts`）：查找 `vswhere.exe`、`vcvarsall.bat` 等 Windows 工具链。
- **OutputLogger**（`src/services/outputLogger.ts`）：输出扩展运行日志，便于定位问题。

## 4. 状态与初始化

### 4.1 SessionStore 状态

```ts
presets
currentPreset
mapping        // targets + sourceToTargets
activeSourcePath
```

状态变化由 `SessionStore` 发布事件，视图与 `GTestTestController` 自行订阅，入口文件不再手动同步。

### 4.2 初始化流程

```text
SessionLoader.ensureInitialized()（Promise 去重）
  └─ SessionLoader.refresh()
      ├─ PresetProvider.loadPresets()
      ├─ SessionStore.setPresets()（解析记忆 preset、持久化、清空旧 targets）
      │   └─ onDidChangePresets / onDidChangeTargets
      └─ SessionLoader.updateTargets()
          ├─ MappingEngine.build(currentPreset)（无状态）
          ├─ generation + preset 身份守卫（丢弃过期结果）
          └─ SessionStore.setMapping()
              └─ onDidChangeTargets
```

触发时机：Presets / Targets 视图可见（`onDidChangeVisibility`）、执行命令，或 Test Explorer 调用 `ensureInitialized` 回调。

## 5. Preset 解析：`PresetProvider`

读取路径：

```text
<workspaceRoot>/CMakePresets.json
<workspaceRoot>/CMakeUserPresets.json
```

同时查询 CMake 实际可见的 preset：

```text
cmake -S <workspaceRoot> --list-presets=configure
cmake -S <workspaceRoot> --list-presets=build
```

最终列表以文件解析出的 configure preset 为基础，CMake 列表作为可见性白名单：CMake 能列出 preset 时，只保留被列出的 preset（configure 与 build 两侧都过滤）；列表为空（例如 CMake 不可用）时才退回按 `hidden` 字段过滤。

Preset 关系：

```text
configure preset
    ├─ inherits
    ├─ include
    └─ matching build preset
         └─ configuration
```

输出模型：

```ts
interface PresetInfo {
  name: string;
  displayName: string;
  binaryDir: string;
  sourceDir: string;
  buildPresetName?: string;
  configuration?: string;
  description?: string;
}
```

`binaryDir` 中的 `${sourceDir}` 等变量会被解析为绝对路径，例如 `${sourceDir}/build/debug` → `D:/project/build/debug`。

CMake 可执行文件解析顺序：

```text
1. cmakerunner.cmakePath
2. Windows where.exe cmake
3. Visual Studio vswhere.exe
4. PATH 中的 cmake
```

## 6. CMake File API 与目标索引：`MappingEngine`

### 6.1 输入数据

读取目录：

```text
<binaryDir>/.cmake/api/v1/reply/
```

核心文件链路：

```text
index-*.json → codemodel-v2.json → target-*.json
```

解析流程：

```text
File API index
    ↓
寻找 kind = codemodel 的对象
    ↓
读取 codemodel-v2，遍历 configurations
    ↓
遍历 target references，读取每个 target JSON
    ↓
过滤支持的 target 类型（EXECUTABLE / SHARED_LIBRARY / UTILITY）
    ↓
生成 TargetInfo，建立源码到 target 的反向索引
```

Configure 时总会写入 `<binaryDir>/.cmake/api/v1/query/codemodel-v2` 查询文件。

目标模型与索引：

```ts
interface TargetInfo {
  id: string;
  name: string;
  displayName: string;
  type?: string;
  configuration?: string;
  sourceFiles: string[];
  guessedExecutablePath: string;
}

interface MappingIndex {
  targets: Map<string, TargetInfo>;
  sourceToTargets: Map<string, string[]>;
}
```

查询方式：`source file path → normalizePath() → sourceToTargets → target IDs → TargetInfo[]`。

### 6.2 多配置支持

codemodel 存在多个 configuration 时，target 按配置区分，显示为 `app [Debug]`、`app [Release]`，内部 key 形如 `app::debug`。

### 6.3 可执行文件路径

优先使用 File API 返回的 artifact；没有 artifact 时退化为 `<binaryDir>/<targetName>`。Windows 下自动补充 `.exe`。

### 6.4 无状态语义

`MappingEngine.build(preset)` 每次返回全新的 `MappingIndex`，从不保留上一次结果：

```text
File API 解析出 target → 返回新索引
File API 结果为空      → 返回空索引，日志提示先执行 Build
File API 读取异常      → 返回空索引并记录警告
```

`SessionStore.setMapping()` 应用空索引后会立即清空 Targets 视图，因此切换 preset 或 configure 失败不会显示上一个 preset 的陈旧 target。V0.5.0 已移除旧的 `compile_commands.json` 假 fallback 及保留旧索引的行为。

## 7. 配置和命令模板：`ConfigurationManager`

配置来源：`vscode.workspace.getConfiguration('cmakerunner')`。

### 7.1 设置项

| 设置项键名 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `cmakerunner.cmakePath` | `string` | `""` | CMake 可执行文件路径 |
| `cmakerunner.tasks.presetConfigureCommandTemplate` | `string` | `cmake --preset ${preset}` | preset configure 命令模板 |
| `cmakerunner.tasks.buildCommandTemplate` | `string` | `cmake --build ${buildDir} ${configurationArgument} --target ${target}` | 目标构建命令模板 |
| `cmakerunner.tasks.runCommandTemplate` | `string` | `${executableCommand}` | 运行目标命令模板 |
| `cmakerunner.gtests.caseTimeoutSeconds` | `number` | `60` | 单个 GoogleTest 用例的超时（秒），`0` 表示禁用 |
| `cmakerunner.gtests.executablePatterns` | `string[]` | `["test*"]` | GoogleTest 候选可执行文件名（去扩展名）的 glob 模式；配置后替换默认规则 |

兼容项：未设置 `caseTimeoutSeconds` 时，仍读取旧的毫秒配置 `cmakerunner.gtests.caseTimeoutMs`。

`executablePatterns` 语义：支持 `*` 与 `?`；含大写字母的模式区分大小写，其余不区分。

### 7.2 模板变量

configure 模板：`${buildDir}`、`${preset}`、`${sourceDir}`

build / run 模板：`${buildDir}`、`${preset}`、`${target}`、`${sourceDir}`、`${buildPreset}`、`${configuration}`、`${configurationArgument}`、`${buildPresetArgument}`、`${executablePath}`、`${quotedExecutablePath}`、`${executableCommand}`

预构造片段：

- `${configurationArgument}` → ` --config <name>`（存在 configuration 时）
- `${buildPresetArgument}` → ` --preset <name>`（存在 build preset 时）
- `${executableCommand}`：Windows 下为 `& '<path>'`（PowerShell 调用运算符），POSIX 下为加引号的路径

替换规则：普通变量值包含空格时自动加双引号；预构造片段不会重复加引号。

### 7.3 Debug 配置选择顺序

```text
1. workspace launch.json 中兼容的 C/C++ launch 配置
2. CodeLLDB
3. Native Debug
4. Microsoft C/C++
5. 抛出错误
```

调试配置不写回 `launch.json`，运行时动态生成并通过 Debug API 启动。

## 8. Task 执行：`TaskExecutionEngine`

任务类型：`vscode.Task` → `ShellExecution`。

职责：

- 创建并执行 configure / build / run 任务
- 执行前清空共享终端（始终开启）
- 监听任务结束事件并返回退出码
- Build 任务注入 problem matcher：`$gcc`、`$msCompile`

```ts
interface TaskExecutionResult {
  exitCode: number | undefined;
}
```

### 8.1 Windows

如果检测到 `vcvarsall.bat`，CMake 命令会被包装：

```bat
call "<vcvarsall.bat>" <arch> >nul 2>&1 && %SYSTEMROOT%\System32\chcp.com 65001 >nul 2>&1 && cmake ...
```

`<arch>` 根据 `process.arch` 选择：`ia32 → x86`、`arm64 → x64_arm64`、其它 `→ x64`。

查找顺序：`VSINSTALLDIR` → `vswhere.exe`。

Windows 下命令始终通过 `%COMSPEC%`（默认 `cmd.exe`）以 `/d /s /c` 执行；未找到 `vcvarsall.bat` 时直接执行原命令。

### 8.2 POSIX

CMake build 命令使用：

```sh
/bin/sh -c 'trap "exit 130" INT; cmake ...'
```

以保留 Ctrl+C 的退出码。

### 8.3 Run 工作目录

运行 target 时切换到 preset 的 binary directory。

Windows（PowerShell）：

```powershell
Push-Location '<binaryDir>'
try {
  <command>
  $cmakerunnerExitCode = if ($LASTEXITCODE -is [int]) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 }
}
finally {
  Pop-Location
}
exit $cmakerunnerExitCode
```

POSIX（子 shell）：

```sh
__cmakerunner_oldpwd="$PWD"; cd '<binaryDir>' && { <command>; __cmakerunner_status=$?; cd "$__cmakerunner_oldpwd"; exit $__cmakerunner_status; }
```

## 9. 工作流与进程执行

### 9.1 WorkflowManager

面向业务动作的编排服务，主要职责：

- Configure preset
- Build target
- Run target
- Debug target
- 构建成功后通过 `onTargetBuilt` 回调异步触发 GoogleTest 刷新（fire-and-forget，不阻塞成功提示与后续 Run/Debug）
- 统一处理构建失败通知（带 **Show Terminal** 按钮）

```text
buildPreset(preset)
  ├─ 创建 codemodel-v2 query
  ├─ 生成 configure 命令
  ├─ TaskExecutionEngine.executeBuild()
  └─ 返回 succeeded + durationMs

buildTarget(preset, target)
  ├─ buildTargetStep()（成功后异步 onTargetBuilt）
  └─ 成功后提示 Run / Debug

runTarget(preset, target, buildFirst = true)
  ├─ 默认先 build
  ├─ 生成 run 命令，以 binaryDir 作为运行目录
  └─ TaskExecutionEngine.executeRun()

debugTarget(preset, target)
  ├─ 先 build
  ├─ ConfigurationManager.resolveDebugProgram()
  ├─ ConfigurationManager.createDebugConfiguration()
  └─ DebugSessionManager.startDebugging()
```

GoogleTest 的运行与调试由 `GTestTestController` 负责，`WorkflowManager` 不参与。

### 9.2 Debug 会话

`DebugSessionManager` 统一调用 VS Code Debug API：

```text
startDebugging()
  ├─ pendingSessionCount++
  ├─ vscode.debug.startDebugging()
  └─ 等待 onDidStartDebugSession
```

终端通过“当前关联 session 的终端数量最少”策略归属；会话结束（`onDidTerminateDebugSession`）时清理关联终端。

### 9.3 ProcessRunner

`runProcess(file, args, options)` 是统一的子进程执行入口，返回 `{ exitCode, stdout, stderr, timedOut, cancelled, error? }`：

- `timeoutMs > 0` 时到点先发 SIGTERM，宽限 2s 后发 SIGKILL
- POSIX 使用 detached 进程组 + `process.kill(-pid)`；Windows 使用 `taskkill /T /F`
- `CancellationToken` 取消触发同样的杀进程树逻辑，并返回 `cancelled = true`

## 10. GoogleTest 集成：`GTestTestController`

使用 VS Code Testing API（而非自定义 TreeView）：

```text
id:    cmakerunner.gtests
label: CMake Runner GTests
Run profile   → TestRunProfileKind.Run
Debug profile → TestRunProfileKind.Debug
```

Test Explorer 层级：

```text
Executable
  └─ Suite
      └─ Test Case
```

### 10.1 状态重置与发现

- `SessionStore.onDidChangeTargets` 触发 `GTestTestController.reset()`
- 发现（`discover()`）在以下时机执行：Test Explorer 首次需要时、Run/Debug 测试树为空时、构建成功后异步触发（`onTargetBuilt`）、`cmakerunner.refreshGTests` 命令
- 同一时间只运行一次发现；发现进行中再次请求时，会在本轮结束后补跑一次，避免连续构建时漏掉新生成的可执行文件

发现流程：

```text
当前 targets
    ↓
筛选 EXECUTABLE target
    ↓
按 cmakerunner.gtests.executablePatterns 匹配文件名（默认 test*，大小写不敏感）
    ↓
检查文件是否存在
    ↓
ProcessRunner 执行 --gtest_list_tests（15s 超时）
    ↓
GTestParser 解析 suite / case
    ↓
注册 Executable → Suite → Case
    ↓
异步 GTestSourceLocator 补全源码位置
```

默认模式 `test*` 可识别 `test_math`、`TestNetwork`、`TEST_utils.exe`；不会识别 `my_app`、`benchmark`、`unit_tests`。如需识别 `unit_tests`，请设置 `*_tests` 等自定义模式——一旦设置，自定义模式会替换默认的 `test*`。

### 10.2 用例解析

GoogleTest 输出：

```text
MathTest.
  Adds
  Divides
```

转换为 `{ suite: 'MathTest', name: 'Adds', filter: 'MathTest.Adds' }` 等列表。

### 10.3 测试运行

```text
1. 若测试树为空则先执行一次 discover()
2. 收集请求范围内的 case（支持 exclude）
3. 每个 case 单独启动进程：<executable> --gtest_filter=Suite.Case
4. 进程结束后把 stdout / stderr 追加到 TestRun 输出
5. exitCode == 0 → passed，否则 → failed
6. 超时 → failed，消息 “Timed out after ...”，继续后续 case
7. 取消 → 杀当前 case 进程树，当前与剩余 case 标记为 skipped
8. finally 中保证 run.end()
```

- 单个 case 超时由 `cmakerunner.gtests.caseTimeoutSeconds` 控制（默认 60 秒，`0` 禁用）
- 取消检查发生在 case 之间，并通过 `ProcessRunner` 杀进程树

### 10.4 测试调试

同一 executable 的 case 合并为一个过滤器：

```text
--gtest_filter=SuiteA.Test1:SuiteA.Test2
```

通过 `ConfigurationManager.createDebugConfiguration()` 动态构造调试配置，并注入 `ASAN_OPTIONS=detect_leaks=0` 与 `LSAN_OPTIONS=detect_leaks=0`。调试器成功启动后，该组 case 直接标记为 passed，不等待调试会话结束。若调试期间取消，调用 `vscode.debug.stopDebugging()`，并把剩余未启动的 case 标记为 skipped。

### 10.5 源码定位

`GTestSourceLocator` 会：

- 扫描目标对应的 C/C++ 源文件（`.c/.cc/.cpp/.cxx/.h/.hh/.hpp/.hxx`）
- 匹配 `TEST`、`TEST_F`、`TEST_P`、`TYPED_TEST`、`TYPED_TEST_P` 宏，并为 suite / name 生成候选变体（参数化前缀、类型化后缀）
- 解码顺序：`BOM → 无 BOM 含 NUL（UTF-16）→ UTF-8 → GB18030`；含 NUL 的文件额外保留 UTF-8 / GB18030 回退候选
- 行列位置通过单趟顺序扫描计算
- 每个可执行文件的定位结果会缓存；通过 generation 计数避免过期任务写回；节点较多时分批让出事件循环

定位在用例注册后异步进行，因此 Test Explorer 中的用例可以跳转到对应测试宏。

## 11. UI 与状态的关系

```text
SessionStore.onDidChangePresets → PresetsView 刷新 PresetTreeDataProvider
SessionStore.onDidChangeTargets → TargetsView 刷新 TargetTreeDataProvider
SessionStore.onDidChangeTargets → GTestTestController.reset()
SessionStore.onDidChangeActiveSource → TargetsView 更新当前源码并 reveal
```

Targets 视图支持：

- target 名、可执行文件名、源码文件名、相对源码路径过滤
- 正则过滤（非法正则在 QuickPick 中即时提示）
- 当前编辑器源码高亮，并自动 reveal 对应源码节点

当前文件联动：

```text
onDidChangeActiveTextEditor
    ↓
SessionStore.setActiveSourcePath()
    ↓
onDidChangeActiveSource
    ↓
TargetsView 查找 target 并 reveal SourceTreeItem
```

## 12. 关键数据流

### 12.1 插件初始化

```text
VS Code 激活 → activate()（仅组装）
    ↓
视图可见 / 命令 / Test Explorer 触发 SessionLoader.ensureInitialized()
    ↓
PresetProvider.loadPresets() → SessionStore.setPresets()
    ↓
SessionLoader.updateTargets() → MappingEngine.build()（无状态）
    ↓
SessionStore.setMapping() → onDidChangeTargets
```

### 12.2 Configure 与 Target 发现

```text
用户点击 Preset Build
    ↓
commands/presetCommands.ts → commandGuards → WorkflowManager.buildPreset()
    ↓
创建 codemodel-v2 query → 生成 configure 命令 → TaskExecutionEngine
    ↓
构建完成 → SessionLoader.updateTargets() → SessionStore.setMapping()
    ↓
刷新 Targets Tree / 重置 Test Explorer
```

### 12.3 Target Build / Run / Debug

```text
TargetTreeItem / SourceTreeItem / 当前文件 / TargetPicker
    ↓
commands/targetCommands.ts
    ↓
resolveTargetFromArgument()（SessionStore.findTargetsBySource）
    ↓
commandGuards.ensurePreset()
    ↓
WorkflowManager → build / run / debug
```

### 12.4 GoogleTest

```text
SessionStore（preset + targets）
    ↓
onDidChangeTargets → GTestTestController.reset()
    ↓
discover()（Test Explorer 请求 / 构建成功 / refreshGTests）
    ↓
筛选 EXECUTABLE → 文件名匹配 → --gtest_list_tests（ProcessRunner）
    ↓
注册 Executable → Suite → Case → 异步补全源码位置
    ↓
Test Explorer
    ├─ Run（caseTimeoutSeconds 超时；取消时杀进程树）
    └─ Debug（取消时 stopDebugging）
```

## 13. 外部依赖

### 13.1 VS Code API

```text
workspace / workspace.fs / workspaceState
window.createTreeView / createQuickPick / showQuickPick / onDidChangeActiveTextEditor
commands.registerCommand / executeCommand
tasks.executeTask / onDidEndTask / onDidEndTaskProcess
debug.startDebugging / onDidStartDebugSession / onDidTerminateDebugSession / stopDebugging
tests.createTestController
extensions.all
```

### 13.2 操作系统

- Windows：`where.exe`、`vswhere.exe`、`vcvarsall.bat`、`cmd.exe`、PowerShell
- POSIX：`/bin/sh`

### 13.3 CMake

```text
cmake -S <workspaceRoot> --list-presets=configure
cmake -S <workspaceRoot> --list-presets=build
cmake --preset <preset>
cmake --build <binaryDir> --target <target>
```

CMake File API：`codemodel-v2`

### 13.4 GoogleTest

```text
<test-executable> --gtest_list_tests
<test-executable> --gtest_filter=<filter>
```

## 14. 测试架构

- 测试位于 `test/*.test.ts`，编译到 `out/test/`
- `npm test` → `test/run-unit.js` → `test/test-files.js` 自动发现 `out/test/**/*.test.js`；新增测试文件无需手工登记
- VS Code API 通过 `test/vscode-mock.js` 与 `test/vscode-shim.js` 模拟
- `npm run test:coverage` 通过 c8 输出覆盖率

覆盖范围：

| 类别 | 代表套件 |
| --- | --- |
| 数据模型与工具 | `utils`、`models` |
| 服务 | `services`、`processRunner`、`windowsTooling`、`taskExecutionEngine` |
| GoogleTest | `gtestParser`、`gtestSourceLocator`、`testController` |
| 应用与状态 | `sessionStore`、`sessionLoader` |
| UI | `ui` |
| 工作流与集成 | `workflow`、`integration`、`extension`、`manifest` |

## 15. 架构优点

- **状态集中**：`SessionStore` 是唯一状态源，视图与测试控制器只订阅事件，避免手动同步。
- **惰性且有竞态守卫**：`SessionLoader` 去重初始化，并通过 generation 与 preset 身份丢弃过期结果。
- **依赖注入清晰**：`WorkflowManager`、`TaskExecutionEngine`、`ConfigurationManager`、`SessionLoader` 等通过构造函数接收依赖，便于测试替换。
- **CMake 元数据与 UI 解耦**：`MappingEngine` 只生成 `TargetInfo` 与映射索引，树视图不直接读取 CMake 文件。
- **执行可中断、可超时**：所有子进程经由 `ProcessRunner`，统一支持超时与取消，并保证杀进程树。
- **平台处理集中**：Windows 工具链、`vcvarsall.bat`、CMake 路径查找集中在 `windowsTooling.ts`、`presetProvider.ts`、`taskExecutionEngine.ts`。

## 16. 已知限制与后续方向

- 源码映射依赖 CMake File API codemodel reply；未成功 configure 时不会出现目标列表。
- 只处理第一个工作区目录（`workspaceFolders?.[0]`），multi-root 支持有限。
- 可执行文件路径推断仍有增强空间（目前在无 artifact 时退化为 `<binaryDir>/<targetName>`）。
- 调试器类型存在平台假设：Microsoft C/C++ 默认在 Windows 使用 `cppvsdbg`，Linux 使用 `cppdbg + gdb`，macOS 使用 `cppdbg + lldb`。实际是否可用仍依赖已安装的 VS Code 扩展。
- GoogleTest 候选筛选仅依据文件名；有意不实现读取二进制 / 源码搜索 GoogleTest 标记、并发探测与跨刷新缓存。所有候选仍须通过 `--gtest_list_tests` 确认。
