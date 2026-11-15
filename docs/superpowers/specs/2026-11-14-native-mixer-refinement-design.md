# Native mixer refinement design

2026-11-14. Implements the user's detailed follow-up to1.4.2 and explicit shared-visibility decision.

Use one fixed overlay for drag cues, with no clone/preview rows or per-element generated-content indicators. Hovering never changes the layout. An occupied same-track insertion removes the old occurrence before insertion, keeping length and empty-cell count stable. Empty-slot drops remain direct moves. Native track/FX/send ordering still uses current UUID resolution, full guards and epoch leases. Suppress no-op boundary cues. Place send+ immediately before the first populated send, like the supplied native reference, using an existing empty cell; never separate it from that send with empty rows.

Spacers are surface-only objects saved in .audctl, anchored before a native channel UUID or at the end. Their widths are exactly1/6,1/4,1/3,1/2 or1 channel width. Configure/add/remove them in the existing Layout popup. Track visibility now follows audcore; the existing Tracks popup calls native setHidden. Old exported visibility is only a mirror and cannot override host state during import/recovery. Hidden is eligible for absolute channel operations and global recording.

Move application/menu/play/audio-rate/settings/file/layout controls into a left vertical sidebar, retaining reversible surface undo there. Tile editing moves into the control panel, with a direct columns-per-row field. Tile edit never changes mixer controls. Toggle tiles show a small state lamp and On/Off. Track title clicks open native channel settings directly; right clicks retain native context menus. Show actual native link-group labels. Render a local stroked REC mark with active/stopping states and the native recording context menu. Dot hover lightens its current enabled/disabled color. Send input displays/commits one decimal.

Handle recording_saved notifications with a localized saved-name notice, native reveal action, dismissal and six-second expiry. Keep native errors persistent. Do not start a microphone recording on the user's behalf to test the notice; exercise its documented event via the explicit preview and verify the registered native listener.
