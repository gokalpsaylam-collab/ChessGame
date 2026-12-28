# İlerleme: modlar, puanlar, MMR, koleksiyon ve başarımlar (ChessGame v2)

Bu belge oyunun ilerleme sistemini anlatır. Tüm sayılar tek yerde, `src/core/balance.ts` dosyasındadır. İstemci de sunucu da bu dosyayı kullanır; bir değeri değiştirince onu gösteren ve kontrol eden her yer onu izler.

## Klasik başlangıç

- Yeni profil ad, medeniyet ve isteğe bağlı avatar ister. Medeniyet bu profilde kalır.
- İlk maç klasik tahta ve klasik salonda, oyuncunun seçtiği başlangıç taş setiyle oynanır. Hazır ekranı ilk dersi (kısa rok), tekli oyunu ve özelleştirmeyi önerir.
- **Başlangıç taş setleri** (`STARTER_SETS` / `src/board/pieceArt.ts`; MMR istemez). Fildişi ve Abanoz ile Kesme Taş ilk günden seçilebilir; Saray Mührü **5. oyuncu seviyesinde** (500 oyun puanı) açılır (`STARTER_SET_LEVELS`, `src/core/balance.ts`):
  - **Fildişi ve Abanoz** (`ivory-ebony`, varsayılan): yuvarlak klasik hatlar, sade yüzeyler, belirgin dış çizgi, boyunda tek altın halka.
  - **Saray Mührü** (`palace-seal`, 5. seviye): gravür çizgileri, belirgin at yelesi, kalede taş örgüsü, koyu taşlarda altın kontur.
  - **Kesme Taş** (`cut-stone`): köşeli gövdeler, basamaklı kaideler, pirinç renkli geometrik kakmalar.
  - Seçici, hazır ekranında profil kartının altındadır (radyo grubu, ok tuşlarıyla gezilir; kilitli Saray Mührü atlanır, dokunulursa neden seçilemediği yazılır). 5. seviyeye ulaşılan maç/ders sonucunda "Palace Seal pieces unlocked" satırı görünür; Koleksiyon'da kart "Level 5" koşuluyla kilitlidir ve yalnızca önizlenir. Dokunulan set hemen profile kaydedilir; sonra Görünümü Özelleştir → "Başlangıç taş setleri" grubundan değiştirilebilir. Taş değişimi tahta ve salona dokunmaz.
  - Görseller `art/starter-sets/*.webp` referans panolarından `scripts/build-starter-pieces.py` ile kesilir: 6 rol × 2 renk × 3 set = 36 saydam görsel (384 px tuval, ortak taban çizgisi 355 px, rol başına sabit yükseklik), ayrıca 96 px mini ve 256 px büst sürümleri.
  - Eski profillerde geçerli bir set korunur; seti olmayan (veya eski "classic") profiller Fildişi ve Abanoz alır. Çevrimiçi VS'de her oyuncu kendi setini görür.
- **Koleksiyon** sekmesinde üç bağımsız seçim vardır: tahta, salon, taşlar (`src/profile/looks.ts`). Tahta, Salon, Taşlar ve Menü Teması kapalı başlıklardır; her biri seçili olanı resmi ve adıyla gösterir, basınca seçenekleri altında açılır ve öncekini kapatır. Açık bir karta tek tıklama onu seçer, kilitli karta tıklama yalnızca önizler.
  - **Medeniyet öğeleri medeniyetine aittir:** oyuncu ücretsiz öğeleri ve yalnızca oynadığı medeniyetin tahta/salon/taş setini görür (`visibleChoices`). Rome oynayan biri Egypt'in salonlarını veya tahtasını göremez ve kaydedemez. Medeniyet profil oluşturulurken seçilir; sonra yalnızca mağazadaki Medeniyet Değişikliği paketiyle değişir (`docs/online.md` → "Mağaza").
  - Klasik tahta/salon, Fildişi ve Abanoz ile Kesme Taş her zaman açıktır; Saray Mührü 5. seviyede açılır. Paylaşılan "Stone & Walnut" tahtası da ücretsizdir.
  - Kilitli öğe önizlenebilir; kart koşulu (gereken en yüksek MMR), oyuncunun değerini ve ilerleme çubuğunu gösterir. Önizleme seçimi veya sonraki maçı değiştirmez ("Back to my selection" ile çıkılır).
  - Seçilen taş seti iki tarafa da giydirilir; beyaz ve siyah görseller ayrıdır, altı taş türü küçük ekranda da ayırt edilir (390 px testi).
  - Görünüm kuralları asla değiştirmez. Saklanan görünüm her yüklemede doğrulanır: kilitli, bilinmeyen veya başka medeniyete ait öğe klasiğe (taşlarda Fildişi ve Abanoz'a) döner.
- Medeniyet plakası artık yalnızca kimliği (sancak, avatar, savaş narası) değiştirir; tahta/salon/taşa dokunmaz.

## Üç puan türü

| Tür | Nereden | Nerede saklanır |
| --- | --- | --- |
| **Oyun puanı** | Mod hedefleri (aşağıdaki tablo). Mod başına ayrı tutulur (Tutorial / Single / VS); seviye toplamdan gelir. | `profile.progress.points` |
| **Başarım puanı** | Her başarım veya kademe bir kez verir; her kayıt başarıma bağlıdır. | `profile.progress.awards[]` (`achievementId`, `tier`, `points`, `at`) |
| **MMR** | Yalnızca sunucunun doğruladığı sıralı maçlar. Güncel ve en yüksek değer tutulur. | Sunucu: `players.mmr`, `peak_mmr`, `rated_games`; istemcide yansıması `progress.rating` |

Ödül satırları türü adlandırır: "Lesson complete · +20 game points", "First Castle achievement · +10 achievement points", "MMR (ranked) · 1020 (+20)". Aynı anda çok başarım gelirse en büyük ikisi adıyla, kalanı "N more achievements" satırıyla gösterilir (tamamı Başarımlar sekmesindedir).

### Oyun puanı tablosu (`GAME_POINTS`)

| Mod | Galibiyet | Beraberlik | Yenilgi | Not |
| --- | --- | --- | --- | --- |
| Ders (ilk tamamlama) | 20 | – | – | Ders başına bir kez; tekrar oynanabilir, puan vermez. |
| Single – Kolay | 10 | 4 | 1 | Mat ile kazanınca +5. Oyuncu 5 hamleden az oynadıysa puan yok. |
| Single – Normal | 20 | 8 | 2 | |
| Single – Zor | 35 | 14 | 3 | |
| VS – aynı cihaz | 6 | 4 | 2 | Yalnızca profil tarafına; 10 hamleden kısa maç puansız; MMR yok. |
| VS – sıralı çevrimiçi | 30 | 15 | 8 | Sunucunun son kaydından. |

Seviye: L. seviye 25·(L−1)·L toplam oyun puanı ister (50, 150, 300, 500 …). Eski profillerin XP'si Single puanına (xp/2) çevrilir; seviyeler aynen korunur.

**Gerekçe:** Ders 20 puan, yeni oyuncuyu ilk dakikada 1. seviye eşiğinin yarısına getirir; altı dersin tamamı (120) 2. seviyeyi geçirir. Single puanı zorlukla artar ama yenilgi de 1–3 puan verir, böylece öğrenen oyuncu boşa oynamaz. Asgari hamle sayısı hızlı yeniden başlatmayla puan toplamayı engeller. Aynı cihazdaki VS düşük tutuldu çünkü iki tarafı aynı kişi oynayabilir. Sıralı maç en yüksek puanı verir çünkü sonucu sunucu doğrular.

## MMR (sıralı maçlar)

- Elo, sunucuda (`server/matchService.ts`, `rateMatch`). Başlangıç 1000, taban 100. İlk 10 maçta K=40, sonra K=24.
- Puanlama, maçı bitiren işlemin içinde yapılır; iki oyuncunun satırı `FOR UPDATE` ile kilitlenir, iki taraf aynı anda ve tutarlı güncellenir. Maç kaydı her iki tarafın önce/sonra değerini (`matches.rating`) saklar.
- Sonuç kuralları:
  - **İki taraf da hamle yapmadan biten maç** (2 yarım hamleden az): iptal, MMR değişmez, ödül yok.
  - **Terk (resign):** iki taraf da oynadıysa puanlanır.
  - **Süre bitmesi:** puanlanır; karşı tarafın mat materyali yoksa beraberlik.
  - **Bağlantı kopması:** saat işlemeye devam eder; yeniden bağlanan oyuncu maça döner; süresi biterse süre kaybı (puanlı).
  - **Beraberlik:** puanlanır.
  - **Arkadaş maçı (davet):** puansız, ödül yok. Sıralı kuyruktan gelen maçın rövanşı da sıralıdır.
  - **Aynı cihazda VS / tekli oyunda vazgeçme:** ödül yok.
  - **FEN/PGN ile başlatılan konum oyunu:** ödül yok.
- İstemci ödülü yalnızca sunucunun bitmiş maç görünümünden kurar (`src/progress/matchEvents.ts`). Olay kimliği maç kimliğidir; yenileme, yeniden bağlanma veya tekrar gelen mesaj ödülü ikinci kez vermez.

### Ana menü · Ranked sekmesi

- Sunucu `ratingOf` artık derecenin yanında puanlı karneyi de gönderir: `wins`, `losses`, `draws` (bitmiş, iptal edilmemiş puanlı maçlardan sayılır; toplam = `games`). İstemci bunu `progress.rating.record` olarak saklar.
- Menüde **Rating** (güncel MMR değeri, "MMR" yazmadan), **Wins / Loses / Win Rate** gösterilir; Level ve MMR etiketi yoktur.
- Win Rate, profildeki kuralla aynıdır (`winRatio`): galibiyet ÷ tüm oyunlar (beraberlikler paydadadır), tek ondalık.
- Durumlar ayrıdır: sunucu yanıtı bekleniyor (yükleniyor), sunucuya ulaşılamıyor (kayıt yoksa "ulaşılamıyor" + Yeniden dene; varsa bilinen son kayıt), henüz sıralı maç yok.
- Find Match sıralı kuyruğu açar ve aramayı varsayılan süreyle (5+3) hemen başlatır; sekmeyi açmak eşleştirme başlatmaz.

## Rütbe yolu: çerçeveler ve unvanlar (`RANK_TIERS`)

| Basamak | Koşul | Çerçeve | Unvan |
| --- | --- | --- | --- |
| 1 | Seviye 1 | Demir Halka | Acemi Er |
| 2 | Seviye 10 (2250 oyun puanı) | İmparatorluk Gümüşü | Çırak |
| 3 | 1200 MMR | Titanyum Arma | Taktisyen |
| 4 | 1400 MMR | Antik Altın | Nöbetçi |
| 5 | 1600 MMR | Fatihin Defnesi | Naip |
| 6 | 1800 MMR | Hükümdarın Tacı | Hükümdar |

MMR basamakları ulaşılan en yüksek MMR'ye bakar; sonraki yenilgiler açılmış basamağı kapatmaz. Basamaklar birbirinden bağımsızdır (1200 MMR'ye 10. seviyeden önce ulaşan oyuncu Titanyum Arma'yı takar). Unvan en yüksek açık basamağa kendiliğinden yükselir; oyuncu daha düşüğünü seçtiyse o kalır. Eski seviye kuralıyla açılmış çerçeve ve unvanlar yeni koşul sağlanana kadar kapanır. Yeni cihazda bulut kaydı MMR'den önce gelirse seçim, puan öğrenilene kadar korunur (`ratingPending`). Sunucu, başkalarına gösterdiği unvanı ve çerçeveyi aynı koşullarla denetler (`earnedTitle`, `earnedFrame`).

## MMR ile açılan kozmetikler (`COSMETIC_TIERS`)

| Kademe | Kategori | En yüksek MMR | Öğeler |
| --- | --- | --- | --- |
| 1 | Tahtalar | 1060 | 4 medeniyet tahtası (oyuncu kendi medeniyetininkini görür) |
| 2 | Salonlar | 1120 | 8 medeniyet salonu (medeniyet başına 2) |
| 3 | Taş setleri | 1200 | 4 medeniyet seti |

Eşik en yüksek MMR'ye bakar: sonraki bir yenilgi açılmış öğeyi kapatmaz. Yeni profil 1000'den başlar (1. kademenin altında). Başlangıçta K=40 olduğu için eşit rakibe her galibiyet +20 verir: 3 net galibiyet tahtaları, yaklaşık 6 salonları, yaklaşık 10 taş setlerini açar. Bu, "ilk kozmetik bir oturumda" ve "taş setleri gerçek bir emek" dengesini kurar.

Yeni kategori açılınca menüde bir kez bildirim çıkar ("Unlocked · Civilization boards · Next: halls at 1120"). Seçimler profilde saklanır, yeniden girişte korunur ve sonraki maçta kullanılır.

## Başarımlar (`src/progress/achievements.ts`)

54 başarım, altı aile: Tutorial 14 (8 ders + 6 bulmaca), Single 8, VS 8, Skills 12, Game points 8, Civilization collection 4. İlk dilim (12): Tutorial 3, Single 2, VS 2, Skills 2, Game points 2, Collection 1.

- Koşullar veri olarak yazılır (`metric` ≥ hedef veya bir kümede değer). Var olan bir koşul için yeni hedef eklemek yalnızca katalogda bir kayıt ister.
- Beceri başarımları (rok, geçerken alma, terfi, mat…) yalnızca hamleyi yapan oyuncuya yazılır.
- Bulmaca başarımları (İlk Bulmaca, Bulmaca Çözücü 10/25, Keskin Göz 5/15 hatasız, Üç Hamle Ötesi, Günün Bulmacası 1/10 gün, Her Gün Bir Bulmaca 3/7 gün art arda) yalnızca başarım puanı verir; bulmacalar oyun puanı vermez. Bulmaca sonucu `{ kind: 'puzzle', puzzleId, puzzleKind, clean, daily? }` olayıdır; `daily` günün bulmacası çözüldüğünde yerel takvim gününün numarasıdır. Gün başına bir kez sayılır; dünden devam ederse seri bir artar, bir gün atlanırsa 1'den başlar (`puzzles.dailyStreak`, en iyisi `puzzles.dailyBest`).
- Her hedef ulaşılabilir; birim testi 54 başarımın tamamını gerçek olaylarla tamamlar.
- İşlenen olay kimlikleri saklanır (`progress.processed`), aynı sonuç ikinci kez uygulanmaz.

## Yerelde deneme

**İlk başarım (First Castle):**

1. `npm run dev` ve http://localhost:5173 adresini açın.
2. Bir ad girip **Create profile**'a basın, ardından **First lesson: castling**'i seçin.
3. Şahı e1'den g1'e taşıyın. Sonuç penceresinde "Lesson complete · +20 game points" ve "First Castle achievement · +10 achievement points" görünür. Dersi tekrar oynamak puan vermez.

**İlk kozmetik açılışı (gerçek sıralı maçla):**

1. PostgreSQL'i başlatın ve sunucuyu derlenmiş istemciyle çalıştırın (`docs/online.md`):
   ```bash
   npm run build
   ```
   ```bash
   DATABASE_URL=postgres://chess:chess-dev@localhost:5432/chess_dev npm run server
   ```
2. İki ayrı tarayıcı profilinde (örneğin normal ve gizli pencere) http://localhost:8787 adresini açın ve iki profil oluşturun.
3. İkisinde de **VS → Ranked online**, aynı süre kontrolüyle **Search**. Eşleşen maçta bir taraf kazanınca kazanan 1000 → 1020 olur.
4. Aynı oyuncu üç maç kazanınca en yüksek MMR 1060'a ulaşır; menüde "Civilization boards" bildirimi çıkar ve Koleksiyon'da dört tahta seçilebilir olur.

**Hızlı yol (yalnızca görsel kontrol için):** tarayıcı konsolunda saklanan yansımayı değiştirin; gerçek MMR sunucudadır ve bir sonraki bağlantıda sunucunun değeri geçerli olur:

```js
const k = 'chess-civilizations.profile.v1'; const p = JSON.parse(localStorage.getItem(k)); p.progress.rating = { mmr: 1060, peak: 1060, games: 3 }; localStorage.setItem(k, JSON.stringify(p)); location.reload();
```
