# Tarif Et - Play'e yuklenecek paketi imzalar.
# Ilk calistirmada yukleme anahtarini olusturur ve sifreyi SANA sorar; sifreyi bir sifre yoneticisinde sakla.
# Anahtar dosyasi: %USERPROFILE%\tarifet-yukleme.jks  (yedegini al; kaybolursa Play destegiyle sifirlamak gerekir)
$ErrorActionPreference = 'Stop'
$jdk = 'C:\Program Files\Android\openjdk\jdk-21.0.8\bin'
$anahtar = Join-Path $env:USERPROFILE 'tarifet-yukleme.jks'
$aab = Join-Path $PSScriptRoot 'app\build\outputs\bundle\release\app-release.aab'
$cikti = Join-Path $PSScriptRoot 'tarif-et-imzali.aab'
if (-not (Test-Path $aab)) { throw "Paket bulunamadi: $aab" }
if (-not (Test-Path $anahtar)) {
  Write-Host 'Yukleme anahtari olusturuluyor. Bir sifre belirle (en az 6 karakter) ve sakla.' -ForegroundColor Yellow
  & "$jdk\keytool.exe" -genkeypair -v -keystore $anahtar -alias tarifet -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Tarif Et, O=BIGSAFER, C=TR'
  if ($LASTEXITCODE -ne 0) { throw 'Anahtar olusturulamadi.' }
}
Copy-Item $aab $cikti -Force
Write-Host 'Paket imzalaniyor; anahtar sifresini gir.' -ForegroundColor Yellow
& "$jdk\jarsigner.exe" -keystore $anahtar $cikti tarifet
if ($LASTEXITCODE -ne 0) { Remove-Item $cikti -Force; throw 'Imzalama basarisiz.' }
Write-Host "`nImzali paket: $cikti" -ForegroundColor Green
Write-Host 'Anahtarin parmak izi (sifre yine sorulur):'
& "$jdk\keytool.exe" -list -v -keystore $anahtar -alias tarifet | Select-String 'SHA256'
