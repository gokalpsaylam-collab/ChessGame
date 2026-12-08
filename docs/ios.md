# iOS uygulaması (Capacitor)

Web oyunu, [Capacitor](https://capacitorjs.com) 8 ile yerel bir iOS kabuğunda çalışır. iPhone ve iPad için tek uygulamadır. Oyunun kodu aynıdır: Vite derlemesi (`dist/`) uygulamanın içine kopyalanır ve WKWebView içinde açılır. Bilgisayara karşı oyun, aynı cihazda maç, dersler, koleksiyon, başarımlar ve Stockfish çevrimdışı çalışır. Çevrimiçi oyun için sunucu adresinin derlemeye verilmesi gerekir (aşağıda).

## Gereksinimler

- macOS ve Xcode 16 veya üstü (iOS 15+ hedeflenir)
- Node.js 22 veya üstü
- Gerçek cihazda deneme ve App Store için bir Apple Developer hesabı

CocoaPods gerekmez. Proje Swift Package Manager kullanır (`ios/App/CapApp-SPM`).

## Derle ve aç

```bash
npm install
```

```bash
npm run ios
```

`npm run ios` sırasıyla şunları yapar:
1. Web oyununu derler.
2. `cap sync ios` ile `dist/` klasörünü `ios/App/App/public` içine kopyalar ve eklentileri günceller.
3. Xcode'u açar.

Xcode'da **App** hedefini seçin, bir simülatör ya da cihaz seçip ▶ ile çalıştırın.

Yalnızca kopyalamak için (Xcode'u açmadan):

```bash
npm run ios:sync
```

Web kodunda her değişiklikten sonra `npm run ios:sync` çalıştırılmalıdır. `ios/App/App/public` klasörü depoya girmez, her eşitlemede yeniden üretilir.

## Çevrimiçi oyun

Uygulamanın sayfası `capacitor://localhost` adresinden yüklenir. Bu yüzden:
- Çevrimiçi sunucunun tam adresi derleme sırasında verilir.
- Oturum çerezle değil, jetonla taşınır.

Uygulamayı şöyle derleyin:

```bash
VITE_ONLINE_SERVER=https://chess.example.com VITE_PUBLIC_URL=https://chess.example.com/ npm run ios:sync
```

| Değişken | Ne işe yarar |
|---|---|
| `VITE_ONLINE_SERVER` | Çevrimiçi sunucunun origin'i (HTTPS zorunlu, iOS düz HTTP'ye izin vermez). Boşsa uygulamada çevrimiçi modlar "sunucuya ulaşılamıyor" durumunda kalır, geri kalan her şey çalışır. |
| `VITE_PUBLIC_URL` | Web oyununun adresi. Uygulamadan paylaşılan davet bağlantısı bu adrese gider (`…/#join=KOD`). Boşsa uygulama yalnızca 8 karakterlik kodu gösterir; arkadaş kodu elle girer. |

Sunucuda uygulamanın origin'ine izin verin:

```bash
APP_ORIGINS=capacitor://localhost npm run server
```

Bu origin için sunucu şunları yapar:
- `/api/session` için CORS ön isteğini yanıtlar.
- Yeni oturumun jetonunu yanıtın gövdesinde döndürür; çerez kurmaz.
- Sonraki isteklerde jetonu `Authorization: Bearer …` başlığından okur.
- WebSocket'te jetonu `cc.v1` yanında `cc.auth.<jeton>` alt protokolü olarak alır, çünkü tarayıcı WebSocket'e başlık ekleyemez. Sunucu yanıtta yalnızca `cc.v1` döndürür.
- Jeton hiçbir zaman günlüğe yazılmaz.

Web sayfası yine yalnızca HttpOnly çerezle çalışır. Jeton başka bir origin'den gelirse kabul edilmez (sunucu testleri: `tests/server/online.test.ts`, "the iOS app").

Uygulama jetonu kayıtlı verilerinin yanında (`cc.online.token`) tutar.

## Uygulamaya özel davranışlar

- **Çentik, Dynamic Island, ana ekran çubuğu:**
  - Sayfa `viewport-fit=cover` kullanır.
  - Ekranlar `env(safe-area-inset-*)` içinde kalır (`#app` dolgusu; `--vw`/`--vh` kalan alanı verir).
  - Arka plan kenarlara kadar uzanır.
  - Masaüstünde ve çentiksiz ekranlarda değerler 0 olduğu için görünüm değişmez.
- **Kayıtlı veri:**
  - Profil, ayarlar ve ilerleme `localStorage` içinde tutulur.
  - iOS, depolama azaldığında bir web görünümünün verisini silebilir. Bu yüzden uygulamada her yazma Capacitor Preferences'a (UserDefaults) da kopyalanır.
  - Kopyalanan anahtarlar `chess-civilizations.*` ve `cc.*` ile başlar.
  - Açılışta, oyun yüklenmeden önce eksik anahtarlar oradan geri yüklenir (`src/platform/native.ts`, `src/main.ts`).
- **Çıkış düğmesi:** iOS'ta yoktur. Apple yönergelerine göre uygulamayı sistem kapatır.
- **Yazı tipi:** Spectral oyunla birlikte paketlenir (`@fontsource/spectral`). Uygulama çevrimdışı açıldığında da aynı görünür.
- **Ekran yönü:** iPhone'da dikey ve iki yatay, iPad'de dört yön. Web oyununun telefon ve tablet yerleşimleri kullanılır.
- **Görünüm:** koyu arayüz, açık renkli durum çubuğu, uygulama kategorisi "Board Games".

## Uygulama kimliği, ikon, açılış ekranı

| Ne | Nerede |
|---|---|
| Paket kimliği | `com.chesscivilizations.game`: `capacitor.config.json` ve Xcode → App → Signing & Capabilities. **Yayından önce kendi kimliğinizle değiştirin.** |
| Ad | "Chess Civilizations" (`capacitor.config.json`, `Info.plist` → `CFBundleDisplayName`) |
| Sürüm | Xcode → App → General → Version (1.0) / Build (1) |
| İkon | `ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png`: 1024 × 1024, alfasız, altın piyon (`public/assets/brand/piyon.png`) |
| Açılış ekranı | `Splash.imageset`: koyu zemin üzerinde ortada piyon (2732 × 2732, kenarları kırpılsa da ortası kalır) |
| Gizlilik bildirimi | `ios/App/App/PrivacyInfo.xcprivacy`: izleme yok, toplanan veri yok, UserDefaults gerekçesi CA92.1 (Preferences). Capacitor kendi bildirimini ayrıca getirir. |
| Şifreleme beyanı | `ITSAppUsesNonExemptEncryption = false` (yalnızca HTTPS kullanılır) |

## App Store'a gönderme

1. Xcode → App → Signing & Capabilities: Team seçin, paket kimliğini kendinizinkiyle değiştirin.
2. Gerçek cihazlarda deneyin. En az bir küçük iPhone, bir Dynamic Island'lı iPhone ve bir iPad üzerinde:
   - dokunma ve sürükleme;
   - ses (sessiz anahtarı açıkken Web Audio susar);
   - dikey ve yatay yön;
   - uygulamayı kapatıp açınca profilin korunması;
   - çevrimiçi oyun.
3. Product → Archive → Distribute App → App Store Connect.
4. App Store Connect'te şunları doldurun:
   - ekran görüntüleri: 6,9" iPhone ve 13" iPad;
   - açıklama;
   - gizlilik politikası adresi;
   - yaş derecelendirmesi;
   - "App Privacy" bölümü: veri toplanmaz. Çevrimiçi oyun açıksa misafir adı ve hamleler yalnızca oyun için sunucuda tutulur.

## Lisans uyarısı (karar sizde)

Oyun **GPL-3.0-or-later** lisanslıdır, çünkü Stockfish GPL-3.0'dır. App Store dağıtım koşullarının GPL ile uyumlu olup olmadığı tartışmalıdır. Özgür Yazılım Vakfı uyumsuz sayar; bu yüzden geçmişte GPL lisanslı uygulamalar App Store'dan kaldırılmıştır.

Stockfish'in telif sahipleri sizin değildir. Yayından önce şu seçeneklerden birini değerlendirin:
- **(a)** iOS derlemesinden Stockfish'i çıkarıp yerleşik yedek yapay zekâyı kullanmak. Bu yapay zekâ zaten vardır; Eğitim modu daha zayıf olur. Kendi kodunuzu ayrıca başka bir lisansla da sunabilirsiniz.
- **(b)** Hukuki görüş almak.

Kaynak kodun ve lisans metninin uygulamadan erişilebilir olması (`engine/COPYING.txt`, `engine/SOURCE.txt`) GPL'nin bir koşuludur, ama App Store sorununu tek başına çözmez.

## Burada denenmeyenler

Bu depo Linux üzerinde hazırlandı. Uygulama burada **iOS'ta çalıştırılmadı ve Xcode'da derlenmedi**. Doğrulananlar:
- `cap add ios` / `cap sync ios` çalıştı.
- Web derlemesi ve bütün testler geçti.
- Sunucu tarafındaki jeton akışı gerçek bir sunucu ve PostgreSQL'e karşı test edildi.
- Plist dosyaları ayrıştırıldı.

İlk Xcode derlemesinde bir uyarı ya da hata çıkarsa, büyük olasılıkla imzalama (Team) ayarıdır.
