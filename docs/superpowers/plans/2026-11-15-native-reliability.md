# Native reliability implementation

Execute Native in current feature branch, basefd57621. Spec: ../specs/2026-11-15-native-reliability-design.md.

## Task 1: State and send identity

- [x] Reproduce null channel UUID then stable snapshot, throwing subscriber resync storm, missing send IDs and slot validation, current/existing destination no-op.
- [x] Implement safe normalization, reconciliation and replacement; preserve macro identity guard behavior. Full unit tests and commit.

## Task 2: Files, notices and native controls

- [x] RED→GREEN tests for save picker/cancel/failure, actual level notification shape, filled/hollow center, remaining blank drag areas, Tracks placement and hide action, transport after native mutations.
- [x] Implement picker, notifications, drag hit testing and shell controls. Browser regression groups and commit.

## Task 3: Native acceptance and delivery

- [x] Package1.7.0, verify archive/source/imports. Actual add-channel, unkeyed replacement and silent-channel recording notification; preserve current native state and surface; verify picker/hide behavior.
- [x] One fresh whole-change review and one regression-tested fix pass; record real evidence/limitations and commit.

Review focus: missing versus duplicated identities; fallback send keys cannot enable macro replay or bind to hardware on file recovery; destination duplicates/current selection; partial selector errors and expected guard freshness; UI listener errors cannot request resync; actual notice level/expiry; user activation before save picker; cancelled/failed export cannot corrupt source/recovery; empty-space gutters at every scale; hide versus quit and transport state authority.
