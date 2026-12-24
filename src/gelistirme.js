// Yerel deneme: veritabanı kurmadan, bellekte geçici bir PostgreSQL ile çalışır.
// Sunucu kapanınca hesaplar ve skorlar silinir. Üretimde kullanılmaz.
//   npm run dev          resim üretimi sahte (ücretsiz, anında)
//   npm run dev:vertex   resim üretimi gerçek Vertex AI ile (gcloud oturumu gerekir, ücretli)
const { newDb } = require('pg-mem');
const { uygulamaOlustur, semaKur } = require('./app');

const vertex = process.argv.find(a => a.startsWith('--vertex='));
let uretici;
if (vertex) {
  process.env.VERTEX_YEREL = '1';
  process.env.GOOGLE_CLOUD_PROJECT = vertex.split('=')[1];
  uretici = require('./uretici').uretVePuanla;
} else {
  // Sahte üretici: gri bir kare döndürür, puanı tarifin uzunluğuna göre verir.
  uretici = async ({ satirlar }) => {
    const n = Math.min(100, satirlar.reduce((a, s) => a + s.metin.length, 0));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#bbb"/><circle cx="5" cy="5" r="3" fill="#ff2e93"/></svg>';
    return {
      resim: { mime: 'image/svg+xml', veri: Buffer.from(svg).toString('base64') },
      hakem: { konu: n, renkler: n, kompozisyon: n, ayrintilar: n, yorum: 'Sahte üretici: gerçek resim için npm run dev:vertex kullan.',
        konusanlar: [...new Set(satirlar.map(s => s.ad))].map(ad => ({ ad, pay: satirlar.filter(s => s.ad === ad).length })) },
    };
  };
}

const { Pool } = newDb().adapters.createPg();
const pool = new Pool();
const port = Number(process.env.PORT || 3001);

semaKur(pool).then(() => {
  uygulamaOlustur(pool, { jwtSecret: 'yalnizca-yerel-deneme', uretici, yoneticiler: (process.env.YONETICILER || 'yonetici@ornek.test').split(',') })
    .listen(port, () => console.log(`Tarif Et (bellek içi deneme${vertex ? ', gerçek Vertex AI' : ''}) http://localhost:${port}`));
});
