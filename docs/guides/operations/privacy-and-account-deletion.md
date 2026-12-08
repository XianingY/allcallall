# Privacy and Account Deletion Support

This operational runbook covers public legal endpoints, in-app account deletion behavior, and minimum support handling procedures for privacy and abuse reports.

## Public Endpoints

- `GET /legal/terms`
- `GET /legal/privacy`
- `GET /legal/delete-account`
- `GET /api/v1/legal/current`

These routes are served directly by the Go API. Production deployments must configure:

- `PUBLIC_WEB_BASE_URL`
- `SUPPORT_EMAIL`

## In-App Entry Points

- Registration screen: View Terms of Service and Privacy Policy
- Settings screen: Legal documentation links
- Settings screen: Account deletion flow
- Account deletion confirmation: Password or email verification code re-authentication

## Account Deletion Behavior

Account deletion removes or de-identifies:

- User email address and display name (de-identified)
- Contact relationships
- Call history
- Blocklist entries
- Abuse reports filed by the user
- Legal acceptance records
- Translation usage ledger and usage slices
- Subscription entitlements
- Push notification (FCM) device tokens

Retained after deletion:

- A non-reversible, non-PII deletion audit summary (`deletion_audits`)

## Support Handling

- User abuse reports are stored via `POST /api/v1/users/reports`.
- Support notification emails are dispatched asynchronously to `SUPPORT_EMAIL`.
- If email delivery fails:
  - The persisted abuse report is **not** rolled back.
  - Monitor the `abuse_report_email_fail_total` Prometheus counter.
  - Inspect pending reports via the internal support API.

## Internal Support API

All internal support endpoints require the header:

- `X-Support-Token: <SUPPORT_API_TOKEN>`

Endpoints:

- `GET /api/v1/internal/support/reports`
- `GET /api/v1/internal/support/users/:userId/summary`
- `GET /api/v1/internal/support/calls/:callId`

## Manual Support Triage Checklist

1. Verify the user's email address or user ID.
2. Confirm whether an account deletion or abuse report submission completed.
3. For account deletion inquiries, inspect `deletion_audits`.
4. For translation or billing inquiries, inspect entitlements, usage ledgers, recent calls, and RevenueCat webhook deliveries.
5. For abuse reports, inspect the internal support API and outbound support email delivery status.
