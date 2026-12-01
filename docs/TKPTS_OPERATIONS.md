# TKPTS deployment and recovery

Apply supabase/schema.sql for a fresh database and supabase/tkpts.sql before deploying the new server. The server associates signed-in app accounts with each progress and feedback row. The tables grant access to the server role and enable RLS. Keep the Supabase secret and AUTH_SECRET only in the server environment.

Use /api/health for process liveness and /api/ready for database readiness. A readiness failure after deploy can indicate a missing migration, incorrect server credentials, or a database outage. Check Render logs using the X-Request-ID and review the Supabase project status. Check the GitHub Actions regression, canvas, and restore jobs before deploying.

## Backup and restore

Create an encrypted custom-format dump with pg_dump -Fc using a direct or session connection and credentials supplied outside the command line. Include app_users, planner_progress, scanner_feedback and admin_audit. Store it in access-controlled backup storage. Restore first into an isolated Supabase staging project with pg_restore --exit-on-error. Verify row counts, login and admin access, private feedback, restored Collection progress, and /api/ready. The CI restore job rehearses the table dump and restore on disposable Postgres. Record a separate staging restore before releasing to production.

Choose a retention period for image reports and audit events before collecting production data. Schedule a privileged maintenance task to remove expired images from the tile field and remove audit events older than the approved period. Align backup retention with that policy. Audit entries in the current implementation record admin attempts before applying changes.

## Catalog and scanner fixtures

Build 26615022, dataset 26615022.1, extracted the full planner catalog from HTML. planner-data.js contains the version metadata plus item IDs and prices, buildings, fill definitions, barter recipes and Collection tiers. Update the build, source date and dataset version with each catalog update. Preserve Collection set and item ordering because saved progress uses positional keys. Run the dataset and image checks and document changed IDs, prices, and recipes here with the new version.

Add only consented screenshots to tests/fixtures and record consent separately. Each game-images.json entry has file, consent (true), expected (array of item ID and pixel x, y, w, h rectangles), plus capture metadata for build, resolution, scale, language, theme, screen, blur and motion. For motion, include ordered frames as individual fixtures. Run the Chrome job and review the JSON artifact, which lists detection and match metrics for supplied screenshots. The initial manifest contains no real images. Use realFixtureCount to check coverage and rankedConfusions to identify frequent substitutions before making threshold or reference-icon changes.

## Sync behavior

Updates use one revision per setting. When revisions diverge, open the conflict panel to select the local or cloud value for each differing Collection or checklist checkbox. Other settings resolve as a whole. Save each setting separately. If the cloud changes again before the selected values sync, the revision check requests another resolution. The first eligible account on a browser can import existing values for settings with no local or cloud copy. Keep an exported backup before changing browsers or clearing site storage.
