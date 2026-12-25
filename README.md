<p align="center"><img src="docs/images/logo.svg" alt="ADB Toolkit logo" width="96"></p>

# ADB Toolkit

Manage an Android phone from your browser. ADB Toolkit is a small web app that runs on your own computer and uses `adb` to do the work: pair over Wi-Fi by QR code, manage apps and files, watch the screen live with sound, read logs and more.

Built with React, Tailwind CSS and [shadcn/ui](https://ui.shadcn.com). Nothing is installed on the phone permanently, and nothing is sent to a cloud service.

**[Website](https://rajeshkumar02.github.io/adb-toolkit/)** · **[User guide](https://rajeshkumar02.github.io/adb-toolkit/manual.html)**

![Live view of a phone screen with playback controls](docs/images/screenshots/live.png)

## Features

| Page | What you can do |
| --- | --- |
| **Connect** | Pair by QR code or pairing code, connect by IP, find the debugging port, switch a USB phone to Wi-Fi, reconnect recent phones |
| **Overview** | Battery, memory, storage and CPU, device details, processes, system properties, 17 `dumpsys` style reports |
| **Apps** | List and inspect apps, install and uninstall, launch, stop, clear data, enable or disable, grant or revoke permissions, download APK files |
| **Files** | Browse, preview, upload (drag and drop), download, rename, move, copy, delete, folder size |
| **Screen** | Screenshot, tap, swipe and long press, hardware keys, type text, open the notification panel |
| **Live view** | Watch the screen with sound, control it with the mouse, full screen, snapshot, record |
| **Logs** | Live `logcat` with level, app and text filters, presets for crashes and ANRs, export |
| **Developer** | Send intents and deep links, time cold launches, forward and reverse ports, ping, run simple input scripts |
| **Device settings** | Resolution and density, rotation, animation speed, stay awake, show touches, reboot |

Light and dark themes are included.

## Screenshots

| Connect | Overview |
| --- | --- |
| ![Connect page with a pairing QR code](docs/images/screenshots/connect.png) | ![Overview page with battery, memory and storage](docs/images/screenshots/overview.png) |
| **Apps** | **Files** |
| ![Apps list](docs/images/screenshots/apps.png) | ![File browser](docs/images/screenshots/files.png) |
| **File preview** | **Permission request** |
| ![Image preview with a Download button](docs/images/screenshots/preview.png) | ![Dialog explaining which switch to turn on](docs/images/screenshots/permission.png) |
| **Logs** | **Dark theme** |
| ![Log viewer filtered to crashes](docs/images/screenshots/logs.png) | ![Overview page in the dark theme](docs/images/screenshots/dark.png) |
| **Screen** | **Developer** |
| ![Screen page with the phone picture and buttons](docs/images/screenshots/screen.png) | ![Developer tools with a deep link and its result](docs/images/screenshots/developer.png) |

The screenshots use the built-in pretend phone, so the data in them is made up.

## Requirements

- [Node.js](https://nodejs.org) 20.19 or newer (or 22.12 or newer)
- [Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools), with `adb` on your `PATH`. Check with `adb version`.
- A phone with Developer options turned on. Wi-Fi pairing needs Android 11 or newer.
- For Live view: a current version of Chrome or Edge

It is developed on Windows 11 and has been tried with an Android 11 phone. macOS and Linux should work but have not been tested.

## Quick start

```sh
git clone https://github.com/Rajeshkumar02/adb-toolkit.git
cd adb-toolkit
npm install
npm run build
npm start
```

The app opens at <http://127.0.0.1:5177>. On Windows you can instead double-click `Start ADB QR.bat`, which installs and builds the first time.

To use another port, set the `PORT` environment variable. Set `NO_OPEN=1` to stop it opening a browser.

### Try it without a phone

```sh
npm run demo
```

This runs the app against a pretend phone with sample apps, files and logs. Live view still asks to download its component first.

## Connect your phone

| 1. Unlock Developer options | 2. Turn on debugging | 3. Pair |
| --- | --- | --- |
| <img src="docs/images/guides/developer-options.svg" alt="Tap Build number seven times" width="200"> | <img src="docs/images/guides/wireless-debugging.svg" alt="Turn on Wireless debugging" width="200"> | <img src="docs/images/guides/pair-qr.svg" alt="Scan the QR code" width="200"> |
| Settings → About phone, then tap **Build number** 7 times. | In Developer options, turn on **Wireless debugging** or **USB debugging**. | Open Wireless debugging, tap **Pair device with QR code** and scan the code on the Connect page. |

The phone and the computer must be on the same Wi-Fi network. Menu names differ a little between phone makers.

If QR pairing does not work on your network, use the **Pairing code** tab, or plug in a USB cable and press **Switch to Wi-Fi**.

## Permissions some phones need

Some phone makers block parts of `adb` until you turn on one more switch. When an action is blocked, the app says which switch you need and can open Developer options on the phone for you. Press **Try again** and it repeats the action.

| Phone | Switch in Developer options |
| --- | --- |
| Oppo, Realme, OnePlus | Disable permission monitoring |
| Xiaomi, Redmi, POCO | USB debugging (Security settings), and Install via USB for installing apps |
| Vivo, iQOO | USB debugging (Security settings) |

Only the person holding the phone can turn these on. The app cannot grant itself anything, and some things Android never allows without root.

## Live view

Live view uses the server part of [scrcpy](https://github.com/Genymobile/scrcpy) 5.2 (Apache-2.0).

- The first time, press **Download and continue**. The file (under 1 MB) comes from the official scrcpy release on GitHub and is checked against a pinned checksum. It is saved in `vendor/`.
- It is copied to the phone's temporary folder only while you watch, and removed afterwards.
- Starting takes a few seconds.
- Sound needs Android 11 or newer. On Android 11 the phone must be unlocked when you press Start. While sound plays on the computer, the phone's speaker is silent.
- Protected content, such as many banking apps and paid streaming services, shows a black picture or plays no sound. Android blocks its capture.
- **Record** keeps the video in the browser. It is saved to your computer only when you press Download.

No internet access? Download `scrcpy-server-v5.2` yourself and put it in `vendor/`, or point the `SCRCPY_SERVER` environment variable at it.

## Previews and downloads

Opening an image, video, audio file, PDF or text file shows it in the page. It is streamed from the phone and the server does not write it to disk. It is saved to your computer only when you press **Download**.

Which video and audio formats play depends on your browser. For other files, the app offers a download.

## Security

This app can erase data and install software on your phone, so:

- The server listens on `127.0.0.1` only. Other devices on your network cannot reach it.
- Requests from other websites are refused.
- There is no login. Any program running on your computer can call the server, just as it could run `adb` itself.
- Previewed HTML and SVG files are shown as plain text, so files from the phone cannot run scripts in the app.
- System folders cannot be deleted or moved, and the app's own port cannot be shared with the phone.

Turn off USB and Wireless debugging when you are not using them.

## Limitations

- Typing sends English letters, digits and symbols only. This is a limit of `adb`.
- Clearing one app's cache needs a newer Android version. Older ones can only trim all caches.
- Private app data and system partitions stay out of reach without root.
- There is no shell console and no fastboot support.
- Taps in Live view go through `adb`, so they respond more slowly than in the scrcpy desktop app.

## Development

```sh
npm run server   # API on port 5177
npm run dev      # in a second terminal: the UI with hot reload
npm test         # server checks against the pretend phone, no device needed
npm run build    # type check and production build
```

```text
server.js          HTTP server, request checks, static files
server/            one module per area (apps, files, live view, logs, ...)
src/pages/         one React component per page
src/components/    shared components; ui/ holds the shadcn/ui components
src/lib/           API client, live view player, helpers
test/              pretend phone and end-to-end server tests
docs/              website, user guide and images
```

## Contributing

Issues and pull requests are welcome. Please run `npm test` and `npm run build` before opening one. Phone makers change `adb` behaviour often, so reports that name your phone model and Android version are especially useful.

## License and credits

[MIT](LICENSE). Live view relies on [scrcpy](https://github.com/Genymobile/scrcpy) by Genymobile (Apache-2.0). The interface uses [shadcn/ui](https://ui.shadcn.com), [Radix UI](https://www.radix-ui.com), [Lucide](https://lucide.dev) icons and the [Geist](https://vercel.com/font) typeface.

Android is a trademark of Google LLC. This project is not affiliated with Google or Genymobile.
