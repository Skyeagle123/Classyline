# ClassyLine: private advertising report

The "دعايات" button lives in the existing admin navigation. The
`GET /api/admin/ads` route first requires the existing ClassyLine admin
session, shares the existing throttling mechanism and uses a no-store response.
No advertising data is embedded in the frontend. No schema migration,
ad changes, public page changes, checkout changes, or new subscription.

## Connect once, then read automatically

Use the existing ClassyLine USD ad account and a Meta app access token scoped
to `ads_read` and approved for that exact ad account. Confirm the token type,
lifetime and app access in Meta Business Settings before release. Never paste a
token in chat, commit it, or put it in a Vite variable. Set these on the server:

- `CLASSYLINE_META_AD_ACCOUNT`: digits only, exact approved ad account.
- `CLASSYLINE_META_API_VERSION`: a pinned, supported Graph Marketing API version,
  tested against the live account.
- `CLASSYLINE_META_ADS_READ_TOKEN`: encrypted Pages secret.
- `CLASSYLINE_META_AD_RUNS`: optional **server-only** JSON array now or later.
  Each object has a stable `key`, display `title`, string `campaignId`, and
  string array `adsetIds`. Use exact verified ad-set IDs to group known
  multi-day renewals. Never group on titles, timestamps, or campaign alone.

A newly created boost in the linked ad account appears when viewed or
refreshed, as soon as it is visible to Meta's ads endpoint. Manual entry
is not required. Unmapped ads display separately, including zero-spend ads.
The UI may categorize a new ad by name; unrecognized names stay in
“غير مصنّف”. No polling when the page is closed. No fallback to stale sample
values when the data source fails. Month selection is this month or last
month; spending dates are the account reporting calendar, not bank charges.
Ad set budgets shared by separate rows are not copied onto each ad.

## Staging and release gate

1. Confirm authorization and create a review branch/PR; do not arm or deploy
   production. An isolated preview must not expose production reporting
   credentials to an untrusted branch.
2. Verify the signed-out Report endpoint returns 401. Verify a signed-in
   report agrees with the same Meta account, currency, reporting timezone and
   date range. Compare distinct new and old renewals, and verify an existing
   ad with no spend; do not create a paid ad to test it.
3. Test the authenticated admin route on mobile (filter, details, refresh,
   and sign-out). On missing or expired credentials, verify no fabricated
   zeroes. Check that spend is excluded from the public bundle and API.
4. Obtain the separate release approval and use the existing ClassyLine
   controlled release workflow. Verify after release via the owner's phone and
   a signed-out session. Roll back to the previous deployment if necessary.

Meta source: https://developers.facebook.com/docs/marketing-api/insights/

## Optional saved report (no Meta key required)

If the encrypted server-side Pages secret CLASSYLINE_ADS_SNAPSHOT is
configured, the authenticated report uses that saved export and does not call
Meta. Use it alongside the exact non-secret account ID. The file is gzip/base64
JSON, not a token. Never commit it, include it in the client bundle, attach it
to a public build, or paste it in a public issue. No DB migration is needed.

The report shows the export timestamp, covered dates and the chosen daily
date range. The export contains actual spend returned for each ad and day;
today's value may change in a new export. Missing schedules, current statuses
or budgets must not be fabricated. Update the secret with a refreshed,
reconciled export in a separately authorized deployment. The report cannot
refresh Meta itself in saved mode. Fail closed on malformed or wrong-account
input. Local test fixtures contain synthetic rows only.

## Live refresh behaviour

A configured `CLASSYLINE_META_ADS_READ_TOKEN` selects live reads even when the
old saved export remains configured. Invalid live credentials fail closed;
there is no silent saved-export fallback. With no live token, saved mode
continues to identify itself as historical.

The owner report refreshes every five minutes while visible, and on returning
to the tab. No background polling occurs after leaving the report. Meta may
revise recent spend; the timestamp means the latest successful API read.
Status is the status at the latest API read, independent of the chosen spend
date range. The account total is explicitly labelled as before row filters.

Release remains pending until a server-only `ads_read` token is tested against
account 176553067443694, USD and Asia/Beirut, and the API version is pinned.
Never place the token or real report export in the repository or preview.
Use the protected production environment for the reviewed candidate; do not
rerun the previous single-use release workflow. No new subscription is needed
for this application change.
