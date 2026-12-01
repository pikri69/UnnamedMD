# UnnamedMD

Bot ini merupakan **WhatsApp multi‑function** berbasis ECMAScript Modules (ESM) yang dibangun dengan @whiskeysockets/baileys. Ia dirancang untuk berjalan di Termux (Android) maupun di server Linux/VPS.

---

## ✨ Fitur

- 🛠️ **Plugin bawaan** di folder `cmd/` sudah ada banyak plugin bawaan
- 📚 **Library inti** terdapat banyak library bawaan di `lib/`

---

## 📂 Struktur Proyek

```text
assets/      # Gambar aset visual
cmd/         # Plugin command (ESM)
data/        # Penyimpanan data lokal JSON (hits, dsb.)
lib/         # Modul inti (autoReload, toolkit, …)
index.js     # Entry point & koneksi Baileys
template.js  # Template dasar untuk plugin baru
.env.example # Contoh konfigurasi environment
package.json # Daftar dependensi
```

---

## ⚙️ Instalasi & Menjalankan Bot

<details>
<summary>Instalasi Termux</summary>

1. **Upgrade** - Tekan enter saja jika ada pertanyaan
   ```bash
   pkg update && pkg upgrade
   ```
2. **Install dependensi**
   ```bash
   pkg install nodejs-lts ffmpeg yt-dlp git libwebp -y
   ```
3. **Clone repository**
   ```bash
   git clone https://github.com/pikri69/UnnamedMD.git && cd bot
   ```
4. **Pasang dependensi Node.js**
   ```bash
   npm install
   ```
5. **Dependensi tambahan** - diperlukan untuk pemrosesan gambar dengan Sharp pada arsitektur wasm32.
   ```bash
   npm install @img/sharp-wasm32
   ```
6. **Konfigurasi environment**
   ```bash
   cp .env.example .env && nano .env  # sesuaikan token, nomor, dsb.
   ```
7. **Jalankan bot**
   ```bash
   node index.js
   ```
</details>

<details>
<summary>Instalasi Debian / Ubuntu</summary>

1. **Perbarui paket sistem**
   ```bash
   sudo apt update && sudo apt upgrade -y
   ```
2. **Pasang Node.js LTS (v20+)**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
   sudo apt install -y nodejs
   ```
   > Baileys membutuhkan Node.js 20.0.0 atau lebih baru.
3. **Pasang dependensi sistem**
   ```bash
   sudo apt install -y ffmpeg webp build-essential python3 python3-pip
   ```
4. **Pasang `yt-dlp` (pilihan)**
   - **APT (stabil)**
     ```bash
     sudo apt install -y yt-dlp
     ```
   - **PPA (lebih baru)**
     ```bash
     sudo add-apt-repository ppa:tomtomtom/yt-dlp -y
     sudo apt update && sudo apt install -y yt-dlp
     ```
   - **pipx (rekomendasi, terisolasi)**
     ```bash
     sudo apt install -y pipx
     pipx install yt-dlp
     ```
5. **Clone repository & instal dependensi Node.js**
   ```bash
   git clone https://github.com/pikri69/Unnamed.git && cd bot
   npm install
   ```
6. **Konfigurasi environment**
   ```bash
   cp .env.example .env && nano .env
   ```
7. **Jalankan bot**
   ```bash
   node index.js
   ```
</details>

---

## 🔧 Konfigurasi (`.env`)

Salin `.env.example` menjadi `.env`, lalu sesuaikan variabel penting berikut:

- **`OWNER_NUMBERS`** – Nomor WhatsApp owner (format internasional `628xxx`, pisahkan dengan koma jika lebih dari satu).
- **`USE_PAIRING_CODE`** – Set `true` untuk login via *pairing code*, atau set `false` untuk login via *QR code*.
- **API Key (Opsional):**
  - **`GEMINI_API_KEYS`** – Diperlukan jika ingin menggunakan fitur AI (`ai`), mendukung multi-key (pisahkan dengan koma).
  - **`KYZOAPI_URL` & `KYZOAPI_KEY`** – Diperlukan jika ingin menggunakan fitur `memora` dan `scraper`.

## Catatan

Jika bot mengalami kendala, atau bot ter-log out, maka hapus folder auth nya dengan:
```bash
rm -rf auth_info
```

---

## 📄 Lisensi

Proyek ini dilisensikan di bawah **MIT License**

---

<div align="center">

Dibuat oleh [pikri69](https://github.com/pikri69/)<br>
Jangan lupa bantu beri ⭐ ya!<br><br>
<sub>Repository ini dibuat dengan bantuan AI.</sub>

</div>

