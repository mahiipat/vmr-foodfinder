# Restaurant recommendation service

A small, separate Node.js cron task that calls the FoodFinder backend APIs, sends restaurant email digests, and exits. Nodemailer handles SMTP email; no web server, queue, or AI model is needed. It runs while frontend users are offline. Lobby recommendations are generated on demand by the main app, using the same shared search and scoring code, not by the email cron.

## How it works

1. The independent cron fetches eligible **email subscribers only** from `GET /api/recommendations/jobs` using a shared worker secret. Opening a nominations page does not start this worker or send email.
2. Learn cuisine preferences from the same Firebase UID's rooms: nominations count +3, ordinary votes +2, ranked votes +2/rank, and satisfaction feedback +/-1. An eligible first-round choice omitted from a submitted ballot counts only -0.25. Missing ballots and runoff omissions are not dislikes.
3. Search for the top two cuisines (or popular restaurants for new users) through the existing `/api/restaurants/search` API. The main backend calls Google Places/Yelp; no provider keys are needed by the worker.
4. Use the same search, filtering, and ranking for both kinds of jobs. Lobby jobs use the current group's budgets, dietary categories, and distance limits. Email jobs use the account's saved profile constraints and latest known room location, regardless of whether that room is still active. Use saved coordinates or geocode that location when a distance limit needs it. Rank by cuisine affinity, rating, proximity when available, and a small novelty bonus.
5. Opening a nominations page calls authenticated `GET /api/recommendations?roomId=...`. If that room/member has no current recommendations, the main app generates and saves up to three immediately. **A group created after the email cron finishes still gets suggestions without another cron run.** Cached results are reused for one hour when constraints are unchanged. Changing your constraints reloads suggestions, and **Refresh suggestions** checks the current group constraints without starting the email worker.
6. Independently send up to one email digest per opted-in user per UTC day through Gmail SMTP, after rechecking consent. Emails suggest restaurants to visit in the future and link to the app homepage, not to a nomination room. The backend records successful sends. Users without restaurant-choice history are skipped. No active room is required.

The backend makes a full room scan for historical data, appropriate for this class MVP. Lobby recommendations are available in any nomination-phase room. Email jobs come from opted-in accounts with historical nominations, votes, or feedback, even when all their rooms are old or completed. Merely joining a room does not qualify. The most recent room with a usable location supplies the email search area; no extra location form is needed. Historical signals include older rooms for both flows. Names/emails/raw history are not sent to restaurant providers: only cuisine/diet search terms and the required search location are sent. Gmail receives the opted-in recipient and email content.

Email uses a styled HTML digest with restaurant photos, cuisine, price, rating, address, and a **View restaurant** button. Recommendation explanations and raw restaurant URLs are not shown. Photos are attached inline (CID images), so Gmail does not need to access localhost to display them. Provider photo credits are retained when available. If a provider has no photo or a photo request fails, the digest still sends with a simple placeholder and logs the failure. A plain-text alternative is included for mail clients that do not display HTML.

## Main app setup

The Next.js app needs these **server-only** environment variables, followed by a restart/redeploy:

| Variable | Purpose |
| --- | --- |
| `RECOMMENDATION_WORKER_SECRET` | A long random value shared with the worker; generate locally with `openssl rand -hex 32`. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | The Firebase service-account JSON as one environment-variable value. Obtain it privately from your Firebase project settings. Existing Application Default Credentials also work. |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Must identify the same existing Firebase project as the service account and frontend. The app otherwise uses its existing default project. |
| `GOOGLE_PLACES_API_KEY` | Existing restaurant search and room-location geocoding. |
| `YELP_API_KEY` | Existing search fallback and dietary-category lookup. Required to generate suggestions for dietary restrictions. |

Never prefix credentials or the worker secret with `NEXT_PUBLIC_`, commit them, or put the service-account JSON in GitHub Actions. Only the main app needs database access. No new Firebase database is required.

Recommendations and email preferences use these paths:

- `roomRecommendations/{roomId}/members/{uid}`: restaurant details, explanation, score, generation time, and the input context used for invalidation.
- `profiles/{uid}`: existing dining preferences plus `emailDefaultEnabled` (the original random choice), `emailEnabled` (the current checkbox), `emailAssignedAt`, and `lastEmailedOn`. Email addresses are read from Firebase Auth rather than copied into these documents. A missing profile is initialized with unrestricted dining defaults.

The updated prototype Firestore rules let account owners read their profiles and edit dining preferences, while email fields can only be changed through the server APIs. Clients cannot change or erase the original random assignment. Room recommendation documents remain Admin-only. **Deploy the updated Firestore rules before deploying the updated app.** The API verifies Firebase ID tokens and room membership before returning suggestions. Worker endpoints require the shared secret. Keep that secret private: it grants access to recommendation inputs across rooms. Review these prototype rules before broadly sharing the app.

Changed room preferences invalidate saved suggestions and cause generation on the next read. If preferences change during generation, the API returns 409 and asks the user to refresh. The UI also rechecks saved results before nominating. Results older than one hour are regenerated. This is display expiry, **not automatic deletion**; emailed photos also remain in the recipient's mailbox. Review your provider's storage, attribution, and refresh terms before a public deployment. Price bands and straight-line distances are approximations. Dietary categories are advisory, not allergy guarantees; missing required categories yield no suggestion instead of claiming suitability.

## Run locally

Use Node.js 22.19+ for the worker. The main app's current Firebase client dependency declares Node.js 24.12+; use a compatible runtime for installing/building the main app.

The private `services/recommendations/.env` is ignored by Git and has blank password/worker-secret fields. Fill these in locally. A shareable [.env.example](.env.example) is also included; never copy real credentials into it.

```dotenv
FOODFINDER_BACKEND_URL=http://localhost:3100
RECOMMENDATION_WORKER_SECRET=the-same-value-as-the-main-app
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USERNAME=your-address@gmail.com
SMTP_PASSWORD=your-google-app-password
SMTP_FROM=your-address@gmail.com
```

Start the main app as usual, then run one email-cron invocation manually:

```bash
npm --prefix services/recommendations start
```

First install the worker's dependencies with `npm ci --prefix services/recommendations`. The `start` command loads the worker folder's `.env`, not the root app's environment file. Keep `SMTP_FROM` equal to `SMTP_USERNAME` for Gmail. Enable Google 2-Step Verification and create an app password; do not use your normal Google password. Some managed Google accounts do not allow app passwords. Leave all five SMTP variables unset to disable email; partially filled SMTP settings fail explicitly.

The program logs `Email cron: ... emails sent, ... failed, ... eligible accounts` and exits. This is the normal behavior of a cron task: the scheduler launches a new process for each invocation. Starting it once does not leave a daemon running. Transient HTTP/network/429/5xx requests get up to three attempts. SMTP sends are not automatically retried within a run, since acceptance can be ambiguous. A failed subscriber does not prevent the other subscribers from being processed. The email worker never reads or saves lobby results.

### Schedule the separate service locally (optional)

GitHub Actions supplies the deployed schedule. Before deployment, you can use your computer's `crontab -e` to run the **same separate email process** twice an hour. Use `command -v node` to find the absolute Node path, then replace `/absolute/path/to/node` below:

```cron
17,47 * * * * cd /Users/roopjeetsingh/vmr-foodfinder/services/recommendations && /absolute/path/to/node --env-file-if-exists=.env --experimental-strip-types worker.ts >> /tmp/foodfinder-recommendations.log 2>&1
```

Keep the local backend running, and keep the computer awake for cron to run. Credentials stay in the ignored worker `.env`, not the crontab line. To stop scheduled emails, remove that line using `crontab -e`. This setup is optional and is **not installed automatically**; it sends real email when configured. For rehearsals, a manual invocation is usually more predictable.

For a fully local Firebase setup, start the existing emulators and launch the app with `NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-foodfinder` and `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true`. The Admin helper then uses local Auth/Firestore too, without a service account. Do not set emulator variables on deployed services.

## Run the worker for free with GitHub Actions

The [recommendations workflow](../../.github/workflows/recommendations.yml) runs on a standard Ubuntu runner **twice an hour, at minutes 17 and 47 UTC**, and supports manual runs. The offset avoids the busiest start-of-hour period. It checks out the code, installs Node.js and only the worker's production dependency using its own lockfile, runs the worker, and exits. It does not build or host the frontend. GitHub injects repository secrets into the process environment; no `.env` file is uploaded or needed on GitHub.

This repository is public, so standard GitHub-hosted runners are free. If you make it private later, included usage limits apply; keep paid overages disabled. This only makes the worker's execution free: the deployed backend, Firebase, restaurant APIs, and email provider have their own limits. Stay within their free allowances and do not enable paid plans for this demo. Existing restaurant integrations are unchanged; Google Places may require billing, so GitHub Actions alone does not guarantee the entire app is free. See [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

### One-time setup

1. Deploy the updated Next.js app to your existing host. Configure the main-app variables listed above. The worker needs a publicly reachable backend; `localhost` on your computer will not work from GitHub.
2. In the GitHub repository, open **Settings > Secrets and variables > Actions > New repository secret** and add:

| Secret | Value |
| --- | --- |
| `FOODFINDER_BACKEND_URL` | Public HTTPS URL of the deployed Next.js app |
| `RECOMMENDATION_WORKER_SECRET` | Exactly the same secret configured on that app |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` |
| `SMTP_USERNAME` | Your Gmail address |
| `SMTP_PASSWORD` | A Google app password, not your normal password |
| `SMTP_FROM` | The same Gmail address |

3. Push/merge the implementation, including the workflow, into the default branch (`main`). Scheduled runs use that branch. GitHub also requires the workflow to exist on the default branch for the manual **Run workflow** button to appear.
4. If Actions are disabled, enable them under **Settings > Actions > General**. The workflow needs the checkout and setup-node actions to be allowed; its token only requests read access to repository contents.
5. Open **Actions > Restaurant recommendations > Run workflow**, choose `main`, and start a run. Inspect **Send recommendation email digests** for counts or errors. No Firebase credentials or restaurant-provider keys belong in the workflow secrets.

The workflow prevents overlapping runs and stops after ten minutes. Missing configuration fails with a clear message without printing secret values. The worker reuses pure types/scoring helpers from the repository but does not import the Firebase client at runtime. No port, persistent disk, or health endpoint is needed.

### Who can see the credentials?

- Public visitors can see workflow code, secret **names**, and public run logs, but cannot read stored secret values through GitHub's UI/API. GitHub encrypts secrets and masks matching values in logs; never print them anyway, since masking is not a complete protection.
- This is **not owner-only isolation**: trusted collaborators with appropriate repository permissions can manage secrets or change workflow code to access them during a run. Only run secret-bearing workflows on code you trust. This workflow has no pull-request trigger.
- Repository admins normally manage repository Actions secrets; permitted users can run workflows. A private `.env` stays on your computer and is not protected from other local users who can read the file. Keep it private and never commit it.
- The Gmail app password grants access to sending through your account and should be treated as a password. Revoke it in Google account settings if exposed. A dedicated demo Gmail account is preferable to a personal account.

The worker needs **no Resend key, Google Places key, Yelp key, Firebase service-account JSON, or manually created GitHub token** in Actions. Provider keys and Firebase Admin credentials stay in the deployed main app's private environment. `RECOMMENDATION_WORKER_SECRET` authorizes the worker to call that app. The workflow's read-only GitHub token is supplied automatically.

Schedules are best-effort and can be delayed or skipped by GitHub. Scheduled workflows in public repositories can be disabled after 60 days without repository activity; re-enable the workflow in Actions when needed. For a reliable class demonstration, use **Run workflow** rather than waiting for the clock.

The backend must remain available while the email workflow runs. Lobby recommendations do not wait for the schedule: open a new room's nominations page and suggestions load automatically, independently of whether the cron has run.

## Optional recommendation emails

Add the five SMTP values listed above as **GitHub Actions repository secrets** (or to the private local `.env`). Gmail on port 587 uses required STARTTLS with certificate verification; port 465 also supports implicit TLS. No custom domain or paid email provider is needed for a small class demo.

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USERNAME=your-address@gmail.com
SMTP_PASSWORD=your-google-app-password
SMTP_FROM=your-address@gmail.com
```

Gmail applies sending quotas and abuse checks, and may block a hosted runner's login. Check Gmail account alerts if sending fails. An app password requires 2-Step Verification. Never show the password while recording. Recipients do not need to share your sender address; their FoodFinder account email is used.

Accounts receive a 50/50 randomized initial email setting for the class study, saved once in their profile. Users can opt in or out at **My profile > Email me restaurant recommendations**; the checkbox saves immediately and never resets their choice. Saved budget/diet/distance defaults apply to emails; a room's temporary choices or other members' restrictions do not. No active room or additional form is needed. Guests can receive in-app suggestions but cannot receive email. No digest is sent for missing restaurant history, missing location history, empty results, a disabled email setting, or an account already emailed that UTC day. Email jobs are skipped without restaurant lookups when the worker has no email credentials.

### Manual email A/B assignment

The app performs its own random assignment; it does not use Firebase A/B Testing or Remote Config. Registered accounts are initialized on authenticated app use or the first settings request. The email cron also initializes eligible accounts if they have not opened the updated app. A Firestore transaction ensures concurrent requests settle on one assignment.

The user's `profiles/{uid}` document records:

- `emailDefaultEnabled`: the original randomly assigned boolean. This never changes when the checkbox is toggled.
- `emailAssignedAt`: initial assignment time in milliseconds.
- `emailEnabled`: the current checkbox setting; this controls actual email delivery.
- `lastEmailedOn`: the last successful send date, used for the daily limit.

No assignment-source field, experiment ID, or migration logic is needed before deployment. The old local `recommendationSettings` collection is not used. Regular profile saves only update dining preference fields, so they cannot overwrite email settings or a daily-send receipt.

Compare outcomes by the **original assigned default**, not just current `emailEnabled`: people may opt in or out after assignment. Randomization is independent per account, so 50/50 probability does not guarantee equal counts in a small sample. The email footer links to profile controls without claiming the user explicitly opted in.

### Demo without an active room

1. Configure the SMTP GitHub secrets using your Gmail account and app password. Sign into FoodFinder with the inbox where you want to receive the demo email.
2. Use an account that has previously nominated or voted for restaurants. Save budget/diet/distance preferences in the profile and enable recommendation emails.
3. Close FoodFinder. All your past rooms can be completed; none needs to remain in nominations.
4. Run **Actions > Restaurant recommendations > Run workflow** and show the received email, which includes restaurant details and links.
5. Separately create a new group and open nominations. Suggestions load automatically using the current group's constraints and your history. **Do not rerun the email worker for this step.**

Rehearsal sends count toward the same one-email-per-UTC-day limit as scheduled runs. Toggling consent or opening another room does not reset it. Keep email opted out until ready to record if an earlier scheduled run might use that day's send.

For this MVP, unsubscribing requires signing in to the profile. There is no one-click unsubscribe token or email-verification flow. SMTP acceptance is recorded, not inbox delivery. Unlike the old email provider, SMTP has no idempotency guarantee: if Gmail accepts a message but the connection or receipt write fails, a later run might send a duplicate. Inspect logs and the inbox before manually retrying an ambiguous failure. The daily backend receipt and non-overlapping workflow prevent ordinary repeat sends, but do not provide exactly-once delivery.

## Validation

```bash
npm ci --prefix services/recommendations
node --experimental-strip-types --test tests/recommendations.test.ts services/recommendations/email.test.ts services/recommendations/digest.test.ts
```

With local Auth/Firestore emulators running:

```bash
NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-foodfinder \
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
node --experimental-strip-types --test tests/recommendations.integration.test.ts
```

The integration test uses real local Auth tokens and Firestore persistence, with mocked restaurant-provider and SMTP sending. It never sends real email or calls a paid provider. Without emulator settings it is skipped. Live Firebase credentials, restaurant-provider access, Gmail delivery, and the first hosted GitHub Actions run must be checked separately by the project owner.
