# Chrome DevTools on an iOS build, without a Mac or a cable

The Cordova builds this repository makes for Android are debuggable, so the
phone shows up under `chrome://inspect`. iOS has no such door except Safari's
Web Inspector, which needs a Mac and a USB cable. This folder adds one that
works over the web:

1. **`inject.ts`** puts a [Chii](https://github.com/liriliri/chii) listener
   (`<script src="https://YOUR-CHII/target.js">`) at the top of the app's start
   page (`www/index.html` for Cordova, `public/index.html` for Capacitor) and
   widens the page's Content-Security-Policy just enough for it.
2. **`inspectable-ipa.sh`** unzips the .ipa, runs `inject.ts`, re-signs the app
   with a **development** certificate and profile, and zips it back up.
3. **`.github/workflows/ios-inspect.yml`** does both on a GitHub Mac and
   attaches `ios-inspect-ipa` to the run.

Install that .ipa on the iPhone, open the app, then open your Chii server in a
desktop browser: the app is listed, and clicking it opens the full Chrome
DevTools (console, elements, network, sources).

## Which .ipa it needs

The **unencrypted** .ipa your CI built: a GitHub Actions artifact (as 2019-es7's
builds were) or a Bitrise artifact. **Not the TestFlight copy.** Apple encrypts
every App Store and TestFlight binary (FairPlay), and an encrypted binary won't
launch once it is re-signed. The script checks and stops with a clear message if
it is handed one.

It does not need the app's source, so it works on a project you only have part
of.

## One-time setup

### 1. A Chii server reachable over https

The listener in the app phones home to this server, and you open DevTools from
it. Run it yourself rather than using the public demo server: whoever can open
the server's page can inspect every app connected to it.

On any always-on machine (a desktop, a Raspberry Pi, a cheap VM):

```sh
npx chii start -p 8080
```

Then put https in front of it. The simplest is a Cloudflare Tunnel, since you
already have a Cloudflare account for the posting worker:

```sh
# quick test, prints a random https://….trycloudflare.com address that changes each time
cloudflared tunnel --url http://localhost:8080

# for keeps: a named tunnel on your own hostname, e.g. chii.codemonkey.games
cloudflared tunnel create chii
cloudflared tunnel route dns chii chii.codemonkey.games
cloudflared tunnel run --url http://localhost:8080 chii
```

The address must be https (or the build gets an App Transport Security exemption
for web content, which `inspectable-ipa.sh` adds automatically for an `http://`
address on your own network). Stop the server when you're not debugging.

### 2. Repository variables (Settings → Secrets and variables → Actions → Variables)

| Variable          | Value                                                                            |
| ----------------- | -------------------------------------------------------------------------------- |
| `CHII_URL`        | Your Chii address, e.g. `https://chii.codemonkey.games`                          |
| `IOS_DEVICE_UDID` | Optional. Your iPhone's UDID; the run stops early if the profile doesn't list it |

### 3. Repository secrets (Settings → Secrets and variables → Actions → Secrets)

Add these yourself; never paste them into a chat or an issue.

| Secret                         | What it is                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `DEV_CERTIFICATE_BASE64`       | Your **Apple Development** certificate with its private key, exported from Keychain Access as .p12, base64'd |
| `DEV_P12_PASSWORD`             | The password you gave that .p12                                                                              |
| `DEV_PROVISION_PROFILE_BASE64` | An **iOS App Development** provisioning profile that lists your iPhone, base64'd                             |
| `IPA_SOURCE_TOKEN`             | Optional. A fine-grained token with Actions: read on the repository whose runs build the .ipa                |

To base64 a file on a Mac without it landing in your shell history:

```sh
base64 -i Development.p12 | pbcopy        # then paste into the secret
base64 -i Dev.mobileprovision | pbcopy
```

(On Windows:
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("Development.p12")) | Set-Clipboard`.)

About the profile:

- It has to be **Development** (or Ad Hoc). An App Store profile lists no
  devices, so iOS refuses to install what it signs; the run says so.
- Your iPhone's UDID has to be in it. Add the phone under Devices in the Apple
  Developer portal, then regenerate the profile and update the secret.
- Its App ID should match the app's bundle id, or be a wildcard (`*` or
  `com.yourname.*`). If it is for another id, run with **bundle_id** set to the
  profile's id: the app installs under that id, beside the TestFlight copy
  rather than over it.
- If the app relies on capabilities (push, App Groups, iCloud), the profile's
  App ID needs them too, or those features will be off in the debug build.

## Making a build

Actions → **ios-inspect** → Run workflow, with one of:

- **ipa_url**: an https link to the .ipa (or a zip holding it), such as a
  Bitrise artifact download link.
- **artifact_run**: a GitHub Actions run that uploaded the .ipa, as
  `owner/repo/run_id` (or just the run id for this repository, e.g. an
  `ios-publish` run). Set **artifact_name** if the run has several artifacts.
  Another private repository needs `IPA_SOURCE_TOKEN`.

Optional: **strip_extensions** drops app extensions (they each need their own
profile), and **embedded** also shows DevTools in an iframe on the phone.

Download `ios-inspect-ipa` from the run and install it with Apple Configurator,
Xcode's Devices window, or any sideloading tool you already use.

### On a Mac, without Actions

With the development certificate in your login keychain and Deno installed:

```sh
CHII_URL=https://chii.codemonkey.games PROFILE=~/Downloads/Dev.mobileprovision \
  scripts/ios-inspect/inspectable-ipa.sh MyGame.ipa build/MyGame-inspect.ipa
```

## Android

The same idea works for an APK whose WebView isn't debuggable: unzip it, run
`inject.ts` on `assets/www`, zip it, `zipalign` and `apksigner` it with a debug
key. That's a small follow-up if you need it; it isn't built yet. Your own
Cordova debug builds don't need it, since `chrome://inspect` already sees them.
