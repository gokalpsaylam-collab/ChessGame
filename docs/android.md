# Android uygulaması

**Google Play'e giden sürüm Unity sürümüdür:** iPhone uygulamasıyla aynı oyun, aynı ekranlar. Bu depoda **Actions → Android for Google Play (Unity) → Run workflow** ile derlenir (`.github/workflows/android-play.yml`); sürüm kodu Play'e yüklenmiş bütün kodlardan büyük yazılır. Çalışma bitince "Artifacts" altında `android-aab-<kod>` olur: içindeki `chess-civilizations-<kod>-unsigned.aab` **imzasızdır** ve yükleme anahtarıyla imzalanır:

```bash
jarsigner -keystore chess-upload.jks -signedjar chess-civilizations-<kod>-signed.aab chess-civilizations-<kod>-unsigned.aab upload
```

Yükleme anahtarı ve şifresi depoya ya da iş akışına konmaz. İş akışı üç depo gizli değişkeni ister (**Settings → Secrets and variables → Actions**): `UNITY_EMAIL`, `UNITY_PASSWORD`, `UNITY_LICENSE` (`Unity_lic.ulf` dosyasının tüm metni). Yalnızca elle başlar; itme ve PR'lar bu değişkenleri görmez.

**Unity sürümü 6000.0.58f2'nin altına inmemeli** (iş akışında `UNITY`, şu an 6000.0.85f2). Google Play eski sürümlerle derlenen paketleri CVE-2025-59489 açığı yüzünden reddeder.

Ekran görüntüleri özel `chesscivilizations-ios-build` deposundaki ayrı bir iş akışıdır (**Android screens**). Öykünücü için `arch = x86_64` ile alınmış bir deneme derlemesi ister; telefon derlemesi (`arm64`) öykünücünün çevirisinde kapanabiliyor.

Medeniyet paketi Google Play ile satılır (`Plugins/Android/CCStore.java`, `App/Iap.cs`); ürün ve anahtar ayarı: [`docs/canliya-gecis.md`](canliya-gecis.md) → "Android ve web'de satış".

Aşağıdaki Capacitor kabuğu web oyununu açar ve ekran düzeni farklıdır; **mağazaya yüklenmez**, yalnızca geliştirme içindir.

## Capacitor kabuğu (web oyunu)

Web oyunu, iOS uygulamasıyla aynı yoldan ([Capacitor](https://capacitorjs.com) 8) bir Android kabuğunda çalışır. Oyunun kodu aynıdır: Vite derlemesi (`dist/`) uygulamanın içine kopyalanır ve Android WebView içinde açılır. Bilgisayara karşı oyun, aynı cihazda maç, dersler, bulmacalar ve bilgisayar rakip (Kale motoru) çevrimdışı çalışır. Çevrimiçi oyun için sunucu adresi derlemeye verilir.

## Gereksinimler

- [Android Studio](https://developer.android.com/studio) (içindeki Android SDK ve JDK 21 ile). Windows, macOS ya da Linux olabilir.
- Node.js 22 veya üstü
- Play Store için bir Google Play Console hesabı (tek seferlik 25 $)

## Derle ve aç

```bash
npm install
```

```bash
npm run android
```

`npm run android` sırasıyla şunları yapar:
1. Web oyununu derler.
2. `cap sync android` ile `dist/` klasörünü `android/app/src/main/assets/public` içine kopyalar ve eklentileri günceller.
3. Android Studio'yu açar.

Android Studio'da üstteki cihaz listesinden bir öykünücü ya da USB ile bağlı bir telefon seçip ▶ ile çalıştırın. Yalnızca kopyalamak için:

```bash
npm run android:sync
```

Web kodunda her değişiklikten sonra `npm run android:sync` çalıştırılmalıdır. `android/app/src/main/assets/public` depoya girmez.

**Kendi bilgisayarınız olmadan:** GitHub'da **Actions → Build apps → Run workflow** imzasız bir deneme APK'sı üretir (`.github/workflows/apps.yml`). Çalışma bitince "Artifacts" altındaki `android-apk` indirilir ve telefona kurulur (telefonda "bilinmeyen kaynaklar" izni gerekir).

## Çevrimiçi oyun

Uygulamanın sayfası `https://localhost` adresinden yüklenir. iOS'taki gibi sunucu adresi derlemede verilir ve oturum jetonla taşınır:

```bash
VITE_ONLINE_SERVER=https://chess.example.com VITE_PUBLIC_URL=https://chess.example.com/ npm run android:sync
```

Sunucuda bu origin'e izin verin (diğer uygulamalarla birlikte):

```bash
APP_ORIGINS=capacitor://localhost,https://localhost,app://chess-civilizations
```

Düz HTTP'ye izin verilmez (`allowMixedContent: false`); sunucu HTTPS olmalıdır.

## Uygulamaya özel davranışlar

- **Kayıtlı veri:** her yazma Capacitor Preferences'a (Android SharedPreferences) da kopyalanır; sistem web verisini silse de profil geri gelir (`src/platform/native.ts`).
- **Çıkış düğmesi:** menüdeki çıkış düğmesi uygulamayı kapatır (`@capacitor/app`). Telefonun **geri tuşu** (`UIManager.handleBack`): açık bir pencere varsa onu kapatır; maçta maç menüsünü açar ya da kapatır (yanlışlıkla basınca maçtan çıkılmaz); diğer ekranlarda o ekranın **Geri** düğmesi gibi çalışır; ana menüde "Chess Civilizations kapatılsın mı?" diye sorar. Tarayıcı testi (`tests/e2e/features.mjs`) aynı işleyiciyi çağırarak bunları denetler.
- **Ses:** taş ve oyun sesleri Web Audio ile çalar; ses ilk dokunuşun sonunda açılır ve telefon onu askıya alırsa (arama, arka plan, kilit) bir sonraki dokunuşta geri gelir (`src/audio/AudioManager.ts`).
- **"Şah!" sesi:** Android'in WebView'ında Web Speech API (`speechSynthesis`) yoktur; uygulama bu yüzden Android'in kendi seslendirme motorunu `@capacitor-community/text-to-speech` (MIT) eklentisiyle kullanır (`src/audio/voice.ts`). Dil telefonun yüklü dillerinden seçilir (Türkçe, Japonca, İtalyanca, Arapça); dil yüklü değilse yalnızca yazı gösterilir, başka bir dilin sesi kullanılmaz. Eklentinin manifest'i Android 11+ için gereken `TTS_SERVICE` sorgusunu ekler. Türkçe ses yoksa: Ayarlar → Sistem → Diller → Metin okuma çıkışı → tercih edilen motor → ses verilerini yükle.
- **Açılış videosu:** uygulamanın web görünümü sesli otomatik oynatmaya izin verir, bu yüzden film sesli başlar. Film `dist/` ile gelir: değişince `npm run build && npx cap sync` gerekir.
- **Ekran yönü ve çentik:** iOS ile aynı web yerleşimleri (telefon ve tablet) kullanılır.

## Uygulama kimliği, ikon, açılış ekranı

| Ne | Nerede |
|---|---|
| Paket kimliği | `com.chesscivilizations.game`: `capacitor.config.json` ve `android/app/build.gradle` (`applicationId`). **Yayından önce kendi kimliğinizle değiştirin; Play'e yüklendikten sonra değişmez.** |
| Ad | `android/app/src/main/res/values/strings.xml` |
| Sürüm | `android/app/build.gradle` → `versionCode` (her yüklemede +1) ve `versionName` ("1.0") |
| İkon | `android/app/src/main/res/mipmap-*/ic_launcher*.png` (iOS ikonundan üretildi; uyarlanır ikonun zemini `#08090B`) |
| Açılış ekranı | `android/app/src/main/res/drawable*/splash.png` |

## Google Play'e gönderme

1. Android Studio → **Build → Generate Signed App Bundle / APK → Android App Bundle**. Yeni bir yükleme anahtarı (keystore) oluşturun. **Anahtar dosyasını ve şifresini güvenli bir yerde yedekleyin**; depoya koymayın.
2. Çıkan `app-release.aab` dosyasını Play Console → uygulamanız → **Test → Dahili test** kanalına yükleyin; birkaç telefonda deneyin.
3. Play Console'da doldurun: mağaza girişi (kısa ve uzun açıklama, en az 2 telefon ekran görüntüsü, 512 × 512 ikon, 1024 × 500 öne çıkan görsel), **gizlilik politikası adresi**, **Veri güvenliği** formu (Google ile giriş yapılırsa e-posta adresi ve hesap kimliği toplanır, şifrelenerek iletilir, kullanıcı silebilir; telefon numarası toplanmaz), içerik derecelendirmesi anketi, hedef kitle.
4. Kişisel geliştirici hesaplarında Google, üretime çıkmadan önce **en az 12 test kullanıcısıyla 14 gün kapalı test** ister. Bunu planınıza ekleyin (şirket hesabında bu şart yoktur).
5. Üretim kanalına gönderin; inceleme genellikle birkaç gün sürer.

## Lisans

Oyun Stockfish içermez; yapay zekâ oyunun kendi motoru Kale'dir. Proje MIT lisanslıdır (`LICENSE`); Google Play'de dağıtıma engel yoktur.

## Burada denenmeyenler

`cap add android` / `cap sync android` çalıştı, ikonlar ve açılış ekranları üretildi, web derlemesi ve testler geçti. Gradle derlemesi GitHub Actions'ta (**Build apps**) doğrulandı: `assembleDebug` başarılı, yaklaşık 17 MB'lık APK. Seslendirme eklentisi eklendikten sonra da `assembleDebug` geçti; eklenti APK'da kayıtlı ve birleşik manifest'te `TTS_SERVICE` sorgusu var. Gerçek bir telefona kurulup denenmesi ve imzalı sürüm (AAB) derlemesi henüz yapılmadı (`docs/release-checklist.md` → 1a).
