[English](README.md) | [ภาษาไทย](README.th.md)

<p align="center">
  <img src="assets/logo.svg" alt="Kanso logo" width="96">
</p>

# Kanso

Kanso is a lightweight music player for your own music server. It connects to
[Navidrome](https://www.navidrome.org/) or any other Subsonic-compatible server
and streams your library to Windows and Android, with synced lyrics, playlists,
favorites and offline downloads.

Kanso does not play files from a local folder on its own: your music lives on
the server, and Kanso is the app you listen with.

![Kanso home page showing recently added, recently played and starred albums from the Navidrome demo server](docs/screenshots/en/home.webp)

## Contents

- [Features](#features)
- [Supported audio formats](#supported-audio-formats)
- [Installation](#installation)
- [Getting started](#getting-started)
- [How to use Kanso](#how-to-use-kanso)
- [Settings](#settings)
- [Keyboard and media controls](#keyboard-and-media-controls)
- [Building from source](#building-from-source)
- [Acknowledgements](#acknowledgements)
- [License](#license)

## Features

**Library**
- Browse albums (sorted by newest, recently played, name, artist, most played, starred or random), artists, genres and playlists.
- Home page with recently added, recently played, random picks, starred albums and "Picked for you" suggestions.
- Search songs, albums and artists on your server.
- Favorites: star songs and albums, see everything starred on the server (artists too), and rate songs from 1 to 5 stars.
- Profile page with your listening data from the server: total plays, most played albums, artists and songs, and recent plays.

**Playback**
- Play queue with play next, add to queue, clear and remove.
- Shuffle, and repeat (off, all, or one song).
- AutoMix and track radio: keep playing songs similar to the current one (needs Last.fm or another similar-tracks agent enabled on the server).
- Sleep timer: stop after 15, 30, 45 or 60 minutes, or at a set time.
- Scrobbling: plays are reported back to the server so play counts stay in sync.
- Resumes where you left off.

**Lyrics**
- Synced and plain lyrics from the server.
- Optional phonetic line under Japanese, Korean and Chinese lyrics (romaji, romanization and pinyin).
- Blur for the lines around the one being sung, a current-line marker, and a lyrics panel beside the queue.

**Playlists**
- Create, rename, describe, delete and make playlists public or private.
- Add songs from anywhere, reorder them by dragging, and set a custom cover (needs Navidrome 0.61 or later).

**Offline**
- Download songs, albums and playlists to play without a connection.
- Choose the download folder, file format, folder layout and how many songs download at once.
- Optionally download a song automatically when you add it to favorites.
- Cover art cache on disk so artwork loads instantly.

**More**
- Song info (format, bit rate, sample rate, bit depth, play count and more) and share links.
- Discord Rich Presence on desktop: show what you are listening to on your Discord profile.
- Several servers: save more than one and switch between them. Passwords are kept in the system's credential store, not in the app's files.
- Themes: light, dark or follow the system, seven accent colors, a "Liquid Glass" style and a choice of fonts.
- Interface in English, Thai, Simplified Chinese, Spanish, Portuguese, German and French.

## Supported audio formats

Kanso plays what your server streams, so the formats you can play depend on
your server and its transcoding setup.

- By default Kanso asks for the **original file**.
- In Settings → Playback you can ask the server to convert to **MP3**, **AAC**,
  **Opus** or **FLAC**, and set a maximum bitrate (96 to 320 kbps).
- **DSD** files (`.dsf`, `.dff`) are always requested as FLAC, and if a song
  fails to play Kanso retries it as FLAC.
- Downloads can keep the original file or be converted to MP3, AAC, Opus or FLAC.

## Installation

Kanso runs on **Windows** and **Android**.

Download the latest version from the
[Releases page](https://github.com/Steper158X/kanso/releases):

- **Windows:** run the installer (`Kanso-…-setup.exe`). A `.zip` build is
  also published. The app is not code-signed yet, so Windows SmartScreen may
  warn you the first time; choose "More info" → "Run anyway".
- **Android:** download `Kanso-<version>.apk` on your phone and open it. You
  may need to allow installing apps from your browser or file manager.
  Android 8.0 or later is required.

You also need a running Navidrome (or other Subsonic-compatible) server with
your music on it.

## Getting started

1. Open Kanso. The first screen asks you to connect a server.
2. Enter a **Server name** (any label), the **Server URL** (for example
   `https://music.example.com`), your **Username** and **Password**.
3. Leave **Save password** on if you want Kanso to remember it.
4. Press **Test connection** to check it, then **Connect**.

Your library opens on the Home page.

![The Connect your music server screen with server name, URL, username and password fields](docs/screenshots/en/setup.webp)

## How to use Kanso

On a wide window, use the sidebar on the left. On a phone, use the tabs at the
bottom (Home, Search, Library, Settings); Library holds Playlists, Favorites,
Artists, Albums, Genres, Downloads and Profile.

### Play music

1. Open an album, artist, playlist or genre, or search for a song.
2. Press a song to play it, or press **Play all** or **Shuffle**.
3. Control playback from the player bar: play/pause, previous, next, shuffle,
   repeat, volume and the seek bar.
4. Press the player bar (or the cover) to open the full screen player with
   lyrics and the queue.

![An album page with Play all and Shuffle buttons, the track list, and the player bar at the bottom](docs/screenshots/en/album.webp)

![The full screen player showing the album cover, song title and playback controls](docs/screenshots/en/now-playing.webp)

### Song menu

Every song has a menu: press the **⋯** button, or right-click the song on
desktop. From there you can:

- Play, play next, add to queue, or start track radio
- Add to favorites, add to a playlist, or rate it
- Go to the album or artist
- Download it, or remove or cancel a download
- Share it or view song info

### Manage the queue

1. Open the queue from the player bar.
2. Remove songs from it, or press **Clear queue** to empty it.
3. Turn on **AutoMix** (the ∞ button) to keep the music going with similar
   songs after the queue ends.

### Create a playlist

1. Go to **Playlists** and press **New playlist**.
2. Enter a name and an optional description, choose public or private, and
   optionally pick a cover (JPEG, PNG, WebP or GIF, under 10 MB).
3. Press **Create**.
4. To add songs, open any song's menu and choose **Add to playlist**.
5. In the playlist, use **Reorder songs** to drag songs into a new order, or
   remove a song from its menu.

### Favorites and ratings

- Press the heart on a song to add it to favorites, or star an album from its page.
- The **Favorites** page shows the songs, albums and artists starred on the server.
- Rate a song from its menu with **Rating** (1 to 5 stars).

### Listen offline

1. Choose **Download** from a song's menu, or use the download button on an
   album or playlist.
2. Follow progress on the **Downloads** page.
3. With **Play downloaded files** on (Settings → Downloads), downloaded songs
   play from your device even without a connection.

The Downloads page and its settings appear only on devices that support
downloads.

### Set a sleep timer

1. Open the sleep timer from the player.
2. Pick 15, 30, 45 or 60 minutes, or enter a time to pause at.
3. To stop it, open the timer again and press **Cancel timer**.

### Share a song

1. Choose **Share** from the song's menu.
2. Set an expiration (or keep the server default), a description, and whether
   people can download the file.
3. Copy the link or open it in the browser.

Sharing must be turned on in Navidrome (`ND_ENABLESHARING=true`).

### Add or switch servers

1. Open **Settings → Servers**.
2. Press **Add server** to add another, or **Switch** to change the active one.

## Settings

Open **Settings** from the sidebar or the Settings tab.

![The Settings dialog open on Appearance, with theme, display style, accent color, font and language options](docs/screenshots/en/settings.webp)

| Section | What you can change |
|---|---|
| Appearance | Theme (system, light, dark), display style (Standard or Liquid Glass), accent color, font, language, player layout (docked or floating) |
| Playback | Scrobbling, Discord Rich Presence (desktop), maximum bitrate, stream format |
| Downloads | Download folder, play downloaded files, download favorites, download format, storage used |
| Cache | Cover art cache on or off, maximum size, refresh age, clear cache |
| Lyrics | Lyrics beside the queue, phonetic lyrics, blur other lines, smooth blur |
| Servers | Switch, add and manage servers |
| About | Version, automatic update checks, and **Check for updates** |

## Keyboard and media controls

Kanso has no in-app keyboard shortcuts of its own. It works with your system's
media controls instead:

- **Windows:** the media keys on your keyboard (play/pause, next, previous)
  and the Windows media flyout.
- **Android:** the media notification and lock screen controls. Music keeps
  playing while the app is in the background.

## Building from source

Kanso is written in TSX for [nsh](https://nsh.dev/docs) (version 0.8.1), with
a small Rust crate in `ext/kanso-native` for the system credential store,
media controls, Discord presence and the folder picker.

### Requirements

- [nsh](https://nsh.dev/docs) 0.8.1
- A Rust toolchain (for `ext/kanso-native`)
- For Android builds: the Android SDK with platform `android-35`
  (`sdkmanager "platforms;android-35"`) and the NDK
- Optional, for the Windows installer: Inno Setup 6
  (`winget install JRSoftware.InnoSetup`)

### Commands

```sh
git clone https://github.com/Steper158X/kanso.git
cd kanso

nsh run                              # run the app with hot reload
nsh check                            # type check (and cargo check the Rust crate)
nsh test                             # run the tests

nsh package --target windows         # Windows build (and installer if Inno Setup is installed)
nsh package --target android         # Android APK (signed with a debug key)
```

Packages are written to `.nsh/out`.

Maintainers build signed releases with `scripts/release.ps1`, which needs the
release keys in `~/.kanso-keys`; see the comments at the top of the script.

## Acknowledgements

- Fonts: Inter, Prompt and Sarabun, under the SIL Open Font License
  (`assets/fonts/OFL-*.txt`).
- Lyrics readings use kuromoji, wanakana and pinyin-pro; see
  `vendor/README.md` for versions and licenses.

## License

Kanso is licensed under the [Apache License 2.0](LICENSE).
