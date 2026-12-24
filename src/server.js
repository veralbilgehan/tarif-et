// Üretim girişi: PostgreSQL'e bağlanır, tabloları kurar ve dinlemeye başlar.
const { Pool } = require('pg');
const { uygulamaOlustur, semaKur } = require('./app');
const { uretVePuanla } = require('./uretici');

// Cloud SQL için DB_HOST=/cloudsql/PROJE:BOLGE:ORNEK biçiminde verilir.
const pool = new Pool(process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL }
  : {
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 5432),
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
    });

const corsOrigins = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const port = Number(process.env.PORT || 8080);
// Android paketinin adı ve imza parmak izleri (SHA-256, virgülle ayrılmış).
const android = {
  paket: process.env.ANDROID_PAKET || '',
  parmakIzleri: (process.env.ANDROID_PARMAK_IZLERI || '').split(',').map(s => s.trim()).filter(Boolean),
};

// Yönetici paneline girebilecek hesapların e-postaları (virgülle ayrılmış).
const yoneticiler = (process.env.YONETICILER || '').split(',');

semaKur(pool)
  .then(() => {
    const app = uygulamaOlustur(pool, { jwtSecret: process.env.JWT_SECRET, corsOrigins, android, yoneticiler, uretici: uretVePuanla,
      gunlukUretimSiniri: Number(process.env.GUNLUK_URETIM_SINIRI || 400) });
    app.listen(port, () => console.log(`Tarif Et ${port} portunda çalışıyor`));
  })
  .catch(err => { console.error('Başlatılamadı:', err.message); process.exit(1); });
