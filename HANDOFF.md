# ROB RUN - AI Handoff

## Purpose

This document preserves the current conversation and project context so another AI can continue without needing prior chat history.

## Conversation log

### User request (2026-11-29)

The user asked (in Thai) for a Markdown file that records every question and completed action, so another AI model can resume the work after a model change.

## Work completed in this session

- Created this file: `HANDOFF.md`.
- No application source code, configuration, dependencies, database schema, or deployment settings were changed.
- No tests were run because the only requested deliverable was this documentation handoff.

### Follow-up feature work (2026-11-29)

- The Command Center planner was removed at the user's request to keep the interface simple.
- The former Roulette tab was removed on 2026-11-30 because it was not needed. Its UI, browser-local history code, and tab-routing references were removed; existing `rouletteHistory` data in a browser is no longer read by the app.
- Verified the inline planner JavaScript parses and ran `node --test --test-isolation=none tests/*.test.cjs`: 37 passed, 0 failed.

### Follow-up user request (2026-11-29)

Make the website accessible to other people/devices using a free deployment.

### Follow-up work completed

- Confirmed the project already contains a Docker-based Render Free Blueprint in `render.yaml`.
- Added `DEPLOY_FREE.md` with steps to deploy the public app using Render Free and Supabase Free.
- Linked the guide from `README.md`.
- Verified a local `node server.js` instance serves `/login.html` with HTTP 200.
- The next required action is account-specific: the user must connect their GitHub repository to Render and add their own Supabase URL and secret key in Render. Do not request or store these secrets in source control.

### Deployment troubleshooting (2026-11-29)

The deployed server reported `Database request failed (404)` during login, at the request to Supabase REST endpoint `app_users`. This indicates either the `public.app_users` table was not created in the selected Supabase project, or `SUPABASE_URL` was entered with `/rest/v1` already appended (the server appends that path itself). The required remediation is documented in `DEPLOY_FREE.md`; it must be performed by the user in their Supabase and Render dashboards.

After the user reported that the 404 persisted, `server.js` was updated to include the safe, truncated response body from Supabase in Render logs. The next deployment log will identify whether the endpoint URL is incorrect, the table is absent from the REST schema cache, or another Supabase configuration issue is responsible. No secrets are included in this additional error message.

The detailed response was `42501 permission denied for table app_users` and explicitly named the missing `service_role` grant. `supabase/schema.sql` now grants `select`, `insert`, and `update` on `public.app_users` to `service_role` only; this matches the server's database operations and keeps browser roles unprivileged. The user must run the updated schema SQL in their Supabase SQL Editor, then retry registration/login.

## Current task status

### Deferred full-system implementation (2026-11-30)

- The user approved the proposed improvements as a future, single implementation batch, but explicitly requested no system/code changes now.
- The complete scope and order of work are in `TKPTS_IMPLEMENTATION_PLAN.md`.
- The exact trigger is the user command `tkpts`. On that command, implement all items in that plan, first checking the then-current working tree and preserving unrelated work.

### Stability and Live scanner follow-up (2026-11-30)

- Fast Live now samples at 5 thumbnail checks/second, requires 400 ms of stable video, and enforces a 750 ms minimum scan interval. This favors complete, stable inventory frames over scanning transient UI animation.
- A Live scan result is accepted only when it belongs to the active capture generation and its thumbnail still matches the latest frame. Stopping/restarting Live or changing the inventory cannot repaint an old annotated result.
- Added regression coverage for fast stillness, cooldown, motion reset, and stale-result rejection.
- Verified `node --test --test-isolation=none tests/*.test.cjs`: 38 passed, 0 failed. Scanner numeric parity tests still preserve every tested result score and ranking. Browser-native canvas integration remains for an unrestricted Chrome environment.

### Scanner workflow follow-up (2026-11-30)

- Removed the Roulette tab at the user's request, including its UI, routing, and unused browser-local history code.
- Added a scanner review filter that shows only uncertain recognition rows, while retaining the existing correction dropdown and correction-report flow.
- Replaced the review-filter toggle with an explicit three-way selector: all results, uncertain results only, or Collection results only. Added regression coverage for each filter condition.
- The Collection-only scanner filter includes uncertain rows whose alternative candidates include a Collection item. The summary now states the active filter and visible-row count.
- Fixed contrast for search fields, selects, options, and placeholders in the Collection and Valuables tabs for both explicit and system dark themes.
- Added a scan-quality status: normal results are marked as within the expected range; uncertain matches and unusual grid sizes request review.
- Live mode now has a lock/unlock control to keep the latest annotated result visible. After the first accepted Live scan, it reports item-count changes as `+added / -removed`.
- Verified `node --test --test-isolation=none tests/*.test.cjs`: 39 passed, 0 failed.

**Complete:** The requested AI-continuation document has been added.

There are no other user requirements, bugs, or implementation tasks recorded in the conversation available to this AI.

## Project snapshot

- Project: `ROB RUN Assistant`
- Local run command: `node server.js`
- Local URL: `http://127.0.0.1:3000/login.html`
- Main server: `server.js`
- Main frontend pages: `login.html`, `admin.html`, `robrun_planner.html`
- Database/deployment reference: `supabase/schema.sql`, `render.yaml`, `Dockerfile`
- Further setup and deployment instructions: `README.md`

## Important environment note

Git reported a *dubious ownership* warning for this working directory. Before running Git commands, the next AI may need to request permission to run:

```powershell
git config --global --add safe.directory C:/Users/thank/OneDrive/Desktop/Robrun1-master
```

Only do this if the user authorizes changing global Git configuration.

## Guidance for the next AI

1. Read this file and `README.md` first.
2. Treat `HANDOFF.md` as the sole record of this conversation unless the user supplies additional history.
3. Inspect the current working tree before making changes; preserve any unrelated user edits.
4. After future work, update this file with the new request, changes, checks run, and remaining work.
