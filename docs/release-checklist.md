# Sürüm öncesi kontrol listesi (gerçek sunucu ve cihazlar)

Bu liste, geliştirme ortamında yapılamayan denemeleri sıralar: gerçek alan adı, HTTPS/WSS, iki ayrı cihaz, mobil ağ ve gerçek hata izleme. Her maddenin yanına sonucu ve tarihi yazın. **Bütün maddeler geçmeden rekabetçi sürüm hazır sayılmaz** (bkz. [online.md](online.md) → açık maddeler).

Gerekenler: bir alan adı (ör. `chess.example.com`), TLS sertifikası veren bir vekil (Caddy veya nginx), PostgreSQL 14+, en az iki Node 20+ süreci, iki farklı ağdaki iki cihaz (biri mobil veri üzerinde) ve isteğe bağlı bir Sentry projesi.

## 1. Kurulum

- [ ] PostgreSQL ayrı bir kullanıcıyla kuruldu; uygulama kullanıcısı yalnızca kendi veritabanının sahibi.
- [ ] Sırlar dağıtım ortamının gizli değişkenlerinde: `INVITE_SECRET` (en az 32 rastgele karakter), `DATABASE_URL`, `METRICS_TOKEN`, `SENTRY_DSN`. Hiçbiri depoda ya da günlükte yok.
- [ ] Göçler bir kez çalıştırıldı: `MIGRATE_ONLY=1 npm run server` → `migration_applied` satırları (009 dahil).
- [ ] İki süreç başlatıldı (ör. 8787 ve 8788), ikisi de `NODE_ENV=production COOKIE_SECURE=1 TRUST_PROXY=1 ALLOWED_ORIGINS=https://chess.example.com` ile.
- [ ] Vekil iki sürece dağıtıyor (yapışkan oturum gerekmez), WebSocket yükseltmesi açık, okuma zaman aşımı 60 sn'den uzun.
- [ ] `curl https://chess.example.com/health` → `{"ok":true,"nodes":2,…}`.
- [ ] `/metrics` dışarıdan jetonsuz 404, jetonla 200: `curl -H "Authorization: Bearer $METRICS_TOKEN" https://chess.example.com/metrics`.
- [ ] Gözetmen (systemd, Docker veya Kubernetes) çöken süreci yeniden başlatıyor: süreci `kill -9` ile öldürün, birkaç saniye içinde geri geldiğini `/health` ile görün.

## 1a. Uygulama derlemeleri ve ilk açılış (her platformda bir kez)

Geliştirme ortamında bunlar yapılamaz: Xcode yalnızca Mac'te çalışır, Android SDK ve Unity düzenleyicisi ayrıca kurulur. Her maddeyi gerçek bir cihazda deneyin.

- [ ] **iOS** (`docs/ios.md`): Xcode'da arşiv alınır, TestFlight'tan bir iPhone'a (çentikli) ve bir iPad'e kurulur. Uygulama açılır, menü taşmıyor, bir maç Kale'ye karşı oynanır, uygulama kapatılıp açılınca yarım maç devam eder.
- [ ] **Android** (`docs/android.md`): `npx cap sync android` ve `./gradlew bundleRelease` hatasız; AAB iç test kanalından küçük bir telefona (≤ 6") kurulur. Geri tuşu ana menüde çıkışı sorar, maç içinde maç menüsünü açar.
- [ ] **Windows** (`docs/windows.md`): kurulum dosyası temiz bir Windows'ta çalışır, oyun açılır, F11 tam ekran olur; Ayarlar → Gizlilik politikası tarayıcıda açılır.
- [ ] **Unity** (`unity/README.md`): proje Unity 6'da ilk kez açılır; düzenleyici betiklerinde derleme hatası yok; Play modunda menü, bir maç ve çevrimiçi lobi (sunucu adresi girilince) çalışır.
- [ ] Her uygulamada: telefonu yan çevirme, bildirim/arama gelince oyunun durumu, sessiz modda ses yok, çevrimdışı açılış (uçak modunda) menüye gelir.

## 2. İki cihazla gerçek ağ testi

Cihaz A masaüstü tarayıcı (ev/ofis ağı), cihaz B telefon (Wi-Fi kapalı, mobil veri). Mümkünse biri iOS uygulaması (`docs/ios.md`).

Yavaş ağın kendisi otomatik olarak sınanıyor: `npm run test:e2e:network` iki tarayıcıyı 40 ms ve 350 ms gecikmeli bağlantılardan sunucuya bağlar, saatlerin iki ekranda aynı olduğunu, gecikme telafisini (telafi kapalıyken test düşer), "hiç düşünmedim" diyen hileli bir istemcinin süre kazanamadığını ve 8 sn'lik bağlantı kopmasından sonra aynı maça dönüşü denetler. Aşağıdaki maddeler gerçek mobil ağda, gerçek cihazlarla aynı şeylerin denenmesidir.

- [ ] İkisi de `https://` ile açılıyor; tarayıcı geliştirici araçlarında WebSocket `wss://…/ws` olarak bağlı.
- [ ] A davet oluşturur, bağlantıyı B'ye mesajla yollar; B bağlantıyla katılır, ikisi de **Hazır** der, maç başlar.
- [ ] 20 hamle oynanır. İki ekranda konum, hamle listesi ve saatler aynı. Saat farkı 1 sn'yi geçmiyor.
- [ ] Gecikme telafisi: B'de mobil veriyle her hamle sonrası iki saat arasındaki fark birikmiyor (gecikme oyuncudan düşülmüyor).
- [ ] B uçak modunu 10 sn açıp kapatır: B yeniden bağlanır, kaçırdığı hamle gelir, saat doğru. A'da "çevrimdışı" kısa süre görünüp kaybolur.
- [ ] B uygulamayı arka plana alıp 60 sn bekler: A'da terk geri sayımı başlar; B dönünce kaybolur.
- [ ] B tamamen kapanır: 45 sn sonra A'da **Galibiyeti al** / **Berabere bitir** çıkar; galibiyet alınır, iki tarafın profilinde sonuç doğru.
- [ ] Beraberlik teklifi, kabulü; hızlı mesaj; terk; rövanş çalışıyor.
- [ ] Üçüncü bir cihaz izleme koduyla izler; 3 sn geriden görür; oyuncu kapatınca izleyici çıkar.
- [ ] Sıralı kuyruk: A ve B aynı süreyle **Ara** der, eşleşir, maç sonunda MMR iki tarafta da değişir.

## 2a. Hesaplar ve hesaba bağlı ilerleme

- [ ] Sunucuda sağlayıcı ayarları yüklü (`docs/canliya-gecis.md`, "Google ve Apple ile giriş" → Deneme); sitede Hesap sekmesi hem **Google ile devam et** hem **Apple ile devam et** düğmesini gösteriyor. (`curl …/api/auth/providers` oturumsuz 401 döner, bu normaldir.)
- [ ] B cihazı (telefon) misafir olarak sıralı kuyruğa girmeye çalışır → "hesap gerekir"; **Google ile devam et** → tarayıcıda hesabını seçer → oyuna döner, hesap açılır; MMR, geçmiş maçlar ve ilerleme korunmuş.
- [ ] iPhone ve iPad: iki giriş de oyunun üstündeki pencerede açılıyor (Safari'ye geçmiyor), bitince pencere kendiliğinden kapanıyor. Pencere elle kapatılınca oyun hemen giriş düğmelerine dönüyor.
- [ ] Aynı şey **Apple ile devam et** ile (iPhone'da ve web'de); Apple'da "E-postamı gizle" seçilince kartta gizli adres görünür.
- [ ] Aynı Google hesabıyla **başka bir cihazdan** giriş: ad, medeniyet, puanlar, başarımlar, dersler ve MMR gelir. Çıkış yapınca o cihazın misafir ilerlemesi geri gelir.
- [ ] Web'de kazanılan bir başarım birkaç saniye sonra Unity/uygulamada da görünür (ve tersi).
- [ ] Sağlayıcı sayfasında **İptal**: oyunda hata yok, misafir olarak sürer. Web'de açılır pencere engellenirse anlaşılır bir uyarı çıkar.
- [ ] "Tüm cihazlardan çık" diğer cihazı misafire düşürür.
- [ ] Apple ile açılmış yeni bir hesap silinince oyun, iPhone'da Ayarlar → adınız → Apple ile Giriş Yap listesinden kalkıyor (sunucuda `SELECT count(*) FROM oauth_revocations` 0).
- [ ] Hesap silme bir onay sorusuyla yapılır; rakibin arşivinde maç "Silinmiş oyuncu" olarak kalır.
- [ ] Sunucu günlüklerinde e-posta, sağlayıcı kimliği ya da kod yok (`journalctl -u chess-civ | grep -E "@|state=|code="` boş).

## 2a. Arkadaşlar ve centilmenlik (iki hesap, iki cihaz)

- [ ] Sıralı maçta rakip bulma ekranı iki oyuncunun gerçek portresini, rütbesini ve MMR'sini gösterir; maç şeridinde de aynısı görünür.
- [ ] Sonuç ekranında yıldız verilir ("Teşekkürler!") ve **Arkadaş ekle** çalışır; diğer cihazda istek bildirimi ve ana menüde sayı görünür.
- [ ] İstek kabul edilince iki cihaz birbirini çevrimiçi görür; **Davet et** diğer cihazda çağrı penceresi açar, **Katıl** odaya götürür.
- [ ] Biri başka biriyle oynarken diğeri **İzle** ile maçı gecikmeli görür; oyuncu izlemeyi kapatınca izleyici menüye döner.
- [ ] Ayarlar → **Çevrimiçi durumumu gizle** açıkken arkadaş çevrimdışı görünür.
- [ ] Ana ekranda arkadaş çubuğundan **Meşgul** seçilince arkadaş bunu görür, **Davet et** düğmesi kaybolur; **Çevrimdışı** seçilince arkadaş çevrimdışı görünür.
- [ ] Bilgisayara karşı maçta hazır sohbet gönderilir, bilgisayar cevap verir.

## 2b. Mağaza (iPhone, TestFlight: Sandbox, para çekilmez)

- [ ] App Store Connect: Paid Apps sözleşmesi, banka ve vergi bilgileri tamam; ürün `com.chesscivilizations.game.civchange` var ve fiyatı 2,99 USD.
- [ ] Mağaza ekranı fiyatı kendi para biriminde gösteriyor.
- [ ] Misafirken satın al: medeniyet değişiyor; ad, ilerleme ve puan aynı.
- [ ] Apple ekranında vazgeç: hiçbir şey değişmiyor.
- [ ] Ödemeden hemen sonra uçak modu, sonra oyunu yeniden aç: hak geliyor.
- [ ] Hesapla satın al: ikinci cihazda ve web'de yeni medeniyet görünüyor.
- [ ] Kullanılmamış hakla misafirken giriş yap: hak hesapta duruyor.
- [ ] Android (Play Console'da **lisans testi** hesabı, para çekilmez): ürün etkin, `GOOGLE_PLAY_PUBLIC_KEY` ayarlı; satın alma, vazgeçme, ödemeden sonra uçak modu, ikinci kez satın alma.
- [ ] Web (önce Paddle sandbox'ı: `test_…` anahtarı): satın alma, pencereyi kapatma, iade edilen kullanılmamış hakkın geri alınması; sonra canlı anahtarlarla bir kez.

## 3. Bir sürecin çökmesi (maç sürerken)

- [ ] A ve B maçtayken süreçlerden birini `kill -9` ile öldürün. O süreçteki oyuncu birkaç saniye içinde diğer sürece yeniden bağlanır, maç aynı konumdan sürer.
- [ ] `/metrics` → `cc_nodes_alive` 15 sn içinde 1'e iner, süreç geri gelince 2 olur.
- [ ] Öldürülen süreçteki maçta süre biterse, ayakta kalan süreç bayrağı düşürür (sonuç ekranı iki tarafta da görünür).

## 4. Yedekten geri yükleme tatbikatı

- [ ] Etkin bir maç sürerken yedek alın: `DATABASE_URL=… scripts/db-backup.sh /yedek/tatbikat.dump`.
- [ ] Boş, yeni bir veritabanı oluşturun ve geri yükleyin: `DATABASE_URL=…/chess_tatbikat scripts/db-restore.sh /yedek/tatbikat.dump` → `restored`.
- [ ] Bir sunucu sürecini yeni veritabanıyla başlatın. Oyuncular aynı tarayıcıyla bağlanınca maç yedekteki hamleden, yedeğin alındığı andaki saatle sürüyor.
- [ ] Yedek dosyası sunucudan başka bir yerde (ör. nesne deposu) şifreli saklanıyor ve en az 7 günlük yedek tutuluyor. Günlük yedek bir zamanlayıcıyla (cron, systemd timer) alınıyor.
- [ ] Tatbikatın süresi not edildi (yedek boyutu, geri yükleme süresi).

## 5. Hata izleme

- [ ] `SENTRY_DSN` (veya `ERROR_WEBHOOK_URL`) ve `RELEASE` tanımlı.
- [ ] Deneme hatası: yönetici olarak bir maçın hamle listesini bozup (yalnızca deneme veritabanında: `UPDATE matches SET moves = ARRAY['e2e4','e2e4'] WHERE id = '…'`) o maçta bir hamle gönderin. Sentry'de `command_failed: match_move` olayı görünür.
- [ ] Olayda yalnızca maç kimliği, kod, hata sınıfı ve `dosya:satır` var; oyuncu adı, IP, çerez, davet/izleme kodu ya da hata mesajı yok.
- [ ] Uyarılar kuruldu: `/health` 503, `cc_nodes_alive` beklenenden az, `cc_commands_failed_total` artışı, `cc_http_errors_total` artışı.

## 6. Son kontrol

- [ ] `npm run typecheck`, `npm test`, `npm run test:server`, `npm run test:e2e`, `npm run test:e2e:online`, `npm run test:e2e:accounts` sürüm commit'inde geçiyor.
- [ ] `LICENSE` (MIT) ve üçüncü taraf paket lisansları güncel (oyunda GPL bileşen yok; motor Kale bizim).
- [x] `public/legal/` sayfalarındaki tüm `[…]` alanları dolduruldu (`grep -n 'class="fill"' public/legal/*.html` boş döner) ve `.fill` işaretleri kaldırıldı; tarih güncel.
- [ ] Mobil derlemede `VITE_PUBLIC_URL`, Unity'de `Core/Legal.cs` → `SiteUrl` yayındaki adres; Ayarlar → Gizlilik politikası bağlantısı tarayıcıda doğru sayfayı açıyor.
- [ ] Google Play → Veri güvenliği → hesap silme adresi `…/legal/delete-account.html`.
- [ ] Müzik, görsel ve tanıtım filminin ticari kullanım hakkını gösteren belgeler saklandı (yapay zekâ aracıysa o tarihteki plan ve koşullar).
- [ ] App Store Connect → Business: AB Dijital Hizmetler Yasası "trader" durumu bildirildi (tüccar seçilirse adres, telefon ve e-posta mağaza sayfasında görünür).
- [ ] Sunucuda günlük yedek çalışıyor ve 14 günden eski yedek ile 15 günden eski web sunucusu günlüğü siliniyor (politika bunu söylüyor).
- [ ] Açık şikâyetlere günde bir bakılıyor ya da `REPORT_WEBHOOK_URL` bildirimi kurulu (politika 24 saat diyor).
- [ ] Mağaza girişlerindeki gizlilik politikası adresi `…/legal/gizlilik.html` (İngilizce mağaza metni için `…/legal/privacy.html`).
- [ ] Gizlilik: sunucu günlüklerinde (`journalctl`, kapsayıcı günlükleri) oturum belirteci, çerez, davet/izleme kodu, ad, hızlı mesaj, IP, e-posta adresi, sağlayıcı kimliği ya da giriş kodu yok.
