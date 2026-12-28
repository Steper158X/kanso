[English](README.md) | [ภาษาไทย](README.th.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-light.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/logo.svg" />
    <img src="assets/logo.svg" width="112" height="112" alt="Kanso icon" />
  </picture>
</p>

<h1 align="center">Kanso</h1>

<p align="center">
  <strong>Your music, your server.</strong><br />
  A lightweight music player built in Rust with a native shell. Audio plays directly on your device, not in a browser.<br />
  Listen to your Navidrome or Subsonic-compatible library on Windows, Linux and Android.
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20Android-0078d4?style=flat-square" />
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-22c55e?style=flat-square" /></a>
</p>

<p align="center">
  <a href="https://github.com/Steper158X/kanso/releases"><strong>⬇️ Download Kanso</strong></a> ·
  <a href="https://steper158x.github.io/kanso/">Website</a>
</p>

<p align="center">
  <img src="docs/screenshots/en/home.webp" alt="Kanso home page with recently added, recently played and starred albums" width="100%" />
</p>

Kanso connects to the music server you already run and gives you a calm, clean
place to listen to it, on your computer and on your phone. There is no cloud
account and nothing to upload: your music and your listening stay between you
and your server.

## Contents

- [Why Kanso](#why-kanso)
- [Screenshots](#screenshots)
- [Features](#features)
- [Getting started](#getting-started)
- [License](#license)

## Why Kanso

| Feature                     | What you get                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------ |
| 🎵 **Your own server**      | Navidrome or any Subsonic / OpenSubsonic server. Save several and switch any time.   |
| ⬇️ **Offline listening**    | Download songs, albums and playlists and keep playing them with no connection.       |
| ♾️ **AutoMix**              | When the queue runs out, Kanso keeps going with songs similar to the one you played. |
| 📝 **Lyrics that follow along** | Synced lyrics, with readings under Japanese, Korean and Chinese lines.           |
| 🌙 **Sleep timer**          | Pause after 15 to 60 minutes, or at an exact time of day.                            |
| 🎶 **Real playlists**       | Create, edit, drag to reorder and give them your own covers.                         |
| 🎨 **Make it yours**        | Dark or light, Liquid Glass, 8 accent colors, 4 fonts, and 7 languages.              |
| 🔒 **Private by design**    | Passwords live in your system's credential store. No backend, no analytics.          |

## Screenshots

### Full-screen player

Choose a layout in **Settings → Appearance → Full screen player**.

<p align="center">
  <img src="docs/screenshots/en/now-playing.webp" alt="Classic player with the Afterglow cover beside synced lyrics" width="100%" />
  <br /><sub><b>Classic</b>: follow synced lyrics beside the album artwork</sub>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/tilt.webp" alt="Tilt: artwork leans with the pointer beside the queue" /><p align="center"><sub><b>Tilt</b>: artwork leans with the pointer beside the queue</sub></p></td>
    <td width="50%"><img src="docs/screenshots/en/cover.webp" alt="Big cover: edge-to-edge artwork on the left, lyrics on the right" /><p align="center"><sub><b>Big cover</b>: edge-to-edge artwork on the left, lyrics on the right</sub></p></td>
  </tr>
</table>

### Themes and library

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/light.webp" alt="Light: a floating player with teal controls" /><p align="center"><sub><b>Light</b>: a floating player with teal controls</sub></p></td>
    <td width="50%"><img src="docs/screenshots/en/glass.webp" alt="Liquid Glass: dark theme with a translucent bar and orange controls" /><p align="center"><sub><b>Liquid Glass</b>: dark theme with a translucent bar and orange controls</sub></p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/album.webp" alt="Album page with Play all, Shuffle, rating and the track list" /><p align="center"><sub><b>Album</b>: play, shuffle, star, rate and download</sub></p></td>
    <td width="50%"><img src="docs/screenshots/en/settings.webp" alt="Settings open on Appearance with theme, display style, accent color and Liquid Glass controls" /><p align="center"><sub><b>Settings</b>: make Kanso look the way you like</sub></p></td>
  </tr>
</table>

<sub>Screenshots use sample music data and the public Navidrome demo server.</sub>

## Features

### 📚 Library

- **Home**: recently added, recently played, starred albums and random picks,
  each with a *See all* page.
- **Albums**: album pages with play count, ratings, multi-disc albums split by
  disc, and a full-size cover viewer.
- **Artists**: each artist's albums and top songs.
- **Genres**: every genre on your server, with a filter as you type.
- **Search**: songs, albums and artists, on an *All* tab or one tab each.
- **Favorites**: the songs, albums and artists you starred, in one place.
- **Ratings**: rate songs and albums from 1 to 5 stars.
- **Profile**: total plays, most played albums, top artists, most played songs
  and your recent listening, straight from your server.
- **Share**: create a link to a song with an optional expiration, description
  and download permission (needs `ND_ENABLESHARING=true` in Navidrome).
- **Several servers**: save more than one and switch between them.

### ⬇️ Downloads & offline

- **Download anything**: a single song, or a whole album or playlist at once.
- **Play offline**: downloaded songs play from your device instead of
  streaming, and keep working when the server or the network is away.
- **Downloads page**: your saved songs plus what is still downloading.
- **Download favorites**: optionally download a song as soon as you heart it.
- **Your choice of file**: keep the original, or let the server convert it to
  MP3, AAC, Opus or FLAC to save space.
- **Folder & storage**: pick the folder, and see how much space downloads use
  and how much is free.
- **Cover cache**: artwork is kept on disk so it appears instantly, even after
  a restart.

### 🎶 Playlists

- **Create & edit**: name, description, and public or private.
- **Custom covers**: use your own JPEG, PNG, WebP or GIF (needs Navidrome 0.61
  or later).
- **Add from anywhere**: open any song's menu and choose *Add to playlist*,
  with a quick filter to find the right one.
- **Drag to reorder**, remove songs, or delete playlists you no longer need.

### ▶️ Playback

- **Queue**: play now, play next, add to queue, remove, or clear.
- **Controls**: shuffle, repeat (off, all or one), seek, volume and mute.
- **AutoMix & track radio**: keep playing songs similar to the current one
  (needs Last.fm or another similar-songs agent on your server).
- **Sleep timer**: 15, 30, 45 or 60 minutes, or pause at an exact time.
- **Picks up where you left off**: your queue and position come back when you
  open the app again.
- **Lyrics**: from your server, following the song when they are synced. Blur
  the lines around the one being sung, show readings for Japanese, Korean and
  Chinese, or keep the lyrics beside the queue.
- **Song info**: format, bit rate, sample rate, bit depth, channels, file size,
  play count and more.
- **Streaming quality**: the original file, or MP3, AAC, Opus or FLAC with an
  optional bitrate limit. DSD files (DSF and DFF) are played as FLAC.
- **Scrobbling**: send your plays back to the server so play counts stay right,
  or turn it off.
- **Discord Rich Presence**: show what you are listening to on Discord
  (desktop, optional).

### 🎨 Personalization

- **Languages**: English, Thai, Simplified Chinese, Spanish, Portuguese,
  German and French.
- **Themes**: dark, light, or follow your system.
- **Liquid Glass**: translucent panels with adjustable blur and brightness.
- **Accent colors**: purple, blue, teal, green, orange, red, pink or black and white.
- **Fonts**: system default, **Inter**, **Prompt** or **Sarabun**, all with
  good Thai support.
- **App layout**: the classic sidebar, or rounded panels with an icon menu and a
  floating player bar.
- **Player layout**: dock the player bar at the bottom or let it float.

### 🖥️ Windows

- A clean window with its own title bar and a sidebar you can fold away.
- Works with the media keys on your keyboard and the Windows media controls.

### 📱 Android

- A phone layout built for touch, with the same library and settings.
- Keeps playing in the background, with controls in the notification and on
  the lock screen.

### 🔒 Privacy

- Passwords are stored in your system's credential store, never in a plain
  settings file.
- Your music and account stay on your server. Kanso has no backend, no
  analytics and no tracking.

## Getting started

1. Download Kanso for your device from the
   [**Releases page**](https://github.com/Steper158X/kanso/releases):
   the installer for **Windows**; the `.AppImage`, `.deb` (Debian, Ubuntu) or
   `.rpm` (Fedora, openSUSE) for **Linux**; or the `.apk` for **Android** (8.0
   or later).
2. Install and open it.
3. Enter your server's address, your username and your password, then press
   **Connect**.

<p align="center">
  <img src="docs/screenshots/en/setup.webp" alt="The Connect your music server screen with server name, URL, username and password fields" width="80%" />
</p>

That's it: your library opens on the Home page.

> [!TIP]
> No server yet? Kanso needs one to play music. [Navidrome](https://www.navidrome.org/)
> is free and runs on almost anything.

## License

Released under the [Apache License 2.0](LICENSE).
