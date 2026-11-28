# MIDI input and MIDI Learn for the Audcore skin

## Intent

A performer can assign a physical fader to several mixer or control-surface items in one pass. The first movement after setup should work with the full range of each target. More than one physical control may drive the same target, with an explicit warning when the overlap is introduced.

## Approaches

The selected approach puts MIDI beside Track Visibility in the top toolbar. A panel provides device setup and the mapping list. During learning the panel collapses to a small strip and leaves the mixer and control surface accessible. This keeps the common case short because the default ranges already work.

The other approach kept the mapping editor open beside the mixer so the performer could edit ranges as each target appeared. It consumed mixer space during every learn session.

## Device setup and feasibility

List available input ports, let the user enable or disable each one, and show disconnection and permission status. The proposed input path is Web MIDI in the packaged Audcore WebView. The local skin bridge documentation exposes no MIDI subscription. A secure origin and MIDI permission are required. The first implementation milestone is to establish whether the packaged host can grant access, enumerate a physical or virtual input and receive a message. A browser-only test cannot establish host support. If this fails, report the specific failure before planning a change to the native host. [Web MIDI specification](https://www.w3.org/TR/webmidi/)

The proposed first inputs are ordinary absolute control-change messages and notes. Identify a source by input port, MIDI channel, message family, and controller or note number. The changing value drives the mapping. Note release, including Note On with zero velocity, provides zero for that note. Ignore clock, active sensing, and other unsupported messages during learning and playback. Relative encoders, paired high-resolution messages and MIDI output are outside the proposed first release.

## Learn and edit

1. Choose MIDI Learn. Show the latest eligible source, number of targets and Stop Learning in the strip. A new eligible source replaces the previous one, retaining all touched targets. Input and target capture can occur in either order.
2. Touch channel buttons, faders, adjustable parameters exposed on the mixer, or buttons on any control-surface page. Each distinct control appears once. Proposed behavior during learning is selection only. Suppress the normal action of a learned touch and pause existing MIDI mappings during this session so setup can happen during a mix. Navigation to another page or channel stays available. Only deliberate skin touches add targets. Indirect changes from links, macros or host updates do not.
3. Stop Learning ends capture and returns to the mapping list with the new entry selected. Commit a complete entry after any overlap confirmation. An incomplete session gives a specific empty-source or empty-target message and adds no entry. Opening a different project cancels a draft. A mapping's source need only be learned once. Learning the same source again proposes adding any new targets to its existing entry, preserving existing settings.
4. The list supports inspecting a source and its targets, changing settings, removing individual targets, and deleting mappings. Persist mappings with the surface project through the existing embedded and exported project paths. Older documents start with an empty list. Remember enabled inputs on the local machine. A missing port or target is visibly unavailable until resolved. Never substitute another port or target by name alone.

## Values and triggers

For a continuous target, map the source minimum and maximum linearly to the target's minimum and maximum in its control units. Initialize these from the target's supported bounds and honor its valid steps. For example, a single CC can drive gain from −60 to +12 dB and a send from −60 to +6 dB. Each target has independently editable endpoints, including reversed endpoints.

For buttons, expose the active input range and a decision point for each target. Proposed units are percentages of fader travel. Default the range to 0–100% and the decision point to 50% of that span. Clamp outside the span. A reversed span reverses the active side. Channel switches emit an explicit off/on value on each incoming message, using on at or above the decision point. A control-surface action button activates once on entering the active side and rearms below it. Track this edge independently for every source and target. The proposed first active sample after enabling a mapping counts as an entry, so the first pad press works. Silence, setup completion and reconnect alone send no values. A surface toggle button uses its existing button activation behavior on the same edge.

Store channel, send, effect/parameter and surface-button targets by their existing stable identities. Activate a surface button through its usual action path so later edits to that button take effect. Expose only targets with an identifiable operation or surface-button ID. Arbitrary controls inside third-party plug-in windows are outside the first release.

Proposed interaction with existing skin link groups: a MIDI mapping to a channel switch writes the specified switch directly. This keeps a stream of above-threshold samples from repeatedly starting the group's programmed sequence. A learned surface button still executes the actions programmed on that button. The overlap warning describes the explicitly learned targets.

## Shared targets

Before committing a newly shared target, show a modal listing the target, the existing source or sources and the incoming source. Explain that both stay active and the most recent value sent to the target takes effect. Confirm with **Add anyway** or choose **Back to mapping**. Back retains the draft for removing a conflict or discarding the draft. Group all new overlaps from one learn session into one confirmation. Compare direct target identities, including a surface button's own ID. Touching the same target twice under the same source and editing an already confirmed range require no warning.

After confirmation, process messages in received order. Each mapping computes its own value using its own range and decision point. If A sends Mute on, B sends off, and A sends a second sample above its threshold, the result is on again. A cached value from A must never suppress that third write. For action buttons each source retains its own trigger/rearm state and can fire the same button independently. Writes to a shared target must preserve arrival order even when the host responds asynchronously.

## Verification and implementation discretion

Use two distinguishable sources and one shared target to verify confirm, back, and interleaved writes. Verify latest-source replacement with targets retained, multi-target scaling and reversal, adjustable button thresholds, repeated values after another source writes, and reconnect without a spontaneous action. Check project round trips and missing devices or targets. Verify the toolbar strip leaves mixer controls and surface pages reachable in the packaged skin.

The compact flow, automatic ranges, adjustable decision points and shared-target policy are user choices. The supported first-release message families, selection-only learning, threshold units, overlap-modal timing, storage split, and toggle-button treatment are proposed defaults for review. Exact layout, module boundaries, event queue implementation and localization follow the existing skin conventions.
