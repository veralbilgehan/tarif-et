// Uçtan uca duman testi: bellek içi veritabanıyla hesap ve skor akışını dener.
const assert = require('assert');
const { newDb } = require('pg-mem');
const { uygulamaOlustur, semaKur } = require('../src/app');

let uretimCagrisi = 0;
const sahteUretici = async ({ hedefYol, satirlar }) => {
  uretimCagrisi++;
  assert.ok(require('fs').existsSync(hedefYol));
  if (satirlar[0].metin === 'yogun') { const e = new Error('429'); e.kod = 'yogun'; throw e; }
  return { resim: { mime: 'image/png', veri: 'AAAA' },
    hakem: { konu: 80, renkler: 100, kompozisyon: 60, ayrintilar: 250, yorum: 'iyi', konusanlar: [{ ad: 'Ayşe', pay: 30 }, { ad: 'Yabancı', pay: 70 }, { ad: 'Can', pay: 10 }] } };
};

(async () => {
  const { Pool } = newDb().adapters.createPg();
  const pool = new Pool();
  await semaKur(pool);
  const sunucu = uygulamaOlustur(pool, { jwtSecret: 'test', corsOrigins: ['https://portal.test'], gunlukUretimSiniri: 3, uretici: sahteUretici,
    android: { paket: 'com.ornek.oyun', parmakIzleri: ['AA:BB'] }, yoneticiler: [' Can@b.co '] }).listen(0);
  const kok = `http://127.0.0.1:${sunucu.address().port}`;
  const iste = async (yol, method = 'GET', body, token, ek = {}) => {
    const r = await fetch(kok + yol, { method, body: body ? JSON.stringify(body) : undefined,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...ek } });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {}
    return { d: r.status, j, r, t };
  };
  const sifreA = 'deneme-' + Math.random().toString(36).slice(2), sifreB = sifreA + 'x';
  const skor = { ad: 'Ayşe', mod: 'tek', zor: 'orta', puan: 80, sure: 120, tur: 3 };

  assert.equal((await iste('/health')).j.durum, 'ok');
  assert.match((await iste('/')).t, /Tarif Et/);
  const bag = (await iste('/.well-known/assetlinks.json')).j;
  assert.equal(bag[0].target.package_name, 'com.ornek.oyun');
  assert.deepEqual(bag[0].target.sha256_cert_fingerprints, ['AA:BB']);
  assert.equal((await iste('/icon-512.png')).d, 200);

  // kayıt doğrulamaları
  assert.equal((await iste('/api/auth/kayit', 'POST', { kullanici_adi: 'A', eposta: 'a@b.co', sifre: sifreA })).d, 400);
  assert.equal((await iste('/api/auth/kayit', 'POST', { kullanici_adi: 'Ayşe', eposta: 'yanlis', sifre: sifreA })).d, 400);
  assert.equal((await iste('/api/auth/kayit', 'POST', { kullanici_adi: 'Ayşe', eposta: 'a@b.co', sifre: '123' })).d, 400);
  const k1 = await iste('/api/auth/kayit', 'POST', { kullanici_adi: 'Ayşe', eposta: 'A@b.co', sifre: sifreA });
  assert.equal(k1.d, 201); assert.ok(k1.j.token); assert.equal(k1.j.kullanici.kullanici_adi, 'Ayşe');
  assert.equal((await iste('/api/auth/kayit', 'POST', { kullanici_adi: 'Başka', eposta: 'a@b.co', sifre: sifreA })).d, 409);
  assert.equal((await iste('/api/auth/kayit', 'POST', { kullanici_adi: 'ayşe', eposta: 'c@b.co', sifre: sifreA })).d, 409);
  const k2 = await iste('/api/auth/kayit', 'POST', { kullanici_adi: 'Can', eposta: 'can@b.co', sifre: sifreB });
  assert.equal(k2.d, 201);

  // giriş
  assert.equal((await iste('/api/auth/giris', 'POST', { eposta: 'a@b.co', sifre: sifreB })).d, 401);
  assert.equal((await iste('/api/auth/giris', 'POST', { eposta: 'yok@b.co', sifre: sifreA })).d, 401);
  const g = await iste('/api/auth/giris', 'POST', { eposta: 'a@b.co', sifre: sifreA });
  assert.equal(g.d, 200);
  assert.equal((await iste('/api/auth/ben', 'GET', null, g.j.token)).j.kullanici.kullanici_adi, 'Ayşe');
  assert.equal((await iste('/api/auth/ben', 'GET', null, 'sahte')).d, 401);

  // skor yazma
  assert.equal((await iste('/api/skorlar', 'POST', { skorlar: [skor] })).d, 401);
  assert.equal((await iste('/api/skorlar', 'POST', { skorlar: [{ ...skor, puan: 101 }] }, g.j.token)).d, 400);
  assert.equal((await iste('/api/skorlar', 'POST', { skorlar: [{ ...skor, mod: 'x' }] }, g.j.token)).d, 400);
  assert.equal((await iste('/api/skorlar', 'POST', { skorlar: [] }, g.j.token)).d, 400);
  assert.equal((await iste('/api/skorlar', 'POST', { skorlar: [skor, { ...skor, ad: 'Takım A', mod: 'takim', puan: 100, sure: 200 }] }, g.j.token)).d, 201);
  assert.equal((await iste('/api/skorlar', 'POST', { skorlar: [{ ...skor, ad: 'Can', puan: 100, sure: 90 }] }, k2.j.token)).d, 201);

  // sıralama: önce benzerlik, eşitlikte kısa süre
  const liste = (await iste('/api/skorlar')).j;
  assert.deepEqual(liste.map(s => [s.ad, s.kullanici_adi, s.puan, s.sure]),
    [['Can', 'Can', 100, 90], ['Takım A', 'Ayşe', 100, 200], ['Ayşe', 'Ayşe', 80, 120]]);
  assert.ok(!('sifre_hash' in liste[0]) && !('eposta' in liste[0]));

  // CORS: yalnızca izinli adres
  assert.equal((await iste('/api/skorlar', 'GET', null, null, { Origin: 'https://portal.test' })).r.headers.get('access-control-allow-origin'), 'https://portal.test');
  assert.equal((await iste('/api/skorlar', 'GET', null, null, { Origin: 'https://kotu.test' })).r.headers.get('access-control-allow-origin'), null);

  // yönetici paneli: yalnızca listedeki e-posta girebilir
  const gc = await iste('/api/auth/giris', 'POST', { eposta: 'can@b.co', sifre: sifreB });
  assert.equal(gc.j.kullanici.yonetici, true); assert.equal(g.j.kullanici.yonetici, false);
  assert.equal((await iste('/api/yonetici/ozet')).d, 401);
  assert.equal((await iste('/api/yonetici/ozet', 'GET', null, g.j.token)).d, 403);
  const oz = await iste('/api/yonetici/ozet', 'GET', null, gc.j.token);
  assert.equal(oz.d, 200);
  assert.equal(oz.j.toplam.kullanici, 2);
  const ay = oz.j.kullanicilar.find(k => k.kullanici_adi === 'Ayşe'), cn = oz.j.kullanicilar.find(k => k.kullanici_adi === 'Can');
  assert.equal(ay.eposta, 'a@b.co'); assert.equal(ay.giris, 2); assert.equal(cn.giris, 2); // kayıt + giriş
  assert.equal(ay.oyun, oz.j.skorlar.filter(s => s.kullanici_adi === 'Ayşe').length); assert.ok(ay.oyun >= 1);
  assert.ok(ay.en_iyi >= ay.ortalama); assert.equal(oz.j.toplam.skor, oz.j.skorlar.length);
  assert.ok(!JSON.stringify(oz.j).includes('sifre'));

  // hesap silme: şifre ister, skorları da siler, eski token geçersiz olur
  assert.equal((await iste('/api/auth/hesap', 'DELETE', { sifre: sifreB }, g.j.token)).d, 401);
  assert.equal((await iste('/api/auth/hesap', 'DELETE', { sifre: sifreA }, g.j.token)).d, 200);
  assert.deepEqual((await iste('/api/skorlar')).j.map(s => s.ad), ['Can']);
  assert.equal((await iste('/api/auth/ben', 'GET', null, g.j.token)).d, 401);
  assert.equal((await iste('/api/auth/giris', 'POST', { eposta: 'a@b.co', sifre: sifreA })).d, 401);

  // resim üretme ve puanlama
  const foto = JSON.parse((await iste('/fotograflar/liste.json')).t);
  assert.ok(foto.length >= 20);
  assert.equal((await iste('/fotograflar/' + foto[0].dosya)).d, 200);
  const tarif = [{ ad: 'Ayşe', metin: 'kırmızı bisiklet' }, { ad: 'Can', metin: 'sarı duvar' }];
  assert.equal((await iste('/api/uret', 'POST', { fotoId: 'yok', satirlar: tarif })).d, 400);
  assert.equal((await iste('/api/uret', 'POST', { fotoId: foto[0].id, satirlar: [] })).d, 400);
  assert.equal((await iste('/api/uret', 'POST', { fotoId: foto[0].id, satirlar: [{ ad: 'A', metin: ' ' }] })).d, 400);
  assert.equal(uretimCagrisi, 0);
  const u = await iste('/api/uret', 'POST', { fotoId: foto[0].id, satirlar: tarif });
  assert.equal(u.d, 200);
  assert.equal(u.j.resim, 'data:image/png;base64,AAAA');
  assert.deepEqual(u.j.puanlar, { konu: 80, renkler: 100, kompozisyon: 60, ayrintilar: 100 }); // 250 -> 100'e kırpılır
  assert.equal(u.j.yuzde, Math.round(80 * 0.35 + 100 * 0.2 + 60 * 0.25 + 100 * 0.2));
  assert.deepEqual(u.j.paylar, [{ ad: 'Ayşe', pay: 75 }, { ad: 'Can', pay: 25 }]); // yabancı ad atılır, toplam 100
  assert.equal((await iste('/api/uret', 'POST', { fotoId: foto[0].id, satirlar: [{ ad: 'A', metin: 'yogun' }] })).d, 503);
  assert.equal((await iste('/api/uret', 'POST', { fotoId: foto[0].id, satirlar: tarif })).d, 200);
  assert.equal((await iste('/api/uret', 'POST', { fotoId: foto[0].id, satirlar: tarif })).d, 429); // günlük sınır: 3

  assert.equal((await iste('/api/bildir', 'POST', { fotoId: 'yok', anlatim: 'x' })).d, 400);
  assert.equal((await iste('/api/bildir', 'POST', { fotoId: foto[0].id, anlatim: '  ' })).d, 400);
  assert.equal((await iste('/api/bildir', 'POST', { fotoId: foto[0].id, anlatim: 'kırmızı bisiklet' })).d, 201);
  const kayit = (await pool.query('select foto_id, anlatim from bildirimler')).rows;
  assert.deepEqual(kayit, [{ foto_id: foto[0].id, anlatim: 'kırmızı bisiklet' }]);

  assert.equal((await iste('/api/yok')).d, 404);
  sunucu.close();
  console.log('Duman testi geçti');
})().catch(e => { console.error(e); process.exit(1); });
