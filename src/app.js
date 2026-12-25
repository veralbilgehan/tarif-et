const path = require('path');
const fs = require('fs');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');

const SEMA = `
create table if not exists kullanicilar (
  id            bigserial primary key,
  kullanici_adi text not null,
  eposta        text not null,
  sifre_hash    text not null,
  olusturma     timestamptz not null default now(),
  unique (kullanici_adi),
  unique (eposta)
);
create table if not exists skorlar (
  id            bigserial primary key,
  kullanici_id  bigint not null references kullanicilar(id),
  ad            text not null,
  mod           text not null,
  zor           text not null,
  puan          smallint not null,
  sure          integer not null,
  tur           smallint not null,
  olusturma     timestamptz not null default now()
);
create index if not exists skorlar_sira on skorlar (puan desc, sure asc);
create table if not exists girisler (
  id            bigserial primary key,
  kullanici_id  bigint not null references kullanicilar(id),
  olusturma     timestamptz not null default now()
);
create table if not exists bildirimler (
  id            bigserial primary key,
  foto_id       text not null,
  anlatim       text not null,
  olusturma     timestamptz not null default now()
);
`;

const MODLAR = ['tek', 'duello', 'takim'];
const ZORLUKLAR = ['kolay', 'orta', 'zor'];
const tamSayi = (v, en, ust) => Number.isInteger(v) && v >= en && v <= ust;
const metin = v => (typeof v === 'string' ? v.trim() : '');

async function semaKur(pool) {
  await pool.query(SEMA);
}

function uygulamaOlustur(pool, { jwtSecret, corsOrigins = [], uretici = null, gunlukUretimSiniri = 400, android = null, yoneticiler = [] }) {
  if (!jwtSecret) throw new Error('JWT_SECRET tanımlı değil');
  const app = express();
  app.set('trust proxy', 1); // Cloud Run tek bir vekil arkasında çalışır
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20kb' }));

  // Oyun başka bir sitede (oyun portalı) açılırsa o sitenin adresine izin verilir.
  app.use('/api', (req, res, next) => {
    const kaynak = req.headers.origin;
    if (kaynak && corsOrigins.includes(kaynak)) {
      res.setHeader('Access-Control-Allow-Origin', kaynak);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const sinir = (dakika, adet) => rateLimit({
    windowMs: dakika * 60 * 1000, limit: adet, standardHeaders: true, legacyHeaders: false,
    message: { hata: 'Çok fazla deneme yapıldı. Biraz bekleyip tekrar dene.' },
  });
  app.use('/api/auth', sinir(15, 30));
  app.use('/api', sinir(1, 120));

  const sar = f => (req, res, next) => f(req, res, next).catch(next);
  const tokenUret = k => jwt.sign({ id: String(k.id) }, jwtSecret, { expiresIn: '30d' });
  // Yönetici: e-postası YONETICILER listesinde olan hesap. Liste yalnızca sunucu ayarından değişir.
  const yoneticiListesi = yoneticiler.map(e => String(e).trim().toLowerCase()).filter(Boolean);
  const yoneticiMi = k => !!k.eposta && yoneticiListesi.includes(k.eposta);
  const kullaniciBilgisi = k => ({ id: String(k.id), kullanici_adi: k.kullanici_adi, yonetici: yoneticiMi(k) });
  const kullaniciCevabi = k => ({ token: tokenUret(k), kullanici: kullaniciBilgisi(k) });
  const girisYaz = k => pool.query('insert into girisler (kullanici_id) values ($1)', [k.id]);

  const requireAuth = sar(async (req, res, next) => {
    const baslik = req.headers.authorization || '';
    let veri;
    try { veri = jwt.verify(baslik.replace(/^Bearer /, ''), jwtSecret); }
    catch (_) { return res.status(401).json({ hata: 'Oturumun süresi doldu. Yeniden giriş yap.' }); }
    const { rows } = await pool.query('select id, kullanici_adi, eposta, sifre_hash from kullanicilar where id = $1', [veri.id]);
    if (!rows.length) return res.status(401).json({ hata: 'Hesap bulunamadı. Yeniden giriş yap.' });
    req.user = rows[0];
    next();
  });
  const requireYonetici = (req, res, next) =>
    yoneticiMi(req.user) ? next() : res.status(403).json({ hata: 'Bu sayfa yalnızca yöneticiye açık.' });

  app.get('/health', (req, res) => res.json({ durum: 'ok' }));

  // Android uygulaması (Google Play) bu siteyi adres çubuğu olmadan açabilsin diye doğrulama dosyası.
  app.get('/.well-known/assetlinks.json', (req, res) => {
    const izler = (android && android.parmakIzleri) || [];
    res.json(!android || !android.paket || !izler.length ? [] : [{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: android.paket, sha256_cert_fingerprints: izler },
    }]);
  });

  /* ---------- Hesap ---------- */
  app.post('/api/auth/kayit', sar(async (req, res) => {
    const kullaniciAdi = metin(req.body.kullanici_adi);
    const eposta = metin(req.body.eposta).toLowerCase();
    const sifre = typeof req.body.sifre === 'string' ? req.body.sifre : '';
    if (kullaniciAdi.length < 2 || kullaniciAdi.length > 20) return res.status(400).json({ hata: 'Kullanıcı adı 2 ile 20 karakter arasında olmalı.' });
    if (!/^\S+@\S+\.\S+$/.test(eposta) || eposta.length > 254) return res.status(400).json({ hata: 'Geçerli bir e-posta adresi yaz.' });
    if (sifre.length < 6 || sifre.length > 72) return res.status(400).json({ hata: 'Şifre 6 ile 72 karakter arasında olmalı.' });

    const var_ = await pool.query('select eposta from kullanicilar where eposta = $1 or lower(kullanici_adi) = lower($2)', [eposta, kullaniciAdi]);
    if (var_.rows.length) {
      const epostaVar = var_.rows.some(r => r.eposta === eposta);
      return res.status(409).json({ hata: epostaVar ? 'Bu e-posta ile zaten bir hesap var. Giriş yapmayı dene.' : 'Bu kullanıcı adı alınmış. Başka bir ad seç.' });
    }
    const hash = await bcrypt.hash(sifre, 10);
    const { rows } = await pool.query(
      'insert into kullanicilar (kullanici_adi, eposta, sifre_hash) values ($1, $2, $3) returning id, kullanici_adi, eposta',
      [kullaniciAdi, eposta, hash]);
    await girisYaz(rows[0]);
    res.status(201).json(kullaniciCevabi(rows[0]));
  }));

  app.post('/api/auth/giris', sar(async (req, res) => {
    const eposta = metin(req.body.eposta).toLowerCase();
    const sifre = typeof req.body.sifre === 'string' ? req.body.sifre : '';
    const { rows } = await pool.query('select id, kullanici_adi, eposta, sifre_hash from kullanicilar where eposta = $1', [eposta]);
    const dogru = rows.length && await bcrypt.compare(sifre, rows[0].sifre_hash);
    if (!dogru) return res.status(401).json({ hata: 'E-posta ya da şifre hatalı.' });
    await girisYaz(rows[0]);
    res.json(kullaniciCevabi(rows[0]));
  }));

  app.get('/api/auth/ben', requireAuth, (req, res) => {
    res.json({ kullanici: kullaniciBilgisi(req.user) });
  });

  // Hesabı ve o hesabın bütün skorlarını kalıcı olarak siler.
  app.delete('/api/auth/hesap', requireAuth, sar(async (req, res) => {
    const sifre = typeof req.body.sifre === 'string' ? req.body.sifre : '';
    if (!await bcrypt.compare(sifre, req.user.sifre_hash)) return res.status(401).json({ hata: 'Şifre hatalı. Hesap silinmedi.' });
    await pool.query('delete from skorlar where kullanici_id = $1', [req.user.id]);
    await pool.query('delete from girisler where kullanici_id = $1', [req.user.id]);
    await pool.query('delete from kullanicilar where id = $1', [req.user.id]);
    res.json({ silindi: true });
  }));

  /* ---------- Yönetici ---------- */
  // Hesaplar (kaç kez giriş yaptı, kaç oyun oynadı, puanları), son skorlar ve uygunsuz resim bildirimleri.
  app.get('/api/yonetici/ozet', requireAuth, requireYonetici, sar(async (req, res) => {
    const say = async (sql) => Number((await pool.query(sql)).rows[0].n);
    const [kullanicilar, girisler, oyunlar, skorlar, bildirimler] = await Promise.all([
      pool.query('select id, kullanici_adi, eposta, olusturma from kullanicilar order by id desc limit 500'),
      pool.query('select kullanici_id, count(*) as adet, max(olusturma) as son from girisler group by kullanici_id'),
      pool.query('select kullanici_id, count(*) as adet, max(puan) as en_iyi, sum(puan) as toplam, max(olusturma) as son from skorlar group by kullanici_id'),
      pool.query(`select s.id, s.ad, k.kullanici_adi, s.mod, s.puan, s.sure, s.tur, s.olusturma
                    from skorlar s join kullanicilar k on k.id = s.kullanici_id order by s.id desc limit 300`),
      pool.query('select id, foto_id, anlatim, olusturma from bildirimler order by id desc limit 100'),
    ]);
    const esle = (liste) => Object.fromEntries(liste.rows.map(r => [String(r.kullanici_id), r]));
    const g = esle(girisler), o = esle(oyunlar);
    res.json({
      toplam: {
        kullanici: await say('select count(*) as n from kullanicilar'),
        skor: await say('select count(*) as n from skorlar'),
        giris: await say('select count(*) as n from girisler'),
        bildirim: await say('select count(*) as n from bildirimler'),
      },
      kullanicilar: kullanicilar.rows.map(k => {
        const gk = g[String(k.id)] || {}, ok = o[String(k.id)] || {};
        const oyun = Number(ok.adet || 0);
        return { kullanici_adi: k.kullanici_adi, eposta: k.eposta, kayit: k.olusturma,
          giris: Number(gk.adet || 0), son_giris: gk.son || null,
          oyun, en_iyi: oyun ? Number(ok.en_iyi) : null, ortalama: oyun ? Math.round(Number(ok.toplam) / oyun) : null, son_oyun: ok.son || null };
      }),
      skorlar: skorlar.rows.map(s => ({ ad: s.ad, kullanici_adi: s.kullanici_adi, mod: s.mod, puan: s.puan, sure: s.sure, tur: s.tur, tarih: s.olusturma })),
      bildirimler: bildirimler.rows.map(b => ({ foto_id: b.foto_id, anlatim: b.anlatim, tarih: b.olusturma })),
    });
  }));

  /* ---------- Skor tablosu ---------- */
  app.get('/api/skorlar', sar(async (req, res) => {
    const { rows } = await pool.query(
      `select s.ad, k.kullanici_adi, s.mod, s.zor, s.puan, s.sure
         from skorlar s join kullanicilar k on k.id = s.kullanici_id
        order by s.puan desc, s.sure asc, s.id asc
        limit 20`);
    res.json(rows);
  }));

  app.post('/api/skorlar', requireAuth, sar(async (req, res) => {
    const liste = req.body.skorlar;
    if (!Array.isArray(liste) || liste.length < 1 || liste.length > 4) return res.status(400).json({ hata: 'Skor listesi geçersiz.' });
    for (const s of liste) {
      const ad = metin(s && s.ad);
      const gecerli = s && ad.length >= 1 && ad.length <= 20 && MODLAR.includes(s.mod) && ZORLUKLAR.includes(s.zor)
        && tamSayi(s.puan, 0, 100) && tamSayi(s.tur, 1, 7) && tamSayi(s.sure, 0, 7 * 90);
      if (!gecerli) return res.status(400).json({ hata: 'Skor bilgisi geçersiz.' });
    }
    for (const s of liste) {
      await pool.query(
        'insert into skorlar (kullanici_id, ad, mod, zor, puan, sure, tur) values ($1, $2, $3, $4, $5, $6, $7)',
        [req.user.id, metin(s.ad), s.mod, s.zor, s.puan, s.sure, s.tur]);
    }
    res.status(201).json({ kaydedildi: liste.length });
  }));

  /* ---------- Tariften resim üretme ve puanlama ---------- */
  const FOTO_KLASOR = path.join(__dirname, '..', 'public', 'fotograflar');
  let fotolar = [];
  try { fotolar = JSON.parse(fs.readFileSync(path.join(FOTO_KLASOR, 'liste.json'), 'utf8')); } catch (_) {}
  const sayac = { gun: '', adet: 0 }; // Günlük üst sınır: beklenmedik maliyeti önler (kopya başına sayılır).
  const sinirla = (v, en, ust) => Math.max(en, Math.min(ust, Math.round(Number(v) || 0)));

  // Uygunsuz bulunan üretilmiş resmin bildirimi. Oyuncu adları saklanmaz; yalnızca fotoğraf ve anlatım metni.
  app.post('/api/bildir', sinir(10, 5), sar(async (req, res) => {
    const foto = fotolar.find(f => f.id === req.body.fotoId);
    if (!foto) return res.status(400).json({ hata: 'Fotoğraf bulunamadı.' });
    const anlatim = metin(req.body.anlatim).slice(0, 3000);
    if (!anlatim) return res.status(400).json({ hata: 'Bildirilecek anlatım yok.' });
    await pool.query('insert into bildirimler (foto_id, anlatim) values ($1, $2)', [foto.id, anlatim]);
    res.status(201).json({ tamam: true });
  }));

  app.post('/api/uret', sinir(10, 15), sar(async (req, res) => {
    if (!uretici) return res.status(503).json({ hata: 'Resim üretimi bu sunucuda açık değil.' });
    const foto = fotolar.find(f => f.id === req.body.fotoId);
    if (!foto) return res.status(400).json({ hata: 'Fotoğraf bulunamadı.' });
    const ham = req.body.satirlar;
    if (!Array.isArray(ham) || ham.length < 1 || ham.length > 80) return res.status(400).json({ hata: 'Tarif geçersiz.' });
    const satirlar = ham.map(s => ({ ad: metin(s && s.ad).slice(0, 20) || 'Oyuncu', metin: metin(s && s.metin) })).filter(s => s.metin);
    const uzunluk = satirlar.reduce((a, s) => a + s.metin.length, 0);
    if (uzunluk < 3) return res.status(400).json({ hata: 'Tarif çok kısa.' });
    if (uzunluk > 3000) return res.status(400).json({ hata: 'Tarif çok uzun.' });

    const bugun = new Date().toISOString().slice(0, 10);
    if (sayac.gun !== bugun) { sayac.gun = bugun; sayac.adet = 0; }
    if (sayac.adet >= gunlukUretimSiniri) return res.status(429).json({ hata: 'Bugünlük resim üretim sınırı doldu. Yarın tekrar dene.' });
    sayac.adet++;

    let sonuc;
    try {
      sonuc = await uretici({ hedefYol: path.join(FOTO_KLASOR, foto.dosya), hedefMime: /\.png$/.test(foto.dosya) ? 'image/png' : 'image/jpeg', satirlar,
        dil: /^[a-z]{2}$/.test(req.body.dil || '') ? req.body.dil : 'tr' });
    } catch (e) {
      console.error('Üretim hatası:', e.message);
      if (e.kod === 'yogun') return res.status(503).json({ hata: 'Resim servisi şu an yoğun. Birkaç saniye sonra tekrar dene.' });
      if (e.kod === 'engellendi') return res.status(422).json({ hata: 'Bu tarif resme dönüştürülemedi. Tarifi değiştirip tekrar dene.' });
      return res.status(502).json({ hata: 'Resim üretilemedi. Tekrar dene.' });
    }
    const h = sonuc.hakem || {};
    const puanlar = { konu: sinirla(h.konu, 0, 100), renkler: sinirla(h.renkler, 0, 100), kompozisyon: sinirla(h.kompozisyon, 0, 100), ayrintilar: sinirla(h.ayrintilar, 0, 100) };
    const yuzde = Math.round(puanlar.konu * 0.35 + puanlar.renkler * 0.2 + puanlar.kompozisyon * 0.25 + puanlar.ayrintilar * 0.2);

    // Paylar yalnızca gerçekten konuşan adlara dağıtılır ve toplamı 100'e tamamlanır.
    const adlar = [...new Set(satirlar.map(s => s.ad))];
    let paylar = adlar.map(ad => ({ ad, pay: sinirla(((h.konusanlar || []).find(k => metin(k.ad) === ad) || {}).pay, 0, 100) }));
    let toplam = paylar.reduce((a, p) => a + p.pay, 0);
    if (!toplam) { paylar = adlar.map(ad => ({ ad, pay: satirlar.filter(s => s.ad === ad).length })); toplam = paylar.reduce((a, p) => a + p.pay, 0); }
    paylar = paylar.map(p => ({ ad: p.ad, pay: Math.round(p.pay / toplam * 100) }));

    res.json({ resim: `data:${sonuc.resim.mime};base64,${sonuc.resim.veri}`, yuzde, puanlar, paylar, yorum: metin(h.yorum).slice(0, 300) });
  }));

  app.use('/api', (req, res) => res.status(404).json({ hata: 'Bulunamadı.' }));

  /* ---------- Oyun dosyaları ---------- */
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    setHeaders: (res, dosya) => { if (/(index\.html|sw\.js)$/.test(dosya)) res.setHeader('Cache-Control', 'no-cache'); },
  }));

  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ hata: 'İstek okunamadı.' });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ hata: 'İstek çok büyük.' });
    console.error(err);
    res.status(500).json({ hata: 'Sunucuda bir sorun oluştu. Biraz sonra tekrar dene.' });
  });

  return app;
}

module.exports = { uygulamaOlustur, semaKur };
