# Android Data Safety Mapping

This document supports Google Play Data Safety form preparation and reflects the current implementation in this repository.

## Collected Data

### Personal Info

- **Email address**
  - Purpose: Account registration, login, contact lookup, password reset, and customer support troubleshooting
  - Required: Yes
  - Shared with third parties: No

### App Activity

- **In-app actions**
  - Purpose: Recent call history, subscription entitlements, translation quota tracking, blocklist and abuse-report processing
  - Required: Yes
  - Shared with third parties: No

### App Info and Performance

- **Crash logs**
  - Status: Production Crashlytics reporting is not yet wired in this repository; update this section before enabling crash telemetry in production releases
  - Shared with third parties: No

### Device or Other IDs

- **FCM token**
  - Purpose: Incoming call and message push notifications
  - Required: No
  - Shared with third parties: No

## Data Not Stored Long-Term

- Raw call audio streams
- Long-term archives of live translation transcripts
- Media session encryption keys

## Security Practices

- Authentication tokens are stored in platform secure storage (iOS Keychain / Android Keystore), never in plaintext `AsyncStorage` or browser `localStorage`.
- Translation quotas and subscription entitlements are enforced server-side.
- Account deletion removes contacts, call history, FCM tokens, entitlements, and usage records, retaining only a non-PII deletion audit summary.

## Release Checklist

- Verify that Google Play Console declarations match this document and current runtime behavior.
- Update this mapping whenever new analytics, crash reporting, or third-party SDKs are integrated.
