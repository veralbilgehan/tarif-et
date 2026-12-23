# Tarif Et

Fotoğrafı sözle anlat, yapay zekâ anlattığını resme çevirsin; resim fotoğrafa ne kadar benzerse o kadar puan. Tek kişi, düello ve takım oyunu.

- `public/` – oyunun kendisi (tek dosyalık web uygulaması), hedef fotoğraflar, gizlilik politikası
- `src/` – sunucu (Express, PostgreSQL, Vertex AI ile resim üretimi ve puanlama)
- `test/duman.js` – uçtan uca duman testi (`npm test`)
- `android/` – Google Play paketi (siteyi tam ekran açan kabuk); `android/imzala.ps1` paketi imzalar
- `magaza/play-magaza.md` – Play mağaza metinleri ve form yanıtları

## Çalıştırma

```bash
npm install
npm run dev      # bellekte veritabanı ve sahte resim üretici ile yerel sunucu
npm test
```

Canlı ortam değişkenleri için `.env.example` dosyasına bak. Yayın: Google Cloud Run + Cloud SQL.
