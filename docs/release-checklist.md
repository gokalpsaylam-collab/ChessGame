# Sürüm öncesi kontrol listesi (gerçek sunucu ve cihazlar)

Bu liste, geliştirme ortamında yapılamayan denemeleri sıralar: gerçek alan adı, HTTPS/WSS, iki ayrı cihaz, mobil ağ ve gerçek hata izleme. Her maddenin yanına sonucu ve tarihi yazın. **Bütün maddeler geçmeden rekabetçi sürüm hazır sayılmaz** (bkz. [online.md](online.md) → açık maddeler).

Gerekenler: bir alan adı (ör. `chess.example.com`), TLS sertifikası veren bir vekil (Caddy veya nginx), PostgreSQL 14+, en az iki Node 20+ süreci, iki farklı ağdaki iki cihaz (biri mobil veri üzerinde) ve isteğe bağlı bir Sentry projesi.

## 1. Kurulum

- [ ] PostgreSQL ayrı bir kullanıcıyla kuruldu; uygulama kullanıcısı yalnızca kendi veritabanının sahibi.
- [ ] Sırlar dağıtım ortamının gizli değişkenlerinde: `INVITE_SECRET` (en az 32 rastgele karakter), `DATABASE_URL`, `METRICS_TOKEN`, `SENTRY_DSN`, `TWILIO_AUTH_TOKEN`, `RESEND_API_KEY`. Hiçbiri depoda ya da günlükte yok.
- [ ] Göçler bir kez çalıştırıldı: `MIGRATE_ONLY=1 npm run server` → `migration_applied` satırları (008'e kadar).
- [ ] İki süreç başlatıldı (ör. 8787 ve 8788), ikisi de `NODE_ENV=production COOKIE_SECURE=1 TRUST_PROXY=1 ALLOWED_ORIGINS=https://chess.example.com` ile.
- [ ] Vekil iki sürece dağıtıyor (yapışkan oturum gerekmez), WebSocket yükseltmesi açık, okuma zaman aşımı 60 sn'den uzun.
- [ ] `curl https://chess.example.com/health` → `{"ok":true,"nodes":2,…}`.
- [ ] `/metrics` dışarıdan jetonsuz 404, jetonla 200: `curl -H "Authorization: Bearer $METRICS_TOKEN" https://chess.example.com/metrics`.
- [ ] Gözetmen (systemd, Docker veya Kubernetes) çöken süreci yeniden başlatıyor: süreci `kill -9` ile öldürün, birkaç saniye içinde geri geldiğini `/health` ile görün.

## 2. İki cihazla gerçek ağ testi

Cihaz A masaüstü tarayıcı (ev/ofis ağı), cihaz B telefon (Wi-Fi kapalı, mobil veri). Mümkünse biri iOS uygulaması (`docs/ios.md`).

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

## 2a. Hesaplar (gerçek SMS ve e-posta)

- [ ] Twilio hesabı açıldı; Türkiye için alfanümerik gönderici adı (ör. `CHESSCIV`) ya da Messaging Service onaylandı. `AUTH_SMS=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`/`TWILIO_MESSAGING_SERVICE_SID` tanımlı.
- [ ] Resend'de alan adı doğrulandı (SPF, DKIM); `AUTH_EMAIL=resend`, `RESEND_API_KEY`, `EMAIL_FROM` tanımlı. Deneme iletisi spam klasörüne düşmüyor.
- [ ] `SMS_COUNTRIES=TR`, düşük bir `SMS_DAILY_CAP` (ör. 200) ve `PUBLIC_HOST` ile başlandı; günlükte `accounts_off` yok.
- [ ] B cihazı (telefon) misafir olarak sıralı kuyruğa girmeye çalışır → "hesap gerekir"; **Hesap aç** ile numarasını yazar, SMS 30 sn içinde gelir (web'de Safari/Chrome kodu SMS'ten önerebilir; uygulamada elle yazılır).
- [ ] E-posta kodu gelir, hesap açılır; MMR ve geçmiş maçlar korunmuş.
- [ ] Aynı numarayla başka cihazdan kayıt denemesi aynı hesaba **giriş** olur (ikinci hesap açılmaz); hesabın e-postasına "yeni giriş" bildirimi gelir.
- [ ] Başka bir hesabın e-postasını eklemeye çalışmak `email_taken` ile reddedilir.
- [ ] 5 yanlış kod → yeni kod istemek gerekir; 60 sn dolmadan yeniden gönderilemez.
- [ ] "Tüm cihazlardan çık" diğer cihazı misafire düşürür.
- [ ] Hesap silme iki kodla yapılır; rakibin arşivinde maç "Silinmiş oyuncu" olarak kalır.
- [ ] Twilio ve Resend panolarındaki gönderim sayıları beklenenle uyumlu; sunucu günlüklerinde telefon, e-posta ya da kod yok.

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

- [ ] `npm run typecheck`, `npm test`, `npm run test:server`, `npm run test:e2e`, `npm run test:e2e:online` sürüm commit'inde geçiyor.
- [ ] Stockfish lisans dosyaları (`engine/COPYING.txt`, `engine/SOURCE.txt`) yayında erişilebilir.
- [ ] Gizlilik: sunucu günlüklerinde (`journalctl`, kapsayıcı günlükleri) oturum belirteci, çerez, davet/izleme kodu, ad, hızlı mesaj, IP, telefon numarası, e-posta adresi ya da doğrulama kodu yok.
