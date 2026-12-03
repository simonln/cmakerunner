# CMake Runner

## V0.5.6 2026-12-03
### Fixes
* Remove the redundant **Current** label from the selected preset row in the Presets view

## V0.5.5 2026-12-01
### Fixes
* Show only **Build Preset** inline on preset rows and **Build Target** inline on target rows, moving **Rebuild Preset**, **Run Target**, and **Debug Target** to the right-click menu to prevent accidental clicks on adjacent icons

## V0.5.4 2026-11-04
### Enhancements
* Rename the build, configure, and run failure notification action from **Show Terminal** to **Show Details**; the action still focuses the integrated terminal so the task output can be inspected

## V0.5.3 2026-11-02
### Fixes
* Show GoogleTest process output in the individual test case's output view in Test Explorer by associating the output with the test item
* Normalize both LF and CRLF line endings in appended test output, avoiding doubled carriage returns

## V0.5.2 2026-10-17
### Enhancements
* Refresh GoogleTest cases asynchronously after a successful build, so the build result, success notification, and follow-up Run/Debug actions are no longer blocked by test discovery
* Speed up GoogleTest source location by selecting the expected text encoding instead of decoding every file with all supported encodings, and by computing line/column positions in a single forward scan
* Build from the active source file now applies the selected target as the Targets view filter and reveals it, reversing the V0.5.1 behavior

### Fixes
* Keep UTF-8 files containing NUL bytes searchable for GoogleTest source locations
* Queue a follow-up GoogleTest discovery when a refresh is requested while discovery is already running

## V0.5.1 2026-10-14
### Enhancements
* Rename the GoogleTest per-case timeout to `cmakerunner.gtests.caseTimeoutSeconds` (default 60 seconds, `0` disables); the legacy `cmakerunner.gtests.caseTimeoutMs` value is honored when the new setting is absent
* Build the target for the active source file without changing the Targets view filter or selection
* Add a **Show Terminal** action to build, configure, and run failure notifications that focuses the integrated terminal, and report failures from target runs
* Clear the build cache by emptying the build directory while keeping `compile_commands.json`, so the next configure regenerates everything

### Breaking Changes
* Replace `cmakerunner.gtests.caseTimeoutMs` (milliseconds) with `cmakerunner.gtests.caseTimeoutSeconds` (seconds)

## V0.5.0 2026-09-16
### Enhancements
* Add `cmakerunner.gtests.executablePatterns` to customize which executable names are probed for GoogleTest cases; the default is `test*` (case-insensitive) and configured patterns replace it, with `*`/`?` wildcards and case-sensitive matching for patterns containing uppercase letters
* Add `cmakerunner.gtests.caseTimeoutMs` (default 60000 ms) to enforce a per-test-case timeout in Test Explorer, and support cancelling a test run by killing the running case's process tree; timed out cases are reported as failed and remaining cases continue
* Cancel a GoogleTest debug run with `vscode.debug.stopDebugging()` and mark the remaining cases as skipped
* Always clear the shared terminal before starting a build or run task

### Breaking Changes
* Remove `cmakerunner.tasks.clearTerminalBeforeRun`

## V0.4.9 2026-09-14
### Maintenance
* Remove dead code left over from the V0.4.0 GoogleTest migration, including the legacy GTest tree provider, unused terminal-based GTest execution paths, and unused helpers
* Run all test suites in `npm test` and report coverage for the full suite
* Remove stale compiled JavaScript files from the repository and synchronize the architecture and testing documentation

## V0.4.8 2026-08-29
### Enhancements
* Automatically quote substituted values that contain spaces in preset configure, build, and run command templates, so paths and names with spaces no longer break the assembled command
* Quote the run directory and executable paths with PowerShell-safe single quotes on Windows, and remove fragile escaping from the POSIX build command wrapper
* Fix the default build command template to keep a space between `${buildDir}` and `${configurationArgument}`

## V0.4.7 2026-08-11
### Enhancements
* Only scan executables whose name starts with `test` (case-insensitive) for GoogleTest cases, skipping app executables and speeding up Test Explorer discovery

## V0.4.6 2026-07-31
### Enhancements
* Skip full GoogleTest re-discovery when running or debugging tests, so the Testing view no longer refreshes the whole list on every run
* Automatically close the integrated terminal created for a debug session once the session ends, preventing terminal session residue after repeated debugging

## V0.4.5 2026-06-25
### Bug Fixes
* Fix a VS Code Test Explorer error caused by duplicate GoogleTest item IDs during test case scanning and source-location refresh


## V0.4.4 2026-06-24
### Enhancements
* Activate when the workspace contains `CMakeUserPresets.json` in addition to `CMakePresets.json`
* Register Test Explorer integration after VS Code startup so GoogleTest refresh is available earlier

### Bug Fixes
* Defer preset loading and target discovery until a CMake Runner view, command, or Test Explorer action actually needs them
* Reduce startup overhead by keeping `onStartupFinished` activation lightweight

## V0.4.3 2026-06-02
### Enhancements
* Show preset configure success notifications with build duration only
* Remove target details from preset configure success notifications

## V0.4.2 2026-06-01
### Bug Fixes
*  improve Google Test source location discovery and test controller performance， prevent overall jamming


## V0.4.1 2026-05-30
### Bug Fixes
* Automatically refresh GoogleTest cases in VS Code Testing after a target build completes successfully

## V0.4.0 2026-05-30
### Enhancements
* Move GoogleTest integration from the custom `GTests` view to VS Code Test Explorer
* Discover GoogleTest cases by scanning executable files under the active preset build directory
* Support Test Explorer run/debug actions for GoogleTest cases
* Start debugger sessions directly with the installed C/C++ debugger instead of writing `launch.json`

### Breaking Changes
* Remove `cmakerunner.debug.type`
* Remove custom GTests view commands and menus

## V0.3.4 2026-05-28
### Enhancements
* Expand mapped target types to `EXECUTABLE`, `SHARED_LIBRARY`, and `UTILITY`
* Keep run/debug/GoogleTest commands executable-only and show warnings for non-runnable target types

## V0.3.3 2026-05-26
### Enhancements
Continue running remaining GTest cases after failures


## V0.3.2 2026-05-25
### Enhancements
* Support regex filters for Targets and GTests

## V0.3.1 2026-05-20

### Bug Fixes
* Fix the default debugger configuration


## V0.3.0 2026-05-19
### Enhancements
* GTests support source navigation and per-case debugging

## V0.2.2 2026-05-18
### Bug Fixes
* Fixed an issue where gtest executed the entire target test case when a filter was present.

## V0.2.1 2026-05-17
### New Feature
### Enhancements
Require explicit run action for GTest cases

### Bug Fixes

## V0.2.0 2026-05-15
### New Feature

### Enhancements
* Fixed `GTESTS` view

### Bug Fixes
* Fixed the issue of "error success notification after compilation interruption".
