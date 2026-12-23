#### What changes

Today the sign-in check looks only for API-key signals: an environment variable, a `.env` file, or a keychain entry. A machine signed in through the Vibe Desktop subscription login has none of these, so an overnight run refuses to start even though Vibe works. The check now also accepts the two places a subscription login stores its credential: a keychain entry named `ai.mistral.vibe.oidc`, and a small JSON file in the Vibe home (`auth_mechanism.json`) that states the sign-in method is `oidc`. Any one signal is enough.

#### One check, two moments

The same check runs at launch (the pre-flight) and before every stage. Both call the shared `vibeSignInFailure` function, so widening it once covers both moments.

```mermaid
flowchart TD
    A[Launch pre-flight and every stage start] --> B{Check each sign-in signal}
    B -->|API key: env var, config, .env file| C[Signed in — run proceeds]
    B -->|Subscription: keychain entry or auth_mechanism.json| C
    B -->|No signal found| D[Stop with a failure line listing every checked signal]
```

#### When the check finds nothing

The failure message now lists every signal it checked and ends with a method-agnostic remedy: sign in to Vibe — any sign-in method works — and rerun. It no longer points only at `vibe --setup`.

#### Safety details

A malformed or unreadable `auth_mechanism.json` counts as no signal — the check fails closed and never crashes. The file path honors `VIBE_HOME`. The keychain lookup only checks that an entry exists; no credential value is ever read or logged. The keychain lookup works on macOS and Linux, the file signal on every OS.

#### Verification

New tests prove that each subscription signal alone is enough, that no signal still fails, and that the stage-start check accepts a subscription-only machine — covering both the launch pre-flight and every stage start.

#### Website

The Vibe sign-in instructions now state only that you must be logged in to Vibe and that yaawn accepts any sign-in method. The install instructions stay unchanged.
