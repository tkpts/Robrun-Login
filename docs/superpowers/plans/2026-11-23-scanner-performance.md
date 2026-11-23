# Scanner Performance Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Reduce duplicate matching work and Live latency without changing recognition decisions.

**Architecture:** Existing offline browser JavaScript and canvas. Share immutable query preprocessing, bound an exact-byte match cache, and add a fast Live preset with time-based stillness.

**Tech Stack:** JavaScript, Chrome headless, Node built-in test/assert/process APIs; no installed dependencies.

**Spec:** ../specs/2026-11-23-scanner-performance-design.md

## Global Constraints

- Preserve all candidates, trials, scoring formulas, rarity penalties and confidence thresholds.
- Cache capacity 256; a hit requires dimensions, rarity and identical RGBA bytes.
- Fast Live: 5 checks/sec, 750 ms minimum cooldown, 400 ms stable frames, maximum 1000 ms adaptive cooldown.
- Preserve offline file loading and existing eco/normal behavior.

## Review Focus

- Small pixel changes and rarity changes must never reuse stale match scores.
- Grid movement/resizing must return fresh coordinates even if normalized icons match.
- Concurrent first analyses must not observe a partially loaded reference set.
- Cache misses/eviction must preserve candidate ordering and exact numerical results.
- Moving screens, mode changes and manual force must keep appropriate Live gating.

### Task 1: Matching performance and parity

**Files:** scanner.js; tests/fixtures/scanner-baseline.js; tests/scanner-browser.html; tests/scanner-browser.js; tests/run-browser-tests.cjs

**Interfaces:** Preserve RRScan.analyze(src, items) and debugCell. Test helpers expose private matching functions by instrumenting source only in the test browser.

- [x] Freeze original scanner, build Chrome runner and deterministic inventory fixtures.
- [x] Run baseline comparisons and demonstrate repeated matches still perform expensive scoring before optimization.
- [x] Share query preprocessing, add exact-byte cache, and publish references only once loading is complete.
- [x] Compare numeric matching outputs against baseline; verify changed input, dimensions, rarity and bounded cache; benchmark changed/repeated queries with warm reference buffers. Browser integration remains unexecuted due environment restrictions, as recorded below.

### Task 2: Responsive Live mode

**Files:** robrun_planner.html; tests/live-gate.test.cjs

**Interfaces:** Extend LIVE_CFG with fast; retain liveWant(S,dPrev,dScan,now,cfg). Use elapsed stable time for fast only.

- [x] Write/run failing tests for fast timing, motion, unchanged frames, force, backoff and legacy modes.
- [x] Add fast preset and selector, apply bounded adaptive cooldown, retain one-scan guard.
- [x] Run all Node tests and syntax checks. Attempt browser execution and record the process restriction.

### Task 3: Review and report

- [x] Request an independent review of final files and fix material findings with regression tests.
- [x] Rerun affected checks and record measured results and limits.

## Execution ledger

- Ruling: Work in the existing directory with the frozen baseline as comparison; this directory has no Git metadata, so worktree/commit helpers cannot operate. No Git repository will be initialized.
- Ruling: The user's latest request authorizes implementing the already proposed optimization. Execute inline without another approval round.
- Task 1: complete. Original numeric tests failed on 25 duplicate preparations and repeat scoring; optimized matcher passes exact parity for all nine 1–3 cell footprints, six/25 candidate paths, a one-byte change, rarity, a verified FNV collision and 256-entry eviction. Concurrent loading regression fails against frozen baseline and passes against the new scanner.
- Task 2: complete. Initial Live tests failed on the missing fast preset. Independent review found storage initialization and stale adaptive cooldown; regression tests reproduced both and now pass. Also fixed fallback video polling on mode changes, with a failing-then-passing test.
- Ruling: Chrome is installed but cannot launch in this sandbox. Node subprocess spawning returns EPERM; direct Chrome exits with Windows access-denied errors in its Mojo/crashpad initialization. No permission escalation was attempted. Native canvas and real gameplay validation are explicitly unverified; keep the browser harness for an unrestricted environment.
- Ruling: Numeric benchmarks run in isolated function closures, without VM global proxy overhead; this reflects normal JavaScript arithmetic more closely. Early VM timing measurements are discarded. Corrected fixture buffer rounding to the original Uint8ClampedArray semantics.
- Final review: independent reviewer /root/review_scanner_performance. No critical findings. Important initialization and mode-transition findings fixed with regression tests; final suite 31/31 and syntax checks passed.
- Final: minor (deferred): A replaced FNV collision retains the previous key's LRU position. Full-byte checks preserve correctness; only rare hit rate is affected.
- Final: minor (deferred): Fast capture permits up to six delivered frames per second, consistent with the existing capture tolerance. Five checks/sec is a target; the 400 ms stillness requirement remains time-based.
- Final: minor (deferred): During the 400 ms settling window, the existing status label can briefly report an unchanged screen although a changed frame is pending. Scan gating itself is correct.
- Final verification: `node --test --test-isolation=none tests/*.test.cjs` → 31 passed, 0 failed. `node --check` for scanner.js and browser harness scripts, plus parsing the HTML application script with vm.Script → passed.
- Latest numeric benchmark medians: repeated query 8.569 → 0.192 ms; changed queries 8.534 → 8.712 ms. These are matching-only fixtures after crop/decode with warm reference buffers. Repeated input improves substantially; no changed-input speedup is established. They do not measure capture, decoding, grid detection, rendering or gameplay accuracy.
