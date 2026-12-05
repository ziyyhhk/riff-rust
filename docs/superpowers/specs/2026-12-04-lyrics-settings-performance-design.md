# Lyrics and Settings Performance Design

## Intent

Restore visible lyrics when the user disables fullscreen-only lyrics, and remove measured settings stalls without changing Riff Rust's visual identity. Verify fixes in the real WebView2 app and use focused subagents for implementation review and additional bug discovery.

## Evidence

- The running app loaded 44 lyric lines while `#lyrics-container` remained `display: none`. Turning fullscreen-only off left `lyrics-empty` set; reloading lyrics cleared it and restored the panel.
- A settings click measured 856 ms. Category switches measured roughly 230-1,140 ms, with forced style/layout in `syncAllThemeToggleIndicators`.
- `window.gc()` took 108 ms in one direct measurement, and forced-GC long tasks recurred on the existing 30-second interval.
- The settings modal has about 3,023 descendants and sits over an active full-window video with a large backdrop blur.

## Approach

Use the approved root-cause repair:

1. Export the existing panel-state helper and call it when the fullscreen-only setting changes, so already-loaded lyrics immediately update the panel without a network reload.
2. Remove periodic forced GC while visible; retain hidden/blur memory cleanup.
3. Batch theme-indicator layout reads before style writes and limit work to relevant groups.
4. Measure the remaining settings paint cost with one variable changed at a time. Only scope video/blur reduction to the open settings surface if the measurement supports it.
5. Add failing regression checks before each production edit, then run the full suite and live WebView interaction checks. Retry focused subagent reviews and an independent feature bug hunt when provider capacity allows.

## Alternatives

- Minimal lyrics + GC only: smaller, but leaves settings lag likely unresolved.
- Global visual reduction: simpler, but unnecessarily removes effects outside the slow settings surface.

## Constraints

- Keep upstream renderer structure and existing visual design.
- Do not change the intentional fullscreen-only preference default or silently reset user settings.
- Do not claim fixed performance without before/after measurements from the same interaction path.
- Do not bundle unrelated feature rewrites with these fixes.
