# Mobile Troubleshooting

Common recovery steps for dependency, native Android build, and local environment issues in the Expo mobile client (`mobile/`).

## Dependency Conflicts

All JavaScript dependencies are managed from the repository root with `pnpm` (`pnpm-lock.yaml` is the single lockfile — never create a lockfile inside `mobile/`):

```bash
# Run from the repository root
rm -rf node_modules mobile/node_modules
pnpm install --frozen-lockfile
pnpm run deps:patch-check
```

## Android Build Failures

```bash
# Clean Gradle and native build caches from mobile/
cd mobile/android && ./gradlew clean

# Rebuild debug APK with workspace environment variables
cd .. && bash scripts/run-android-gradle-with-env.sh :app:assembleDebug
```

## Environment Verification Failures

Run the local mobile verification scripts from `mobile/`:

```bash
./scripts/verify-app-env.sh
./scripts/verify-alarm-setup.sh
```
