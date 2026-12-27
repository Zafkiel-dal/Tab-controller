# Media Controller

A browser extension for per-tab control of video and audio: boost volume up to 500% and set playback speed from 0.10x to 16x.

<p align="center">
  <img src="assets/previews/popup.png" width="360" alt="Popup panel with volume, playback speed and preset controls">
</p>

## Install

| Browser | Link |
| :--- | :--- |
| <img src="https://raw.githubusercontent.com/alrra/browser-logos/main/src/chrome/chrome_48x48.png" width="20" height="20" alt=""> <img src="https://raw.githubusercontent.com/alrra/browser-logos/main/src/edge/edge_48x48.png" width="20" height="20" alt=""> <img src="https://raw.githubusercontent.com/alrra/browser-logos/main/src/brave/brave_48x48.png" width="20" height="20" alt=""> <br>Chrome, Edge, Brave and other Chromium browsers | [Chrome Web Store](https://chromewebstore.google.com/detail/volume-booster-video-spee/mimbgeljdhgcmenoplikfeeicimfjjai) |
| <img src="https://raw.githubusercontent.com/alrra/browser-logos/main/src/firefox/firefox_48x48.png" width="20" height="20" alt=""> <br>Firefox 142 or later | [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/media-controller_ets/) |

## Features

- **Volume boost** up to 500% using the Web Audio API
- **Speed control** from 0.10x to 16x
- **On-video controls** for speed, volume, reset, presets and badge opacity
- **Popup panel** with sliders, quick buttons, preset management and dark/light theme
- **Presets** saved per tab, per domain or globally
- **Site sync:** speed changes made with a site's own player controls are picked up

## Usage

### On-video badge

A small badge appears over each video. Hover over (or tap) an item to open its control.

| Item | Action |
| :--- | :--- |
| Speed | Step by 0.05x or return to 1x |
| Volume | Slider from 0% to 500% |
| Reset | Return to 1x and 100% |
| Save | Store or clear a preset |
| Eye | Change the badge's idle opacity |

<p align="center">
  <img src="assets/previews/overlay.png" width="500" alt="On-video badge with the preset menu open">
</p>

Drag an empty area of the badge to move it.

### Popup

Click the toolbar icon to adjust the current tab and manage presets.

## Presets

Without a preset, changes are temporary. Save one to keep your settings.

| Preset | Applies to |
| :--- | :--- |
| **Tab (T)** | The current tab, on any site it visits |
| **Domain (D)** | Every page on the current website |
| **Global (G)** | All websites |

When more than one preset matches, Tab takes priority over Domain, and Domain over Global. Saving a broader preset removes the narrower ones for the current tab and site.

Clearing removes one level at a time: Tab first, then Domain, then Global.

## Known limitations

- Videos served from another origin without CORS headers cannot be boosted above 100%. This is a browser security restriction. Speed and volume from 0% to 100% still work.
- The badge is not shown when the `<video>` element itself is in fullscreen.
- Domain presets may not apply to videos embedded from another website.

## Privacy

Settings are stored locally in your browser. The extension collects no data and sends nothing to any server.

## Development

```bash
npm install
npm test                  # run the test suite
npm run build:manifests   # generate Chrome and Firefox manifests in dist/
```

To load from source in a Chromium browser, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the project folder.

## License

[MIT](LICENSE)
