# Frontend deployment

Open a pull request targeting `main` to run the tests, lint and production build without access to Google Cloud. A push to `main` runs the same checks and then publishes **only** the frontend. View [deployment runs](https://github.com/harveywux/resume_front/actions/workflows/deploy-frontend.yml).

- To retry the current version, select **Run workflow → main**. To undo a successful release, revert its commit on `main`. A superseded run cannot intentionally select an old SHA for deployment.
- If a push event is missed, `check-deployment.yml` checks the tip of main every 20 minutes and dispatches the same deployment only when no run exists. GitHub may delay scheduled runs. Failed, cancelled and explicitly skipped commits are not retried by this check.
- The build uses `npm ci` and `npm run build:deploy` in `resume-frontend/`. It stages public files without copying local environment files. Only `build/` is packaged. Keep `/api/` same-origin; changing the public origin also requires updating Nginx, TLS, deployment checks and the frontend origin test.
- The production job receives a short-lived GitHub OIDC identity and connects through IAP with an expiring OS Login key. Its SSH login can only send a frontend archive to the VM release helper. No long-lived SSH key, service account JSON or application secrets belong in GitHub.
- The VM checks the archive, switches the static directory atomically, verifies the served HTML and main JS, and restores the previous version on activation failure. No API restart or database changes occur. The host-side helper is maintained in [resume_back/ops/gcp](https://github.com/harveywux/resume_back/tree/main/ops/gcp).
