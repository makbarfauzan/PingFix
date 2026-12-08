# PingFix — Game Troubleshooting Jaringan Komputer 2D

PingFix adalah game web edukasi troubleshooting jaringan komputer 2D (HTML, CSS, JavaScript ES Modules, dan SVG) yang mendukung 3 mode permainan: **Mode Stage (8 Level Berjenjang)**, **Mode Latihan (*Unlock-Synced*)**, dan **Mode Multiplayer (gaya Quizizz)**.

## Fitur Utama (v2.0)
1. **Mode Stage (8 Stage Berkelanjutan)**:
   - Topologi berkembang dari jaringan lokal ruang staf hingga infrastruktur **5-Router Enterprise** (3 Router cabang kiri → Router Tengah → Router Kanan).
   - **Stage 1–3 (Gratis)**: Kabel/port LAN, IP & Subnetting, dan Routing 2-Segmen + Default Gateway.
   - **Stage 4–8 (Paket Lanjutan / Kelas)**: Setting **NAT**, Manajemen **Bandwidth (QoS)**, 2-Router Backbone, Kampus 3-Interface, dan 5-Router dengan 2 kerusakan saling menutupi.
   - **Mode Demo Penguji**: Tersedia tombol toggle langsung di menu awal/Peta Stage atau parameter `?demo=1` untuk membuka seluruh Stage saat demonstrasi.
2. **Mode Latihan (*Unlock-Synced*)**:
   - Tingkat **Mudah** selalu terbuka untuk pemanasan.
   - Tingkat **Sedang** (NAT/QoS) dan **Sulit** (Multi-Router) mengikuti progres penyelesaian Stage (atau Mode Demo), lengkap dengan pilihan **Mode Pameran (Nyawa ∞)** dan **Mode Tantangan (3 Nyawa)**.
3. **Mode Multiplayer (Gaya Quizizz — 5 atau 10 Ronde)**:
   - **Live Room LAN (`node server.mjs`)**: Host membuat room di laptop booth dan peserta bergabung dari HP/browser lewat Wi-Fi lokal untuk berlomba menyelesaikan topologi identik dengan skor berbasis kecepatan + ketepatan, leaderboard antar-ronde, dan podium juara.
   - **Duel Kode Arena (Tanpa Server)**: Tetap dapat dimainkan berdua secara statis cukup dengan memasukkan Kode Arena yang sama.

## Cara Menjalankan
- **Dengan Live Multiplayer LAN (direkomendasikan saat pameran, memerlukan Node.js ≥ 20)**:
  ```bash
  node server.mjs
  ```
  Lalu buka `http://localhost:3000` (atau IP laptop pada port `3000` dari HP di jaringan Wi-Fi yang sama).
- **Mode Statis (tanpa Node.js, mendukung Stage, Latihan, dan Duel Kode)**:
  ```bash
  python -m http.server 8080
  ```
  Lalu buka `http://localhost:8080`.

## Pengujian Otomatis
1. Uji unit, NAT/QoS, seluruh 8 Stage, aturan *unlock-sync*, dan 1.000 kasus generator:
   ```bash
   node tests/test_simulator_and_gen.mjs
   ```
2. Uji integrasi server Live Multiplayer (5 ronde, scoring, leaderboard, podium):
   ```bash
   node tests/test_multiplayer_server.mjs
   ```
3. Uji silang 500 kasus subnetting acak terhadap modul standar `ipaddress` Python:
   ```bash
   python tests/test_subnet_crosscheck.py
   ```

## Batasan MVP
- Simulasi berfokus pada IPv4 statis, routing statis, NAT masquerade, DNS dasar, dan alokasi QoS dalam tampilan 2D; belum mencakup DHCP, VLAN, protokol routing dinamis (OSPF/BGP), maupun akun cloud permanen (progres Stage disimpan lokal di browser).

## Kredit & Inspirasi
- Mekanik permainan (*kasus keluhan → perbaikan interaktif → uji langsung → skor & petunjuk bertingkat*) terinspirasi dari proyek **Cirlearn** karya tim **Telur Gulung**.
- Seluruh kode sumber PingFix dibangun ulang dari nol oleh tim pengembang.
