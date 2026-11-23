# Faster scanning with unchanged matching

The user prioritizes both speed and accuracy and authorized implementing the previously discussed approach using Superpowers.

## Approach

Keep all existing reference candidates, scale/offset trials, grid detection, confidence thresholds and scoring arithmetic. Prepare the query's blurred image, background and foreground mask once per footprint instead of once per shortlisted reference. Cache at most 256 match results, checking every normalized RGBA byte, footprint dimensions and rarity before reuse. Continue detecting the grid and occupancy on every analysis, so changed layouts never inherit stale rectangles.

Add a fast Live mode (target 5 thumbnail checks per second, minimum 750 ms between scans, 400 ms of stable frames). Preserve the existing eco/normal modes and their resource limits. Fast mode limits additional adaptive cooldown to 1 second; it still permits only one analysis at a time. Select fast by default for new users; preserve saved preferences. Mode changes update track constraints, fallback polling, and the cooldown policy immediately.

Alternatives considered: reducing candidates or image resolution risks accuracy; a Worker improves responsiveness but does not by itself reduce computation and adds an offline loading boundary. Neither is needed for this change.

## Verification

Freeze the original scanner as a test fixture. Compare IDs, rankings, scores, margins, grid rectangles and confidence inputs against it in real Chrome canvas tests with actual bundled icons and deterministic synthetic inventories. Test unchanged-image reuse, changed pixels, moved/resized grids, rarity, all supported footprints and cache capacity. Exercise Live gates against moving/stable frames, cooldown, forced scans and unchanged screens. Benchmark original/new code under the same browser conditions.

There are no real gameplay screenshots in the workspace. Synthetic parity establishes unchanged behavior on tested inputs, not real-world recognition accuracy. Report that limitation.
