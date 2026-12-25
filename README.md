# UnnamedMD

Bot WhatsApp multi-device berbasis ESM menggunakan `@whiskeysockets/baileys`, dirancang untuk berjalan di Termux (Android) maupun server Linux/VPS.

## Struktur Proyek

```text
assets/       # Aset gambar
cmd/          # Plugin command (ESM, auto-reload)
data/         # Penyimpanan lokal (config, hits, kontak)
lib/          # Helper & modul inti (auth sqlite, album, converter, dll.)
index.js      # Entry point & koneksi Baileys
template.js   # Template dasar untuk membuat plugin baru
.env.example  # Contoh konfigurasi environment
package.json  # Daftar dependensi
```

## Persiapan & Instalasi

> Butuh **Node.js >= 22.5** (disarankan v24 LTS) karena autentikasi SQLite memakai modul bawaan `node:sqlite`.

<details>
<summary>Termux (Android)</summary>

1. Update paket & install dependensi sistem:
   ```bash
   pkg update && pkg upgrade -y
   pkg install nodejs-lts ffmpeg yt-dlp git libwebp x264 -y
   ```
2. Clone repo dan install dependensi Node.js:
   ```bash
   git clone https://github.com/pikri69/UnnamedMD.git && cd UnnamedMD
   npm install
   npm install @img/sharp-wasm32
   ```
3. Salin konfigurasi `.env` dan sesuaikan isinya:
   ```bash
   cp .env.example .env && nano .env
   ```
4. Jalankan bot:
   ```bash
   node index.js
   ```

</details>

<details>
<summary>Debian / Ubuntu</summary>

1. Update sistem & pasang Node.js v24 LTS:
   ```bash
   sudo apt update && sudo apt upgrade -y
   curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
   sudo apt install -y nodejs
   ```
2. Pasang dependensi sistem (`ffmpeg`, `webp`, `yt-dlp`, dll.):
   ```bash
   sudo apt install -y ffmpeg webp build-essential python3 python3-pip yt-dlp
   ```
3. Clone repo, install dependensi, dan atur `.env`:
   ```bash
   git clone https://github.com/pikri69/UnnamedMD.git && cd UnnamedMD
   npm install
   cp .env.example .env && nano .env
   ```
4. Jalankan bot:
   ```bash
   node index.js
   ```

</details>

## Konfigurasi (`.env`)

Salin `.env.example` menjadi `.env`, lalu atur variabel berikut sesuai kebutuhan:

- `OWNER_NUMBERS` - Nomor WhatsApp owner (format `628xxx`, pisahkan dengan koma jika lebih dari satu).
- `USE_PAIRING_CODE` - `true` untuk login pakai pairing code, atau `false` untuk scan QR code.
- `GEMINI_API_KEYS` - Opsional, untuk fitur AI (`ai`). Mendukung banyak key dipisahkan koma.
- `KYZOAPI_URL` & `KYZOAPI_KEY` - Opsional, untuk fitur `memora` dan `scraper`.

## Reset Sesi

Jika bot gagal konek atau sesi WhatsApp ter-logout, hapus folder `auth/` lalu jalankan ulang:

```bash
rm -rf auth
```

## Lisensi

[MIT](LICENSE) - dibuat oleh [pikri69](https://github.com/pikri69/).
