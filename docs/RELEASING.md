# การออก release และ auto-update

เอกสารนี้สำหรับ maintainer: วิธีตั้ง secrets, ออกเวอร์ชันใหม่ และเวอร์ชันใหม่ไปถึงผู้ใช้อย่างไร

## auto-update ทำงานอย่างไร

แอปใช้ updater ที่มากับ nsh (`nsh/updater`) โดยอ่าน GitHub Releases ของ repo นี้ (`nsh.json` → `"updater": { "github": "Steper158X/kanso" }`)

- **ตอนเปิดแอป** (หลังเปิด 5 วินาที) และ**ทุก 6 ชั่วโมง**ที่แอปเปิดค้างไว้ แอปจะเช็ค `latest.json` ของ release ล่าสุดแบบเงียบ ๆ ถ้าเน็ตหลุด ยังไม่มี release หรือ manifest ผิด จะไม่แสดงอะไรและเช็คใหม่รอบหน้า
- ถ้ามีเวอร์ชันใหม่ จะขึ้น prompt ของ nsh: Skip This Version / Remind Me Later / Install Update จากนั้นดาวน์โหลดเบื้องหลัง แล้วให้เลือก **Install and Relaunch** หรือ **Install on Quit** (ติ๊ก "Automatically download and install updates" ไว้ก็จะติดตั้งตอนปิดแอปโดยไม่ถาม) แต่ละเวอร์ชันจะถามแค่ครั้งเดียวต่อการเปิดแอปหนึ่งครั้ง
- **Android** ติดตั้งเองไม่ได้ ปุ่ม Install Update จะเปิดลิงก์ APK ของ release นั้น
- ปิดการเช็คอัตโนมัติได้ที่ Settings → Updates และกด "Check for updates" เพื่อเช็คเองได้
- `latest.json` เซ็นด้วย `update.secret` แอปจะตรวจกับ `updater.publicKey` ใน `nsh.json` manifest ที่ลายเซ็นไม่ตรงจะถูกปฏิเสธ
- repo (หรืออย่างน้อย releases) ต้องเป็น public แอปถึงจะดาวน์โหลดได้

## ตั้งค่าครั้งแรก: GitHub secrets

ไปที่ Settings → Secrets and variables → Actions → New repository secret แล้วเพิ่ม 4 ตัวนี้ (ใช้ไฟล์ใน `~/.kanso-keys` ชุดเดียวกับ `scripts/release.ps1`):

| Secret | ค่า |
|---|---|
| `KANSO_UPDATE_SECRET` | เนื้อหาไฟล์ `update.secret` (ใช้เซ็น `latest.json`) |
| `KANSO_KEYSTORE_BASE64` | `kanso-release.jks` แปลงเป็น base64 |
| `KANSO_KEYSTORE_PASSWORD` | รหัสผ่าน keystore (ค่า `NSH_KEYSTORE_PASSWORD` ใน `secrets.env`) |
| `KANSO_FILES_KEY` | เนื้อหาไฟล์ `files.pem` (ใช้เซ็นไฟล์ `.sig` ข้างไฟล์ดาวน์โหลดแต่ละไฟล์) |

ใช้ `gh` ตั้งจากเครื่องได้เลย (PowerShell) โดยไม่ต้องคัดลอกค่าเอง:

```powershell
$k = "$env:USERPROFILE\.kanso-keys"
Get-Content "$k\update.secret" -Raw | gh secret set KANSO_UPDATE_SECRET
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$k\kanso-release.jks")) | gh secret set KANSO_KEYSTORE_BASE64
Get-Content "$k\files.pem" -Raw | gh secret set KANSO_FILES_KEY
((Get-Content "$k\secrets.env") -match '^NSH_KEYSTORE_PASSWORD=' -replace '^NSH_KEYSTORE_PASSWORD=', '') | gh secret set KANSO_KEYSTORE_PASSWORD
```

**ห้าม commit ไฟล์ใน `~/.kanso-keys`** และให้สำรองโฟลเดอร์นี้ไว้ที่ปลอดภัย ถ้า `update.secret` หรือ keystore หาย แอปที่ติดตั้งไปแล้วจะอัปเดตต่อไม่ได้

ถ้ายังไม่มี key (เช่นตั้ง repo ใหม่):

```powershell
nsh keygen "$env:USERPROFILE\.kanso-keys\update"     # ได้ update.secret + update.pub
# เอาเนื้อหา update.pub ไปใส่ "updater.publicKey" ใน nsh.json
keytool -genkeypair -keystore "$env:USERPROFILE\.kanso-keys\kanso-release.jks" -alias kanso -keyalg RSA -keysize 4096 -validity 10000
# แล้วเขียน NSH_KEYSTORE_PASSWORD=<รหัส> ลงใน secrets.env
openssl genpkey -algorithm ed25519 -out "$env:USERPROFILE\.kanso-keys\files.pem"
openssl pkey -in "$env:USERPROFILE\.kanso-keys\files.pem" -pubout -out docs\kanso-files.pub.pem   # commit ไฟล์นี้
```

(การเปลี่ยน `publicKey` ทำให้แอปเวอร์ชันเก่าไม่ยอมรับ release ใหม่ ต้องติดตั้งเวอร์ชันใหม่เองหนึ่งครั้ง)

## ทุกครั้งที่ออกเวอร์ชันใหม่

1. แก้ `nsh.json`: เพิ่ม `"version"` (semver เช่น `1.1.0`) และ `"build"` (+1) แล้ว commit เข้า `main`
2. สร้าง tag ให้ตรงกับเวอร์ชัน แล้ว push (ข้อความของ annotated tag จะกลายเป็น release notes ถ้าไม่ใส่จะใช้รายการ commit ตั้งแต่ tag ก่อนหน้า):

   ```sh
   git tag -a v1.1.0 -m "สิ่งที่เปลี่ยนในเวอร์ชันนี้"
   git push origin v1.1.0
   ```

3. workflow **Release** (`.github/workflows/release.yml`) จะทำ package Linux ก่อนบน Ubuntu 24.04 runner ด้วย `scripts/package-linux.sh` (AppImage, `.deb`, `.rpm` และ `.tar.gz` สำหรับ updater) แล้วรัน `scripts/release.ps1 -Linux <โฟลเดอร์นั้น>` บน Windows runner: type check + เทสต์, ทำ package Windows (zip สำหรับ updater + installer `-setup.exe`) และ Android (APK เซ็นด้วย release key), เขียน `latest.json` ที่เซ็นแล้ว (รวม Windows และ Linux) แล้วสร้าง GitHub release `v1.1.0` พร้อมไฟล์ทั้งหมด
4. แอปที่ติดตั้งไว้จะเห็นเวอร์ชันใหม่ตอนเปิดแอปครั้งถัดไป (หรือภายใน 6 ชั่วโมงถ้าเปิดค้างไว้)

workflow จะ fail ถ้า tag ไม่ตรงกับ `version` ใน `nsh.json` หรือยังไม่ได้ตั้ง secrets

ออก release จากเครื่องตัวเองก็ได้ (ใช้ key ใน `~/.kanso-keys`): `./scripts/release.ps1 -Publish`

package Linux ต้องทำบน Linux (GTK 4.14+ เช่น Ubuntu 24.04 ติดตั้ง `libgtk-4-dev`, `libwebkitgtk-6.0-dev`, `pkg-config`, `rpm`, [appimagetool](https://github.com/AppImage/appimagetool/releases), Rust และ nsh) หรือใน container: รัน `bash scripts/package-linux.sh <โฟลเดอร์>` แล้วส่งโฟลเดอร์นั้นให้ `./scripts/release.ps1 -Linux <โฟลเดอร์> -Publish` ถ้าไม่ใส่ `-Linux` release จะมีแค่ Windows และ Android

ถ้าสร้าง release จากเครื่องไปแล้ว ค่อย push tag ทีหลังก็ได้: workflow จะเห็นว่า release ของ tag นั้นมีอยู่แล้วและข้ามการ build (ไม่ fail แม้ยังไม่ได้ตั้ง secrets) ส่วน `gh release create` ใน `release.ps1` จะสร้าง tag บน GitHub ให้เองที่ `main` ล่าสุด

## ไฟล์ `.sig` ข้างไฟล์ดาวน์โหลด

ทุก release มี `<ไฟล์>.sig` ข้างไฟล์ดาวน์โหลดแต่ละไฟล์ (zip, `-setup.exe`, APK, AppImage, `.deb`, `.rpm`, `.tar.gz`) เป็นลายเซ็น Ed25519 แบบ raw 64 ไบต์ เซ็นด้วย `files.pem` (`release.ps1` ใช้ OpenSSL ที่อยู่ใน PATH หรือที่มากับ Git for Windows และตรวจลายเซ็นกับ public key ทันทีหลังเซ็น)

- public key อยู่ใน repo ที่ [`docs/kanso-files.pub.pem`](kanso-files.pub.pem) ให้ผู้ใช้เอาจาก repo ไม่ใช่จากหน้า release
- ผู้ใช้ตรวจไฟล์ที่ดาวน์โหลดได้ด้วย OpenSSL 3 (บน Windows ใช้ตัวที่มากับ Git ได้):

  ```sh
  openssl pkeyutl -verify -pubin -inkey kanso-files.pub.pem -rawin -in Kanso-setup.exe -sigfile Kanso-setup.exe.sig
  ```

  ผ่านจะขึ้น `Signature Verified Successfully`
- updater ไม่ได้ใช้ไฟล์เหล่านี้ (ตรวจด้วย `latest.json.sig` และ SHA-256 ใน `latest.json` อยู่แล้ว) และไม่ได้ช่วยเรื่อง SmartScreen ซึ่งต้องใช้ Authenticode
- ถ้า `files.pem` หาย สร้างคู่ใหม่แล้ว commit public key ใหม่ได้ ไม่กระทบแอปที่ติดตั้งไปแล้ว แต่ release เก่าจะตรวจกับ key ใหม่ไม่ผ่าน

## pre-release (beta)

- **จากเครื่อง:** `./scripts/release.ps1 -Publish -Prerelease -Title "Kanso 0.0.1 Beta"` (`-Title` ไม่ใส่ก็ได้ ค่าเริ่มต้นคือ `Kanso <version>`)
- **ผ่าน workflow:** push tag ที่มี suffix เช่น `v0.0.2-beta.1` (ต้องตั้ง `"version": "0.0.2-beta.1"` ใน `nsh.json` ให้ตรงกับ tag) หรือสั่ง Run workflow **Release** เองบน `main` พร้อมใส่ `tag` และติ๊ก `prerelease` (ไม่ต้องสร้าง tag ก่อน: ถ้ายังไม่มี release จะสร้าง tag ที่ commit ที่ build ให้เอง) ใส่ `title` และ `notes` (Markdown) ได้ด้วย เช่น

  ```sh
  gh workflow run release.yml --ref main -f tag=v0.0.1 -f prerelease=true -f title="Kanso 0.0.1 Beta" -f notes="$(cat notes.md)"
  ```

  อย่า push tag เดียวกันก่อนสั่ง run แบบนี้ เพราะการ push tag จะเริ่ม run อีกตัวที่ออกเป็น release ปกติ
- เวอร์ชันที่มี suffix (`-beta.1`, `-rc.1` ฯลฯ) จะถูกทำเป็น pre-release อัตโนมัติทั้งใน workflow และ `release.ps1`

**updater กับ pre-release:** ผู้ใช้เลือกได้ที่ Settings → Updates → "ช่องทางอัปเดต"

- **รุ่นเต็ม** (ค่าเริ่มต้น): อ่าน `https://github.com/Steper158X/kanso/releases/latest/download/latest.json` ซึ่ง GitHub นับ "latest" เฉพาะ release ปกติ (ไม่นับ pre-release และ draft) จึงไม่ถูกเสนอ pre-release และตอนที่ยังมีแต่ pre-release จะเช็คแล้วไม่เจออะไร (เงียบ ๆ ไม่ขึ้น error)
- **รุ่นทดสอบ**: อ่าน channel `prerelease` ใน `nsh.json` (`updater.channels`) คือ `releases/download/prerelease-channel/latest.json` ทุกครั้งที่ `release.ps1 -Publish` (ทั้งจากเครื่องและจาก workflow) ออก release ไม่ว่าจะเป็น pre-release หรือ release ปกติ จะ copy `latest.json`, `latest.json.sig` และ `notes*.md` ของ release นั้นไปไว้ที่ release `prerelease-channel` ถ้าเวอร์ชันใหม่กว่าที่อยู่ในนั้น (เช่นออก hotfix `0.0.2` ทีหลัง `0.0.3-beta.1` จะไม่ทับ) ไฟล์ archive ยังอยู่ใน release ของตัวเอง เพราะ manifest ชี้ URL เต็ม (`--base-url`)
- release `prerelease-channel` ถูกสร้างเองตอน publish ครั้งแรก เป็น pre-release จึงไม่มีวันกลายเป็น "latest" **ห้ามลบ และห้ามเปลี่ยนเป็น release ปกติ** ไม่งั้นแอปช่องรุ่นเต็มจะไปอ่าน manifest ในนั้นแทน
- เวอร์ชันเทียบแบบ semver: `0.0.2-beta.1` < `0.0.2-beta.2` < `0.0.2-rc.1` < `0.0.2` ผู้ใช้รุ่นทดสอบจะได้ `0.0.2` ตัวเต็มต่อจาก beta ของมัน ส่วนคนที่เปลี่ยนกลับเป็นรุ่นเต็มจะไม่ถูกย้อนเวอร์ชัน แต่จะรอ release ปกติตัวถัดไปที่สูงกว่า
- อย่าใช้เวอร์ชันซ้ำกับ pre-release แล้วค่อยออกเป็นตัวเต็ม (เช่น beta ชื่อ `0.0.1` แล้วตัวเต็มก็ `0.0.1`) แอปที่ติดเวอร์ชันนั้นอยู่แล้วจะไม่เห็นว่ามีอัปเดต ให้ใช้ suffix (`0.0.2-beta.1`) กับ pre-release เสมอ
- แอปที่ติดตั้งก่อนมีตัวเลือกนี้ (เช่น `v0.0.1`) ไม่รู้จัก channel ต้องติดตั้งเวอร์ชันที่มีตัวเลือกนี้เองหนึ่งครั้ง (หรือรอ release ปกติตัวแรกมาทาง `releases/latest`)
