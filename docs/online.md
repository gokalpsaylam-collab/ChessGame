# Çevrimiçi oyun, Eğitim modu ve sunucu

Bu belge dört oyun modunu, çevrimiçi sunucunun yerelde kurulmasını, PostgreSQL göçünü, ortam değişkenlerini, HTTPS/WSS yapılandırmasını ve sürüm öncesi açık maddeleri anlatır.

Canlıya dağıtım bu belgenin konusu değildir: burada yalnızca yerel geliştirme ve doğrulama vardır.

## Modlar

Ana menüde dört mod seçilir, **PLAY** seçilen modu başlatır. Seçim tarayıcıda hatırlanır.

| Mod | Ne yapar | Sunucu gerekir mi |
|---|---|---|
| **Online Games** | 5+3 veya 10+0 için puansız otomatik eşleştirme. Sıraya girilir, bekleme durumu görülür, arama iptal edilebilir. | Evet |
| **Play a Friend** | Süre ve renk seçilir, özel oda açılır. Paylaşım bağlantısı (`/#join=KOD`) ve 8 karakterlik katılım kodu üretilir. Arkadaş katılıp iki taraf da hazır olunca oyun başlar, renkler o an atanır. | Evet |
| **Training Game** | Bilgisayara karşı oynanır. Renk ve zorluk seçilir. Oyun standart pozisyondan ya da yüklenen bir FEN/PGN'den başlar. İpucu ve geri alma vardır. | Hayır |
| **Local Match** | Mevcut klasik maç: yapay zekâya karşı oynanır. İstatistik ve XP yalnızca bu modda yazılır. | Hayır |

Bütün modlar aynı maç ekranını kullanır: tahta, temalar, sancaklar, hamle listesi, alınan taşlar, terfi penceresi ve sonuç ekranı.

Çevrimiçi maçta oyuncu yalnızca kendi rengini ve yalnızca kendi sırasında oynar. Tahta oyuncunun rengine göre döner.

Dock'taki UNDO/HINT yerine **Resign** ve **Offer draw** düğmeleri gelir. Dock'ta iki saat bulunur.

Ekran şu durumları gösterir:

- bağlantı koptu / yeniden bağlanıyor
- rakip çevrimdışı
- hamle reddedildi (bildirim olarak)

## Mimari

```
tarayıcı ──HTTP──▶ POST /api/session   (misafir oturumu, HttpOnly çerez)
         ──WS────▶ /ws                 (komutlar ⇄ onay + durum yayını)
                       │
                server/ (Node, tsx) ── MatchService ── PostgreSQL
                       └─ src/core/ChessEngine.ts (kural motoru, istemciyle aynı kod)
```

### Kimlik

- `POST /api/session`, 32 baytlık rastgele bir belirteç üretir ve onu `cc_session` çerezine yazar: `HttpOnly`, `SameSite=Lax`, 30 gün, isteğe bağlı `Secure`.
- Veritabanında yalnızca belirtecin **sha256** özeti saklanır.
- WebSocket yükseltmesi çerezle doğrulanır. `Origin` başlığı kontrol edilir (`ALLOWED_ORIGINS`, verilmediyse aynı host).
- Oturum tarayıcı yenilense de kalır.

### Ana menü sıralamaları

- `GET /api/leaderboard` herkese açıktır ve iki listeyi birlikte döndürür:
  - `ranked`: derecelendirmeli maçı olan oyuncular, güncel derecelendirme puanına (`mmr`) göre
  - `achievement`: toplanan başarım puanına (`ach_points`) göre
  - Her listede en fazla 10 satır vardır. Satırlarda yalnızca `name`, `civ`, `score`, varsa `avatar` ve Ranked listesinde `games` (derecelendirmeli maç sayısı) bulunur; kimlik, belirteç ya da oturum bilgisi yoktur.
  - `avatar`, oyuncunun oturumu açarken (`POST /api/session`) gönderdiği avatar kimliğidir (`japanese-3` gibi). Sunucu yalnızca oyuncunun kendi medeniyetine ait `medeniyet-1..9` biçimini kabul eder, başka her değeri boş sayar. Yeni sürümle bağlanmamış oyuncularda alan yoktur; tablo o zaman medeniyet simgesini gösterir.
  - İstek bir oturumla gelirse (web'de çerez, uygulamada bearer) o oyuncunun kendi satırına `you: true` eklenir. Oyuncu kimliği yalnızca sunucu önbelleğinde kalır, yanıta yazılmaz.
  - Yanıt sunucuda 10 saniye önbellekte tutulur. İstemci menü açıkken her 20 saniyede bir ve sekmeye dönüldüğünde yeniden ister.
- `POST /api/progress` (`{ achievementPoints }`) profilin başarım puanı toplamını bildirir.
  - Yalnızca var olan bir oturumla çalışır (web'de çerez, uygulamada bearer). Oturum yoksa `401` döner ve yeni oyuncu oluşturulmaz.
  - İzin verilmeyen `Origin` için `403` döner.
  - Değer 0 ile başarım kataloğunun en yüksek toplamı arasında bir tam sayı olmalıdır; değilse `400 bad_points` döner.
  - Puan istemcide hesaplanır. Sunucu yalnızca biçimini ve üst sınırını doğrular. Bu yüzden Başarım tablosu yalnızca çevrim içi oturumu olan oyuncuları listeler.
- Veritabanı değişiklikleri `server/migrations/003_leaderboard.sql` (`players.ach_points` sütunu ve iki tablo için kısmi indeksler) ve `004_board_avatar.sql` (`players.avatar` sütunu) içindedir.

### Komutlar

- Her komutun benzersiz bir `requestId` alanı vardır. Maç komutları ayrıca beklenen `version` değerini taşır.
- **Aynı istek, aynı sonuç:** yanıt, değişiklikle aynı işlemde `match_commands` tablosuna yazılır. Aynı `requestId` tekrar gelirse kayıtlı yanıt döner.
  - İstemci, bağlantı koptuğunda gönderemediği komutu yeniden bağlanınca **aynı** `requestId` ile tekrar yollar.
- **Eski sürüm** `stale_version` ile reddedilir ve yanıtta güncel durum gelir.

### Sunucu doğrular

- oyuncu kimliği
- oda üyeliği
- taraf ve sıra
- yasal hamle
- terfi (zorunluluğu ve geçerliliği)
- saat
- terk
- beraberlik teklifi, kabulü, reddi ve talebi (üç tekrar, 50 hamle)
- sonuç

### Kayıt ve yayın

- Her değişiklik **tek işlemde** kaydedilir: hamle listesi (UCI), sürüm, saatler, sıra başlangıcı ve sonuç.
- `UPDATE … WHERE version = $eski`, eşzamanlı yazmaya karşı ikinci bir güvencedir.
- Yalnızca COMMIT'ten sonra iki oyuncuya WebSocket üzerinden kendi görünümleri gönderilir.

### Saat sunucudadır

- Sıradaki tarafın süresi `turn_started_at` alanından akar. Bağlantı kopsa da saat işler.
- Hamle geldiğinde geçen süre düşülür:
  - Süre ≤ 0 ise oyun süreden biter ve hamle reddedilir (`time_expired`).
  - Değilse artış eklenir.
- Ayrıca bir zamanlayıcı bayrak düşüşünü kendiliğinden işler.

### Bayrak düşünce

- Rakip hâlâ mat edebiliyorsa kazanır (`timeout`).
- Mat edemiyorsa oyun berabere biter (`timeout_insufficient`). Kontrol `src/core/rules.ts` dosyasındaki `canStillMate` ile yapılır.

### Yeniden başlatma

- Sunucu açılınca etkin maçlar hamleler yeniden oynanarak kurulur. Böylece tekrar geçmişi korunur ve üç tekrar talebi çalışmaya devam eder.
- Kapalıyken süresi biten maçlar bitirilir. Süresi dolmuş açık davetler kapatılır.

### Davet

- Kod, maç kimliğinden sunucu sırrıyla (`INVITE_SECRET`, HMAC) türetilir.
  - Veritabanında yalnızca kodun özeti saklanır.
  - Kod yalnızca oda açıkken ve yalnızca oda sahibine gönderilir.
- Davet 30 dakika geçerlidir.
- Hata mesajları ayrı ayrıdır:
  - dolu oda
  - geçersiz kod
  - süresi dolmuş davet
  - kapatılmış oda
  - kendi odan
- Misafir oda başlamadan çıkarsa oda aynı bağlantıyla tekrar açılır.

### Eşleştirme

- Bellekte tutulan bir sıra kullanılır. Aynı süreyi seçen en eski iki oyuncu eşleşir.
- Eşleşen maç `pending` durumunda başlar. İstemciler otomatik olarak *hazır* gönderir.
- 30 saniye içinde iki taraf hazır olmazsa ya da biri ayrılırsa maç `opponent_left` gerekçesiyle iptal edilir. Bekleyen oyuncuya **Search again** seçeneği gösterilir.
- Bir oyuncu aynı anda birden fazla sırada, odada veya etkin maçta olamaz.

### Rövanş

- İki taraf onaylayınca yeni maç renkler değişmiş olarak hemen başlar.
- Eski maç `next_match_id` ile yeni maça bağlanır.

### Sınırlar

- Komutlar oyuncu başına saniyede 10, anlık en çok 20 olabilir.
- Oturum oluşturma IP başına dakikada 10'dur.
- Davet kodu denemesi oyuncu başına dakikada 8'dir.
- Mesaj en çok 2 KB, WebSocket çerçevesi en çok 4 KB olabilir.

### Günlük

- Satırlarda yalnızca şu alanlar bulunur: olay adı, maç kimliği, kısa bir kod ve bir sayı (`server/log.ts`).
- Oturum belirteci, çerez, davet kodu, oyuncu adı ve IP adresi **hiçbir zaman** yazılmaz. Bu bir testle doğrulanır.
- Telemetri gönderilmez.

> Tek süreç varsayımı: kilitler, eşleştirme sırası ve hız sınırları bellektedir. Birden fazla sunucu süreci gerekirse bunlar Redis veya PostgreSQL danışma kilitlerine taşınmalıdır. Açık maddelere bakın.

## Yerel kurulum

Gerekenler:

- Node 20 veya daha yeni (geliştirme Node 22 ile yapıldı)
- PostgreSQL 14 veya daha yeni (geliştirme 16 ile yapıldı; `gen_random_uuid()` gerekir)

Önce bağımlılıkları kurun:

```bash
npm install
```

Ardından veritabanını ve kullanıcıyı oluşturun (yerel örnek):

```bash
sudo -u postgres psql -c "CREATE ROLE chess LOGIN PASSWORD 'chess-dev'"
```

```bash
sudo -u postgres createdb -O chess chess_dev
```

```bash
sudo -u postgres createdb -O chess chess_test
```

### PostgreSQL göçü

Göç dosyaları `server/migrations/*.sql` klasöründedir, ad sırasıyla bir kez uygulanır ve `schema_migrations` tablosuna kaydedilir. Aynı anda başlayan süreçlere karşı göç sırasında danışma kilidi alınır.

Sunucu her açılışta göçleri kendisi uygular. Göçleri yalnızca uygulayıp çıkmak için:

```bash
DATABASE_URL=postgres://chess:chess-dev@localhost:5432/chess_dev npm run server:migrate
```

### Geliştirme (iki terminal)

Birinci terminalde sunucuyu başlatın:

```bash
DATABASE_URL=postgres://chess:chess-dev@localhost:5432/chess_dev npm run server
```

İkinci terminalde Vite'ı başlatın. `/api`, `/ws` ve `/health` istekleri 8787'ye yönlendirilir:

```bash
npm run dev
```

Üretim derlemesini tek süreçte denemek için önce istemciyi derleyin:

```bash
npm run build
```

Sonra sunucuyu başlatın. Sunucu `dist/` klasörünü de sunar:

```bash
DATABASE_URL=postgres://chess:chess-dev@localhost:5432/chess_dev npm run server
```

İki oyuncuyu denemek için iki ayrı tarayıcı profili ya da bir normal, bir gizli pencere açın. Çerezler ayrı olmalıdır.

### Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `DATABASE_URL` | — (zorunlu) | PostgreSQL bağlantısı |
| `INVITE_SECRET` | geliştirmede sabit bir dev değeri; `NODE_ENV=production` iken **zorunlu** | En az 16 karakter. Davet kodları bundan türetilir. Değişirse açık davetler geçersiz olur. |
| `PORT` | `8787` | |
| `HOST` | `127.0.0.1` | Doğrudan dış ağa açmayın; önüne TLS sonlandıran bir ters vekil koyun. |
| `ALLOWED_ORIGINS` | boş = istekle aynı host | WebSocket ve oturum için izinli tam origin listesi, virgülle ayrılır. Örnek: `https://chess.example.com` |
| `APP_ORIGINS` | boş = kapalı | iOS uygulamasının origin'leri, virgülle ayrılır. Örnek: `capacitor://localhost`. Bu origin'lere CORS açılır, oturum çerez yerine taşıyıcı jetonla (`Authorization: Bearer`, WebSocket'te `cc.auth.<jeton>` alt protokolü) yürür. Ayrıntı: `docs/ios.md`. |
| `COOKIE_SECURE` | — | `1` = çerez `Secure` olur. HTTPS arkasında **zorunludur**. |
| `TRUST_PROXY` | — | `1` = istemci IP'si `X-Forwarded-For` başlığından alınır. Yalnızca kendi vekilinizin arkasında kullanın. |
| `STATIC_DIR` | varsa `dist/` | Sunulacak istemci derlemesi |
| `MIGRATE_ONLY` | — | `1` = göçleri uygula ve çık |
| `TEST_DATABASE_URL` | `postgres://chess:chess-dev@localhost:5432/chess_test` | Sunucu testleri ve çevrimiçi e2e testi için. Bu veritabanı **silinip yeniden kurulur**. |
| `ONLINE_SERVER` | `http://127.0.0.1:8787` | Vite geliştirme vekilinin hedefi |

Sırları depoya koymayın. `INVITE_SECRET` ve `DATABASE_URL` dağıtım ortamının gizli değişkenlerinden gelmelidir.

### HTTPS / WSS

İstemci sayfa `https:` üzerinden açıldığında otomatik olarak `wss://<aynı host>/ws` adresine bağlanır. Node sunucusu düz HTTP konuşur. TLS'i önüne konan bir vekil sonlandırır.

Caddy örneği:

```
chess.example.com {
  reverse_proxy 127.0.0.1:8787
}
```

nginx örneği (WebSocket yükseltmesiyle):

```
location / {
  proxy_pass http://127.0.0.1:8787;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_read_timeout 75s;   # sunucu her 20 sn'de ping atar
}
```

Bu kurulumla sunucuyu şöyle başlatın:

```bash
NODE_ENV=production COOKIE_SECURE=1 TRUST_PROXY=1 ALLOWED_ORIGINS=https://chess.example.com INVITE_SECRET=… DATABASE_URL=… npm run server
```

## Testler

| Komut | Ne doğrular |
|---|---|
| `npm test` | Birim testleri. Bunlara eklenenler: `canStillMate` kuralı, FEN/PGN okuma ve eski motor yanıtlarının yok sayılması (yeni oyun, geri alma, moddan çıkma, eski ipucu). |
| `npm run test:server` | Gerçek PostgreSQL ve gerçek WebSocket istemcileriyle 22 senaryo. Aşağıda listelenmiştir. |
| `npm run test:e2e` | Mevcut tarayıcı testleri ve `training.mjs`. |
| `npm run test:e2e:online` | İki bağımsız tarayıcıyla uçtan uca test (önce `npm run build`). Aşağıda listelenmiştir. |
| `npm run typecheck` | İstemci ve sunucu TypeScript kontrolü |

`npm run test:server` şunları kapsar:

- çift gönderim
- eski sürüm
- yetkisiz erişim
- eşzamanlı katılma
- dolu, geçersiz, süresi dolmuş ve kapatılmış oda
- sıraya girme ve iptal
- süre sınırında gelen hamle
- süre bitince mat edemeyen taraf
- terfi
- beraberlik teklifi, reddi, kabulü ve talebi
- terk
- rövanş
- yeniden bağlanma
- sunucunun yeniden başlatılması (tekrar geçmişi dahil)
- hız sınırı
- günlükte sır olmaması

`npm run test:e2e:online` şunları kapsar:

- davet akışı
- yenileme
- sunucunun yeniden başlatılması
- beraberlik teklifi
- mat
- sonuç ekranı
- PGN indirme
- rövanş
- terk
- eşleştirme
- iptal
- iki tarafta aynı konum ve saat

## Bilinen motor eksikleri ve açık kabul maddeleri

Aşağıdakiler doğrulanmadı ya da tamamlanmadı. **Bu maddeler kapanmadan rekabetçi sürüm hazır sayılmaz.**

1. **Genel ölü pozisyonlar.**
   - chess.js yalnızca malzeme yetersizliğini tanır: K–K, K+B–K, K+N–K ve aynı renk filler.
   - Kilitli piyon zincirleri gibi “hiçbir yasal hamle dizisiyle mat yok” pozisyonları otomatik beraberlik olmaz.
2. **Süre bitiminde rakibin mat edebilirliği.**
   - `canStillMate` yalnızca malzemeye bakar:
     - çıplak şah
     - tek hafif taşa karşı çıplak şah
     - tek renkli filler
   - Malzeme yeterli olsa da mat imkânı olmayan pozisyonlar (ör. kilitli yapı) yine **süreden kayıp** sayılır. FIDE 6.9'a tam uyum için genel bir ölü pozisyon çözümleyicisi gerekir.
3. **Tek süreç.**
   - Kilitler, eşleştirme sırası, hız sınırı ve bayrak zamanlayıcıları süreç belleğindedir.
   - Birden çok süreçte çalışmak için paylaşılan bir koordinasyon katmanı gerekir. Bu katman henüz yok.
4. **Gecikme telafisi yok.**
   - Süre, hamlenin sunucuya ulaştığı anda düşülür. Ağ gecikmesi oyuncunun süresinden gider. Lag compensation yoktur.
5. **Sürüm öncesi doğrulamalar.** Bu oturumda yapılamadı:
   - **yedekten geri yükleme:** `pg_dump` ile alınan yedeğin boş bir veritabanına yüklenmesi ve etkin maçın sürmesi
   - **hata izleme:** Sentry veya benzeri; yalnızca maç kimliği ve hata kodu gönderilmeli
   - **gerçek ağda iki oyunculu test:** iki ayrı makine, HTTPS/WSS ve mobil ağ
6. **Puanlı oyun**, oyuncu hesapları (misafir dışı), oyun arşivi sayfası ve seyirci modu sonraki adımlardır.
7. Çevrimiçi sonuçlar profil istatistiklerine ve XP'ye yazılmaz. Yazılması için sunucu tarafında doğrulanmış sonuç gerekir.
