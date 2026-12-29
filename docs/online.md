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

yük dengeleyici ──▶ süreç 1 ─┐
                └─▶ süreç 2 ─┼── aynı PostgreSQL (kilitler, bağlantılar, sıra, izleyiciler, LISTEN/NOTIFY)
                    …       ─┘
```

### Kimlik

- `POST /api/session`, 32 baytlık rastgele bir belirteç üretir ve onu `cc_session` çerezine yazar: `HttpOnly`, `SameSite=Lax`, 180 gün (her açılışta yenilenir), isteğe bağlı `Secure`. Uygulama (iOS, Unity) çerez yerine yanıttaki jetonu kullanır.
- Veritabanında yalnızca belirtecin **sha256** özeti saklanır (`sessions` tablosu; bir hesabın birden çok cihazda oturumu olabilir, 180 gün kullanılmayan oturum silinir).
- Süresi dolan veriler (`Accounts.retention`, açılışta ve saatte bir): 2 günden eski komut yanıtları (`match_commands`), incelendikten 180 gün sonra şikâyetler, satın almadan 10 yıl sonra oyuncusu kalmamış satın alma kayıtları ve 180 gündür dönmeyen, oturumu kalmamış misafirlerin kişisel verileri silinir. Hesaplara ve adresi kayıtlı eski hesaplara dokunmaz. Süreler gizlilik politikasındakilerle aynıdır.
- WebSocket yükseltmesi çerezle doğrulanır. `Origin` başlığı kontrol edilir (`ALLOWED_ORIGINS`, verilmediyse aynı host).
- Oturum tarayıcı yenilense de kalır.

### Hesaplar (Google ya da Apple ile giriş)

Misafir olarak arkadaş maçı, izleme ve çevrimdışı modlar açıktır. **Sıralı kuyruk hesap ister** (`account_required`). Oyunun kendi şifresi, ayrı e-postası ya da telefonu yoktur: hesap bir **Google** ya da **Apple** kimliğidir (`server/oauth.ts`, `server/accounts.ts`, tablo `oauth_identities`). Kurulum: `docs/canliya-gecis.md` → "Google ve Apple ile giriş".

- **Akış (sunucu yürütür, yetkilendirme kodu):** istemci `POST /api/auth/oauth/start {provider, client: 'web'|'app', lang}` ile `{id, url}` alır ve `url`'yi açar (web: küçük bir pencere; Capacitor, Electron ve Android: sistem tarayıcısı; iPhone ve iPad'deki Unity oyunu: oyunun üstünde Apple'ın güvenli giriş penceresi, `ASWebAuthenticationSession`, `Plugins/iOS/CCAuth.swift`). Sağlayıcı oyuncuyu `<PUBLIC_URL>/auth/google/callback` (GET) ya da `<PUBLIC_URL>/auth/apple/callback` (form POST) adresine döndürür; sunucu kodu sağlayıcının token ucunda takas eder ve kısa bir sayfa gösterir (web'de kendini kapatır, uygulamada `chesscivilizations://signin` bağlantısı verir; `start`'ta `sheet: true` diyen uygulama doğrudan bu adrese yönlendirilir, pencere böylece kendiliğinden kapanır). İstemci bu arada `POST /api/auth/oauth/poll {id}` ile sorar.
- **Güvenlik:** her denemenin `state` değeri rastgele ve tek kullanımlıktır (veritabanında yalnızca SHA-256 özeti), 10 dakika geçerlidir ve onu başlatan oturuma bağlıdır; sonucu yalnızca o oturum alabilir. Google'da PKCE (S256) ve `nonce`, Apple'da `nonce` ve ES256 ile imzalı istemci sırrı (`.p8` anahtarı) kullanılır. Kimlik jetonu TLS üzerinden doğrudan sağlayıcıdan gelir; `iss`, `aud`, `exp` ve `nonce` denetlenir. E-posta yalnızca sağlayıcı doğrulanmış dediğinde saklanır (Apple'ın "e-postamı gizle" adresi de olabilir). IP başına 15 dakikada en çok 30 deneme başlatılır.
- **Sonuç:** yeni bir kimlik bu cihazın misafirini hesaba çevirir (`account_created`; MMR, maçlar ve ilerleme kalır, istemci ilerlemeyi hemen gönderir). Bilinen bir kimlik cihazı o hesaba taşır (`signed_in`: yeni oturum, uygulamaya `token`; cihazın misafir oyuncusu silinir). Cihazda sürmekte olan çevrimiçi maç varsa taşıma reddedilir (`finish_match_first`). Yasaklı hesaba giriş `banned` döner.
- **Tek hesap, iki giriş (`methods`):** bir hesaba hem Google hem Apple bağlı olabilir; web, iPhone ve Android'de hangisi seçilirse seçilsin aynı hesap açılır.
  - *Aynı adres:* sağlayıcının **doğrulanmış** dediği e-posta adresi başka bir hesapta varsa yeni kimlik o hesaba eklenir (`signed_in`).
  - *Farklı ya da gizli adres* (Apple'ın "e-postamı gizle"si): adresler tutmadığı için kendiliğinden tanınamaz. Oyuncu Profil → Hesap'ta öbür girişi **Bağla** ile ekler (`start`'ta `link: true`; sonuç `linked`).
  - *Bağlanan girişin kendi hesabı varsa* poll `other_account` döner (ad, puan, maç sayısı); oyuncu onaylarsa `POST /api/auth/oauth/join {id}` iki hesabı birleştirir: buradaki ad ve medeniyet kalır, büyük olan sayılar, tüm başarımlar, iyi olan MMR, maçlar, arkadaşlar, engeller, satın almalar ve oturumlar taşınır. Öbür hesabın açık cihazlarının soketi 4002 ile kapanır ve yeni hesapla yeniden bağlanır.
- **Eski şifreli hesaplar:** 012 göçü onları silmez; `account_at` boşaltılır, böylece hâlâ oturumu açık cihazlarda misafir gibi sürerler. O cihazdan Google ya da Apple ile giriş yapılınca aynı oyuncu hesaba dönüşür.
- **Silme:** hesap silme oturumla yapılır (istemci önce sorar). Silinen hesabın adı `Deleted`, kimliği, e-postası ve kayıtlı ilerlemesi silinir, oturumları kapanır, sıralamalardan çıkar; geçmiş maçlar rakibin arşivinde "Silinmiş oyuncu" olarak kalır. Aynı Google/Apple hesabıyla sonra yeniden giriş yapılırsa yeni bir hesap açılır.
  - *Apple'daki izin* (App Store kuralı 5.1.1(v)): Apple'ın girişte verdiği yenileme jetonu şifreli saklanır (AES-256-GCM, anahtar `INVITE_SECRET`'tan türetilir) ve yalnızca bunun için kullanılır. Hesap silinince jeton `oauth_revocations` tablosuna geçer, sunucu Apple'ın `/auth/revoke` ucunu çağırır ve satırı siler. Apple yanıt vermezse saatte bir yeniden denenir, en çok 30 gün. 020 göçünden önce açılmış hesapların jetonu ilk yeni girişte gelir; `INVITE_SECRET` değişirse eski jetonlar okunamaz.
- **Oturumlar:** "bu cihazdan çık" ya da "tüm cihazlardan çık" (diğer cihazların soketi `session_end` ile kapanır, uygulama misafir olarak sürer).
- **Veri:** `GET /api/account/export` oyuncunun bütün verisini JSON olarak verir (giriş yöntemi, kendi tam e-posta adresi ve kayıtlı ilerlemesi dahil). Hesap ekranı adresi yalnızca sahibine, tam olarak gösterir (Apple'da gizlenmişse Apple'ın yönlendirme adresini, bunu söyleyen bir notla); başka oyunculara hiç gösterilmez.
- **Gizlilik:** e-posta adresi, sağlayıcı kimliği, `state`, kod ve jetonlar günlüğe, telemetriye ve hata bildirimine yazılmaz (günlükte yalnızca `oauth_started`, `oauth_failed` gibi olay adı ve sağlayıcı ya da hata kodu). Bu bir testle doğrulanır.

### Hesaba bağlı ilerleme (bulut kaydı)

MMR zaten sunucudadır ve hesabın kendisidir. Bunun dışındaki ilerleme de hesaba bağlıdır: hesap başına tek bir JSON belgesi (`players.cloud_save`), web ve Unity'de aynı biçim, sürüm 1 (`src/online/cloudSave.ts`, örnek: `tests/fixtures/cloud-save.v1.json`):

`{ v, updatedAt, profile{username, civ, avatar, look, menuThemeId, ranks, onboarded, createdAt}, stats, history[≤50], progress{points, awards, counters, sets, lessons, processed, unlocksSeen}, puzzles{solved} }`

- **Gönderim:** hesaba giriş yapılmış cihaz her değişiklikten 3 sn sonra belgesini yollar; açılışta bir kez yollar (çevrimdışı kazanılanlar da gider). Sayfa ya da uygulama arka plana geçerken ve çıkış yapılırken bekleyen değişiklik hemen gider.
- **Açık olan öbür cihazlar:** kayıtta yeni bir şey varsa sunucu oyuncunun bütün soketlerine `{type:'save', by}` yollar (`by`: gönderen cihazın sayfa başına rastgele kimliği; kendi haberini atlar). Cihaz ayrıca her yeniden bağlanışta ve öne gelişte sorar.
- **İndirme başarısızsa:** cihaz "beklemede" işaretlenir (yeniden başlatmada da kalır), denemeye devam eder ve misafirin ilerlemesini hesaba **asla** göndermez.
- **Birleştirme sunucuda:** puanlar, sayaçlar, istatistikler ve ders tekrarları için büyük olan alınır (iki cihazın aynı anda kazandığı puan toplanmaz, büyük olan kalır). Başarımlar `kimlik+kademe` ile birleşir, en erken tarih kalır. Kümeler, işlenmiş sonuçlar (son 1000), görülen bildirimler ve çözülen bulmacalar birleşir (temiz çözüm kalır). Günlük bulmaca serisi, son günü büyük olan cihazdan alınır. Profil bloğu (ad, medeniyet, görünüm, unvanlar) `updatedAt` değeri yeni olan cihazdan gelir. Başarım puanı (`ach_points`) belgedeki ödüllerin toplamından küçük olamaz.
- **Giriş yapınca:** cihazın misafir ilerlemesi kenara alınır, hesabın ilerlemesi yüklenir. Hesapta henüz kayıt yoksa cihazınki gönderilir.
- **Çıkış yapınca:** hesabın ilerlemesi cihazdan kalkar, misafir ilerlemesi geri gelir (kayıt olan cihazda misafir kalmadığı için aynı ad ve görünümle sıfırdan başlar).
- **Profil sıfırlama:** `replace: true` ile gönderilir, sunucudaki belge birleştirilmeden değişir. Çevrimdışıyken yapılan sıfırlama ilk bağlantıda gider; eski ilerlemeyi taşıyan başka bir cihaz onu geri getiremez (`save_restarted`).
- **Bütün oyuncuların sıfırlanması:** `scripts/reset-players.ts` (`npm run reset-players`; adımlar: `docs/canliya-gecis.md` → "Bütün oyuncuları sıfırlama"). Zamanı `resets` tablosunda kalır ve oturum yanıtlarında `resetAt` olarak bildirilir: cihaz ondan önce yapılmış profilini bir kez siler ve giriş ekranına döner. Güncellenmemiş bir uygulama eski ilerlemeyi gönderirse sunucu yalnızca adı, medeniyeti ve portreyi alır.
- Belge en çok 512 KB'dir. Sunucu her alanı doğrular ve kırpar. Tanımadığı sürümü reddeder (`bad_save`).

Uçlar (hepsi oturum ister; web'de yazma istekleri aynı origin'den gelmelidir):

| Uç | İş |
|---|---|
| `GET /api/auth/providers` | `{google, apple}` alanları hangi giriş seçeneklerinin etkin olduğunu bildirir. İki düğme de görünür kalır. |
| `POST /api/auth/oauth/start` | `{provider, client, lang, link?}` → `{id, url}` (`link`: girişi açık hesaba bağlar; `already_linked`) |
| `POST /api/auth/oauth/poll` | `{id}` → `{result: 'pending'}` \| `{result: 'account_created', account}` \| `{result: 'signed_in', player, account}` (yeni oturum; uygulamaya `token`) \| `{result: 'linked', account}` \| `{result: 'other_account', other}` |
| `POST /api/auth/oauth/join` | `{id}` → `{result: 'joined', account}`: `other_account` bulan denemenin hesabını bu hesapla birleştirir |
| `GET /auth/google/callback`, `POST /auth/apple/callback` | sağlayıcının dönüşü (oturum gerekmez; kısa bir sayfa) |
| `POST /api/auth/logout` | `{all?: true}` |
| `POST /api/account/delete` | hesap ya da misafir kaydı silinir |
| `GET /api/account/save` | `{save, savedAt}` (kayıt yoksa `save: null`) |
| `POST /api/account/save` | `{save, replace?, device?, reset?}` → birleşmiş `{save, savedAt, nameOpen}` |
| `POST /api/name` | `{name}` → `{free}`: ad bir hesabın mı (oturum gerekmez, IP başına sınırlı) |
| `POST /api/account/name` | `{name}`: adı alınmış çıkan hesap kendi adını bir kez seçer (`name_taken`, `name_fixed` 409; `bad_name` 400) |
| `GET /api/account/export` | JSON dökümü |
| `GET /api/matches?before=&limit=` / `GET /api/matches/:id` | maç arşivi / tek maç (hamleler SAN ile) |
| `GET /api/shop` | `{civ, credits, google}`: sunucudaki medeniyet, kullanılmamış değişiklik hakları, Google Play satışının açık olup olmadığı |
| `GET /api/shop/web` | `{google, paddle}`: web sayfasının ödeme penceresi için herkese açık bilgiler; satış kapalıysa `paddle: null` (oturumsuz) |
| `POST /api/shop/redeem` | `{jws}` → `{granted, civ, credits}`; Apple'ın imzaladığı satın alma bir kez hakka dönüşür. Google Play: `{data, signature}` |
| `POST /api/shop/use` | `{civ}` → bir hak harcanır, medeniyet değişir (`no_credit`, `same_civ`, `finish_match_first`) |
| `POST /api/shop/apple/notifications` | Apple'ın iade bildirimi (oturumsuz, imzalı): kullanılmamış hak geri alınır |
| `POST /api/shop/paddle/notifications` | Paddle'ın bildirimi (oturumsuz, imzalı): ödeme, iade, ters ibraz |
| `GET/POST /api/blocks`, `DELETE /api/blocks/:id` | engellenenler |
| `POST /api/reports` | `{matchId, playerId, reason: cheating\|abuse\|name\|other, block?}` |

Hata kodları: `provider_unavailable` (503), `cancelled`, `provider_refused`, `provider_unreachable`, `expired`, `used`, `banned` (403), `already_signed_in`, `finish_match_first` (409), `rate_limited` (429), `bad_save`.

### Oyuncu adı
Misafir adını istediği zaman değiştirir. Hesaba giriş yapınca ad kalıcı olur: hesabın **ilk kaydındaki** ad her cihazda ve profil sıfırlamasından sonra da aynı kalır. Kuralı sunucu uygular (`server/accounts.ts` → `putSave`, `server/matchService.ts` → `updatePlayer`), bu yüzden eski uygulamalar da değiştiremez. Ekranlarda ad kilit simgesiyle gösterilir (`cloud.nameFixed`, Unity `CloudSync.NameFixed`); giriş sayfası ve profil formu bunu önceden söyler. Adı yalnızca yönetici değiştirebilir: `scripts/admin.ts rename` hesabın kaydını da değiştirir, cihazlar yeni adı oradan alır.

**Bir ad tek hesabındır** (`server/names.ts`). Ad, hesabın ilk kaydıyla alınır; hesap silinince ya da başka hesapla birleşince boşa çıkar. Büyük/küçük harf, boşluk, noktalama ve aksan farkı aynı ad sayılır ("Işık Er" = "ISIKER"), rakam farkı sayılmaz ("Kurt1" ≠ "Kurt2"). Son güvence `players.name_key` üzerindeki benzersiz dizindir.
- **Misafir:** adı kimseye ayrılmaz, ama bir hesabın adını kullanamaz. Formlar kaydetmeden önce `POST /api/name` ile sorar; yine de o adla bağlanan misafir başkalarına "Guest" görünür.
- **Yeni hesap, adı o sırada alınmış:** benzer boş bir ad verilir ("Bozkurt2") ve `account.nameOpen` işaretlenir. Oyuncu profilinden bir kez kendi adını seçer (`POST /api/account/name`), sonra ad kalıcı olur.
- **Kuraldan önceki aynı adlı hesaplar:** sunucu ilk açılışta en eski hesaba adı bırakır, sonrakilere yukarıdaki gibi ad verir.
- Yönetici de başka hesabın adını veremez (`rename` reddeder). "Guest", "Misafir" ve "Deleted" kimseye verilmez.

### Mağaza (medeniyet değişikliği)
Medeniyet profille bir kez seçilir. **Medeniyet Değişikliği** paketi (App Store, Google Play ve web; 2,99 USD, `com.chesscivilizations.game.civchange`) onu bir kez değiştirir. Kod: `server/shop.ts`, `src/ui/ShopView.ts`; Unity `App/ShopScreen.cs`, `App/Iap.cs`, `Plugins/iOS/CCStore.swift` (StoreKit 2), `Plugins/Android/CCStore.java` (Google Play Billing 8.3; kitaplığı `Editor/BuildAndroid.cs` ekler); web `src/online/webCheckout.ts` (Paddle).

- **Akış:** Apple'ın ödeme ekranı → imzalı işlem (JWS) → `/api/shop/redeem` → bir hak → `/api/shop/use` → yeni medeniyet. Uygulama işlemi Apple'da ancak sunucu kaydettikten sonra tamamlar; bağlantı koparsa Apple her açılışta yeniden verir, ödenen hak kaybolmaz.
- **Google Play:** aynı akış. Google'ın imzaladığı satın alma `GOOGLE_PLAY_PUBLIC_KEY` ile doğrulanır; sunucu kaydedince uygulama satın almayı tüketir (consume) ve paket yeniden alınabilir. Anahtar yoksa `GET /api/shop` `google: false` der ve Android ödeme almaz. Google Play iadeleri sunucuya bildirilmez: orada iade edilen kullanılmamış hak hesapta kalır.
- **Web:** Satın al → Paddle'ın penceresi → Paddle'ın imzalı bildirimi → bir hak → seçilen medeniyet kendiliğinden uygulanır. Tarayıcının "ödendi" demesi hak vermez. Paddle satıcıdır (vergi, fatura ve iade onda). Üç `PADDLE_…` ayarı yoksa web'de satış kapalıdır; Capacitor ve Electron kabuklarında hiç açılmaz.
- **Doğrulama (Apple):** imza zinciri Apple Root CA - G3'e bağlanmalı, uygulama ve ürün kimliği bizim olmalı. Anahtar ya da gizli değişken gerekmez. İşlem numarası tektir; aynı satın alma ikinci kez hak vermez. Sandbox işlemleri de kabul edilir (TestFlight ve App Review ücretsiz satın alır; `purchases.sandbox`).
- **Misafir de satın alabilir** (Apple kuralı 5.1.1). Hak sunucudaki oyuncuya bağlıdır; misafir var olan bir hesaba girerse kullanılmamış hakları hesaba geçer.
- **Hesaplarda** değişiklik kayıtlı profile işlenir, öbür cihazlar bir sonraki eşitlemede alır. Süren çevrimiçi maç varken değiştirilemez.
- **Windows'ta satın alma yoktur**; hesaptaki kullanılmamış hak her sürümde kullanılabilir. Telefon uygulamaları başka bir mağazaya ya da web'deki satışa yönlendirmez (mağaza kuralları).
- **Hesap ya da misafir kaydı silinince** `purchases` satırı (satın almadan 10 yıl sonrasına kadar) kalır ama `player_id` boşalır; aynı işlem yeniden kullanılamaz. Kullanılmamış hak kaybolur (silme sorusu bunu söyler). Misafir 180 gün oynamazsa oturumu silinir, kullanılmamış hakkına da ulaşamaz.
- **Çevrimiçi oyunu kapatılan oyuncu** mağazayı kullanmaya devam eder; ödediği hak elinden alınmaz.
- Bu kurallar değişirse `public/legal/` altındaki sayfalar da değişmelidir (koşullar madde 5, gizlilik, destek, fiyat ve iade), ayrıca ilk ekrandaki tanıtım (`about.*` metinleri) ve `index.html` içindeki betiksiz metin.
- Günlüğe yalnızca `purchase_recorded`, `civilization_changed`, `purchase_refund` yazılır; işlem numarası yazılmaz.

### Maç arşivi

Biten çevrimiçi maçlar yalnızca iki oyuncuya açıktır: liste (en yeni önce, 20'şerli), tekrar izleme (tahta, ileri/geri, ok tuşları), PGN, web'de maç analizi. `ARCHIVE_DAYS` (varsayılan 365, en az 30) geçince hamleler silinir, sonuç kalır (`archive_purged`).

### Engelleme ve bildirme

- Yalnızca birlikte maç oynanmış oyuncu engellenir (en çok 500). Engellenen ikili kuyrukta eşleşmez; birbirinin odasına giremez, maçını izleyemez, rövanş isteyemez; engelleyene hızlı mesajı ulaşmaz.
- Bildirim yalnızca ortak bir maç için yapılır (oyuncu başına günde 20), isteğe bağlı olarak engelle birlikte. Bildirene kimin bildirdiği söylenmez.
- Moderasyon için açık bildirimler:

```sql
SELECT r.id, r.created_at, r.reason, rp.name AS reporter, rd.name AS reported, r.match_id
FROM reports r JOIN players rp ON rp.id = r.reporter_id JOIN players rd ON rd.id = r.reported_id
WHERE r.handled_at IS NULL ORDER BY r.created_at;
-- bakıldı: UPDATE reports SET handled_at = now() WHERE id = '…';
```

### Ana menü sıralamaları

- `GET /api/leaderboard` herkese açıktır ve iki listeyi birlikte döndürür:
  - `ranked`: derecelendirmeli maçı olan oyuncular, güncel derecelendirme puanına (`mmr`) göre
  - `achievement`: toplanan başarım puanına (`ach_points`) göre
  - Her listede en fazla 10 satır vardır. Satırlarda yalnızca `name`, `civ`, `score`, varsa `avatar` ve Ranked listesinde `games` (derecelendirmeli maç sayısı) bulunur; kimlik, belirteç ya da oturum bilgisi yoktur.
  - `avatar`, oyuncunun oturumu açarken (`POST /api/session`) gönderdiği avatar kimliğidir (`japanese-3` gibi). Sunucu yalnızca oyuncunun kendi medeniyetine ait `medeniyet-1..9` biçimini kabul eder, başka her değeri boş sayar. Yeni sürümle bağlanmamış oyuncularda alan yoktur; tablo o zaman medeniyet simgesini gösterir.
  - İstek bir oturumla gelirse (web'de çerez, uygulamada bearer) o oyuncunun kendi satırına `you: true` eklenir. Oyuncu kimliği yalnızca sunucu önbelleğinde kalır, yanıta yazılmaz.
  - Oturumla gelen istekte yanıta ayrıca `me` eklenir: `{ ranked: { rank, of, score, games } | null, achievement: { rank, of, score } | null }`. `rank`, oyuncunun tablonun tamamındaki sırasıdır (tablonun sıralamasıyla aynı: MMR, sonra maç sayısı, sonra kayıt tarihi), `of` o tablodaki oyuncu sayısıdır. Oyuncu o tabloda yoksa (derecelendirmeli maçı ya da başarım puanı yok) değer `null` olur. Bu kısım önbelleğe alınmaz, her istekte tek bir SQL sorgusuyla hesaplanır. Menü, oyuncu ilk 10'da değilse tablonun altına "Senin yerin: 40 oyuncu içinde 33. · 1097 MMR" yazar; tabloda yoksa oraya nasıl gireceğini söyler.
  - Adlar dil filtresinden geçer (aşağıda **Ad filtresi**): filtreye takılan, eskiden kaydedilmiş bir ad tabloda ve maçta "Guest" olarak görünür.
  - Yanıt sunucuda 10 saniye önbellekte tutulur. İstemci menü açıkken her 20 saniyede bir ve sekmeye dönüldüğünde yeniden ister.
- `POST /api/progress` (`{ achievementPoints }`) profilin başarım puanı toplamını bildirir.
  - Yalnızca var olan bir oturumla çalışır (web'de çerez, uygulamada bearer). Oturum yoksa `401` döner ve yeni oyuncu oluşturulmaz.
  - İzin verilmeyen `Origin` için `403` döner.
  - Değer 0 ile başarım kataloğunun en yüksek toplamı arasında bir tam sayı olmalıdır; değilse `400 bad_points` döner.
  - Puan istemcide hesaplanır. Sunucu yalnızca biçimini ve üst sınırını doğrular. Bu yüzden Başarım tablosu yalnızca çevrim içi oturumu olan oyuncuları listeler.
- Veritabanı değişiklikleri `server/migrations/003_leaderboard.sql` (`players.ach_points` sütunu ve iki tablo için kısmi indeksler) ve `004_board_avatar.sql` (`players.avatar` sütunu) içindedir.

### Ad filtresi

- Kullanıcı adları web oyunu, Unity sürümü ve sunucuda aynı listeyle denetlenir (`src/moderation/nameFilter.ts`; Unity'de `Core/NameFilter.cs`, liste `scripts/gen-unity-data.ts` ile `Core/NameFilterData.cs` olarak üretilir).
- Türkçe ve İngilizce küfür ve hakaretler, nefret söylemi ve cinsel içerik; ayrıca oyunun yetkilisi gibi görünen adlar (Admin, Moderatör, Yönetici, Destek, Resmi, Chess Civ…).
- Ad önce sadeleştirilir: küçük harf (Türkçe kurallarıyla), aksanlar ve Türkçe harfler (ı ş ğ ü ö ç), benzer görünen rakam ve işaretler (`0→o`, `1→i`, `3→e`, `4→a`, `5→s`, `@→a`, `$→s`…), uzatılmış harfler (`siiiiktir`) ve harf aralarına konan nokta ya da boşluklar (`f.u.c.k`, `s i k`).
- Kısa kelimeler yalnızca tam kelime olarak eşleşir; böylece Scunthorpe, Sikke, Musiki, Ameliyat, Dickens, Hancock, Assassin, Sussex gibi masum adlar engellenmez. Uzun kökler kelimenin içinde de aranır.
- Profil oluştururken ve profil penceresinde ad kaydedilmeden önce açık bir mesajla reddedilir ("Bu ad kullanılamaz: uygunsuz bir kelime içeriyor." / "Bu ad oyunun yetkililerine ayrılmış.").
- Sunucu eski istemcileri bozmamak için reddetmez: filtreye takılan adı "Guest" olarak kaydeder, daha önce kaydedilmiş bir adı da gösterirken "Guest" yapar.
- Testler: `tests/unit/nameFilter.test.ts` (yakalanması ve yakalanmaması gereken adlar), `tests/server/leaderboard.test.ts`, `unity/CoreTests`.

### Hızlı mesajlar

- Çevrimiçi maçta oyuncular serbest metin yazamaz; yalnızca sabit bir listeden seçer: Merhaba!, Bol şans!, Güzel hamle!, Teşekkürler!, Eyvah!, Bir düşüneyim…, İyi oyundu!, Rövanş? (`src/online/phrases.ts`, Unity'de `QuickPhrases`).
- Komut: `{ type: 'match.say', matchId, phrase }`. `phrase` listedeki bir kimlik olmalıdır; başka her değer `invalid_field`, fazladan bir alan `unexpected_field` ile reddedilir.
- Yalnızca maçın iki oyuncusu gönderebilir (`not_a_member`); maç bekliyor, sürüyor ya da bitmiş olmalıdır (`not_now`). Oyuncu başına 3 saniyede en çok bir mesaj (`too_soon`).
- Sunucu mesajı saklamaz, günlüğe yazmaz (ret satırında yalnızca hata kodu olur) ve yalnızca rakibe iletir: `{ type: 'phrase', matchId, phrase }`. Her oyun kimliği kendi dilinde gösterir.
- Arayüz: maç ekranının üst çubuğunda konuşma balonu düğmesi (telefonda araç sırasında); seçilen mesaj gönderenin sancağının üstünde, rakibin ekranında da rakip sancağının üstünde 4 saniye balon olarak görünür.
- Ayarlar → **Rakip mesajları** kapatılırsa gelen mesajlar gösterilmez (kendi mesajların yine gider).

- Bilgisayara karşı maçta da aynı düğme vardır: bilgisayar yaklaşık 1 saniye sonra uygun bir cevap verir (`aiAnswer`, Unity'de `AiPhrases`). Bu konuşma cihazda kalır.

### Arkadaşlar ve centilmenlik

Tablolar ve sütunlar `server/migrations/014_social.sql`, `015_busy.sql` ve `021_sent_requests.sql` içindedir (sunucu açılışta kendisi uygular); mantık `server/social.ts`, istemciler `src/online/social.ts` + `src/ui/FriendsView.ts` + `src/ui/social.ts` ve Unity'de `App/Social.cs`.

- **Oyuncu bilgisi:** maçtaki iki oyuncu artık gerçek bilgisiyle gelir: `avatar`, `title` (rütbe), `mmr` (ilk sıralı maçtan sonra) ve `fair { score, votes, place? }`. Rütbe seviyeyle kendiliğinden yükselir; oyuncu daha düşük bir rütbe seçtiyse (`ranks[civ].chosen`) o kalır.
- **Yıldız:** `POST /api/ratings { matchId, stars }`, 1–5. Hesap gerekir; en az 2 hamlelik, son 7 günde bitmiş maç; aynı oyuncuya haftada en çok 3 maç; aynı maçta yeniden göndermek yıldızı değiştirir. Hatalar: `bad_match`, `bad_stars`, `account_required`, `not_found`, `too_short`, `too_late`, `rated_enough`.
- Ortalama, **en az 5 farklı** oyuncu yıldız verince görünür; her veren bir kez sayılır (kendi yıldızlarının ortalamasıyla). Tablo sırası (`fair_weight`) az oyda 4'e doğru çekilir. `GET /api/leaderboard` yanıtındaki `fair` ilk 10'u, `me.fair` kendi sıranı verir. İlk 10, isminin başında yıldızlı kurdele rozeti taşır: 1 altın, 2–3 gümüş, 4–10 bronz.
- **Arkadaşlar:** `GET /api/friends` (kod, gizlilik, liste, gelen istekler `requests`, gönderilen istekler `sent`), `POST /api/friends { playerId | code }`, `POST /api/friends/respond { playerId, accept }`, `DELETE /api/friends/:id`, `POST /api/friends/privacy { hidden?, busy? }` (gönderilmeyen alan değişmez). Listedeki `state`: `online`, `playing` (`game: { kind, tc, canWatch }`) ya da `offline` (`lastSeen`, dakika). Durumunu gizleyen oyuncu çevrimdışı görünür, izlenemez ve davet edilemez. Meşgul oyuncu çevrimiçi görünür ve `busy: true` taşır (eski istemciler onu çevrimiçi gösterir); izlenebilir, davet edilemez (`friend_dnd`). Meşgul durumu Unity'de seçilir (telefonda ana ekranın altındaki arkadaş çubuğu); web yalnızca gösterir. Engellemek arkadaşlığı bitirir.
- **İstekler:** gelen istek listede, oyuncu kartında ve maç sonu penceresinde **Reddet / Kabul** ile yanıtlanır. `POST /api/friends { playerId }` ve `POST /api/blocks` hiç maç yapılmamış oyuncu için de geçerlidir, yeter ki aranızda bir istek olsun (kodla gelen istek). Reddedilen ya da engellenen gönderene bu söylenmez: istek 30 gün `sent` içinde "Yanıt bekleniyor" olarak durur. `DELETE /api/friends/:id` gönderilen isteği geri alır (reddedilmişse yalnızca listeden kalkar, `taken_back`). Kabul edilince gönderene, istek gelince alıcıya bildirim çıkar; ana menüde ve mağazada bildirimin **Göster** düğmesi listeyi açar.
- **WebSocket:** `friend.watch { playerId }` (kod istemeden izler; gecikme ve sınırlar izleme koduyla aynı), `friend.invite { matchId, playerId }` (kendi açık odasına çağırır), `friend.join { matchId }`. Sunucudan: `{ type: 'friends' }` (liste değişti) ve `{ type: 'friend_invite', matchId, tc, from }`. İstemci davete 60 saniye içinde, oyuncu maçta değilken sorar.
- Giriş yapmış oyuncu menüde de bağlı kalır; arkadaşları onu böyle çevrimiçi görür. Liste menüde 60, arkadaşlar ekranında 20 saniyede bir yenilenir.
- Sıralı eşleşmede iki oyuncu 2,5 saniye boyunca karşılıklı gösterilir, sonra maç başlar (saat o sırada işlemez).
- Hesap silinince arkadaşlıklar, kod ve verilen ya da alınan yıldızlar silinir; "Verilerimi indir" bunları içerir.

### İzleyici modu

- Oyuncular kendi maçlarını arkadaşlarına izletebilir. Maç menüsünde **İzleme bağlantısını kopyala** (`…/#watch=KOD`, Unity'de **İzleme kodunu kopyala**) ve **İzleyicilere kapat / aç** vardır.
- İzleme kodu 10 karakterdir (`ABCDE-23456`). Davet kodu gibi maç kimliğinden sunucu sırrıyla (HMAC, `'watch:'` önekiyle) türetilir; veritabanında yalnızca özeti (`matches.watch_code_hash`) tutulur. Kod yalnızca iki oyuncuya, maç beklerken ya da sürerken gönderilir.
- İzleyici, lobide **Arkadaşla Oyna → Maç izle** alanına kodu (ya da bağlantının tamamını) yazar veya bağlantıyı açar.
- **Salt okunur:** izleyici hamle, teklif, terk, rövanş ya da hızlı mesaj gönderemez; sunucu bu komutları `not_a_member` ile reddeder. İzleyicinin görünümünde oyuncu kimlikleri yoktur (`creator`/`opponent` takma adları), davet kodu, izleme kodu ve puan bilgisi gösterilmez.
- **Gecikmeli:** izleyici durumu `SPECTATE_DELAY_MS` kadar (varsayılan 3 sn) geriden alır. Ekranda "İzleyici · canlı, 3 sn gecikmeli" yazar. Böylece izleyici, oyunculardan birine hamle fısıldayamaz.
- Oyuncular **"N kişi izliyor"** göstergesini (göz simgesi) görür: `{ type: 'spectators', matchId, count }`. Kimse izlemiyorsa gizlidir.
- **Kapatma:** oyunculardan biri izlemeyi kapatırsa maç izlenemez; o an izleyenlere `{ type: 'watch_end', matchId, reason: 'closed' }` gider ve ana menüye dönerler. Tercih oyuncu başına saklanır (`watch_closed_creator/opponent`) ve rövanşa taşınır. Yeniden açmak için iki oyuncunun da izni gerekir.
- Rövanş başlarsa izleyiciler yeni maça kendiliğinden geçer. Maç bitince izleyici sonucu ("Selin kazandı") görür; ödül, puan veya rövanş düğmesi yoktur.
- Komutlar: `match.watch { code }`, `match.unwatch { matchId }`, `match.spectators { matchId, allow }`.
- Hatalar: `watch_invalid` (kod yok ya da maç bitti), `watch_own_match`, `watch_closed`, `watch_full`, `already_in_match` (kendi maçı süren oyuncu izleyemez), `rate_limited`.
- Maç başına en çok 50 izleyici (bütün süreçlerde). İzleyici kaydı `spectators` tablosundadır ve izleyicinin bağlı olduğu süreçle birlikte silinir; sunucu yeniden başlarsa istemci aynı kodla yeniden bağlanır. İzleyicinin o süreç üzerinden son bağlantısı koparsa izleme biter.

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
- Mat edemiyorsa oyun berabere biter (`timeout_insufficient`). Kontrol `src/core/rules.ts` dosyasındaki `canStillMate` ile yapılır. Bu kontrol malzeme yetersizliğine ek olarak ölü pozisyonu da (aşağıda) tanır.

### Rekabet adaleti

**Gecikme telafisi (lag compensation)**

- İstemci her hamleyle `elapsedMs` gönderir: sıranın kendi ekranına geldiği andan hamleye kadar geçen süre.
- Sunucu her soketin **gidiş-dönüş süresini (RTT) kendisi ölçer.** 5 sn'de bir WebSocket protokolünün ping çerçevesini gönderir. Bu çerçeveye tarayıcı (ya da Unity'de .NET'in `ClientWebSocket`'i) kendiliğinden yanıt verir; sayfa kodu daha hızlı yanıt veremez. Bağlanınca ilk ping hemen gider. Tahmin, son 5 ölçümün ortancasıdır; tek bir yavaş ya da kaybolan ping onu oynatmaz. Gönderilmemiş bir pinge ya da aynı pinge ikinci kez gelen yanıt sayılmaz (`server/app.ts` → `RttMeter`).
- Sunucunun ölçtüğü düşünme süresi `elapsedMs`'ten uzunsa aradaki fark ağa düşer ve oyuncuya geri verilir. Ancak bu fark ölçülen gidiş-dönüşü aşamaz:
  `telafi = min(sunucu süresi − elapsedMs, RTT + 100 ms, LAG_MAX_MS, kalan bütçe)`
- Bir hamlede en çok `LAG_MAX_MS` (varsayılan 1 sn), maç boyunca her oyuncuya en çok `LAG_BUDGET_MS` (varsayılan 10 sn) telafi verilir. Kullanılan bütçe `lag_used_w_ms` / `lag_used_b_ms` sütunlarında saklanır (göç `006_fairness.sql`).
- **Hileli istemci:** "hiç düşünmedim" (`elapsedMs: 0`) diyen bir istemci yalnızca gerçek bağlantısının gidiş-dönüşü kadar (+100 ms) süre geri alır; bu da dürüst bir istemcinin alacağı kadardır. Eski kuralda bu, hamle başına 1 sn ediyordu. Kazanç ancak pingleri bilerek geciktiren, tarayıcı dışı bir istemciyle artırılabilir; o zaman da hamle ve bütçe sınırları geçerlidir.
- `elapsedMs` sunucu süresinden uzunsa ya da henüz hiç ölçüm yoksa telafi 0'dır.
- Ölçülen gidiş-dönüşü 0,5 sn'den fazla aşan iddialar `cc_lag_claims_capped_total` ölçümünde sayılır. Sayaçta oyuncu, maç ya da oturum bilgisi yoktur; değiştirilmiş istemcilerin ne kadar yaygın olduğunu gösterir.
- Bayrak zamanlayıcısı, sıradaki oyuncunun kalan bütçesi kadar (en çok `LAG_MAX_MS`) bekler. Böylece yolda olan bir hamle bayrak düşüşünden önce işlenebilir.

**Ölü pozisyon (FIDE 5.2.2 ve 6.9)**

- `isDeadPosition` (`src/core/rules.ts`, Unity'de `ChessBoard.IsDeadPosition`) her piyonun önü bir piyonla kapalı olduğunda çalışır. Kale motoru (`Kale.mateReach`, Unity'de `Kale.MateReach`) taşların **piyon oynatmadan ve taş almadan** ulaşabileceği bütün pozisyonları gezer.
  - Bu hamleler geri alınabilir olduğu için gezilen küme, malzeme ve piyonlar değişmeden oyunun varabileceği her şeydir.
  - Hiçbir yerde ne mat ne de bir piyon hamlesi ya da taş alma çıkmazsa pozisyon ölüdür. Duvarın arkasında kalan şahlar, filler, atlar, kaleler ve vezirler de böylece tanınır (ör. hiçbir rakip piyonla karşılaşamayan bir fil).
  - Bir piyon hamlesi ya da taş alma mümkün olursa (bir taşın piyon alabilmesi ya da piyona yem olabilmesi dahil) ya da konum sayısı sınırı aşılırsa oyun sürer.
- Böyle bir pozisyona girilince oyun hemen berabere biter (`dead_position`). Hamle başına sınır 60 000 konumdur (en kötü durumda yaklaşık 0,1 sn; yalnızca piyonları kilitli yapılarda çalışır).
- Bayrak düşünce `canStillMate` aynı gezintiyi 200 000 konuma kadar yapar ve yalnızca süresi kalan tarafın mat imkânına bakar: ölü bir pozisyonda süresi biten oyuncu kaybetmez. Ör. iki tarafta da duvarın arkasında kalmış birer fil (~90 000 konum) hamle başına kontrolde karara bağlanamaz, ama bayrak düşerse beraberlik olur.
- Kontrol yeterli koşuldur: tanıdığı her pozisyon gerçekten ölüdür. Piyonların kilitli olmadığı ya da sınırı aşan ölü pozisyonları tanımaz; malzeme durumları (tek şah, tek hafif taş, aynı renk filler) ayrıca bilinir.

**Rakip kaybolursa**

- Bir oyuncunun son bağlantısı koparsa sunucu zamanı not eder. Diğer oyuncu `ABANDON_MS` (varsayılan 45 sn) sonra maçı talep edebilir: `match.claimAbandon {outcome: 'win' | 'draw'}`.
- Ekranda önce geri sayım ("Rakibin bağlantısı koptu – … sn sonra maçı talep edebilirsin"), sonra **Galibiyeti al** ve **Berabere bitir** düğmeleri görünür. Saat bu sırada işlemeye devam eder.
- Galibiyet ancak talep eden taraf hâlâ mat edebiliyorsa verilir (`abandoned`); edemiyorsa ya da beraberlik seçildiyse oyun berabere biter (`abandoned_draw`). Sıralı maçta MMR her zamanki gibi işlenir.
- Hatalar: `opponent_online` (rakip geri döndü), `claim_too_early`.
- Sunucu yeniden başlarsa etkin maçlardaki çevrimdışı oyuncuların sayacı açılış anından başlar.

### Yeniden başlatma

- Sunucu açılınca etkin maçlar hamleler yeniden oynanarak kurulur. Böylece tekrar geçmişi korunur ve üç tekrar talebi çalışmaya devam eder.
- **Bütün süreçler kapalıyken saat işlemez.** İlk açılan süreç ("soğuk başlangıç") kesintiyi, kapanan süreçlerin bıraktığı son işaretten (son kalp atışı ya da son hamle, hangisi sonraysa) ölçer ve etkin maçların saatini o kadar durdurur. Kimse hamle yapamadığı ve bağlanamadığı için kimse süre kaybetmez. Terk bekleme süresi de açılıştan başlar.
  - Bir süreç çöktüğünde son kalp atışından sonraki birkaç saniye (en çok `HEARTBEAT_MS`) oyuncuların lehine sayılır.
  - Başka bir süreç çalışmaya devam ediyorsa kesinti yoktur: saatler işler, süresi biten maçı ayakta kalan süreç bitirir.
  - Tek süreç çöküp 15 sn içinde yeniden açılırsa eski kaydı henüz "canlı" göründüğü için bu kısa kesinti durdurulmaz.
- Süresi dolmuş açık davetler kapatılır.

### Birden fazla süreç

Birden çok sunucu süreci aynı `DATABASE_URL`'i paylaşabilir. Önlerine WebSocket destekleyen herhangi bir yük dengeleyici konur; **yapışkan oturum gerekmez**: iki oyuncu farklı süreçlere bağlı olabilir, aynı oyuncunun iki sekmesi bile farklı süreçlerde olabilir.

| Eskiden süreç belleğindeydi | Şimdi |
|---|---|
| Oyuncu ve maç kilitleri | Süreç içi kilit **ve** komutun işleminde aynı anahtarlarla PostgreSQL danışma kilidi (`pg_advisory_xact_lock`). Aynı komut iki süreçten aynı anda gelse de biri kazanır, diğeri `stale_version` alır. |
| Kim bağlı, ne zamandan beri yok | `player_sockets` (süreç başına soket sayısı) ve `player_away`. Oyuncu, canlı bir süreçte soketi olduğu sürece çevrimiçidir. |
| Eşleştirme sırası | `match_queue`. Eşleştirmeyi aynı anda tek süreç yapar (danışma kilidi). Yalnızca bağlı oyuncular eşleşir. |
| İzleyiciler | `spectators` (hangi süreç üzerinden izlediğiyle). 50 izleyici sınırı bütün süreçleri sayar. Her süreç kendi izleyicilerini gecikmeli besler. |
| Davet/izleme kodu denemesi ve oturum açma sınırları | `rate_buckets`, tek bir atomik SQL ifadesiyle. Anahtar, IP adresinin ya da oyuncu kimliğinin sunucu sırrıyla HMAC'idir; adres saklanmaz. |
| Hızlı mesaj aralığı | `players.last_phrase_ms` |
| Bayrak ve "hazır" zamanlayıcıları | Komutu işleyen süreç zamanlayıcı kurar. Ayrıca her süreç saniyede bir süresi biten maçları ve hazır olunmayan sıra maçlarını SQL ile tarar. Bir süreç çökse de maçları zamanında biter. |

- **Yayın:** durum değişince maçın kimliği `LISTEN/NOTIFY` ile (`cc_bus` kanalı) diğer süreçlere duyurulur. Her süreç kendi bağlı oyuncularına kendi görünümlerini hesaplayıp gönderir. Kanalda görünüm, davet kodu ya da izleme kodu **dolaşmaz**; yalnızca maç kimliği ve küçük bildirimler (çevrimiçi durumu, izleyici sayısı, hızlı mesaj kimliği, izlemenin bitmesi) dolaşır.
- **Süreç kaydı:** her süreç `server_nodes` tablosuna kaydolur ve `HEARTBEAT_MS` (5 sn) arayla kalp atışı yazar. `NODE_TIMEOUT_MS` (15 sn) boyunca atmayan süreci diğerleri siler. Onun oyuncuları "yok" sayılır, rakipleri terk sayacını görür, izleyicileri düşer.
- **Düzenli kapanış** (`SIGTERM`): önce soketler kapanır, oyuncular "yok" olarak işaretlenir, sonra süreç kaydını siler. Son süreçse kaydını "durdu" olarak bırakır; bir sonraki soğuk başlangıç saatleri buradan durdurur.
- **Süreç başına kalanlar:** komut sel sınırı (bir soket tek süreçte yaşar) ve ana menü sıralama önbelleği (en çok 10 sn eski).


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

- Sıra `match_queue` tablosundadır. Aynı süreyi seçen, bağlı en eski iki oyuncu eşleşir (hangi süreçte olurlarsa olsunlar).
- Eşleşen maç `pending` durumunda başlar. İstemciler otomatik olarak *hazır* gönderir.
- 30 saniye içinde iki taraf hazır olmazsa ya da biri ayrılırsa maç `opponent_left` gerekçesiyle iptal edilir. Bekleyen oyuncuya **Search again** seçeneği gösterilir.
- Bir oyuncu aynı anda birden fazla sırada, odada veya etkin maçta olamaz.

### Rövanş

- İki taraf onaylayınca yeni maç renkler değişmiş olarak hemen başlar.
- Eski maç `next_match_id` ile yeni maça bağlanır.

### Sınırlar

- Komutlar oyuncu başına saniyede 10, anlık en çok 20 olabilir (süreç başına).
- Oturum oluşturma IP başına dakikada 10'dur (bütün süreçlerde ortak).
- Davet kodu ve izleme kodu denemesi oyuncu başına dakikada 8'dir (iki kod türü için ortak, bütün süreçlerde ortak).
- Maç başına en çok 50 izleyici olabilir.
- Hızlı mesaj oyuncu başına 3 saniyede birdir.
- Mesaj en çok 2 KB, WebSocket çerçevesi en çok 4 KB olabilir.

### Günlük

- Satırlarda yalnızca şu alanlar bulunur: olay adı, maç kimliği, kısa bir kod ve bir sayı (`server/log.ts`).
- Oturum belirteci, çerez, davet kodu, izleme kodu, oyuncu adı, hızlı mesaj içeriği ve IP adresi **hiçbir zaman** yazılmaz. Bu bir testle doğrulanır.
- Telemetri gönderilmez. Hata bildirimi yalnızca açıkça yapılandırılırsa gider (aşağıda).

### Hata bildirimi

`server/report.ts`. Beklenmeyen hatalar (komutun iç hatası, HTTP 500, bayrak veya tarama hatası, yakalanmamış hata) bildirilir.

- **Giden alanlar:** olay adı, kısa kod (ör. komut adı `match_move`), varsa maç kimliği, hata sınıfının adı, PostgreSQL hata kodu (ör. `23505`), en üstteki 8 yığın çerçevesi `dosya:satır` olarak, sürecin kısa kimliği ve `RELEASE`.
- **Hiçbir zaman gitmeyenler:** hata mesajı (bir veritabanı hatasının mesajı saklanan değerleri alıntılayabilir), oturum belirteci, çerez, davet ve izleme kodu, oyuncu adı, IP adresi. Bu bir testle doğrulanır.
- **Hedefler:** `ERROR_WEBHOOK_URL` (JSON gövdeli POST) ve/veya `SENTRY_DSN` (Sentry store API'si). İkisi de yoksa hatalar yalnızca sayılır.
- Dakikada en çok 30 bildirim gider; fazlası sayılıp bırakılır. Gönderim 3 sn'de zaman aşımına uğrar ve sunucuyu hiçbir zaman bekletmez.
- Yakalanmamış bir hatada süreç bildirimi gönderir ve 1 sn sonra çıkar. Süreci yeniden başlatmak gözetmenin (systemd, Docker, Kubernetes) işidir; bu sırada diğer süreçler maçları sürdürür.

### Sağlık ve ölçümler

- `GET /health`: `{ ok, node, nodes }`. Veritabanına ulaşılamazsa 503 döner. Yük dengeleyicinin sağlık denetimi bunu kullanır.
- `GET /metrics`: Prometheus metin biçimi.
  - Küme geneli: canlı süreç, açık/bekleyen/etkin maç, sıradaki oyuncu, izleyici, bağlı oyuncu sayısı.
  - Bu süreç: soket, komut (toplam, reddedilen, iç hata), başka süreçten gelen bildirim, ölçülen gidiş-dönüşü aşan gecikme iddiası (`cc_lag_claims_capped_total`), HTTP istek ve 500 sayısı, bildirilen ve bırakılan hata sayısı.
  - Erişim: `METRICS_TOKEN` tanımlıysa yalnızca `Authorization: Bearer <METRICS_TOKEN>` ile. Tanımlı değilse yalnızca vekilsiz yerel bağlantıdan (`127.0.0.1`, `X-Forwarded-For` başlığı olmadan). Diğer her durumda 404 döner.

### Yedekleme ve geri yükleme

```bash
DATABASE_URL=postgres://…/chess scripts/db-backup.sh /yedek/chess-$(date +%F).dump
```

- `pg_dump` özel biçimiyle alınır, ardından dosyanın okunabildiği `pg_restore --list` ile denetlenir.
- Yalnızca süreçler çalışırken anlamlı olan veriler (açık soketler, izleyiciler, eşleştirme sırası, hız sınırı kovaları) yedeğe alınmaz. Geri yüklemeden sonra herkes yeniden bağlanır.
- Yedek, veritabanı kadar gizli tutulmalıdır: oturum belirteçlerinin özetlerini ve maç kayıtlarını içerir.

```bash
DATABASE_URL=postgres://…/chess_yeni scripts/db-restore.sh /yedek/chess-2026-12-12.dump
```

- **Boş** bir veritabanına tek işlemde yükler. Oyunun tablolarını zaten içeren bir veritabanını reddeder.
- Önce bütün sunucu süreçlerini durdurun. Betik `restored` yazınca süreçleri yeni `DATABASE_URL` ile başlatın.
- Etkin maçlar yedeğin son kayıtlı hamlesinden sürer. Saatler yedeğin alındığı andan itibaren durdurulmuş sayılır (soğuk başlangıç, yukarıda). Oturumlar (çerez ve uygulama belirteçleri) geçerli kalır.
- Yedekten sonra yapılan hamleler kaybolur. Bunu daraltmak için sık yedek alın ya da PostgreSQL'in sürekli arşivlemesini (WAL, zamanda geri dönüş) kullanın.
- `tests/server/ops.test.ts` bu akışı uçtan uca dener: maç oynanır, yedek alınır, şema silinir, 10 dakikalık kesinti canlandırılır, yedek geri yüklenir, aynı çerezlerle bağlanılır ve maç bir sonraki hamleyle sürer.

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
| `APP_ORIGINS` | boş = kapalı | Uygulamaların origin'leri, virgülle ayrılır: `capacitor://localhost` (iOS), `https://localhost` (Android), `app://chess-civilizations` (Windows ve Unity), GitHub Pages sitesi için `https://gokalpsaylam-collab.github.io`. Bu origin'lere CORS açılır, oturum çerez yerine taşıyıcı jetonla (`Authorization: Bearer`, WebSocket'te `cc.auth.<jeton>` alt protokolü) yürür. Ayrıntı: `docs/ios.md`. |
| `COOKIE_SECURE` | — | `1` = çerez `Secure` olur. HTTPS arkasında **zorunludur**. |
| `TRUST_PROXY` | — | `1` = istemci IP'si `X-Forwarded-For` başlığından alınır. Yalnızca kendi vekilinizin arkasında kullanın. |
| `STATIC_DIR` | varsa `dist/` | Sunulacak istemci derlemesi |
| `MIGRATE_ONLY` | — | `1` = göçleri uygula ve çık |
| `TEST_DATABASE_URL` | `postgres://chess:chess-dev@localhost:5432/chess_test` | Sunucu testleri ve çevrimiçi e2e testi için. Bu veritabanı **silinip yeniden kurulur**. |
| `SPECTATE_DELAY_MS` | `3000` | İzleyicilerin oyunu ne kadar geriden gördüğü (0–30000 ms). |
| `METRICS_TOKEN` | boş = yalnızca yerel | `/metrics` için taşıyıcı jeton. En az 16 karakter önerilir. |
| `ERROR_WEBHOOK_URL` | — | Hata bildirimlerinin JSON olarak POST edileceği adres. |
| `SENTRY_DSN` | — | Sentry DSN'i (`https://<anahtar>@<host>/<proje>`). |
| `RELEASE` | — | Bildirimlere eklenen sürüm adı (ör. git commit'i). |
| `HEARTBEAT_MS` | `5000` | Süreç kalp atışı aralığı (500–60000 ms). |
| `NODE_TIMEOUT_MS` | `15000` | Kalp atışı bu kadar gecikirse süreç ölü sayılır (en az 3 kalp atışı). |
| `ABANDON_MS` | `45000` | Bağlantısı kopan rakibe karşı maçın talep edilebilmesi için beklenen süre (5000–600000 ms). |
| `LAG_MAX_MS` | `1000` | Bir hamlede verilebilecek en çok gecikme telafisi (0–5000 ms; 0 = kapalı). |
| `LAG_BUDGET_MS` | `10000` | Bir oyuncuya maç boyunca verilebilecek toplam telafi (0–60000 ms). |
| `PUBLIC_URL` | — | Sitenin adresi (`https://chesscivilization.com`). Sağlayıcılar `<PUBLIC_URL>/auth/<sağlayıcı>/callback` adresine döner. Bu ve en az bir sağlayıcı yoksa hesap yoktur (yalnızca misafir). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | — | Google ile giriş (Web application istemcisi). |
| `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY_FILE` | — | Apple ile giriş: Services ID, ekip ve anahtar kimliği, `.p8` dosyasının yolu (yalnızca oyun kullanıcısı okuyabilmeli). |
| `ARCHIVE_DAYS` | `365` | Biten maçların hamleleri kaç gün saklanır (en az 30) |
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
  proxy_read_timeout 75s;   # sunucu her 5 sn'de ping atar
}
```

Birden fazla süreç için nginx'te `upstream` kullanın. Yapışkan oturum gerekmez:

```
upstream chess { server 127.0.0.1:8787; server 127.0.0.1:8788; }
location / { proxy_pass http://chess; … }   # yukarıdaki başlıklarla
location = /health { proxy_pass http://chess; }
```

Bu kurulumla sunucuyu şöyle başlatın:

```bash
NODE_ENV=production COOKIE_SECURE=1 TRUST_PROXY=1 ALLOWED_ORIGINS=https://chess.example.com INVITE_SECRET=… DATABASE_URL=… npm run server
```

## Testler

| Komut | Ne doğrular |
|---|---|
| `npm test` | Birim testleri. Bunlara eklenenler: `canStillMate` kuralı, `isDeadPosition` (kilitli piyon duvarları ve ölü sayılmaması gereken durumlar), FEN/PGN okuma ve eski motor yanıtlarının yok sayılması (yeni oyun, geri alma, moddan çıkma, eski ipucu). |
| `npm run test:server` | Gerçek PostgreSQL ve gerçek WebSocket istemcileriyle 79 senaryo (5 dosya). Aşağıda listelenmiştir. |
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
- günlükte sır ve mesaj içeriği olmaması
- sıralamada oyuncunun kendi yeri (`me`), uygunsuz ve yetkili adların "Guest" olması
- hızlı mesajlar: yalnızca rakibe, serbest metin ve yabancı oyuncu reddi, 3 saniye sınırı, bitmiş maçta da çalışması
- birden fazla süreç (`cluster.test.ts`): iki süreç aynı veritabanında, oyuncular farklı süreçlerde tek maç oynar (hamle, çevrimiçi durumu, hızlı mesaj ve paylaşılan aralığı, iki süreçte de soketi olan oyuncunun "çevrimdışı" görünmemesi); aynı komut iki süreçten aynı anda gelince yalnızca birinin kabulü; başka süreçteki izleyici, iki süreci sayan 50 izleyici sınırı ve kapatınca izleyicinin gönderilmesi; farklı süreçlerden sıraya girenlerin eşleşmesi; ortak davet kodu deneme sınırı (anahtarlar HMAC); bir sürecin çökmesi: rakipte "çevrimdışı" ve terk sayacı, ayakta kalan sürece yeniden bağlanma ve bayrağı ayakta kalan sürecin taraması düşürür
- işletim (`ops.test.ts`): yedek alınır, şema silinir, 10 dk kesinti canlandırılır, yedek boş veritabanına yüklenir, aynı çerezlerle bağlanılır ve maç saatleri durmuş olarak sürer; dolu veritabanına geri yükleme reddedilir; hata bildirimi webhook'a ve Sentry'ye gider ve ad, çerez, davet/izleme kodu, hata mesajı ya da IP içermez; `/health` ve `/metrics` (yerel bağlantı, vekil başlığıyla 404, jetonla erişim)
- yeniden başlatma: bütün süreçler kapalıyken saatin durması; başka bir süreç ayaktayken süresi biten maçın bitirilmesi
- adalet: gecikme telafisi (bütçe ve hamle sınırı, ölçülen gidiş-dönüşle sınır, soket üzerinde gerçek ölçüm; `rtt.test.ts`: ortanca, sahte ve tekrarlanan ping yanıtları), telafiyle kurtarılan geç hamle ve bayrak payı, ölü pozisyona giren hamlenin beraberlikle bitmesi, kopan rakibe karşı galibiyet ve beraberlik talebi, `claim_too_early` ve `opponent_online`, mat edemeyen tarafın talebinin beraberlik olması
- hesaplar (`accounts.test.ts`, sahte sağlayıcıyla): yeni Google kimliğinin misafiri hesaba çevirmesi, bilinen kimliğin cihazı taşıması, Apple'ın form POST dönüşü ve uygulama jetonu, iptal, sağlayıcı reddi, yabancı `nonce`, bilinmeyen/başka sağlayıcıya ait/başka cihazın `state` değeri, süre aşımı, deneme sınırı, maç sürerken taşımanın reddi, eski şifreli hesapların misafire dönmesi, sıralı maçta hesap şartı, arşivin yalnızca iki oyuncuya açık olması ve süre sonunda temizlenmesi, engelleme ve bildirme, dışa aktarma, günlükte e-posta/kimlik/kod olmaması
- izleyiciler: gecikmeli ve maskeli görünüm, salt okunur komutlar, izleyici sayısı, geçersiz/kendi/bitmiş maç kodları, 50 izleyici sınırı, kapatma ve yeniden açma kuralları, bağlantı kopunca çıkış, rövanşa geçiş, günlükte izleme kodu olmaması

`npm run test:e2e:online` şunları kapsar:

- hesap: misafire sıralı maç uyarısı, Google (açılır pencere) ve Apple (form POST) ile giriş (sağlayıcı sayfaları Playwright ile taklit edilir, sunucu `tests/e2e/server.mts`), sahibine tam adres, ilerlemenin hesaba geçmesi, iptal edilen giriş, ikinci cihazda aynı hesap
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
- hızlı mesajlar (sabit liste, iki ekranda balon, 3 saniye bekleme, "Rakip mesajları" kapalıyken gösterilmemesi)
- rakip kaybolursa: bir oyuncunun sayfası kapanır, diğerinde geri sayım ve ardından talep düğmeleri çıkar, **Galibiyeti al** "Rakip maçı terk etti" sonucunu verir
- izleyici modu: üçüncü bir tarayıcı izleme bağlantısıyla girer, tahta salt okunurdur, oyuncularda "1 kişi izliyor" görünür, sunucu yeniden başlayınca izleme sürer, gecikme ölçülür, mat sonrası "Alice kazandı" görünür, rövanşa geçer, oyuncu kapatınca ana menüye döner

## Bilinen motor eksikleri ve açık kabul maddeleri

Aşağıdakiler doğrulanmadı ya da tamamlanmadı. **Bu maddeler kapanmadan rekabetçi sürüm hazır sayılmaz.**

1. **Ölü pozisyon çözümleyicisi sınırlı.**
   - Kilitli piyon yapılarında duvarın arkasında kalan her taş artık tanınıyor (Kale ile tam gezinti, yukarıya bakın). Tanınmayanlar: piyonları kilitli olmayan ölü pozisyonlar (ör. zorunlu bir taş alma dizisinden sonra ölü olanlar) ve konum sınırını aşanlar. Bunlarda oyun sürer.
2. **Gecikme telafisi: yapıldı.** Telafi artık sunucunun soket üzerinde ölçtüğü gidiş-dönüş süresiyle sınırlı (yukarıya bakın). Cihazın bildirdiği süreyle tek başına kazanç yok. Kalan açık: ping yanıtlarını bilerek geciktiren, tarayıcı dışı bir istemci gecikmesini büyük gösterebilir. Bunun kazancı hamle başına `LAG_MAX_MS` ve maç başına `LAG_BUDGET_MS` ile sınırlı kalır, ama ancak gerçek bir sahte istemciyle ayırt edilebilir.
3. **Birden fazla süreç: PostgreSQL tek nokta.** Süreçler arası her şey aynı veritabanından geçer. Veritabanı düşerse bütün süreçler durur. Yüksek erişilebilirlik için PostgreSQL'in kendi çoğaltması (ör. yönetilen bir hizmetin yedekli kurulumu) gerekir. Çok sayıda süreçte (onlarca) `LISTEN/NOTIFY` ve saniyelik taramalar ölçülmeli. Bu oturumda en çok iki süreç denendi.
4. **Terk talebi bağlantıya bakar.** Sekmesi açık ama oynamayan bir rakip "kaybolmuş" sayılmaz; böyle bir oyuncunun süresi saatle biter.
5. **Sürüm öncesi doğrulamalar.**
   - Yedekten geri yükleme: **yapıldı** (`scripts/db-backup.sh`, `scripts/db-restore.sh`, `tests/server/ops.test.ts`). Gerçek sunucuda bir kez de elle denenmeli: [docs/release-checklist.md](release-checklist.md).
   - Hata izleme: **yapıldı** (`ERROR_WEBHOOK_URL` / `SENTRY_DSN`; yalnızca maç kimliği, hata kodu ve dosya:satır). Gerçek bir Sentry projesine bağlanıp denenmesi gerekir.
   - **Gerçek ağda iki oyunculu test:** iki ayrı makine, HTTPS/WSS ve mobil ağ. Bu oturumda yapılamaz; adımlar [docs/release-checklist.md](release-checklist.md) içindedir.
6. Oyuncu hesapları, oyun arşivi, puanlı oyun (MMR) ve izleyici modu tamamlandı.
7. Yalnızca **sıralı** çevrimiçi sonuçlar sunucunun kaydından profile ve oyun puanına yazılır (`docs/progression.md`). Arkadaşla oynanan puansız maçlar profil istatistiklerine yazılmaz.
