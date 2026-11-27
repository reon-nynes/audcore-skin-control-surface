# Spacer interaction refinement

The spacer must read as a deliberate mixer control without taking over its blank area. Its main area continues to drag the Audcore window. A quiet, always-visible bottom grip identifies the reorder affordance and becomes stronger on hover, focus, and active drag.

Right-clicking a spacer opens a compact in-skin context menu that visually follows the native Audcore menu language rather than the larger settings popover. The menu contains Delete, mutually exclusive left/right alignment choices, and the six exact widths: 1/6, 1/5, 1/4, 1/3, 1/2, and 1 channel. Current alignment and width are visibly checked. The menu opens below the pointer when it fits, otherwise above it, and is clamped inside the app viewport. The toolbar Add spacer chooser remains an anchored popover.

Spacer dragging must cross the flexible boundary between left- and right-aligned channel groups in either direction. A group-boundary drop may change only `alignRight` even when the spacer's visible neighbor sequence is otherwise unchanged. The rendered insertion cue and committed result must identify the same canonical boundary. Tracks retain their native alignment and remain restricted to their own group.

The control-surface header keeps mode controls, Edit, Add button, and Layout. Columns and independent surface scale are removed from the header because the Layout popover already owns both values. Layout remains the sole editing surface for scale and column count.

Approach: extend the existing vanilla ES modules and CSS. Keep `planMixerItemDrop` as the canonical persistence planner, add a small viewport-placement helper for testable context-menu geometry, and preserve the existing project schema and host bridge. No new dependencies or host APIs are introduced.
