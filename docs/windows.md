# Windows uygulaması (Electron)

Web oyunu bir [Electron](https://www.electronjs.org) penceresinde masaüstü uygulaması olarak çalışır. Oyunun kodu yine aynıdır: `dist/` uygulamanın içine paketlenir. Çevrimdışı modlar ve oyunun kendi satranç motoru internetsiz çalışır.

## Dene

```bash
npm install
```

```bash
npm run desktop
```

Pencere açılır. **F11** tam ekranı açıp kapatır. Menüdeki çıkış düğmesi uygulamayı kapatır. Profil ve ayarlar kullanıcının uygulama verisi klasöründe kalır (`%APPDATA%\Chess Civilizations`).

## Kurulum dosyası (.exe)

Bir Windows bilgisayarda:

```bash
npm run win:build
```

Sonuç: `release/ChessCivilizations-Setup-1.0.0.exe`. Kurulum kullanıcıya klasör seçtirir, masaüstüne ve Başlat menüsüne kısayol koyar, "Programlar ve Özellikler"den kaldırılabilir.

**Windows bilgisayar olmadan:** GitHub'da **Actions → Build apps → Run workflow**. Çalışma bitince "Artifacts" altındaki `windows-installer` kurulum dosyasıdır.

Bu iş akışı doğrulandı: kurulum dosyası (yaklaşık 100 MB) GitHub'ın Windows makinesinde hatasız üretiliyor. Temiz bir Windows'a kurulup denenmesi henüz yapılmadı (`docs/release-checklist.md` → 1a). Kurulum imzasız olduğu için Windows SmartScreen ilk açılışta uyarı gösterir; aşağıdaki **İmzalama** bölümüne bakın.

## Çevrimiçi oyun

Sayfa `app://chess-civilizations` adresinden yüklenir (Unity sürümüyle aynı origin). Sunucu adresi derlemeye verilir:

```bash
VITE_ONLINE_SERVER=https://chess.example.com VITE_PUBLIC_URL=https://chess.example.com/ npm run win:build
```

Sunucuda `APP_ORIGINS` içinde `app://chess-civilizations` olmalıdır (bkz. `docs/android.md`).

## Açılış videosu

`electron/main.cjs` Chromium'un otomatik oynatma kuralını uygulama için kaldırır (`autoplay-policy=no-user-gesture-required`); açılış filmi bu yüzden sesli başlar. Ayarlar → Açılış videosu ile kapatılabilir.

## İmzalama (önerilir)

İmzasız bir `.exe` indirildiğinde Windows SmartScreen "Windows bilgisayarınızı korudu" uyarısı gösterir; kullanıcı **Ek bilgi → Yine de çalıştır** demek zorunda kalır. Bunu kaldırmanın iki yolu vardır:

- **Microsoft Store:** uygulamayı Store'a koymak (Partner Center geliştirici hesabı; bireysel hesap ücreti düşüktür ya da yoktur, kayıt sırasında görünür). Store imzayı kendisi yapar. electron-builder `appx` hedefiyle Store paketi üretir: `npx electron-builder --win appx`.
- **Kod imzalama sertifikası:** Windows için bir OV/EV sertifikası (yıllık yaklaşık 200–400 $) ya da Azure Trusted Signing (aylık ~10 $). Sertifika `CSC_LINK` ve `CSC_KEY_PASSWORD` ortam değişkenleriyle electron-builder'a verilir.

## Electron sürümü

Electron, Chromium'u içinde taşır; güvenlik düzeltmeleri yalnızca yeni Electron ile gelir ve yalnızca son üç ana sürüm düzeltme alır. Bu yüzden **her Windows yayınından önce** `npm audit` çalıştırın, `electron` satırı görünüyorsa `package.json` içindeki sürümü yükseltin, `npm install` yapın ve uygulamayı `npm run desktop` ile deneyin. Şu anki sürüm: Electron 45.8.2, electron-builder 26.18.0. Paketleme araçlarının (`tar`, `minimatch`, `semver`) kalan uyarıları yalnızca derleme sırasında kullanılan kodla ilgilidir; oyuncuya giden pakete girmez.

## Burada denenenler

Uygulama Linux'ta Electron 45.8.2 ile açıldı: menü yüklendi, profil oluşturuldu, yeniden açılışta korundu, hata yok. Windows paketi (`--win zip`) burada üretildi. NSIS kurulum dosyası Wine gerektirdiği için bu ortamda değil, Windows'ta ya da GitHub Actions'ta üretilir.
