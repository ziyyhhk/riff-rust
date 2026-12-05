# Lyrics and Settings Performance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make loaded lyrics appear immediately after disabling fullscreen-only mode and remove measured settings stalls without changing the app's visual direction.

**Architecture:** Reuse the renderer's existing lyrics panel-state function through one exported synchronization helper. Make small renderer-only performance changes: no periodic visible GC, batched indicator geometry, and background-video suspension scoped to the settings modal.

**Tech Stack:** Vanilla JavaScript, CSS, Node `node:test`, Tauri/WebView2, agent-browser.

**Spec:** `docs/superpowers/specs/2026-12-04-lyrics-settings-performance-design.md`

## Global Constraints

- Keep upstream renderer structure and existing visual design.
- Do not change the intentional fullscreen-only preference default or silently reset user settings.
- Write each regression test first and watch it fail before editing production code.
- Do not claim fixed performance without before/after measurements from the same interaction path.
- Do not push or publish without separate user approval.

## Review Focus

- Lyrics loaded while fullscreen-only is enabled must appear when it is disabled without a network reload; live WebView check in Task 1.
- Tracks with no displayable lyric lines must retain the empty/credits state; source assertion and live state check in Task 1.
- Closing settings must resume a background video that was playing, without starting a previously paused video; source assertions and live check in Task 2.
- Hidden/blur memory cleanup must remain after removing periodic visible GC; source assertion in Task 2.
- Theme indicators must retain the correct geometry after batching reads and writes; live Theme/Interface switch check in Task 2.

---

### Task 1: Lyrics Panel State Repair

**Files:**
- Modify: `src/renderer/modules/lyrics.js`
- Modify: `src/renderer/modules/theme.js`
- Test: `test/lyrics-visibility.test.js`

**Interfaces:**
- Consumes: `state.lyricsLoaded`, `state.syncedLyrics`, `setRightPanelLyricsEmptySmooth(isEmpty)`, and the existing `#btn-lyrics-fullscreen-only` click handler.
- Produces: `window.syncRightPanelLyricsForCurrentTrack(): void`, which sets the empty state from the currently loaded lyric lines.

- [ ] **Step 1: Write the failing test**

Create `test/lyrics-visibility.test.js` using the existing source-test pattern. Assert that `lyrics.js` defines and exports `syncRightPanelLyricsForCurrentTrack`, that it checks for at least one non-gap line with non-empty text, and that the fullscreen-only click handler in `theme.js` calls `window.syncRightPanelLyricsForCurrentTrack()` after changing the preference.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/lyrics-visibility.test.js`
Expected: FAIL because the synchronization helper and toggle call do not exist.

- [ ] **Step 3: Implement the minimal panel synchronization**

In `lyrics.js`, add `syncRightPanelLyricsForCurrentTrack()` beside `setRightPanelLyricsEmptySmooth`. It must compute `hasLyrics` from `state.lyricsLoaded` and at least one non-gap lyric line with non-empty text, call `setRightPanelLyricsEmptySmooth(!hasLyrics)`, and export itself on `window`. Call this helper at the end of the fullscreen-only click handler in `theme.js`.

- [ ] **Step 4: Run focused and full tests**

Run: `node --test test/lyrics-visibility.test.js`, then `npm test`.
Expected: focused test passes; full suite has zero failures.

- [ ] **Step 5: Verify the original live reproduction**

In WebView2, load lyrics while fullscreen-only is on, then turn it off through `#btn-lyrics-fullscreen-only`. Assert without reloading that `state.syncedLyrics.length > 0`, `#right-panel` does not have `lyrics-empty`, and `#lyrics-container` computes to `display: block`. Toggle it back on and confirm the intentional fullscreen-only CSS still hides the inline section.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/modules/lyrics.js src/renderer/modules/theme.js test/lyrics-visibility.test.js docs/superpowers
git commit -m "fix lyrics visibility after fullscreen toggle"
```

### Task 2: Settings Stall Repair

**Files:**
- Modify: `src/renderer/modules/ui.js`
- Modify: `src/renderer/modules/theme.js`
- Modify: `src/renderer/modules/visualizer.js`
- Test: `test/settings-performance.test.js`

**Interfaces:**
- Consumes: `openSettingsModal`, `closeSettingsModal`, `syncAllThemeToggleIndicators`, `syncBgVideoPlayback`, and `triggerRendererMemoryTrim`.
- Produces: `window.syncBgVideoPlayback(): void`; `document.body.classList` contains `settings-open` only while the settings modal is open.

- [ ] **Step 1: Write the failing tests**

Create `test/settings-performance.test.js` with three tests:
1. Assert `visualizer.js` does not contain `setInterval(triggerRendererMemoryTrim` and still contains the blur listener that schedules memory trimming.
2. Assert `syncAllThemeToggleIndicators` creates a geometry collection before its write loop, using names `layouts` and `for (const entry of layouts)`.
3. Assert `syncBgVideoPlayback` is exported, its paused condition includes `settings-open`, and both settings open/close functions update the body class and invoke `window.syncBgVideoPlayback()`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/settings-performance.test.js`
Expected: all three tests FAIL for the named missing behavior.

- [ ] **Step 3: Remove periodic visible forced GC**

Delete only `setInterval(triggerRendererMemoryTrim, 30 * 1000)` from `visualizer.js`. Keep the window-blur cleanup and the existing hidden-window working-set behavior unchanged.

- [ ] **Step 4: Batch theme-indicator geometry**

Refactor `syncAllThemeToggleIndicators` to create indicators first, read all group/button rectangles into `layouts`, and only then write indicator opacity, transform, and width in `for (const entry of layouts)`. Preserve the existing selectors and geometry formula.

- [ ] **Step 5: Suspend background video while settings are open**

Export `syncBgVideoPlayback`. Add `document.body.classList.contains('settings-open')` to its paused condition. Add/remove `settings-open` in `openSettingsModal`/`closeSettingsModal` and call `window.syncBgVideoPlayback()` after each class change. Do not alter any other video playback state.

- [ ] **Step 6: Run focused and full tests**

Run: `node --test test/settings-performance.test.js`, then `npm test`.
Expected: all focused tests pass; full suite has zero failures.

- [ ] **Step 7: Re-run the live performance loop**

Using the same direct `showSettingsCategory('interface')` / `showSettingsCategory('theme')` two-frame loop, record at least four samples and confirm no forced-GC interval remains. Confirm the background video pauses on settings open and resumes on close, and the active theme indicator remains aligned. Compare against the captured 856 ms settings click and 230-1,140 ms category-switch baseline without claiming improvement if samples are inconclusive.

- [ ] **Step 8: Commit**

```bash
git add src/renderer/modules/ui.js src/renderer/modules/theme.js src/renderer/modules/visualizer.js test/settings-performance.test.js
git commit -m "reduce settings UI stalls"
```

### Task 3: Live Feature QA and Independent Bug Hunt

**Files:**
- No planned production edits. Any newly confirmed bug requires its own failing regression test and a minimal follow-up change.

**Interfaces:**
- Consumes: the assembled app from Tasks 1-2 and the existing `npm run assemble`, `npm test`, and agent-browser workflows.

- [ ] **Step 1: Assemble and launch the fixed renderer**

Run `npm run assemble`, launch the app with WebView2 CDP enabled, and confirm there are no renderer console errors.

- [ ] **Step 2: Exercise core features**

Check lyrics toggle/fullscreen, every settings category and settings search, theme/font controls, background-video pause/resume, search, library/create menu, playback controls, queue, local-file import presence, and karaoke open/close. Record each result and any unsupported backend feature honestly rather than treating known unported features as regressions.

- [ ] **Step 3: Dispatch an independent read-only bug hunt**

Ask a fresh subagent to inspect recent renderer/Tauri contracts for concrete bugs outside the modified paths. Require reproduction evidence and file:line citations; do not accept speculative findings.

- [ ] **Step 4: Fix only confirmed regressions**

For each newly reproduced bug, add a failing test, watch it fail, implement the smallest root-cause fix, and rerun the focused test plus `npm test`.

- [ ] **Step 5: Final verification and handoff**

Run `npm run assemble` and `npm test`; inspect `git diff --check` and `git status --short`. Report exact live checks, test counts, measured performance results, unresolved known limitations, and any bugs that could not be reproduced.
