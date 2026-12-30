# Connecting the APIs

The nightly pull (`pnpm jobs:nightly`, code in `src/jobs`) fills the client dashboards, Agency Analytics,
the Marketing Hub's ad numbers and the monthly report. This guide covers the setup, done once for the whole agency.
After that, each client only needs its IDs entered in the hub.

**Keys and tokens go only in `.env` on the server.** Never commit them,
email them or paste them into chat.

| Source | Agency setup (once) | Per client |
|---|---|---|
| Search Console | One Google sign-in (OAuth refresh token) | The agency Google account can see the property · property on **Connections** |
| GA4 | Same sign-in | The agency Google account has at least Viewer · property ID on **Connections** |
| Google Ads | Same sign-in + a developer token | Account linked under your manager account · customer ID on **Settings** |
| Meta Ads | System-user token | Ad account assigned to the system user · ad account ID on **Settings** |

The Google sign-in reads whatever the signed-in Google account can see. Use a shared agency account
(for example a `reporting@` mailbox in your Workspace) rather than a person's own login, so it keeps working when someone leaves.

---

## 1. Google Cloud project and sign-in (Search Console, GA4, Business Profile, Google Ads, Sheets import)

1. Go to https://console.cloud.google.com and create a project, for example "Whissel Hub".
2. **APIs & Services → Library**: turn on **Google Search Console API**, **Google Analytics Data API** and **Google Ads API**.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform): app name "Whissel Hub", audience **Internal**
   (only people in your Workspace can use it, and its tokens don't expire after 7 days).
4. **Clients → Create client → Desktop app**, name it "Whissel Hub jobs". Copy the client ID and secret.
5. On your own computer, in the project folder:
   ```bash
   GOOGLE_OAUTH_CLIENT_ID=... GOOGLE_OAUTH_CLIENT_SECRET=... pnpm google:token
   ```
   Open the address it prints, sign in with the agency Google account, tick every permission, and allow.
6. In `.env` on the server: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and the `GOOGLE_REFRESH_TOKEN=...` line the script printed.

**For each client:** the agency Google account needs access to their Search Console property and GA4 property
(most likely it already has). In the hub, enter the Search Console property exactly as Search Console names it
(`sc-domain:example.com` for a domain property, or `https://www.example.com/` for a URL-prefix one) and the GA4
**property ID** (a number like `312345678`, under Admin → Property details).

*Service account instead (optional):* if your organization allows service-account keys, you can set
`GOOGLE_SERVICE_ACCOUNT_FILE` to a key file on the server; Search Console and GA4 then use it, and you add its email to each property.
Workspace organizations block these keys by default (`iam.disableServiceAccountKeyCreation`), which is why the sign-in is the default.

## 2. Google Ads

You need a Google Ads **manager account (MCC)** with the client accounts linked under it, and the agency Google account
from step 1 must have access to that manager account.

1. **API access:** Google no longer uses developer tokens; access is set on the **Google Cloud project** from step 1.
   Enable the **Google Ads API** there, then apply for **Explorer** or **Basic** access for the project (Google Cloud Console,
   Google Ads API page). Until it is approved the pull fails with `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION`.
   `GOOGLE_ADS_DEVELOPER_TOKEN` is optional and only sent if set.
2. `GOOGLE_ADS_LOGIN_CUSTOMER_ID` = the manager account's ID (digits, dashes are fine).

The sign-in from step 1 already covers Google Ads.

**For each client:** link their account under the manager account (they accept the request), then enter their
customer ID on the client's **Settings** page.

## 3. Google Business Profile

Pulled straight from Google with the sign-in from step 1: daily profile views (Search and Maps), calls, direction
requests, website clicks and bookings, plus each location's rating and review count. Shown on the client's Analytics page.

1. **API access:** Google has to approve Business Profile API access for the Cloud project from step 1. Submit the
   access request form from Google's Business Profile API "Prerequisites" page, with that project's number. Until it is
   approved the APIs have a quota of 0 and the pull says so.
2. **APIs & Services → Library**: turn on **My Business Account Management API**, **My Business Business Information API**,
   **Business Profile Performance API** and **Google My Business API** (reviews).
3. Run `pnpm google:token --save` again and tick every permission: the sign-in needs the new Business Profile permission.
   Put the new `GOOGLE_REFRESH_TOKEN` on the server too.

**For each client:** the agency Google account must be a **Manager** (or Owner) of their profile. Then:
```bash
pnpm gbp:locations          # every profile the hub can reach, matched to clients by website, and the clients with none
pnpm gbp:locations --link   # links the matched profiles to clients that have none linked yet
```
Or enter the locations by hand on the client's **Connections** page (`accounts/123/locations/456`, one per line).
A service account can't be used for Business Profile.

## 3b. Google Drive (Import from Google Drive on the Images tab)

Super admins can copy a Drive folder's photos into a client's image library from the client's **Images** tab. It uses
the same Google sign-in, which needs Drive read-only access:

1. **APIs & Services → Library**: turn on **Google Drive API** for the Cloud project from step 1.
2. Run `pnpm google:token --save` again and tick every permission (it now asks for Drive too). Put the new
   `GOOGLE_REFRESH_TOKEN` on the server.
3. Share each client's photo folder with the agency Google account (Viewer is enough).

## 3c. Photos in an S3 bucket (`pnpm library:import`)

For photos already in an S3 bucket (Amazon S3, or R2, Backblaze, Wasabi), a command copies them into clients' image
libraries. Each photo is checked, shrunk and saved in the hub's own storage like an upload; the folders it sits in become
its tags; it's remembered, so running it again only brings in new ones; an exact copy of a photo the client already has
is skipped. JPEG, PNG, WebP, GIF and AVIF up to 25 MB (HEIC and bigger files are listed as failed).

1. Make an access key that can **read** the bucket (List and Get on it is enough; nothing needs write access). Put it in
   the server's environment, never in the code or the chat: `LIBRARY_IMPORT_S3_ACCESS_KEY_ID`,
   `LIBRARY_IMPORT_S3_SECRET_ACCESS_KEY`, `LIBRARY_IMPORT_S3_REGION` (e.g. `us-east-1`), and for R2, Backblaze or
   Wasabi `LIBRARY_IMPORT_S3_ENDPOINT` (plus `LIBRARY_IMPORT_S3_FORCE_PATH_STYLE=true` if the provider asks for it).
   These are separate from the hub's own storage settings (`S3_*`); without them it uses the usual AWS credentials.
2. Run it on the server (in the hub's container), where the real database and storage are. First a preview:
   - one client: `pnpm library:import --client=<slug> --from=s3://bucket/folder/`
   - many clients, one folder each named with the client's slug or name: `pnpm library:import --clients-from-folders --from=s3://bucket/clients/`
3. If the numbers look right, run the same command with `--write`. Options: `--tags=a,b` (on every photo),
   `--no-folder-tags`, `--by=<username>` (who they're "added by"; default the first super admin), `--limit=20` (try a few first).
4. Take the key off the server when you're done.

## 4. Meta Ads

1. In **Business Manager** (business.facebook.com) → Business settings → **Users → System users → Add**.
   Name it `whissel-hub`, role **Employee**.
2. If you don't have one, create an app at https://developers.facebook.com (type **Business**), and add it to the business
   under **Accounts → Apps**.
3. Back on the system user: **Add assets → Ad accounts**, then tick every client ad account with **View performance**.
4. **Generate new token** → choose the app → tick **ads_read** → set it to never expire → copy it into `META_ACCESS_TOKEN`.

**For each client:** the ad account must be shared with your Business Manager (the client adds you as a partner),
and assigned to the system user (step 3). Then enter the ad account ID (the number after `act_`) on **Settings**.

## 5. Run it

On the server, after editing `.env`:

```bash
pnpm jobs:nightly --client=<slug>     # one client first, to check
pnpm jobs:nightly                     # everyone
pnpm jobs:nightly --only=gsc,ga4      # only some sources (gsc, ga4, gbp, google, meta)
pnpm jobs:nightly --only=gsc,ga4 --months=13   # fill in 13 months of the SEO report's numbers
```

A client's first pull goes back 16 months for search numbers and 13 months for ads; after that it pulls the last 35 days
each night (recent days keep changing for a while). Search Console, GA4 and Business Profile also save each month's
numbers for the monthly SEO report (`seo_monthly`, `src/jobs/seoMonth.ts`): this month and last month each night, and
13 months on a client's first pull. For a client that was set up before, run it once with `--months=13` so the report's
history chart is full (Search Console keeps 16 months). Business Profile search terms come in once a month is over. If something fails, the error shows on the client's **Connections** page
and the other clients still run.

**Every night, on the Docker server (Dokploy):** add `NIGHTLY=on` to the hub's environment and redeploy. The hub runs
the pull itself each night after 04:30 Toronto time (`NIGHTLY_AT` to change it), catches up a missed night when it's back,
and never runs it twice (one `job_runs` row per night). The SEO **Dashboard** shows the last run under Errors, and the
container log has `[nightly]` lines.

**Every night, on a server without Docker:** copy `deploy/whissel-jobs.service` and `deploy/whissel-jobs.timer` to `/etc/systemd/system/`,
set `User` and `WorkingDirectory` to match the app's own service, then:

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now whissel-jobs.timer
systemctl list-timers whissel-jobs.timer      # next run
journalctl -u whissel-jobs.service -n 100     # last run's output
```

If systemd can't find `pnpm`, put its full path (`which pnpm`) in `ExecStart`.

## Common errors

- **403 "User does not have sufficient permission"** (Search Console / GA4): the agency Google account can't see that property.
- **404 / "site not found"** (Search Console): the property name differs. Use `sc-domain:` for domain properties.
- **"CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION"** (Google Ads): the Cloud project is only approved for test accounts. Apply for Explorer or Basic access in Google Cloud Console.
- **"USER_PERMISSION_DENIED"** (Google Ads): the account isn't under the manager account, or `GOOGLE_ADS_LOGIN_CUSTOMER_ID` is missing.
- **"invalid_grant"**: the Google refresh token was revoked (password change, access removed, or the consent screen isn't Internal). Run `pnpm google:token` again.
- **403 "insufficient authentication scopes"**: a permission wasn't ticked at sign-in. Run `pnpm google:token` again and tick every box.
- **Meta "(#200) … ads_read" or "(#100)"**: the ad account isn't assigned to the system user, or the token lacks `ads_read`.
- **"version … is deprecated"**: raise `GOOGLE_ADS_API_VERSION` or `META_API_VERSION` in `.env`.
