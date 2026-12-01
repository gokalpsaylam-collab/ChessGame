# Chess Game – 2D Civilizations

Medeniyet temalı, yapay zekâya karşı oynanan satranç oyunu (v1.1). Arayüz sinematik, koyu metalik, 2.5D bir strateji oyunu estetiğindedir; tüm arayüz metinleri İngilizcedir.
Türk, Japon, Mısır ve Roma medeniyetleri yalnızca görsel farklılık sağlar; kurallar ve güç dengesi herkes için aynıdır.

## Teknoloji

| Katman | Seçim | Lisans |
|---|---|---|
| Dil / derleme | TypeScript + Vite (tarayıcıda çalışır, düşük sistem gereksinimi) | MIT / Apache-2.0 |
| Satranç kuralları | [chess.js](https://github.com/jhlywa/chess.js) 1.4.0 + kendi beraberlik katmanımız | BSD-2-Clause |
| Yapay zekâ | [Stockfish 19](https://github.com/nmrugg/stockfish.js) (lite, tek iş parçacıklı WASM, Web Worker içinde) | GPL-3.0 |
| Yedek yapay zekâ | Yerleşik alfa-beta araması (Stockfish yüklenemezse) | proje lisansı |

Stockfish GPL-3.0 olduğu için proje de **GPL-3.0-or-later** ile lisanslanmıştır (bkz. `LICENSE`).

## Görsel tasarım sistemi (v1.1)

- **Materyaller:** obsidyen/antrasit paneller, fırçalanmış çelik, cilalı gümüş ve kontrollü altın kenarlar; tüm yüzeylerde ince film grenı ve vinyet. Renkler, materyaller, gölgeler ve hareket süreleri `src/styles.css` başındaki `:root` değişkenlerinde tanımlıdır.
- **Tipografi:** Cinzel (başlıklar), Barlow Condensed (arayüz etiketleri), Barlow (gövde metni). Google Fonts'tan yüklenir; erişilemezse sistem yazı tiplerine düşer.
- **Bileşenler:** pahlı metal butonlar (`primary` altın, `secondary` çelik, `ghost` obsidyen), altın köşeli paneller, süslemeli başlıklar, madalyon portreler, metal anahtar/kaydırıcılar. Hepsi `src/ui/UIManager.ts` içindeki küçük bileşen yardımcılarından üretilir.
- **İkonlar:** `src/ui/icons.ts` – 24px ızgara, tek çizgi kalınlığı, `currentColor`.
- **2.5D tahta:** tahta perspektifle eğik bir metal levhadır (kalınlık kenarı ve temas gölgesiyle). Taşlar kaide üzerinde kameraya dönük dik madalyonlardır; taşa tıklamak kendi karesini seçer.
- **Animasyonlar:** ekran geçişleri, sıralı giriş, buton parlaması, taş zıplaması, alınan taşın çözülmesi, terfi parlaması, sinematik sonuç ekranı (letterbox + ışık huzmeleri) ve arka planda kıvılcımlar. Ayarlardaki "Animations" anahtarı ve `prefers-reduced-motion` hepsini kapatır.
- **Dil:** arayüz İngilizce sabittir; i18n katmanı (`src/i18n/`) ileride başka diller için korunmuştur.

## Kurulum ve çalıştırma

Gereksinim: Node.js 20 veya üstü.

```bash
npm install
```

`npm install`, Stockfish dosyalarını otomatik olarak `public/engine/` klasörüne kopyalar.

Geliştirme sunucusunu başlatmak için (http://localhost:5173):

```bash
npm run dev
```

Üretim derlemesi `dist/` klasörüne yazılır. Bu klasör herhangi bir statik sunucuda çalışır:

```bash
npm run build
```

Derlemeyi yerelde önizlemek için:

```bash
npm run preview
```

## Testler

Birim testleri (kurallar ve yapay zekâ):

```bash
npm test
```

Uçtan uca tarayıcı testi. Önce `npm run build` çalıştırılmalıdır; test Playwright ve Chromium gerektirir:

```bash
npm run test:e2e
```

Ekran görüntüleri `test-results/` klasörüne kaydedilir.

### Son test sonuçları

- **Birim testleri: 30/30 başarılı**
  - Kurallar: başlangıç dizilişi, geçersiz hamlelerin reddedilmesi, sıra sistemi, taş alma, açmazdaki taş, şah tehdidi, kısa/uzun rok (şahtan, şahın içinden veya şaha rok yasağı; şah oynadıktan sonra hakkın kaybı), geçerken alma (yalnızca hemen ardından), dört taşa terfi, şah mat, pat, yetersiz materyal (K-K, K+F-K, K+A-K), üç konum tekrarı ve 50 hamle kuralı (yalnızca talep ile), beş konum tekrarı ve 75 hamle kuralı (otomatik), şah matın 75 hamle kuralına önceliği, 25 rastgele tam oyunda kararlılık.
  - Yapay zekâ: üç zorluk seviyesinde açılış, orta oyun, oyun sonu ve şah altındaki pozisyonlarda yalnızca geçerli hamle üretme; Zor ve Normal seviyede 1 hamlede matı bulma; Zor seviyede korumasız veziri alma; yedek yapay zekâ testleri.
- **Uçtan uca testler: 24/24 başarılı.** Menü, ayarlar (4 seçenek), hazırlık ekranı, 32 taş, A–H/1–8 koordinatları, geçerli hamle göstergeleri, geçersiz hamlenin reddi, son hamle vurgusu, yapay zekânın cevap vermesi (Stockfish), siyah seçildiğinde tahtanın çevrilmesi, aynı medeniyette çerçeve ayrımı, yapay zekâ düşünürken arayüzün donmaması (en uzun kare aralığı 200 ms'nin altında), terfi penceresi, terfi ile mat sonrası zafer ekranı, Tekrar Oyna, mobil görünümde yatay taşma olmaması, İngilizce arayüz, gerçek PNG eklendiğinde kod değişikliği olmadan kullanılması, sayfa hatası olmaması.

## Karakter görselleri

Görselleri aşağıdaki yapıya bırakmak yeterlidir; **kod değişikliği gerekmez**:

```
public/assets/
  civilizations/
    turkish/   king.png queen.png bishop.png knight.png rook.png pawn.png
    japanese/  …
    egyptian/  …
    roman/     …
  boards/default_board.png   (isteğe bağlı; yoksa CSS ile çizilen tahta kullanılır)
  sounds/                    (isteğe bağlı: select, move, capture, check, victory, defeat, draw, music – .mp3/.ogg/.wav)
  ui/ backgrounds/ icons/
```

- Desteklenen formatlar `.png` (öncelikli) ve `.webp`'dir. Önerilen boyut 512×512, kare ve tercihen şeffaf arka planlıdır.
- Görseller yeniden işlenmez. Daire çerçeve içinde gösterilir: beyaz taraf gümüş, siyah taraf antrasit/altın çerçeve alır ve köşede küçük bir rol rozeti (K, Q, B, N, R, P) bulunur.
- Bir görsel eksikse, o medeniyetin renk paletiyle çizilmiş geçici bir yer tutucu portre gösterilir.
- Ses dosyası yoksa efektler Web Audio ile üretilir. Müzik yalnızca `sounds/music.*` dosyası varsa çalar.

## Mimari

```
src/
  core/ChessEngine.ts            Chess Engine – kurallar (arayüzden bağımsız, birim testli)
  ai/AIController.ts             AI Controller – Stockfish Worker, zorluk profilleri, yedek motor
  ai/simpleSearch.ts             Yedek alfa-beta araması
  ai/fallback.worker.ts          Yedek aramanın Worker'ı
  game/GameManager.ts            Game Manager – sıra, hamleler, beraberlik talepleri, sonuç
  board/BoardController.ts       Board Controller – 8x8 tahta, koordinatlar, yön, vurgular, tıklama
  board/PieceController.ts       Piece Controller – portre taşlar, kayma/alma/terfi animasyonları
  civ/CivilizationManager.ts     Civilization Manager – 4 medeniyet (yalnızca görsel veri)
  assets/AssetManager.ts         Asset Manager – görsel/ses çözümleme ve yer tutucular
  assets/placeholderPortrait.ts  Geçici portre üreticisi
  ui/UIManager.ts                UI Manager – ekranlar ve pencereler
  audio/AudioManager.ts          Audio Manager
  settings/SettingsManager.ts    Settings Manager (localStorage)
  i18n/                          Türkçe / İngilizce metinler
```

- Medeniyet seçimi yalnızca portreleri ve renkleri etkiler; `ChessEngine` medeniyetten habersizdir.
- Tahta teması (`BoardTheme`) modülerdir. İleride medeniyete özgü tahtalar `assets/boards/<tema>_board.png` ile eklenebilir.

### Zorluk seviyeleri

| Seviye | Stockfish ayarı |
|---|---|
| Kolay | Skill Level 0, derinlik 2 |
| Normal | Skill Level 8, derinlik 8 |
| Zor | Skill Level 20, hamle başına 1,2 sn |

### Beraberlik kuralları

- Üç konum tekrarı veya 50 hamle kuralı oluştuğunda oyuncu kenar paneldeki "Beraberlik talep et" düğmesini kullanabilir. Yapay zekâ ise yalnızca kendini kötü durumda gördüğünde beraberlik talep eder.
- Beş konum tekrarı, 75 hamle kuralı, pat ve yetersiz materyal oyunu otomatik olarak bitirir.

## Kapsam dışı (v1)

Online veya yerel çok oyunculu mod, hesap/sunucu, ELO, mağaza, özel yetenekler, savaş animasyonları ve 3D bilerek eklenmemiştir. "Çıkış" düğmesi yalnızca masaüstü (Electron vb.) kabuğunda görünür; tarayıcıda gizlidir.
