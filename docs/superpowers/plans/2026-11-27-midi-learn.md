# MIDI Learn implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement the tasks below. Check off each step after verifying its result.

**Goal** — Learn one hardware control and any number of touched controls in the skin, with editable ranges and explicit consent when another hardware control already manages a target.

**Architecture** — One Web MIDI input service delivers ordered samples to either an in-memory learning session or the playback dispatcher. The project owns mappings, the machine owns enabled port IDs, and the mixer and surface supply stable target identities at their existing gesture handlers.

**Tech stack** — Audcore 4405 packaged WebView2, browser JavaScript modules, the existing project codec and executor, Node's test runner and the Playwright QA harness.

**Spec** — [Approved MIDI Learn design](../specs/2026-11-27-midi-learn-design.md).

## Global constraints

- Receive ordinary absolute CC and note input. Store port ID, channel, message family and controller/note number. Keep the current value out of identity.
- MIDI Learn is selection-only, keeps all unique touched targets, and replaces the candidate source on every eligible input. Keep page/channel navigation available.
- Default numeric endpoints are each target's supported minimum and maximum. Button spans default to 0–100%, with a decision point halfway through that span. Allow per-target editing and reversal.
- Confirm new direct overlaps before changing the project. Each incoming switch value is authoritative in receipt order. Surface buttons fire on independent upward crossings.
- Use stable host/project identities and existing document and lifecycle guards. Loading a project, reconnecting a port or closing setup must produce zero audio writes by itself.

## Review focus

1. An empty device list is distinguishable from denied access and from a port that opened but delivered no events (tasks 1–2).
2. A disconnected port coming back with the same name and a different ID stays unassigned (task 2).
3. An asynchronous write or button trigger queued for an old project cannot act on its replacement (task 4).
4. Rapid interleaving of two sources preserves arrival order, including a repeated value from the first source (task 4).
5. Learning over a fader, a linked switch or a surface button consumes the entire gesture, including the later click (task 6).

---

### Task 1 — Prove receipt inside the packaged host

**Files** — Extend `tools/host-probe/index.html` and `tools/host-probe/main.mjs`. Record the result in `docs/verification/midi-input.md`.

**Interface** — A user-initiated **Check MIDI input** action reports secure-context status, API presence, permission request result, enumerated inputs, selected port/open status and the first received message bytes. Its disposer closes its listener and port.

- [x] Run the current probe in an isolated copy of the supplied Audcore build. Verify it cannot yet report a MIDI event.
- [x] Add the action using `navigator.requestMIDIAccess({sysex:false})`, `access.inputs` and a `midimessage` listener attached to the selected port. Show exceptions with their actual names. Use the normal permission interaction.
- [ ] In packaged Audcore select a physical or virtual input, move a hardware fader or send a known CC from the virtual source. Verify the probe identifies the port and receives the expected status, controller number and value. A synthetic DOM event cannot establish this.
- [x] Record build, origin, stages reached and observed bytes or exact failure. No available input leaves receipt unverified. If host support fails, report that finding before proposing native-host work. Commit the probe and evidence.

### Task 2 — Manage ports and decode input

**Files** — Create `control-surface/midi/inputs.mjs` and `tests/midi-inputs.test.mjs`.

**Interfaces** — `decodeMidi(portId, bytes)` returns `null` or `{source:{portId,channel,family,number},value}` using channels 1–16, families `cc` and `note`, and values 0–127. `createMidiInputs({requestAccess,preferences,onSample,onPorts,onDisconnect})` exposes `connect(), setEnabled(portId, enabled), dispose()`. Inject a Storage-compatible preference store and a Web MIDI access requester.

- [x] Write decoder tests including `assert.deepEqual(decodeMidi("p",[0xb1,7,64]),{source:{portId:"p",channel:2,family:"cc",number:7},value:64})`. Assert Note Off with nonzero release velocity and Note On with zero velocity yield the same note source and zero. Ignore clock, active sensing, unsupported and incomplete messages.
- [x] With fake ports and deferred open promises, verify permission denial, empty inputs, disable during open, same-ID reconnect, same-name/different-ID replacement, single listener after repeated updates, and no samples after disposal. Run `node --test tests/midi-inputs.test.mjs` and observe the missing module.
- [x] Implement the service with local preference key `audctl.midi.enabledInputIds`. Expose available, enabled, disconnected and open-error status to the UI. Report disconnected or disabled sources to playback for edge-state reset. Return events only from currently enabled open ports.
- [x] Repeat the focused test until it passes and commit.

### Task 3 — Represent targets, ranges and stored mappings

**Files** — Create `control-surface/midi/mappings.mjs` and `tests/midi-mappings.test.mjs`. Update `control-surface/project/model.mjs` and `control-surface/project/codec.mjs`. Extend `tests/embedded-project.test.mjs`.

**Interfaces** — A project has `midiMappings: [{source,targets}]`. A target has `ref` and `range`. Refs identify a mixer operation by its existing stable operation fields, or a surface button by button ID. Tag ranges as continuous (output endpoints) or switch/action (input endpoints and decision percentage within the span). `sourceKey(source)`, `targetKey(ref)`, `defaultRange(ref,state)` and `mapValue(range,value)` serve learning and playback. The mapped result is a numeric value or an active-side boolean.

- [x] Test default/reversed gain and send ranges, gain-limit maximum 0 dB, valid target step rounding, bounds for exposed parameters, and button boundaries. For a 20–80% span and a 25% decision point, raw 44 is inactive and 45 active. For the reversed 80–20% span the transition occurs at 65% in the opposite direction. Preserve exact valid endpoints.
- [x] Test project creation, older documents without mappings, embedded and file round trips, invalid source fields, nonfinite values, zero-width button spans, duplicate targets under one source, and a valid shared target under two sources. Preserve unavailable stable refs so a missing target is visible. Run `node --test tests/midi-mappings.test.mjs tests/embedded-project.test.mjs` to see missing behavior.
- [x] Implement mappings and validation. Use `operations/identity.mjs`, `operations/catalog.mjs`, actual parameter metadata and `mixer/strip-layout.mjs` for identity and bounds. For switch-style controls with numeric host values (e.g. phase invert), encode their real inactive/active values rather than writing booleans to numeric setters. Follow the codec's existing limits and v1/v2 normalization.
- [x] Repeat the focused tests, add `tests/project.test.mjs` and `tests/project-storage.test.mjs`, and commit when green.

### Task 4 — Dispatch live samples in order

**Files** — Create `control-surface/midi/playback.mjs` and `tests/midi-playback.test.mjs`. Wire direct operation writes and button activation in `control-surface/main.mjs` using the existing guarded operation path and `executor.press(buttonId)`.

**Interface** — `createMidiPlayback({getMappings,writeTarget,pressButton,isAvailable,onError})` exposes `receive(sample), forgetPort(portId), reset()`. Pass a current-generation guard into delayed operations. Reset invalidates pending work and edges. A direct mixer write bypasses link gesture dispatch.

- [x] Use a delayed fake host and two sources to assert `assert.deepEqual(writes,[true,false,true])` for A-high, B-low, A-high. Verify final host state with a delayed first write. For one shared action button assert independent first presses, rearm only below threshold, and preserved trigger order. Verify one removed target cannot prevent another target in the mapping from running.
- [x] Queue work, replace the project before it dispatches, assert zero writes to the replacement. Test re-enable/reconnect, which should produce no action until an actual message arrives. Run `node --test tests/midi-playback.test.mjs` and observe the expected failure.
- [x] Compute values and update edge state in arrival order. Serialize conflicting writes to a direct target and deliver button activations in order through the normal executor. Resolve refs against current host state just before dispatch. Retain existing blockers and cancellation. Never suppress a switch write on the basis of a value last sent by the same source.
- [x] Run the focused tests plus `node --test tests/execution.test.mjs tests/link-groups.test.mjs` and commit.

### Task 5 — Build the learning session and overlap decision

**Files** — Create `control-surface/midi/learn.mjs` and `tests/midi-learn.test.mjs`.

**Interface** — `createMidiLearn({getProject,editProject,getState})` exposes `start(), sample(sample), touch(ref), stop(), confirm(), back(), removeTarget(ref), discard()` and a read-only session snapshot for rendering. `stop()` ends input capture. It reports incomplete, saved, or awaiting confirmation with the incoming source, existing sources and shared target refs. Back retains the editable draft.

- [x] Test touch-before-source, source-before-touch, repeated touches and latest-source replacement. Assert an incomplete session adds zero entries. Relearning an existing source must preserve edited ranges and deduplicate existing targets.
- [x] Test one modal decision covering two overlapping targets. Before confirm, assert the project is unchanged. After Back remove one target, recheck the remaining overlap, then confirm. Assert both sources survive, exactly one project edit occurs and subsequent range edits need no warning.
- [x] Run `node --test tests/midi-learn.test.mjs` to see the missing behavior. Implement the session using the task 3 keys and a single project edit for each completed mapping. Recheck overlaps against the current project before commit and invalidate a draft on replacement.
- [x] Repeat the focused tests and commit.

### Task 6 — Connect gestures, toolbar, editor and packaged verification

**Files** — Create `control-surface/midi/view.mjs` and `tools/verify-midi-learn.py`. Update `control-surface/ui/shell.mjs`, `control-surface/ui/i18n.mjs`, `control-surface/style.css`, `control-surface/mixer/view.mjs`, `control-surface/panel/view.mjs`, and `control-surface/main.mjs`. Extend task 1's verification record.

**Interfaces** — Give the mixer and surface a `captureMidiTouch(ref): boolean` callback. True consumes a learnable gesture before it can write, dispatch a link, begin a drag/edit, or activate a surface button. Mount the setup view beside Track Visibility. Main routes samples exclusively to learning or playback and owns subscriptions across project and window transitions.

- [x] Build a preview exercise using a test-injected fake Web MIDI input in Playwright. Run the preview with `node tools/serve-preview.mjs` and `python tools/verify-midi-learn.py` in a second terminal. Initially the **MIDI** control is missing.
- [x] Add device status and per-input enablement, mapping selection, editable numeric endpoints and button range/decision point, unavailable-target status, and target or mapping removal. Localize copy in the existing three languages. During capture show only the compact strip with latest source, unique touch count and **Stop Learning**. In the grouped warning show **Add anyway** and **Back to mapping** with keyboard focus restored to the editor.
- [x] Connect actual mixer fader, send, switch and exposed parameter controls and surface buttons across pages. Consume click, pointer, keyboard or drag continuations as appropriate. Keep channel/page navigation working. Ignore automated changes during capture. Reset transient playback state on entering learning, project replacement, loss of host readiness and teardown.
- [x] Exercise the complete preview flow. Assert zero audio writes during capture of linked and unlinked controls, reachable navigation at narrow width, latest-source replacement, editable/reversed ranges, Back/confirm, mixed numeric and button playback, mapping deletion and round trips. Verify an ordinary mixer or surface gesture still works after stopping. Check **gain → send → surface button** in one mapping across a page switch.
- [ ] Run `npm test` and `npm run package:skin`. Load that package into the isolated Audcore copy used in task 1. Exercise two independently identifiable controls on one target and one control driving two targets. Record observed order, actual endpoint values, warning behavior, save/reopen and reconnect. Distinguish preview and packaged observations in the record. Commit the integration after the checks.

Packaged MIDI receipt and packaged hardware playback are blocked by the host permission result. See [verification](../../verification/midi-input.md).
