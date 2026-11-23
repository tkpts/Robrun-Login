# Scanner checks

Run the dependency-free regression suite with Node 24:

```powershell
node --test --test-isolation=none tests/*.test.cjs
```

The numeric suite executes the actual old/new matching algorithms after the native canvas crop boundary, using deterministic RGBA queries and reference buffers. It compares exact scores and alternate ordering for all nine supported footprints and both shortlist sizes; it checks query preprocessing counts, reuse, changed pixels, rarity, a verified hash collision and cache eviction. Separate tests cover complete reference publication under concurrent loading and the Live control gates.

The original scanner is frozen in `fixtures/scanner-baseline.js`; do not update it when changing the current matcher. Browser test instrumentation and private-function access exist only in test code.

Optional native Chrome canvas integration:

```powershell
node tests/run-browser-tests.cjs
```

The runner uses Chrome's debugging pipe and an isolated temporary profile. It defaults to the standard Windows installation path; set `CHROME_PATH` to another executable if needed. It exercises actual bundled icon decoding and synthetic inventory canvases, including grid movement and resize. **This browser suite has not been executed successfully in the Codex sandbox**: subprocess spawning returns EPERM, and a direct Chrome launch fails with access denied. The test page and fixtures still require validation in an unrestricted environment.

Numeric timings are matching-only medians with reference buffers already prepared. They exclude screen capture, image decoding, grid detection and UI rendering. There are no labeled gameplay screenshots here, so the tests cannot establish real-world recognition accuracy.
