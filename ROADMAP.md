# Kanso: แผนย้ายโค้ดจาก StepUnder

Kanso คือแอปฟังเพลงจาก Navidrome/Subsonic ที่เขียนด้วย [nsh](https://nsh.dev/docs) (TSX บน QuickJS)
และจะย้ายโค้ดมาจาก StepUnder (SolidJS + Tauri 2 + mpv)

- ต้นฉบับ: `F:\coding\StepUnder` ที่ commit `47b91cf`
- อ่านโค้ดเดิมได้ที่ `F:\coding\StepUnder\src` (ไม่มีสำเนาใน repo นี้แล้ว) ห้าม import จากที่นั่น
- โค้ดที่ย้ายแล้วเอาไว้ใน `src/` ส่วน entry ของแอปคือ `App.tsx`

ทุกครั้งที่ย้ายเสร็จหนึ่งขั้น ให้รัน `nsh check` และ `nsh test` ให้ผ่าน แล้วติ๊ก checkbox ในไฟล์นี้

---

## 0. กฎการย้าย (อ่านก่อนเริ่ม)

1. **อย่าคัดลอกไปทั้งไฟล์** ให้อ่านไฟล์ต้นฉบับ แล้วเขียนใหม่ให้เป็นแบบ nsh โดยคงพฤติกรรมเดิมไว้
2. **ของที่ใช้แทนกันบ่อย** (ข้อมูล nsh มาจาก docs v0.8.1 ช่องที่มีเครื่องหมาย ❓ ยังไม่ได้ยืนยัน ให้เช็ค docs ก่อนใช้)

   | StepUnder (Solid/Tauri) | Kanso (nsh) |
   |---|---|
   | `createSignal(x)` → `[get, set]` | `signal(x)` → `s()`, `s.set(v)`, `s.update(fn)` |
   | `createMemo` / `createEffect` / `onCleanup` | `computed` / `effect` / `cleanup` |
   | `createResource` | `resource(async ({ signal }) => …)` |
   | `<Show>` / `<For>` | `<If when else>` / `<Each of>` (ไม่ต้อง import) |
   | `<div>`, `<span>`, `<button>` | `<View>`, `<Text>`, `<View role="button" onPress>` / `Button` จาก `nsh/base` |
   | ข้อความเปล่า ๆ ใน `<div>` | ต้องห่อด้วย `<Text>` ทุกครั้ง |
   | `<img>` | `<Image>` |
   | virtual list (`@tanstack/solid-virtual`) | `<List>` ❓ |
   | Tailwind 4 + shadcn tokens | `class="…"` ของ nsh ใช้ token เดียวกัน (`bg-background`, `text-foreground`, `rounded-(--radius)`) |
   | `solid-js/store` (`createStore`, `produce`, `reconcile`) | ใช้ `signal` ที่เก็บ object/array แบบ immutable หรือแยกเป็นหลาย signal ❓ |
   | `@solidjs/router` | `createNavStack`, `NavStack`, `NavPage` จาก `nsh/base` (เป็น stack แบบ push/pop ไม่ได้ใช้ URL) ดู https://nsh.dev/elements/nav-stack |
   | `@tauri-apps/plugin-http` fetch | global `fetch` (มีให้ใช้เลย) |
   | `@tauri-apps/plugin-store` / `localStorage` | `src/lib/storage.ts` (`Storage` จาก `nsh`) |
   | `invoke("mpv_*")` | `AudioPlayer` จาก `nsh` |
   | Kobalte (`@kobalte/core`) dialog/menu/select/slider | เขียน component เองด้วย `Overlay` + `View` |
   | `lucide-solid` icons | ❓ ใช้ SVG/`Image` หรือ nshm ที่มีไอคอน |
   | `solid-motionone`, `auto-animate` | ❓ ดู docs เรื่อง animation หรือตัดออกไปก่อน |

3. **อ่าน prop เป็น `props.x`** ห้าม destructure เพราะค่าจะไม่อัปเดตตาม
4. **capabilities** เมื่อ `nsh.json` ประกาศ `capabilities` แล้ว ทุกหมวดที่ไม่ได้ระบุจะถูกปฏิเสธ (หน้าต่าง, เสียง, ไฟล์ ฯลฯ) ถ้าใช้ API ใหม่ของ nsh ต้องเพิ่มหมวดนั้นด้วย ส่วน `fs` ถูกปฏิเสธแม้ไม่ได้ประกาศอะไร จึงต้องให้ `fs.read`/`fs.write` ที่ `${dataDir}` ไว้สำหรับแคชปกและไฟล์ดาวน์โหลด และ `network.hosts` ต้องเป็น `["*"]` เพราะ URL ของ server ผู้ใช้กรอกเอง อย่าล็อก host ตายตัว

---

## บันทึกความคืบหน้า

- 2026-12-08: Phase 1 ทำเสร็จแล้ว 4 ไฟล์ ได้แก่ types, md5, subsonic, phonetic (เฉพาะเกาหลี) `nsh check` ผ่าน และ `nsh test` ผ่าน 12/12
  - `subsonic.ts` เปลี่ยนจาก fetch ของ Tauri เป็น global `fetch` แล้ว ส่วน `coverSrc` ตอนนี้คืน URL ของ server ตรง ๆ และ `CLIENT_NAME = "Kanso"`
  - วิธีเทสต์: ใน `*.test.ts` แทน `globalThis.fetch` ด้วยตัวปลอมได้เลย (ดูตัวอย่างที่ `src/lib/subsonic.test.ts`)
- 2026-12-08: **Phase 1 เสร็จ** (เหลือแค่ image.ts ที่เลื่อนไป Phase 4) `nsh test` ผ่าน 33/33
  - `format.ts`: `formatDate(value, locale)` รับ BCP 47 string ตรง ๆ (เดิมเรียก `intlLocale` จาก i18n) ตอนทำ i18n ให้ส่ง `intlLocale()` เข้าไป
  - `search-pagination.ts`: เดิมรับ Solid accessor ตอนนี้เปลี่ยนเป็น `createSearchPagination(scope?)` ที่คืน `{ state, scope, setScope, retry, loadMore, dispose }` ให้ component เรียก `setScope` ใน `effect` และเรียก `dispose` ใน `cleanup`
  - `sleep-timer.test.ts`: เทสต์ DST ของเดิมไม่ได้ย้ายมา เพราะ nsh test ตั้ง TZ ไม่ได้
  - **ขั้นต่อไป: Phase 2** เริ่มจาก `storage.ts` (ใช้ `Storage` จาก `nsh`: getItem/setItem เป็น async, เก็บ string, จุได้ 5MB)
- 2026-12-08: Phase 2 เสร็จไป 4 ไฟล์ ได้แก่ storage, secrets, i18n, servers `nsh test` ผ่าน 39/39
  - `storage.ts`: ใช้ `Storage` ของ nsh เก็บเป็น JSON โดยมี prefix `kanso:` (ไม่ได้แยกไฟล์ `playerPosition` แบบที่ StepUnder ทำ)
  - `secrets.ts`: ตอนแรกเก็บใน `Storage` (ไม่เข้ารหัส) **ตอนนี้ย้ายไปไว้ใน credential store ของระบบแล้ว** ดูบันทึกวันที่ 2026-12-09
  - `i18n`: ใช้ `signal` แล้ว ชื่อ "StepUnder" ใน locales เปลี่ยนเป็น "Kanso" หมดแล้ว ตอนเปิดแอปครั้งแรกจะเลือกภาษาตามเครื่อง (`localeFromTag(locale())`) ส่วน `setLocale` เปลี่ยนเป็น async
  - `state/servers.ts`: เดิมเป็น Solid context ตอนนี้เป็น store ธรรมดาแบบ `useServers()` (singleton) หรือ `createServersStore()` ตอนเปิดแอปต้องเรียก `init()` ส่วนการต่อใหม่เมื่อกลับมาออนไลน์ ให้ component เรียก `reconnect()` ใน `effect` ที่อ่าน `network()`
- 2026-12-08: **Phase 2 เสร็จ** `nsh test` ผ่าน 43/43
  - `state/settings.ts`: ทุก setting สร้างจาก helper `setting(key, default, parse)` เรียกใช้แบบ `theme()`, `theme.set(v)`, `glassBlur.set(v, false)` (ไม่บันทึกระหว่างลาก slider) **API เปลี่ยนจาก StepUnder ที่เคยใช้ `setTheme(v)`** ตอนย้าย UI ให้เปลี่ยน `setX(v)` เป็น `x.set(v)`
    มีแค่ theme ที่มีผลกับแอปจริง (ผ่าน `setColorScheme`) ส่วน accent/font/glass/coverShape ยังเก็บค่าไว้เฉย ๆ รอ Phase 4
    ตัดออก: `audioPlayer` (web/mpv), `audioDeviceId`, `mpvAudioDevice`, `discordPresence`, `windowEffect`, `windowOpacity`, `sidebarAnimated`, `darkActive` (ใช้ `colorScheme()` ของ nsh แทน)
  - `state/playlists.ts`: เดิมเป็น provider ที่วาด dialog เองและเรียก router ตอนนี้ dialog เปิดอยู่หรือไม่เก็บไว้ใน `dialog()` และการเปลี่ยนหน้าส่งเข้ามาเป็น `navigation` ส่วน `reload()` ต้องเรียกเองเมื่อ `servers.client()` เปลี่ยน
  - `state/toasts.ts`: ใหม่ แยกรายการ toast ออกมาจาก `components/toaster.tsx` ให้ store เรียก `toast()` ได้โดยไม่ต้องมี UI
  - ยังไม่ได้ย้าย: `state/downloads.ts`, `state/cover-cache.ts` (ไปอยู่ Phase 5) และ `state/visualizer-settings.ts` (ทำพร้อม visualizer)
- 2026-12-08: **Phase 3 (ตัวเล่น) เสร็จ** `nsh test` ผ่าน 50/50
  - `player/engine.ts`: interface `AudioEngine` ครอบ `AudioPlayer` ของ nsh ไว้ (`nshEngine`) ในเทสต์ใช้ `FakeEngine` แทนได้ ดูตัวอย่างที่ `player/store.test.ts` หนึ่ง engine เล่นได้หนึ่ง URL เปลี่ยนเพลงเมื่อไหร่ก็สร้าง engine ใหม่
  - `player/radio.ts`: แยก `fetchRadioSongs` ออกมาเป็นฟังก์ชันล้วน
  - `player/store.ts`: `createPlayer({ servers, engine, localPathFor })` หรือ `usePlayer()` (singleton) ไม่มี effect แล้ว ทุก action เรียก `patch()` ซึ่งจัดการบันทึก ปรับเสียง และเติม radio ต่อให้เอง
    - **API ที่เปลี่ยน:** `state` เปลี่ยนเป็น accessor ต้องเรียก `player.state().queue` (เดิมใช้ `player.state.queue`)
    - **ตอนเปิดแอปต้องเรียก:** `await player.init()` หลัง `servers.init()` และใน `effect` ระดับแอปให้เรียก `player.syncServer()` ทุกครั้งที่ `servers.activeId()` เปลี่ยน ส่วน `player.reconcileSleepTimer()` ให้เรียกเมื่อ `lifecycle()` กลับมาเป็น `"active"`
    - fallback: ถ้า engine แจ้ง error `decode`/`not-supported` จะสลับไปเล่น FLAC ที่ server แปลงให้ ถ้าเป็น error อื่นจะลองเล่นจาก server แทนไฟล์ในเครื่อง
    - ตัดออก: mpv, ExoPlayer, Discord, การเลือก audio device, `webAudio`/`prepareVisualizer` (visualizer)
    - ⚠️ **nsh 0.8 ไม่มี media session** จึงยังไม่มีปุ่มควบคุมบน lock screen, การแจ้งเตือน Android และ media keys ต้องหาทางทำ (nshm?)
    - ไฟล์ที่ดาวน์โหลดไว้: ช่อง `localPathFor` เตรียมไว้แล้ว รอ Phase 5
- 2026-12-08: **Phase 4 เริ่มแล้ว: แอปใช้งานได้ครบวงจรขั้นต่ำ** `nsh test` ผ่าน 51/51 และ `nsh build` ผ่าน
  - `App.tsx` → `src/app.tsx`: ฟังก์ชัน `boot()` เรียก init ทุกอย่าง และมี effect ระดับแอปสามตัว (`syncServer`, sleep timer ตอน `lifecycle` กลับมา active, `reconnect` ตอน `network` กลับมา) ถ้ายังไม่มี client จะแสดง `SetupPage` ถ้ามีแล้วจะแสดง `Library` (`NavStack`: home → album) พร้อม `PlayerBar` และ toasts
  - หน้าที่มีแล้วแต่ยังเป็นแบบขั้นต่ำ: `routes/setup.tsx`, `components/server-form.tsx` (ครบตาม StepUnder), `routes/home.tsx` (มีแค่ "Recently added"), `routes/album.tsx`, `components/player-bar.tsx`, `components/cover.tsx`
  - `App.test.tsx` เป็นเทสต์ end-to-end: กรอก server → เปิดอัลบั้ม → เล่น → เพลงจบแล้วไปเพลงถัดไป → หยุด (ใช้ `network` stub กับ `app.audio()`, `app.endAudio()`)
  - เรื่อง nsh ที่ควรรู้ตอนทำ UI: `numberOfLines` ใช้ไม่ได้ ให้ใช้ class `line-clamp-1` แทน, `If`/`Each` ไม่ต้อง import, `Each`/`List` ส่ง item มาเป็น accessor (`item()`), selector ในเทสต์ใช้ `id:<testID>`, `text:...`, `a >> b`
- 2026-12-08: ไอคอน + หน้าเล่นเต็มจอ ผ่าน 53/53
  - **ไอคอน:** `components/icon.tsx` (`<Icon name="Play" size color filled />`) วาดด้วย `Canvas` + `Path2D` จาก `components/icon-paths.ts` ซึ่งสร้างด้วย `scripts/gen-icons.mjs` จาก lucide-solid ของ StepUnder ได้ 85 ไอคอน ครบทุกตัวที่ StepUnder ใช้ ถ้าต้องการไอคอนเพิ่ม ให้แก้สคริปต์แล้วรันใหม่ ส่วน `color` ใส่ได้ทั้งชื่อ token (`"primary-foreground"`) หรือสีตรง ๆ
  - `components/now-playing.tsx`: หน้าเล่นเต็มจอเป็น `Dialog` มีปก, seek `Slider`, ปุ่ม shuffle/prev/play/next/repeat และสลับไปดูเนื้อเพลงหรือคิวได้ (`QueueView` export ไว้ให้ใช้ซ้ำ)
    ยังไม่มี: ปุ่ม favorite/rating, blur ของเนื้อเพลง, การเลื่อนตามบรรทัดที่กำลังร้อง, visualizer, เลือก output
  - `player/lyrics.ts`: `loadLyrics` (มี cache), `withPhonetics`, `activeLine`
  - **ขั้นต่อไป:** `track-row` + `track-menu` (เพิ่มเข้าคิว / เล่นถัดไป / เพิ่มลง playlist / radio / ดาว) แล้วทำ artists, search, playlists, favorites, settings
- 2026-12-08: **หน้าหลักครบทุกหน้าแล้ว** `nsh test` ผ่าน 55/55
  - `src/navigation.ts`: มี `Route` ทุกหน้า และ `useNav()` ซึ่งเป็น NavStack ตัวเดียวของแอป (มี `openAlbum`/`openArtist`/`openPlaylist`) ใน `app.tsx` มี `Page`/`title` ไว้ map route ไปเป็นหน้า และ `TabBar` (Home/Search/Library) ซึ่งแต่ละแท็บจะ `setRoutes` ไปที่ root ของตัวเอง ถ้าเปลี่ยน server จะกลับไปหน้า home
  - `components/track-row.tsx` (เลข/ปก, ชื่อ, ศิลปิน, ปุ่มหัวใจ, เมนู, ความยาว) และ `track-menu.tsx` (`MenuButton`: play, play next, add to queue, radio, ดาว, add to playlist, remove, go to album/artist) มี `toggleStar(song)` ให้ใช้ซ้ำ และ `iconSvg(name)` ไว้ส่ง SVG ให้เมนูของระบบบน Android
  - `components/common.tsx`: `Loading`, `ErrorState`, `EmptyState`, `Section`, `AlbumRow`, `AlbumTile`/`AlbumShelf` (เลื่อนแนวนอน), `ArtistRow`, `Segmented` (ใช้ `Tabs`)
  - `components/controls.tsx`: `Toggle` (Switch) และ `Check` (Checkbox) **ต้องใส่ trackClass/thumbClass เอง** เพราะ Switch ของ nsh ไม่มีหน้าตาของตัวเอง ถ้าไม่ใส่ขนาดจะเป็น 0 แล้วกดไม่ได้
  - หน้าที่ทำแล้ว: home (shelf: recently added/played, starred, random และ "See all" ไปที่ `albums`), albums, album, artists, artist, search (debounce 300 ms, `createSearchPagination`, แท็บ all/songs/albums/artists, โหลดเพิ่มด้วย `onLoadMore`), playlists, playlist (เล่น/สุ่ม/แก้/ลบ/เอาเพลงออก), favorites, genres/genre, library, settings (theme, ภาษา, scrobble, bitrate, format, phonetic lyrics, servers: สลับ/เพิ่ม/ใส่รหัสผ่าน)
  - `components/playlist-dialogs.tsx`: form, add-to, delete โดยใช้ `usePlaylists().dialog()` และ `usePlaylists()` เป็น singleton ที่ต่อกับ navigation แล้ว
  - **ข้อจำกัดของเทสต์:** headless แบบโทรศัพท์ (ค่า default) กด `MenuButton` ไม่ได้ ต้อง `open(..., { platform: "windows" })` แล้วตามด้วย `app.press("id:menu-…")` + `app.chooseMenuItem(label)` (ดู `Pages.test.tsx`) ส่วน `List` ที่อยู่ใน `Dialog` สูง 0 ให้ใช้ `Scroll` + `Each` แทน
  - เพิ่มแล้ว (commit ถัดมา): `components/song-dialogs.tsx` (`openSongInfo`, `openShare`) ใช้ `lib/song-info.ts` ที่ port มาจาก StepUnder และมี rating เป็น submenu (`singleSelection`) ใน track menu (`rateSong`)
  - รูปปก playlist: ใช้ `Picker.pickImages({ maxDimension: 1200 })` แทน `image.ts` ในฟอร์ม playlist แล้ว
  - **ยังไม่ทำ:** profile, หน้า servers แยก, appearance ที่เหลือ (accent/font), sidebar สำหรับจอกว้าง, การลากเรียงเพลงใน playlist
  - เพิ่มแล้ว: หัวใจ + track menu ในหน้าเล่นเต็มจอ, `RangeSlider` ใน `controls.tsx` (Slider ของ nsh ต้องใส่ track/indicator/range/thumb class เอง), `Sidebar` ใน `app.tsx` เมื่อ `horizontalSizeClass() === "regular"` (พับได้ด้วย `sidebarCollapsed`) ส่วนจอแคบยังใช้ `TabBar` เหมือนเดิม
  - เพิ่มแล้ว: accent color โดย `lib/theme.ts` (`buildTheme(hue)` สร้างจาก palette ใน `styles/app.css` ของ StepUnder ซึ่งเป็น oklch) แล้วส่งให้ `setTheme()` ทุกครั้งที่ `accent` เปลี่ยน มีปุ่มเลือกสีอยู่ในหน้า settings
  - เพิ่มแล้ว: player bar บนจอกว้างมีปุ่ม previous, mute และ volume slider
  - **ขั้นต่อไป:** profile, font, ทดสอบบนเครื่องจริง (Windows/Android)
- 2026-12-08: **Phase 5: ดาวน์โหลดเพลงแล้ว** ผ่าน 60/60
  - `state/downloads.ts` (`createDownloads`/`useDownloads`) ใช้ `fetch` ไปที่ `client.downloadUrl` แล้ว `fs/promises.writeFile` ลงใน `${process.dataDir}/downloads/<serverId>/<songId>.<ext>` เก็บ index ไว้ใน Storage (`kanso:downloads`) ทำพร้อมกันได้ตาม `downloadConcurrency` และมี cancel/retry/remove
  - player ใช้ `localPathFor` เป็น `file:///...` (`fileUrl`) ถ้า `preferLocal` เปิดอยู่หรือ offline
  - UI: เมนูเพลง (download/cancel/remove), ปุ่ม Download all ในหน้า album/playlist, ไอคอน ↓ ในแถวเพลง, หน้า Downloads (Library → Downloads), settings (preferLocal, downloadOnStar, downloadFormat)
  - ใน headless `process.dataDir` เป็น `null` ทำให้ไม่มีเมนูดาวน์โหลด จึงทดสอบผ่าน unit test ที่ใส่ fs/fetch ปลอม (`downloads.test.ts`)
  - ⚠ เอกสาร nsh บอกว่า fs บน iOS/Android อาจเจอ `ERR_FEATURE_UNAVAILABLE_ON_PLATFORM` ต้องลองบนเครื่องจริง และยังไม่ได้ลองว่า `AudioPlayer` เปิด `file:///` ได้จริงหรือเปล่า ไฟล์ที่ใหญ่กว่า 64 MiB จะเขียนไม่ได้ (เป็นข้อจำกัดของ fs)
  - media session: ตรวจเอกสาร nsh แล้ว **ไม่มี API** (lock screen, media keys, background audio) ต้องทำเป็น nshm Rust เอง (downloads, cover cache, media session)
- 2026-12-09: **รหัสผ่าน server เก็บใน credential store ของระบบแล้ว** ผ่าน 62/62
  - nshm ของแอปเอง: `ext/kanso-native` (อยู่ใน `nsh.json` `dependencies`) export `SecureStore.available/get/set/delete` ใช้ keyring-core กับ store ของแต่ละระบบ: Windows Credential Manager, Linux Secret Service (zbus, pure Rust), macOS/iOS Keychain, Android Keystore (`android-native-keyring-store` ใช้ `ndk-context` ที่ host Android ของ nsh ตั้งค่าไว้ให้ เหมือนกับที่ nsh-extra ใช้)
  - `lib/secrets.ts`: service ชื่อ `"Kanso"` และ account เป็น `server-<id>` รหัสที่เวอร์ชันก่อนเก็บไว้ใน Storage (`kanso:secret:*`) จะถูกย้ายเข้า credential store ตอนอ่านครั้งแรก ถ้าเครื่องไม่มี store (เช่น Linux ที่ไม่มี keyring daemon) จะเก็บไว้ในหน่วยความจำเฉพาะ session นั้นเท่านั้น และไม่เขียนลงดิสก์แบบไม่เข้ารหัส
  - เวลารัน `nsh test` จะใช้ fake `kanso-native/secure-store` (เก็บในหน่วยความจำ) จึงไม่ไปแตะ credential ของเครื่อง (ตรวจด้วย `cmdkey /list` แล้ว) ถ้าจะทดสอบกับ store จริงให้รัน `cargo test -- --ignored` ใน `ext/kanso-native` (ผ่านบน Windows)
  - `cargo check` ผ่านทั้ง `aarch64-linux-android` และ `x86_64-unknown-linux-gnu` แต่ยังไม่ได้รันบนเครื่อง Android/Linux จริง
  - การ build ครั้งแรกต้องใช้ Rust และใช้เวลานาน (headless runner ราว 5 นาที)
- 2026-12-09: **ปุ่มควบคุมบน lock screen / media keys แล้ว** ผ่าน 63/63
  - `MediaControls` ใน `ext/kanso-native/src/media.rs`: `update({title, artist, album, cover, duration, position, playing})`, `clear()`, `command()` (Promise ที่ได้คำสั่งถัดไป: `play`, `pause`, `toggle`, `next`, `previous`, `stop`, `seek:<ms>`, `seekBy:<ms>`)
  - Windows: System Media Transport Controls (flyout ของ Windows + ปุ่ม media บนคีย์บอร์ด) ผ่าน souvlaki บน thread ของตัวเองที่มีหน้าต่างซ่อนไว้ (ลองกับเครื่องจริงแล้วด้วย `cargo test -- --ignored`)
  - Linux: MPRIS ผ่าน D-Bus (souvlaki + zbus)
  - Android: `MediaSession` + การแจ้งเตือนแบบ MediaStyle + foreground service ประเภท `mediaPlayback` (เพลงเล่นต่อได้ตอนแอปอยู่เบื้องหลัง) เขียนเป็น Java ใน `android/java` แล้ว build เป็น `android/libs/kanso-media.jar` ด้วย `android/build-jar.sh` (commit jar ไว้แล้ว) ใส่ไว้ใน `[package.metadata.nsh.android]` ของ Cargo.toml พร้อม permission และ `<service>`
  - `player/media-session.ts` (`connectMediaControls` เรียกจาก `boot()`) ส่งข้อมูลเมื่อเพลง/สถานะเล่น/ความยาวเปลี่ยน หรือเมื่อตำแหน่งกระโดด (seek) และรับคำสั่งมาเรียก player ทำงาน ("stop" = pause เพื่อไม่ให้คิวหาย)
  - เวลารัน headless ใช้ fake `kanso-native/media` (`state`, `press`) มีเทสต์ใน `Pages.test.tsx`
  - ⚠ Android/Linux ผ่านแค่ `cargo check` (Android ต้องตั้ง `CC_aarch64_linux_android` และ `BINDGEN_EXTRA_CLANG_ARGS` ให้ชี้ไปที่ NDK) ยังไม่ได้ลองบนเครื่องจริง ส่วน cover URL มี token ของ Subsonic อยู่ด้วย (ส่งให้ระบบเพื่อโหลดรูปเท่านั้น)
- 2026-12-09: **Phase 4 เสร็จ + แพ็กเกจ Windows ได้แล้ว** ผ่าน 68/68
  - `routes/profile.tsx`: ยอดเล่นรวม, อัลบั้ม/ศิลปิน/เพลงที่เล่นบ่อย (คำนวณ top songs จากเพลงในอัลบั้มที่เล่นบ่อยแบบเดียวกับ StepUnder), เล่นล่าสุด, เพลงโปรด อยู่ใน Library และ sidebar
  - font: Sarabun, Inter, Prompt (OFL) อยู่ใน `assets/fonts` จะ `registerFont` เฉพาะตอนที่เลือกเท่านั้น (`lib/fonts.ts`) แล้วตั้ง `font-sans` ใน theme ซึ่ง nsh ใช้เป็นฟอนต์หลักของแอป
  - ลากเรียงเพลงใน playlist: เมนู playlist → "Reorder songs" ลากที่ไอคอน grip หรือกดปุ่มขึ้น/ลง (`components/reorder-list.tsx`) แล้วบันทึกผ่าน `replacePlaylistSongs`
  - คิว: หัวข้อมีจำนวนเพลง, ปุ่ม AutoMix (radio) และล้างคิว
  - แก้เทสต์ media controls: `waitUntil` รับ Promise ไม่ได้ (Promise เป็น truthy ทำให้ผ่านทันที) เลยเปลี่ยนไปใช้ `waitForMedia` ที่ poll ด้วย `app.wait`
  - แก้ placeholder ของ Input ที่แทบมองไม่เห็นบนพื้นมืด (เจอตอนเปิดบน emulator) ด้วย `placeholder:text-muted-foreground`
  - ⚠ ดิสก์ F: เต็มระหว่าง build จึงลบ `ext/kanso-native/target` (เป็นแค่ cache ของ cargo) runner release ของ Windows ใช้เวลา build ราว 8 นาที
- 2026-12-09: **Phase 5 + 6 เสร็จ (ย้ายครบตามแผน)** `nsh test` ผ่าน 82/82 (ข้าม 2 เทสต์ที่ต้องใช้เครื่องจริง)
  - ลบสำเนา `reference/stepunder` แล้ว อ่านโค้ดเดิมได้ที่ `F:\coding\StepUnder`
  - **ปกเพลงออฟไลน์:** `state/downloads.ts` เซฟปก (600px) ไว้ที่ `downloads/<serverId>/covers/` ตอนดาวน์โหลดเพลง แล้วลบให้เมื่อไม่มีเพลงไหนใช้ปกนั้นแล้ว `coverSource(id, size)` ใน `components/cover.tsx` จะใช้ไฟล์ในเครื่องเมื่อขนาดไม่เกิน 600 หรือเมื่อออฟไลน์ ถ้าโหลดไฟล์ไม่ขึ้นจะกลับไปใช้ปกจาก server (ส่วน cache ในหน่วยความจำ `Image` ของ nsh ทำให้อยู่แล้ว)
  - **Discord Rich Presence:** `DiscordPresence` ใน `ext/kanso-native/src/discord.rs` (ใช้ crate `discord-rich-presence` เฉพาะ Windows/Linux/macOS) กับ `player/discord-presence.ts` และสวิตช์ใน Settings → Playback (ปิดไว้เป็นค่าเริ่มต้น) **ไม่ได้ส่งรูปปกไป** เพราะ URL ปกของ Subsonic มี token ของผู้ใช้อยู่ (StepUnder ส่งไป) ตอนนี้ใช้ Discord application id เดียวกับ StepUnder โปรไฟล์จึงขึ้นว่า "Listening to StepUnder" ถ้าจะให้ขึ้นว่า Kanso ต้องสร้าง application ใหม่ใน Discord Developer Portal แล้วเปลี่ยน `CLIENT_ID`
  - **อัปเดตอัตโนมัติ:** `nsh.json` `"updater": { "github": "Steper158X/kanso", "publicKey" }` และ `lib/updates.ts` ใช้หน้าต่างถามของ nsh (`promptForUpdate`) ตรวจแบบเงียบหลังเปิดแอป 5 วินาทีถ้าเปิด `autoUpdate` ไว้ และมีปุ่ม "Check for updates" ใน Settings → About บนเดสก์ท็อปดาวน์โหลดแล้วติดตั้งเองได้ ส่วน Android จะเปิดลิงก์ APK ให้
    ⚠ repo `Steper158X/kanso` ตอนนี้เป็น private แอปจึงอ่าน release ไม่ได้ ต้องเปิดเป็น public (หรือย้าย release ไปไว้ที่ repo/host สาธารณะแล้วเปลี่ยนเป็น `"url"`) ก่อนจะใช้ได้จริง
  - **คีย์สำหรับ release** อยู่นอก repo ที่ `C:\Users\StepZ\.kanso-keys\` (ตั้งสิทธิ์ให้เฉพาะผู้ใช้นี้): `update.secret`/`update.pub` (เซ็น `latest.json`), `kanso-release.jks` (alias `kanso`, RSA 4096) และ `secrets.env` (รหัสของ keystore) **ต้อง backup โฟลเดอร์นี้ไว้ที่ปลอดภัย** ถ้าหาย แอปที่ติดตั้งไปแล้วจะอัปเดตไม่ได้ และ APK ใหม่จะติดตั้งทับของเดิมไม่ได้
  - `scripts/release.ps1`: ตรวจและเทสต์ → package Windows (zip สำหรับ updater + `Kanso-setup.exe` จาก Inno Setup) → package Android ด้วย release keystore → `nsh update-manifest` ที่ชี้ไปยัง `releases/download/v<version>` ผลลัพธ์อยู่ใน `.nsh/release/<version>` ถ้าใส่ `-Publish` จะสร้าง GitHub release ด้วย ก่อนออกแต่ละเวอร์ชันให้เพิ่ม `version` และ `build` ใน `nsh.json`
  - ติดตั้ง Inno Setup 6 แล้ว (winget แบบ user) ลองแล้วว่า installer, manifest ที่เซ็นแล้ว และ APK ที่เซ็นด้วย release key (`CN=Kanso`) สร้างได้จริง
  - ตัดออก: visualizer (`AudioPlayer` ของ nsh 0.8.1 ไม่มีข้อมูล spectrum), การเลือก audio device (ไม่มี API), mini player (ไม่ได้เลือกไว้สำหรับ v1)
  - แก้เทสต์ที่พังมาก่อนหน้านี้ 3 ตัว: popup ของ settings และ sleep timer ตอนนี้อยู่ตรงกลางพื้นที่ใต้ title bar แล้ว (`centerBelowTitleBar()`) และหัวข้อของหน้าที่วาดเอง (`PageTitle`) มี `testID="page-title"`
- ข้อมูลเพิ่มเติมเรื่อง nsh: `.nsh/types/nsh/index.d.ts` มี `StorageModule` (ใช้ใน Phase 2), มี `zlib`, `fs/promises`, `crypto` ให้ import, ส่วน asset อื่น ๆ import ด้วย `?url` แล้วใช้ `fetch` อ่าน (คำว่า `Keychain` ใน `nsh/test` เป็นแค่ตัวอย่างในเอกสาร nsh ไม่มี secure storage ให้ จึงต้องทำเป็น nshm เอง)

## Phase 1: ชั้นข้อมูล (ไม่มี UI)

ย้ายแล้วเขียนเทสต์ใน `src/**/*.test.ts` ให้ผ่าน

- [x] `src/lib/types.ts` ← `lib/types.ts` ไม่มี dependency เลย คัดลอกได้ตรง ๆ
- [x] `src/lib/md5.ts` เป็นไฟล์ใหม่ ใช้แทน `js-md5` (Subsonic token auth คือ `t = md5(password + salt)`)
      ไม่มี NPM ให้ใช้ ต้องเขียนเองหรือ vendor มาเป็นไฟล์ TS ไฟล์เดียว
- [x] `src/lib/subsonic.ts` ← `lib/subsonic.ts` (809 บรรทัด) ต้องแก้ดังนี้
  - ลบ `tauriFetch` / `isTauri` (บรรทัด 1–4 และ 60) แล้วใช้ global `fetch`
  - `convertFileSrc(url, "cover")` (บรรทัด 745) ให้คืน URL ตรง ๆ ไปก่อน ส่วน cover cache ทำใน Phase 4
  - เปลี่ยน `CLIENT_NAME` เป็น `"Kanso"`
  - ระวังสองจุด: `phonetic.ts` (`isLatinText`, `needsReading`) ต้องย้ายมาพร้อมกัน และ error ใช้ `subsonicErrorKey()` ซึ่งไปผูกกับ i18n
- [x] `src/lib/phonetic.ts` ← `lib/phonetic.ts` ใช้ `wanakana`, `pinyin-pro`, `@patdx/kuromoji` ซึ่งเป็นแพ็กเกจ NPM
      ✅ ย้ายส่วนที่ไม่ต้องพึ่งแพ็กเกจแล้ว (`needsReading`, `isLatinText`, `romanizeKorean`, `addPhonetics`)
      ✅ ญี่ปุ่นและจีน: `src/lib/romanizers.ts` ใช้ kuromoji + wanakana + pinyin-pro ที่คัดลอกมาไว้ใน `vendor/` (ดู `vendor/README.md`)
         ส่วนพจนานุกรมญี่ปุ่นอยู่ใน `assets/kuromoji-dict/` (17MB) โหลดผ่าน `?url` แล้วคลายด้วย `zlib.gunzipSync`
         **ตอนเปิดแอปต้องเรียก `installRomanizers()` ครั้งเดียว** (ทำใน Phase 3/4 ตอนผูก lyrics)
- [x] `src/lib/format.ts` ← `lib/format.ts` (แปลงเวลาและขนาดไฟล์ ใช้ `intlLocale` จาก i18n)
- [x] ⏭ `src/lib/image.ts` (ใช้ Picker แทน ไม่ต้องมีไฟล์นี้) ← `lib/image.ts` **เลื่อนไป Phase 4** (ใช้ canvas/DOM ของเบราว์เซอร์ ซึ่ง nsh ไม่มี ให้ใช้ `Picker.pickImages({ maxDimension })` แทน ตอนทำหน้าเปลี่ยนรูปปก playlist)
- [x] `src/lib/audio-quality.ts` ← `lib/audio-quality.ts`
- [x] `src/player/stream-policy.ts` ← `player/stream-policy.ts` (เลือก bitrate/format ตอน stream)
- [x] `src/player/sleep-timer.ts` ← `player/sleep-timer.ts`
- [x] `src/lib/search-pagination.ts` ← เปลี่ยน solid primitives เป็นของ nsh

เทียบเทสต์เดิมใน `F:\coding\StepUnder\scripts\test-*.mjs` (stream-fallback, search-pagination, sleep-timer, audio-quality) แล้วเขียนให้เป็น `*.test.ts` ของ nsh

## Phase 2: State + การเก็บข้อมูล

- [x] `src/lib/storage.ts` ← `lib/storage.ts` ให้ `readSetting`/`writeSetting` ใช้ storage ของ nsh ❓
- [x] `src/lib/secrets.ts` ← เดิมเป็น `invoke("save_secret"/"get_secret"/"delete_secret")` ที่เรียก keyring ฝั่ง Rust
      ❓ ดูก่อนว่า nsh มี secure storage ไหม ถ้าไม่มีอาจต้องทำ nshm Rust (`--template mixed`)
- [x] `src/i18n/` ← `i18n/index.ts` + `locales/{en,th,zh,es,pt,de,fr}.ts` (ไฟล์ locales คัดลอกได้เลย ส่วน index เปลี่ยนไปใช้ `signal`)
      หรือดูว่าระบบ `locales/` ของ nsh เองใช้แทนได้ไหม ❓
- [x] `src/state/servers.ts` ← `state/servers.tsx` (เพิ่ม/ลบ/สลับ server, `useServers()` → `SubsonicClient`)
- [x] `src/state/settings.ts` ← `state/settings.ts` (776 บรรทัด) ตัด option ที่ผูกกับ Tauri/Windows ออก
      เช่น Mica/Acrylic `WindowEffect`, `DEFAULT_AUDIO_DEVICE` ของ mpv, `autoUpdate`
- [x] `src/state/playlists.ts` ← `state/playlists.tsx` (มีการผูกกับ router `useNavigate` ซึ่งต้องแยกออก)

## Phase 3: ตัวเล่นเพลง (หัวใจของแอป)

- [x] `src/player/store.ts` ← `player/store.tsx` (1707 บรรทัด) **เขียนใหม่** ไม่ใช่ย้าย
  - backend เดิมมีสองแบบคือ mpv (`lib/mpv.ts`) บนเดสก์ท็อป และ native player บน Android (`lib/android-player.ts`, `android-media.ts`)
    ให้เปลี่ยนเป็น `new AudioPlayer(src, { volume, rate, loop })` แค่ตัวเดียว
  - event `progress / load / buffer / end / error` ใช้แทน `listen("mpv-…")`
  - เก็บไว้ทั้งหมด: queue, shuffle, repeat, ประวัติ, scrobble (`subsonic.scrobble`), resume position, stream fallback (`stream-policy`), sleep timer
  - ตัดไปก่อน: Discord presence, mini player, การเลือก audio device, `claim_audio_sessions`
  - เล่นไฟล์ที่ดาวน์โหลดไว้ (`localPath` + `convertFileSrc`) ให้ทำใน Phase 4
- [x] media session / lock screen / media keys: `MediaControls` ใน `ext/kanso-native` + `player/media-session.ts`

## Phase 4: UI

แนะนำให้เรียงตามนี้ เพื่อให้มีแอปที่ใช้งานได้เร็วที่สุด

1. [x] Layout: `components/app-layout.tsx`, `sidebar.tsx`, `title-bar.tsx` (ตัด title bar ที่ทำเองออก แล้วใช้ `<Window>` ของ nsh)
2. [x] `routes/setup.tsx` + `components/server-form.tsx` สำหรับเชื่อมต่อ server ครั้งแรก
3. [x] `components/player-bar.tsx` + `now-playing.tsx` + `queue-panel.tsx` (QueueView) + `now-playing.tsx` + `queue-panel.tsx`
4. [x] `routes/home.tsx`, `albums.tsx`, `album.tsx`, `components/album-card.tsx`, `track-row.tsx`, `track-menu.tsx`
5. [x] `routes/artists.tsx`, `artist.tsx`, `search.tsx`
6. [x] `routes/playlists.tsx`, `playlist.tsx`, `components/playlist-dialogs.tsx`
7. [x] `routes/favorites.tsx`, `genres.tsx`, `genre.tsx`, `library.tsx`, `profile.tsx`
8. [x] `routes/settings/*` (appearance, playback, lyrics, servers, about) ตัดหน้าที่ไม่มีฟีเจอร์รองรับออก
9. [x] `components/ui/*` (shadcn/Kobalte) ให้สร้างใหม่เท่าที่ต้องใช้จริง: button, dialog, slider, switch, select, dropdown/context menu
10. [x] `components/toaster.tsx`, `common.tsx`, `layout-bits.tsx`, `virtual-list.tsx`

Route ของเดิม (`App.tsx` บรรทัด 112–156):
`/setup`, `/servers`, `/`, `/favorites`, `/albums`, `/album/:id`, `/artists`, `/artist/:id`,
`/playlists`, `/playlist/:id`, `/search`, `/library`, `/genres`, `/genre/:name`, `/profile`,
`/downloads`, `/settings`, `/settings/{appearance,playback,lyrics,servers,downloads,cache,about}`

## Phase 5: ฟีเจอร์ที่เคยทำฝั่ง Rust (ทำทีหลัง)

ฟีเจอร์เหล่านี้ใน StepUnder เรียกผ่าน `invoke(...)` ไปที่ `F:\coding\StepUnder\src-tauri\src\*.rs`
ถ้า nsh ไม่มี API ให้ใช้ ต้องทำเป็น nshm Rust (`nsh init --template mixed` หรือ `nsh add --path`)

| ฟีเจอร์ | คำสั่ง Tauri เดิม | ไฟล์ Rust เดิม | แนวทางใน Kanso |
|---|---|---|---|
| ดาวน์โหลดเพลงไว้ฟังออฟไลน์ | `download_enqueue/cancel/delete/missing/set_concurrency/disk_space`, `pick_download_dir`, `default_download_dir`, `reveal_download` | `downloads.rs` | ✅ `state/downloads.ts` (`fs/promises`) |
| แคชรูปปก | `cover_cache_*`, `allow_asset_dir` | `cover_cache.rs` | ✅ `state/cover-cache.ts` (disk cache ที่ `${dataDir}/covers` ตั้งค่าได้ใน Settings → Cache) + เซฟปกไว้คู่กับเพลงที่ดาวน์โหลด |
| เก็บรหัสผ่าน | `save/get/delete_secret` | `lib.rs` | ✅ `ext/kanso-native` (`SecureStore`) |
| Discord Rich Presence | `discord_update/clear_presence` | `discord.rs` | ✅ `DiscordPresence` ใน `ext/kanso-native` (เดสก์ท็อป) |
| Mini player | `open_mini_player` | `lib.rs` | ⏭ ไม่ทำใน v1 (ทำได้ภายหลังด้วย `<Window id="mini">`) |
| เลือก audio device / audio session | `mpv_audio_devices`, `mpv_set_audio_device`, `claim_audio_sessions` | `mpv.rs`, `audio_session.rs` | ✂ ตัดออก (nsh ไม่มี API) |
| Visualizer | ไม่มี (ใช้ Web Audio) | ไม่มี | ✂ ตัดออก (`AudioPlayer` ไม่มีข้อมูล spectrum) |
| Auto update | `@tauri-apps/plugin-updater` | ไม่มี | ✅ `nsh/updater` + `scripts/release.ps1` |

ไฟล์ฝั่ง TS ที่ตัดทิ้งได้เลย: `lib/mpv.ts`, `lib/discord.ts`, `lib/mini-player.ts`, `lib/audio-output.ts`,
`lib/updater.ts`, `lib/platform.ts` (ใช้ `android={{…}}` / `desktop={{…}}` ของ nsh แทน), `lib/android-*.ts`,
`lib/utils.ts` (`cn()` ของ clsx/tailwind-merge), `components/mini-player*.tsx`, `update-prompt.tsx`

## Phase 6: แพ็กเกจและเผยแพร่

- [x] เปลี่ยน `id` ใน `nsh.json` เป็น `io.github.steper158x.kanso` แล้ว (2026-12-09) ห้ามเปลี่ยนอีกหลังเผยแพร่
- [x] ใส่ `icon`: โลโก้ K จุดแดง (`assets/logo.svg`, `assets/logo-light.svg` สำหรับพื้นมืด) และไอคอนแอป `assets/icon.png` (แผ่นสีอ่อนมุมมน 1024×1024) กับ adaptive icon ของ Android (`assets/android/`) สร้างทั้งหมดด้วย `node scripts/gen-app-icons.mjs` ตั้งไว้ใน `nsh.json` `"icon"`; ในแอปวาดโลโก้เป็นเวกเตอร์ด้วย `components/kanso-mark.tsx` ตามสีธีม
- [x] `nsh package --target windows` ได้ `.nsh/out/Kanso` + `Kanso.zip` (เปิด `Kanso.exe` ได้) ถ้าต้องการตัวติดตั้งให้ลง Inno Setup 6 แล้ว package ใหม่ (nsh เขียน `Kanso.iss` ไว้ให้แล้ว)
- [x] `nsh package --target android` ได้ `.nsh/out/Kanso.apk` (arm64-v8a, armeabi-v7a, minSdk 26, targetSdk 35) แต่ยังเซ็นด้วย debug key ต้องมี SDK platform android-35 (`sdkmanager "platforms;android-35"`)
  - ติดตั้งบน emulator (API 37) แล้วเปิดถึงหน้า setup ได้ ไม่ crash ใน APK มี `MediaService`, permission foreground service และ class ของ `KansoMedia` ครบ
  - ยังไม่ได้ลองเล่นเพลงจริงบน Android เพราะไม่มี server ให้ทดสอบ ส่วนการแจ้งเตือน media, lock screen และการเล่นเบื้องหลังต้องลองกับ Navidrome จริง
- [x] keystore สำหรับ release และตัวติดตั้ง Windows (Inno Setup) ใช้ผ่าน `scripts/release.ps1` (ดูบันทึกวันที่ 2026-12-09)
  - ยังไม่ได้ทำ: เซ็นไฟล์ `.exe` ด้วย code signing certificate (Windows SmartScreen จะเตือนตอนติดตั้ง) ต้องซื้อ certificate เอง

---

## เรื่องที่ต้องตัดสินใจ (ยังไม่มีคำตอบ)

1. ~~phonetic/furigana~~ ตัดสินใจแล้ว: vendor มา
2. ~~router~~ ใช้ `NavStack` ของ nsh (`src/navigation.ts`)
5. ~~ที่เก็บรหัสผ่าน~~ ตัดสินใจแล้ว (2026-12-09): ใช้ credential store ของแต่ละระบบผ่าน `ext/kanso-native`
6. ~~app id~~ ตัดสินใจแล้ว: `io.github.steper158x.kanso`
7. ~~media session~~ ตัดสินใจแล้ว (2026-12-09): ทำเป็น `MediaControls` ใน `ext/kanso-native`
3. ~~ฟีเจอร์ Phase 5 ใน v1~~ ตัดสินใจแล้ว (2026-12-09): ปกออฟไลน์, auto update, Discord ส่วน mini player ไม่ทำ
4. ~~แพลตฟอร์มเป้าหมาย~~ ตัดสินใจแล้ว (2026-12-09): Windows + Android
