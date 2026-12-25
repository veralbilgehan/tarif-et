// Dil dosyalarını denetler: her dilde Türkçedeki bütün anahtarlar, aynı {n} yer tutucular ve aynı HTML etiketleri olmalı.
const fs = require('fs');
const path = require('path');
const kok = path.join(__dirname, '..', 'public');
const js = fs.readFileSync(path.join(kok, 'index.html'), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
const TR = eval('(' + js.match(/const TR = (\{[\s\S]*?\n\});/)[1] + ')');
const DILLER = eval(js.match(/const DILLER = (\[[\s\S]*?\n\]);/)[1]).map(d => d[0]).filter(k => k !== 'tr');
const iz = s => [...String(s).matchAll(/\{\d\}|<\/?[a-z]+>/g)].map(m => m[0]).sort().join(' ');
const hatalar = [];
for (const kod of DILLER) {
  const dosya = path.join(kok, 'diller', kod + '.json');
  if (!fs.existsSync(dosya)) { hatalar.push(`${kod}: dosya yok`); continue; }
  let m;
  try { m = JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch (e) { hatalar.push(`${kod}: JSON bozuk (${e.message})`); continue; }
  for (const k of Object.keys(TR)) {
    if (typeof m[k] !== 'string' || !m[k].trim()) hatalar.push(`${kod}.${k}: eksik`);
    else if (iz(m[k]) !== iz(TR[k])) hatalar.push(`${kod}.${k}: yer tutucu ya da etiket farklı`);
    else if (/<(?!\/?(b|em)>)/.test(m[k])) hatalar.push(`${kod}.${k}: izin verilmeyen etiket`);
  }
  for (const k of Object.keys(m)) if (!(k in TR)) hatalar.push(`${kod}.${k}: fazladan anahtar`);
}
if (hatalar.length) { console.error(hatalar.slice(0, 40).join('\n')); console.error(`${hatalar.length} sorun`); process.exit(1); }
console.log(`Dil dosyaları geçti (${DILLER.length} dil, ${Object.keys(TR).length} metin)`);
