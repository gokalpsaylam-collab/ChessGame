# Chess Game – 2D Civilizations

Medeniyet temalı, yapay zekâya karşı oynanan satranç oyunu (v1.1). Arayüz sinematik, koyu metalik, 2.5D bir strateji oyunu estetiğindedir; tüm arayüz metinleri İngilizcedir.
Türk, Japon, Mısır ve Roma medeniyetleri yalnızca görsel farklılık sağlar; kurallar ve güç dengesi herkes için aynıdır.


**Unity sürümü:** oyunun Unity (C#) ile yeniden yazılmış hâli `unity/ChessCivilizations` klasöründedir. Açma talimatı ve farklar için `unity/README.md`.

## Teknoloji

| Katman | Seçim | Lisans |
|---|---|---|
| Dil / derleme | TypeScript + Vite (tarayıcıda çalışır, düşük sistem gereksinimi) | MIT / Apache-2.0 |
| Satranç kuralları | [chess.js](https://github.com/jhlywa/chess.js) 1.4.0 + kendi beraberlik katmanımız | BSD-2-Clause |
| Yapay zekâ | [Stockfish 19](https://github.com/nmrugg/stockfish.js) (lite, tek iş parçacıklı WASM, Web Worker içinde) | GPL-3.0 |
| Yedek yapay zekâ | Yerleşik alfa-beta araması (Stockfish yüklenemezse) | proje lisansı |

Stockfish GPL-3.0 olduğu için proje de **GPL-3.0-or-later** ile lisanslanmıştır (bkz. `LICENSE`).

## Görsel tasarım sistemi (v1.2)

- **Temel materyaller:** Antique Gold, Imperial Silver, Titanium, Gunmetal ve Obsidian. Hepsi `src/styles.css` başındaki `:root` tokenlarıdır. Siyah tonlar açıldı; en derin yüzey bile saf siyah değil, obsidyendir.
- **Altın kullanımı:** yalnızca ana eylemler (Play, Begin Battle, Play Again, Yes) ile seçim durumlarında kullanılır: seçili kart, seçenek ve taş, geçerli hamleler, açık anahtarlar, kaydırıcı dolgusu ve odak halkası. Süsler, çizgiler ve ikonlar Titanium/Imperial Silver'dır. Sıra göstergesi gümüştür.
- **Yüzeyler:**
  - Gunmetal metal paneller ve butonlar: fırçalanmış ve mat.
  - Taş tabletler: hazırlık seçenekleri, ayarlar, yan panel.
  - Ceviz ahşap: tahta çerçevesi, hamle geçmişi.
  - Damarlı mermer: açık kareler beyaz, koyu kareler gri mermer.
- **Derinlik:** paneller ve plakalar katmanlı gölge (temas, yakın, ortam), bevel ve emboss iç gölgeleri ile ince bir titanyum kenar yansıması taşır. Parlak ve plastik görünüm yoktur; parlama efektleri kısıktır.
- **Tipografi:** başlıklar anıtsal Cinzel, etiketler Barlow Condensed, açıklamalar normal büyük/küçük harfle okunur Barlow'dur.
- **Bileşenler:** pahlı metal butonlar (`primary` eskitilmiş altın, `secondary` gunmetal, `ghost` koyu gunmetal), titanyum köşeli paneller, süslemeli başlıklar, madalyon portreler, metal anahtar/kaydırıcılar. Hepsi `src/ui/UIManager.ts` içindeki küçük bileşen yardımcılarından üretilir.
- **İkonlar:** `src/ui/icons.ts` – 24px ızgara, tek çizgi kalınlığı, `currentColor`.
- **Maç ekranı (medeniyete göre, referans ızgarası):** dört medeniyet aynı şablonu kullanır; tema değişince yalnızca renkler ve görseller değişir.
  - **Ölçek:** masaüstünde (en az 1000 px genişlik, yatay ekran) ekran 1672 × 941'lik referans tuvaline göre kurulur ve tek bir birimle (`--u = min(100vw/1672, 100dvh/941)`) orantılı büyür/küçülür; eksenler ayrı esnetilmez. Tahta çerçevesi 490,70 (690²), kareler 628², sancaklar 175–430 ve 1242–1497 (çubuk y 66, saçak ucu y 760), alt panel 52,786 (1568 × 110), başlık ve ayarlar/menü düğmeleri üstte. Dar ekranda ve dikey tablette sancaklar tahtanın üstünde ve altında şerit olur, alt panel ekranda kalacak şekilde tahta küçülür.
  - **Ev sahibi:** oyundaki ev sahibi profilin oyuncusudur (yapay zekâya karşı oynayan insan), hangi renkle oynarsa oynasın. Pelerinler, alt panel, metal tonları ve hamle vurguları ev sahibinin medeniyetini izler (`data-mtheme`). Tahta profilde seçili tahtadır. Her sancak kendi medeniyetinin paletini korur; farklı medeniyetlerle oynanınca rakibin kimliği değişmez.
  - **Sancak sütunu:** medeniyet sembolü (`civilizations/<civ>/symbol.webp`), oval portre (defne halkası `ui/match/laurel-ring.webp`), isim, "Medeniyet · Taraf", gerçek rütbe nişanı ve adı (oyuncu: profilden; yapay zekâ: zorluğa göre), V ucunda mühür. Uzun isimlerde yazı küçülür, sığmazsa üç noktayla kesilir. Sancak kumaşı `banner-plain.webp`, CSS `border-image` ile dokuz parçalı çizilir. Küçük bayrak (`banner-cloth.webp`) kendi çubuğunda, büyük sancağın çubuk uçlarından uzakta asılır. Yapay zekânın portresi kendi taş setinin şah büstüdür (yapay zekâya avatar seçilmez).
  - **Pelerinler:** arka plan dört katmandır: koyu dumanlı salon (`public/assets/ui/match/backdrop-base.webp`, herkes için aynı) → eski, ağır savaşçı pelerininin iki parçası (`cloak-left-<ton>.webp`, `cloak-right-<ton>.webp`, saydam) → sis (CSS) → oyun arayüzü. Pelerin, onaylı Mısır referansından (`art/match-reference/egyptian.webp`) yalnızca kumaş olarak kesilmiştir: sancak, bayrak, çubuk ve düğmeler maskelenip altları kumaşla doldurulur, iki büyük parça dışındaki kırıntılar atılır. Tek bir kıvrım/aydınlık katmanı her medeniyet için düşük doygunluklu bir renk haritasıyla boyanır, yani biçim, konum ve ölçek bütün temalarda aynıdır: Japonya solmuş koyu lacivert (`navy`), Roma kömür siyahı ve kül grisi (`charcoal`), Türkler solmuş koyu bordo (`crimson`), Mısır solmuş koyu petrol mavisi (`teal`). Parçalar referans ızgarasının birimiyle (`--u`) yerleşir (sol parça x −300…500, sağ parça 1172…1972, üst −200; 800 × 976), sancakların arkasında kalır, esnetilmez; ızgara dışında karanlığa karışır. Tıklamayı engellemez. Üretim: `python3 scripts/build-match-cloaks.py` (numpy, scipy, opencv-python-headless, pillow; Unity için birleşik `match-backdrop-<ton>.png` dosyalarını da yazar) ve zemin için `node scripts/build-match-backdrop.mjs out.png`.
  - **Alt panel:** hamle geçmişi (sıra, şah, mat ve beraberlik durumu başlık satırında), alınan taşlar, Undo / Redo / Hint / Flip board. Panelin boyu sabittir; hamle listesi içeride kayar, alınan taşlar araçlara taşmaz. Undo / Hint / Flip board tek bir bileşendir (`toolButton` → `src/ui/window.ts`, stil `.tool-btn` → `src/styles.css` v15): panele oyulmuş koyu yuvalar. Katmanlar: ince eskitilmiş metal kontur, panelin kendi rengi, üzerine `overlay` ile bindirilen metinsiz taş/metal dokusu (`public/assets/ui/match/tool-grain.webp`, `scripts/build-tool-grain.mjs` ile üretilir), üst ve yanlarda iç gölge, alt iç kenarda ince metal ışık, içeride soluk ikinci çizgi. Referans ızgarasında 136 × 59, aralık 13; dört araç x 1016–1599, y 812–871 (hamle geçmişi sütunu 640 birim). İkonlar ayrı SVG'dir (`toolIcon` → `src/ui/icons.ts`: kıvrık ok, ampul, karşılıklı dönüş okları), metal geçişi temanın `--metal-hi / --metal / --metal-lo` renklerinden alınır; Roma'da gümüş, diğerlerinde eskitilmiş altın. Köşeler Roma'da kırık (`corner-shape: bevel`, desteklemeyen tarayıcılarda yuvarlatılmış), diğerlerinde yumuşatılmış. Durumlar: üzerine gelince kenar ve yazı hafif aydınlanır (büyüme/kalkma yok), basılıyken oyuk derinleşir, Flip açıkken yuvada hafif metal ışıltı, klavye odağında temanın metal renginde halka, devre dışıyken mat görünüm ve gerçek `disabled`.
  - **Yazı tipleri:** Cinzel (başlık, isim, rütbe, düğmeler) ve Cormorant (hamle listesi, yardımcı metinler, koordinatlar; italik 400/500 dahil), Google Fonts üzerinden, SIL Open Font License; ikisi de Türkçe karakterleri destekler. Bütün yazılar gerçek metindir ve dil sistemine bağlıdır.
  - **Referanslar:** `art/match-reference/<civ>.webp` (1672 × 941). Görseller yalnızca tasarım ve tahta kesimi için kullanılır; ekran bir arka plan resmi değildir, tahta, taşlar ve kontroller gerçek bileşenlerdir.
  - **Test:** `tests/e2e/layout.mjs` dört temada aynı sınırları, sancak sütununda çakışma olmadığını, bayrakların sancaklara değmediğini, karışık medeniyet kimliğini, uzun isimleri, dolu hamle geçmişini, çevirmeyi, ayarlara gidip dönünce oyunun sürdüğünü, klavye odağını ve 1280/1024/768/390 genişlikleri sınar.
- **Maç ekranı (v4, ilk düzen):**
  - **Düzen:** solda tahta, üstünde rakibin, altında oyuncunun şeridi; sağda 300 piksellik maç paneli. Tahta her zaman karedir ve boyutu ekranın kullanılabilir genişlik ve yüksekliğinden hesaplanır. 900 pikselin altında panel tahtanın altına iner.
  - **Tahta:** perspektifsiz, üstten görünen 2D. Fildişi ve antrasit kareler, ince ceviz çerçeve, a–h / 1–8 koordinatları. **Flip board** ile çevrilebilir; koordinatlar, tıklamalar ve şeritler birlikte döner.
  - **Taşlar (medeniyet karakterleri):** `public/assets/pieces/<civ>/<white|black>/<king|queen|bishop|knight|rook|pawn>.webp`. Toplam 48 dosya; her biri 384×384, şeffaf arka planlı. Alınan taşlar için 96 piksellik kopyalar `mini/` klasöründedir.
    - Kaynak: elle hazırlanmış, şeffaf arka planlı 48 figür (`art/pieces-source/<civ>/<side>/<role>.webp`, 1254 px kaynaklardan kırpılmış, q95).
    - İçe aktarma: `python3 -I scripts/piece-import/import.py <klasör>`. Klasörde `<civ>/<white|black>/<role>.png` beklenir; turkish, japan, rome ve egypt adları oyundaki kimliklere çevrilir. Betik küçük kırıntıları temizler, figürü kırpar, kaynağı saklar ve oyun dosyalarını üretir: 384 px tuval, 96 px mini ve 256 px büst.
    - Okunabilirlik stili (`scripts/piece-import/style.py`): açık takım mat fildişi ve kemik tonlarında, koyu takım kömür ve koyu bronzda; altın küçük bronz süslemelere indirilir, parlak vurgular bastırılır; yüksek amblemli kaideler ince bir diske indirilir. Ölçek görünen figüre göre: ana taşlar karenin %84'ü, piyonlar %71'i, genişlik en fazla %90; tüm figürlerin tabanı karenin %92,5'inde. İnce kontur (açık takım), düşük yoğunluklu açık kenar (koyu takım) ve kısa temas gölgesi ekran boyutunda CSS ile çizilir.
    - Saklanan kaynaklardan yeniden üretmek için: `python3 -I scripts/piece-import/import.py art/pieces-source`.
    - Eski otomatik pafta kesimi (`scripts/piece-cutout`, `art/piece-sheets`) yalnızca yedek olarak duruyor; çalıştırılırsa yeni figürlerin üzerine yazar.
    - Görsel seçimi medeniyet + renk + rol ile yapılır (`pieceAsset`, `src/board/pieceArt.ts`; motor harfleri k/q/b/n/r/p → king/queen/bishop/knight/rook/pawn). Konumlar her zaman motordan gelir. Beyaz taşlar beyaz oyuncunun, siyah taşlar siyah oyuncunun medeniyetinden seçilir.
    - Tahtada her karakter kendi karesinde oranı korunarak durur. Tahta çevrilince karakterler dönmez. Siyah taşlarda koyu karede okunurluk için hafif açık kontur vardır. Görseller tıklamayı engellemez.
    - Kare üzerine gelince rol ve karakter adı görünür (ör. "Knight · Roman Cavalry"). Kareler ayrıca erişilebilir ad taşır (ör. "g8, Black Knight · Steppe Horse Archer").
    - Terfi penceresi ve alınan taşlar paneli oyuncunun medeniyet ve rengindeki görselleri kullanır.
    - Maç başlarken iki aktif set önceden yüklenir. Eksik bir dosya konsola bir kez bildirilir ve yerine rolü ile tarafı belli olan SVG siluet gösterilir.
    - Üretim: `python3 -I scripts/piece-cutout/cutout.py` (OpenCV). Karakter kutuları, zemin ve kaide çizgileri `scripts/piece-cutout/boxes.py` içindedir. `contact.py` tüm taşları açık ve koyu karelerde gösteren kontrol sayfası üretir.
    - Ayırma iki geçişli grabCut ile yapılır. Paftanın bulanık arka planı ile keskin figür arasındaki detay farkından, arka plan ve zemin renklerinden ve kaidenin simetrisinden yararlanılır.
  - **Maç araçları (v7):**
    - **Take back:** oyuncunun son hamlesini ve yapay zekânın cevabını geri alır. İstatistikler yalnızca biten maçlardan hesaplandığı için etkilenmez.
    - **Redo:** geri alınan hamleleri kayıttan yeniden oynar; yapay zekânın kayıtlı cevabını kullanır, yeni arama yapmaz. Geri aldıktan sonra farklı bir hamle oynanınca devre dışı kalır.
    - **Hint:** Stockfish tam güçte kısa bir arama yapar ve önerilen hamleyi tahtada yeşil kareyle gösterir. Tahtanın üst çerçevesinde hamlenin ne sağladığını anlatan kısa bir cümle çıkar (öncelik: şah çekmek, taş almak, rakip taşa yeni saldırı; hiçbiri yoksa yalnızca hamle). Gerekçe gerçek konumun bir kopyasından okunur (`src/core/explain.ts`), metin arayüz dilindedir (`src/i18n/explainText.ts`). Konum değişince temizlenir.
    - **Geçersiz hamle gerekçesi:** reddedilen hamlede aynı yerde 3 saniyelik kısa bir açıklama çıkar. Öncelik şahın güvenliğidir (açmazdaki taş, karşılanmayan şah, şahın tehdit altındaki kareye gitmesi), sonra yasak rok (hak yok, arada taş, şah altında, tehdit altındaki kareden geçme veya kareye inme), sonra taşın o kareye gidememesi. Tahta değişmez; ardından geçerli hamle oynanabilir.
    - **Hamle geçmişini inceleme:** geçmişteki bir hamleye tıklamak o hamleden sonraki konumu gösterir. İnceleme sırasında hamle yapılamaz, kayıt değişmez; Back / Next / Resume araçları ve Escape ile maça dönülür.
    - **Sürükle-bırak:** fare, kalem ve dokunmatik ile çalışır; tıklayarak oynama da devam eder.
    - **Klavye:** tahtaya odaklanınca ok tuşları imleci taşır, Enter/Space taşı seçer ve oynar, Escape seçimi kaldırır. Seçili kare ekran okuyucuya bildirilir.
    - **Copy PGN:** maç menüsünden oyunu başlıklarıyla birlikte panoya kopyalar.
    - **Rakip adları:** medeniyete ve zorluğa göre (ör. "Marcus the Recruit", "Shogun Nobunaga", "Pharaoh Ramesses").
    - **Rövanş:** sonuç ekranında taraf değiştirerek yeniden oynama.
  - **Görsel (v7):** kumlu açık kareler ve hafif taş dokusu, fildişi taşlarda ince kontur, taş altı gölgesi, belirgin son hamle çerçevesi, hamlede yükselme, taş almada sönümlenme, şahta nabız, çerçeve köşelerinde iki tarafın amblemi, maç arkasında bulanık salon.
  - **Görsel düzen (v12):** maç hazırlığında liste madalyonları medeniyet amblemini gösterir, üstte iki şah karşı karşıya durur (tek "VS"); ekran 1366×768'e sığar. Seçili kare net bir sıcak ton ve halkayla, son hamle nötr bir tonla gösterilir; altın yalnızca seçim ve ana eylemdedir. Maç panelinde alınan taşlar büyük, altında tahtadaki malzeme dengesi çubuğu vardır; telefonda hamle listesi katlanır ve başlıkta son hamleyi gösterir. Oyuncu şeritlerinde iki isim aynı yazı tipindedir. Yeni profil kendi medeniyetinin salonu ve tahtasıyla başlar. Yazı tipleri üçe indi (Cinzel, Cormorant, Barlow); ikincil butonlar büyük harf kullanmaz. Şah çekilince şah kısa bir sarsılır; zaferde kazanan şahın üzerinden ışık geçer.
  - **Portreler kaldırıldı:** maç hazırlığı listesi, oyuncu şeritleri ve sonuç ekranı artık taş setinden alınan büstleri ve şah figürünü kullanır (`assets/pieces/<civ>/<side>/bust/<role>.webp`). Hazırlık ekranında iki şah karşı karşıya durur; ana menüdeki medeniyet kartında şah figürü vardır.
  - **Geri bildirim:** her durumun ayrı bir biçimi vardır:
    - Seçili kare: çerçeve.
    - Yasal hamle: nokta.
    - Alınabilecek taş: halka.
    - Son hamle: hafif ton ve köşe işareti.
    - Şah: kırmızı, taralı kare.
    - Oynanabilir taşın üzerine gelme: ince çerçeve.
  - **Maç paneli:**
    - Durum: Your move, Opponent thinking…, Check, Checkmate ve beraberlikler; altında sıradaki taraf.
    - Hamle geçmişi: `# / White / Black` sütunları, standart notasyon, son hamle vurgulu; yalnızca liste kayar.
    - Alınan taşlar: taraflara göre.
  - **Üst bar:** solda logo; sağda ayarlar ve Restart / Main Menu içeren maç menüsü (devam eden maçta onay ister).
- **Animasyonlar:** ekran geçişleri, sıralı giriş, buton parlaması, taş zıplaması, alınan taşın çözülmesi, terfi parlaması, sinematik sonuç ekranı (letterbox + ışık huzmeleri) ve arka planda kıvılcımlar. Ayarlardaki "Animations" anahtarı ve `prefers-reduced-motion` hepsini kapatır.
- **Taht salonu:** arka plan, verilen sahne görselinden (`art/backgrounds/celestial-hall.webp`) üretilmiş `public/assets/backgrounds/throne-hall.webp` resmidir. Resim ekranı her oranda kaplayan bir "sahne" üzerine yerleşir; böylece animasyonlu detaylar resimdeki konumlarına sabit kalır (`src/ui/hall.ts`):
  - süzülen şahın çevresinde dönen altın halkalar, şahta nabız gibi atan ışıltı ve kaidesine inen ışık sütunu ile kıvılcımlar,
  - parıldayan yıldızlar ve ay halesi,
  - titreyen mangal ışıkları,
  - akan şelale,
  - cilalı mermer zeminde gezinen yansıma,
  - önde farklı hızlarda süzülen iki sis katmanı.
  Fare ile hafif paralaks ve yavaş bir kamera kayması vardır. Oyun ekranlarında önceden bulanıklaştırılmış, karartılmış sürüm (`throne-hall-soft.webp`) kullanılır ve animasyonlar durur. Resim yüklenemezse SVG ile çizilmiş salon yedek olarak devreye girer.
- **Sancaklar:** dört medeniyetin elle hazırlanmış sancak görselleri `art/banners/<civ>.webp` içindedir (şeffaf arka plan, çubuk dahil). `python3 -I scripts/build-banners.py` bunlardan aynı tuvale (600×960) oturan `banner-cloth.webp`, küçük `banner.webp` ve sembolden kırpılan `emblem.webp` dosyalarını üretir. Sancaklar hafifçe salınır, kıvrım gölgeleri ve duvara düşen gölgeleri vardır. Referans sayfadan kesilen eski sancaklar artık kullanılmıyor.
- **Logo:** kabartmalı, cilalı çelik yüz, kademeli derinlik gölgesi, ince kenar yansıması ve yavaş bir parlama geçişi.
- **Butonlar:** tüm butonlar mat, kabartmalı metal plakalardır: `primary` eskitilmiş altın, `secondary` gunmetal, `ghost` koyu gunmetal; ikon butonları da gunmetal. Oyma yazı, kalın bevel, parlama yok; üzerine gelince hafifçe yükselir, basınca çöker.
- **Ana menü:** Portreler büyük, sıcak kenar ışıklı ve rol rozetsizdir; altlarında gravürlü isim plakaları vardır. Salonda pencereden düşen sıcak ana ışık, titreşen mangal ışığı ve yan pencerelerden soğuk bir kenar ışığı bulunur; paralaks hafiftir.
- **Dil:** varsayılan İngilizce. Ayarlar → Language bölümünden Türkçe seçilebilir; seçim kaydedilir ve hemen uygulanır. Tüm arayüz metinleri `src/i18n/en.ts` ve `src/i18n/tr.ts` içindedir; katalog adları (avatar, tahta, salon, çerçeve, rütbe) `cat.<id>` anahtarlarıyla çevrilir, çevirisi olmayan dil İngilizce adı kullanır. Oyunun adı (Chess Civilizations) her dilde aynıdır.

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

## Oyun modları ve çevrimiçi sunucu (v3.0)

Ana menüde dört mod vardır: **Online Games** (puansız otomatik eşleştirme), **Play a Friend** (özel oda, paylaşım bağlantısı ve katılım kodu), **Training Game** (bilgisayara karşı, FEN/PGN'den başlama, ipucu ve geri alma) ve **Local Match** (klasik yapay zekâ maçı). Çevrimiçi modlar `server/` klasöründeki Node + PostgreSQL sunucusunu kullanır.

Kurulum, PostgreSQL göçü, ortam değişkenleri, HTTPS/WSS yapılandırması, testler ve açık kabul maddeleri için: **[docs/online.md](docs/online.md)**.

```bash
DATABASE_URL=postgres://chess:chess-dev@localhost:5432/chess_dev npm run server
```

Stockfish (GPL-3.0) lisansı ve karşılık gelen kaynak kod bilgisi derlemeyle birlikte `engine/COPYING.txt` ve `engine/SOURCE.txt` olarak yayımlanır; Eğitim ekranından bağlantı verilir.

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

- **Birim testleri: 50/50 başarılı** (profil, XP ve seviye testleri dahil)
  - Kurallar: başlangıç dizilişi, geçersiz hamlelerin reddedilmesi, sıra sistemi, taş alma, açmazdaki taş, şah tehdidi, kısa/uzun rok (şahtan, şahın içinden veya şaha rok yasağı; şah oynadıktan sonra hakkın kaybı), geçerken alma (yalnızca hemen ardından), dört taşa terfi, şah mat, pat, yetersiz materyal (K-K, K+F-K, K+A-K), üç konum tekrarı ve 50 hamle kuralı (yalnızca talep ile), beş konum tekrarı ve 75 hamle kuralı (otomatik), şah matın 75 hamle kuralına önceliği, 25 rastgele tam oyunda kararlılık.
  - Yapay zekâ: üç zorluk seviyesinde açılış, orta oyun, oyun sonu ve şah altındaki pozisyonlarda yalnızca geçerli hamle üretme; Zor ve Normal seviyede 1 hamlede matı bulma; Zor seviyede korumasız veziri alma; yedek yapay zekâ testleri.
- **Maç özellikleri testi (`tests/e2e/features.mjs`): 21/21 başarılı.** Şah uyarısı dahil: yalnızca "Şah!" kelimesi, dört dilde tek kelime, bilgisayarın şahında bilgisayarın ordusunun kendi dilinde söylemesi, doğru dil sesi seçimi. Ses paketleri (seçim, örnek, kalıcılık, olay başına doğru ses, varyantlar) dahil. Büstler, rakip adı, sürükle-bırak, klavye, geri alma, ipucu, PGN, sonuç figürü, taraf değiştirerek rövanş.
- **İnceleme, yineleme ve gerekçe testi (`tests/e2e/review.mjs`): 24/24 başarılı.** İpucu gerekçesi ve gerekçesiz hamle, ipucunun oyunu ilerletmemesi, konum değişince temizlenmesi, açmaz ve rok için ret gerekçesi, reddedilen hamlenin tahtayı değiştirmemesi ve ardından geçerli hamle, geçmişe tıklayarak inceleme, incelemede hamlenin engellenmesi, Next ve Escape, Undo/Redo, Türkçe'ye geçiş, yeniden yüklemede kalıcılık, Türkçe ret gerekçesi ve araçlar, İngilizce'ye dönüş. Birim testleri: `tests/unit/review.test.ts` (27 test, İngilizce ve Türkçe cümleler).
- **Taş testi (`tests/e2e/pieces.mjs`): 20/20 başarılı.** Kapsananlar:
  - 48 dosyanın şeffaflığı ve yüklenmesi.
  - Motor konumuyla birebir eşleşme.
  - Taş alma, rok, geçerken alma, terfi (Roma süvarisi), alınan taşlar paneli, tahta çevirme.
  - Aynı medeniyet eşleşmesi ve dört medeniyetin iki renk seti.
  - Kare içinde kalma, açıklama metinleri, 390 piksel ekran ve görsel yükleme hatası olmaması.
- **Uçtan uca testler: 83/83 başarılı.** Medeniyet tahtaları dahil. Medeniyet salonları (listeleme, seçim, medeniyet değişince geçiş) dahil. Profildeki taş vitrini (tahta yok, raf, set ve taş seçimi) dahil. İki adımlı kurulum (gerçek taş satırı, mini tahta, geri dönüşte adın korunması, medeniyet değişince avatar bildirimi, kayıttan önce saklanmama, çift tıklamada tek kayıt), görünüm editörü (taslak, Cancel, Save, kilitli çerçevenin önizlenip kaydedilememesi, yeniden yüklemede kalıcılık), Koleksiyon taş assetlerinin medeniyete ve tarafa göre yüklenmesi, Düz ve kare 8×8 tahta, taşların karede kalması, şerit hizası, durum metni, hamle geçmişi, Flip board ve çevrilmiş tahtada hamle, Hazırlık ekranında alt alta medeniyet listesi ve tek panelde ayraçla ayrılmış Side/Difficulty grupları, profilde yatay veya iç içe kaydırma olmaması, değişiklik yokken Save Profile'ın pasif olması, Beş arka planın listelenmesi, uygulanması ve medeniyet değişince korunması, Türk profil fotoğrafları, Roma profil fotoğrafları, Mısır profil fotoğraflarının seçimi ve kaydı, Japon profil fotoğraflarının seçimi ve medeniyet değişince sıfırlanması, Türkçe kullanıcı adı, font kapsamı, sancak/portre çakışmaması, farklı rütbe nişanları, medeniyet ordu tablosu, İlk giriş akışı, yeni ana menü, beş profil sekmesi, kaydet/iptal/sıfırla, yeniden yüklemede kalıcılık, gerçek maç sonucundan istatistik ve XP, beş çözünürlükte taşma olmaması, Tahtadaki 32 taşın tamamının gerçek portre kullanması, isim plakalarında iki bayrak, menüde dört bayrağın birebir aynı boyutta olması, 16 medeniyet kombinasyonunun tamamı, Menü, ayarlar (4 seçenek), hazırlık ekranı, 32 taş, A–H/1–8 koordinatları, geçerli hamle göstergeleri, geçersiz hamlenin reddi, son hamle vurgusu, yapay zekânın cevap vermesi (Stockfish), siyah seçildiğinde tahtanın çevrilmesi, aynı medeniyette çerçeve ayrımı, yapay zekâ düşünürken arayüzün donmaması (en uzun kare aralığı 200 ms'nin altında), terfi penceresi, terfi ile mat sonrası zafer ekranı, Tekrar Oyna, mobil görünümde yatay taşma olmaması, İngilizce arayüz sayfa hatası olmaması.

## Karakter görselleri ve medeniyet sanatı

Dört medeniyetin 24 karakteri, bayrakları ve mimari sahneleri referans görselden (`art/reference-sheet.webp`) üretilmiştir:

```
public/assets/civilizations/<civ>/
  king.webp queen.webp bishop.webp knight.webp rook.webp pawn.webp   512×512 portre
  banner.webp                                                         bayrak / logo
  scene.webp                                                          mimari arka plan şeridi
```

- Her karakter aynı kadraj boyutuyla (140 px, yüz yüksekliğin %40'ında), aynı büyütme ve keskinleştirme ile işlenir; hiçbir medeniyet ayrıcalıklı değildir. Karakter adlarının yazılı olduğu etiketler kadraj dışında bırakılır.
- Görselleri yeniden üretmek için (Pillow gerekir):

```bash
python3 -I scripts/extract-civ-assets.py
```

- Daha yüksek çözünürlüklü özgün görseller eklenirse aynı adlarla `.png` veya `.webp` olarak bu klasörlere koymak yeterlidir; **kod değişikliği gerekmez** (`.png` önceliklidir). Bir dosya eksikse portre için medeniyet paletiyle çizilmiş yer tutucu, bayrak için renk bloğu kullanılır.
- Kullanım yerleri: ana menüde dört eşit bayrak sütunu ve şah madalyonları; hazırlık kartlarında bayrak, sahne ve şah portresi; oyunda isim plakalarında bayrak ve sahne, tahtada portre madalyonlar.
- Medeniyet adları referanstaki gibidir: **Türks, Japan, Egypt, Rome**.

### Diğer isteğe bağlı dosyalar

```
public/assets/
  boards/default_board.png   (yoksa CSS ile çizilen tahta)
  sounds/                    (music – .mp3/.ogg/.wav; efektler sentezlenir)
```

**Şah uyarısı (`src/audio/voice.ts`):** şah çeken taraf yalnızca "Şah!" der; başka cümle veya ek bilgi yoktur. Bilgisayara karşı oynarken iki taraf da söyler: oyuncu şah çekince oyuncunun ordusu, bilgisayar şah çekince bilgisayarın ordusu kendi dilinde. Tahtanın üzerinde yalnızca söylenen kelime ve (arayüz dilinden farklıysa) karşılığı görünür. Settings → Battle cries ile kapatılabilir.
- Türkler: "Şah!" · Japonya: "王手！" (Ōte!) · Roma: "Scacco!" · Mısır: "كش ملك!" (Kish malik!).
- Roma için İtalyanca kullanılır: Latince ses motoru yoktur ve Latincede satrançtaki "şah" için bir kelime yoktur. Mısır için bugünkü Mısır'ın dili (Arapça) kullanılır.
- Ses kaynağı: önce kayıtlı dosya (`public/assets/voices/<civ>/`, `RECORDED` listesi; şu an yok), sonra cihazın o dildeki konuşma sesi (Web Speech API). Cihazda o dilde ses yoksa yalnızca altyazı görünür; başka dilde bir ses asla kullanılmaz.

**Taş sesleri (`src/audio/soundPacks.ts`):** tüm efektler Web Audio ile üretilir; kayıtlı ya da başka oyunlardan alınmış ses yoktur. Müzik yalnızca `sounds/music.*` varsa çalar.
- **Olaylar:** kendi hamlen, rakip hamlesi (biraz daha pes), taş alma (önce alınan taşa vuruş, sonra sert iniş), rok (iki vuruş), şah, terfi, geçersiz hamle (iki boğuk vuruş), oyun başlangıcı, zafer, yenilgi, beraberlik ve buton tıkı. Her hamlede tek ses çalar; en belirgin olay seçilir (şah > terfi > rok > taş alma > hamle).
- **Ses paketleri** (Settings → Piece sounds, seçince kısa bir örnek çalar, seçim kaydedilir):
  - *Classic Wood:* keçe tabanlı ağırlıklı şimşir taşlar, masif ahşap tahta: yuvarlak, kısa bir "tok" (enerjinin merkezi ~600 Hz, ~200 ms'de söner).
  - *Marble:* taş figürler, taş tahta: sert ve parlak bir "klak", biraz daha uzun çınlama (~1 kHz).
  - *Soft Felt:* katlanır mat üzerinde kulüp taşları: yumuşak, derin bir "tup" (~400 Hz).
  - Çan sesleri (şah, terfi, oyun başı/sonu) bir oktav pestir.
- **Olayların gerçek karşılığı:** taş alırken önce alan taş alınan taşa çarpar (tahtasız, sert bir taş-taşa "klak"), sonra alan taş sertçe iner. Rokta önce şah, 170 ms sonra kale iner. Geçersiz hamlede taş yerine iki yumuşak vuruşla geri konur.
- **Varyasyon:** her taş sesi 6 varyantla üretilir. Varyantlar tahtanın farklı yerine, farklı güçte ve farklı taşla vurmayı taklit eder. Her çalışta önceki varyanttan farklı biri seçilir, ayrıca perde ±%2,5 ve seviye hafifçe oynatılır.
- **Model:** taşın tabanı tahtaya yaklaşık bir milisaniye değer. Bu temas yarım sinüslük bir kuvvet darbesiyle (keçe taban daha uzun değer, ses daha koyu çıkar) ve biraz yüzey pürüzüyle modellenir. Darbe iki sönümlü rezonatör grubunu sürer: tahta (alçak, geniş, daha uzun) ve taş (yüksek, kısa). Ton sinüs eklenerek değil, vuruşun kendisinden doğar. Taş tabanı üstünde bir kez sallanır (birkaç ms sonra küçük ikinci vuruş). Birkaç yumuşak erken yansıma sesi bir odaya yerleştirir.

## Ana menü ve oyuncu profili (v2.0)

- **Ana menü:** PLAY, PROFILE, SETTINGS (masaüstü kabuğunda EXIT GAME). Sağ üstte tıklanabilir profil kartı (avatar, kullanıcı adı, seviye, unvan, XP çubuğu). Sağda yalnızca oyuncunun aktif medeniyetini, sancağını ve profil kimliğini gösteren panel var. Sinematik salon arka planı korunur.
- **İlk kurulum** (`src/ui/SetupView.ts`, iki adım):
  1. *Choose your civilization*: dört eşit kart (sancak, ad, tek satırlık slogan). Altta ortak bir detay alanı seçili medeniyetin gerçek oyun taşlarını açık ve koyu karelerde, küçük bir tahta önizlemesiyle gösterir. Symbol, Architecture ve Colours isteğe bağlı açılır bölümdedir.
  2. *Create your identity*: üstte kullanıcı adı (hata ve yardım alanın altında, yer kaydırmadan), altta avatarlar, sağda canlı kompakt profil kartı.
  - "Create profile" profili bir kez kaydeder (çift tıklama tek kayıt yapar). Ardından *Start a match* veya *Customize appearance* seçilir. Taş, tahta ve salon varsayılan değerlerle gelir.
  - Geri dönüldüğünde ad ve seçimler korunur. Medeniyet değişince uyumsuz avatar o medeniyetin ilk avatarıyla değiştirilir ve kullanıcıya bildirilir. Kaydetmeden önce hiçbir şey saklanmaz. Mevcut profiller kurulumu tekrar görmez.
- **Görünüm editörü** (`src/ui/AppearanceEditor.ts`): Pieces, Board, Hall ve Profile adornments kategorileri.
  - Masaüstünde solda kategori listesi, sağda büyük canlı önizleme ve altında seçenekler bulunur. Mobilde kategoriler sekme olarak gösterilir.
  - Önizleme gerçek `BoardController` ve taş assetleriyle çizilir (`src/ui/preview.ts`). Maç, istatistik veya yapay zekâ başlatmaz.
  - Değişiklikler kaydedilene kadar taslakta kalır. Cancel son kayda döner; değişiklik yokken Save pasiftir.
  - Tek seçenekli kategoriler (şu an tek taş seti ve tek tahta) katalog gibi değil, kompakt gösterilir.
  - Kilitli çerçeve ve unvanlar "Rewards to earn" bölümündedir ve açılma koşulunu gösterir. Önizlenebilir (*Previewing*) ama kaydedilemez.
- **Profil ekranı** (`src/ui/ProfileView.ts`): Overview, Civilizations, Avatars ve Statistics sekmeleri. Başlıktaki "Customize appearance" görünüm editörünü açar.
  - Civilizations sekmesinde seçili medeniyetin taşları tahtada değil, bir koleksiyon vitrininde gösterilir (`src/ui/civShowcase.ts`).
    - Solda öne çıkan taş büyük ve medeniyetin rengiyle aydınlatılmış olarak durur; altında rolü, karakter adı ve kısa bir açıklaması vardır.
    - Sağda altı taş bir rafta durur. Taşa tıklamak veya ok tuşları onu öne çıkarır. Fildişi ve obsidyen setler arasında geçiş yapılabilir.
    - Arkada medeniyetin amblemi soluk bir filigran olarak görünür. Görseller oyundaki taş dosyalarının aynısıdır.
- **SAVE PROFILE / CANCEL / RESET:** düzenlemeler bir taslakta yapılır. Kaydedilmemiş değişiklik işaretlenir; iptal veya geri dönüşte onay istenir. Reset tüm profili siler ve ilk kurulumu yeniden başlatır.
- **Kalıcılık** (`src/profile/ProfileStore.ts`): localStorage (`chess-civilizations.profile.v1`), sürümlü ve doğrulanarak yüklenir. Kullanıcı adı, medeniyet, avatar, taş seti, tahta, arka plan, çerçeve, unvan, XP, istatistikler ve son 50 maç saklanır. Ayarlar ayrı anahtarda saklanmaya devam eder.
- **İstatistikler ve XP** (`src/profile/progression.ts`): yalnızca tamamlanan maçlardan hesaplanır; yarıda bırakılan maçlar sayılmaz. ELO'dan bağımsızdır.
  - XP: zafer 100, beraberlik 50, yenilgi 25; şah matla kazanınca +25.
  - Zorluk çarpanı: Kolay ×1, Normal ×1,25, Zor ×1,5.
  - Seviye eşikleri: 100, 300, 600, 1000… XP.
- **Kullanıcı adları:** Cormorant yazı tipiyle yazıldığı gibi gösterilir (büyük harfe çevrilmez), böylece İ/i ve I/ı doğru kalır.
- **Rütbe nişanları** (`src/ui/ranks.ts`): her unvanın kendine özgü SVG nişanı vardır: biçim (yuvarlak, kalkan, altıgen, yıldız), metal (demir, bronz, gümüş, titanyum, altın), satranç amblemi (piyon → taç), rütbe noktaları ve üst rütbelerde defne.
- **Kozmetik katalog** (`src/profile/catalog.ts`): avatarlar (medeniyet başına 3), taş setleri, tahtalar, arka planlar, profil çerçeveleri ve unvanlar tek yerde tanımlıdır. Çerçeve ve unvanlar seviyeyle açılır. Yeni bir öğe eklemek için bir kayıt (ve görseli/CSS sınıfı) eklemek yeterlidir.
- **Medeniyet renkleri** (arayüz vurguları):
  - Türks: koyu kırmızı ve beyaz.
  - Japan: fildişi, kırmızı ve lacivert.
  - Egypt: petrol mavisi ve altın.
  - Rome: mat siyah, metalik gri ve gümüş.
- **Medeniyet amblemleri:** her medeniyetin sancağındaki simgeden kırpılmıştır (`emblem.webp`).

### Bekleyen görseller

- **Avatarlar:** dört medeniyetin 4'er profil fotoğrafı eklendi (toplam 16):
  - Türks: Master Bowyer, Rider of the Steppe, Keeper of the Yurt, Elder of the Clan.
  - Japan: The Elder Lord, Harbor Merchant, Master Calligrapher, Woodblock Printer.
  - Egypt: Temple Healer, Master Builder, Royal Scribe, Daughter of the Nile.
  - Rome: Harbor Magistrate, Architect of the Forum, Mosaic Artisan, Aqueduct Engineer.

  Kaynaklar `art/avatars/<civ>/` içinde, kırpılmış 512×512 hâlleri `public/assets/avatars/<civ>/avatar-1…4.webp` içinde. İsim ve adet `catalog.ts` içindeki `AVATAR_NAMES` listesinden gelir.
- **Roma:** yeni siyah-gri-gümüş Roma sancağı ve karakterleri eklenecek. Mevcut Roma görselleri hâlâ kırmızı ve altın içeriyor.
- **Satranç tahtaları:** her medeniyetin maç ekranı referansından kesilmiş kendine ait 1 tahtası vardır ve yalnızca o medeniyet oynanırken seçilebilir; Stone & Walnut tahtası herkese açıktır.
  - Türkler: Crimson Velvet (kırmızı kadife ve parşömen, altın çizgili çerçeve).
  - Japonya: Navy & Ivory (lacivert ve fildişi, laké çerçeve).
  - Roma: Marble & Silver (siyah-beyaz mermer, gümüş çizgili çerçeve).
  - Mısır: Nile Teal (turkuaz ve papirüs, altın çizgili çerçeve).
  - Referanslar `art/match-reference/<civ>.webp`. `python3 -I scripts/build-boards.py` kareleri referansın 6–3. sıralarından keser; çerçeveyi üst şeritten gönyeli köşelerle kurar ve köşe süslemesini üstüne bindirir. Oyun dosyalarını ve `src/profile/boardArt.ts`'i üretir. Görsel CSS `border-image` ile çerçeveye ve karelere oturtulur. Önceki 8 medeniyet tahtası kaldırıldı; kayıtlı profilde silinmiş bir tahta varsa medeniyetin kendi tahtasına geçilir.
  - Medeniyet değişince seçili tahta eski medeniyete aitse yeni medeniyetin ilk tahtasına geçilir ve bildirilir; `normalize` başka medeniyetin tahtasını kabul etmez.
  - Kaynaklar `art/boards/`; `python3 -I scripts/build-boards.py` ızgarayı kare kenarlarından bulur, amblemi ayırır, oyun dosyalarını ve `src/profile/boardArt.ts`'i üretir.
- **Arka planlar (salonlar):** 5 ortak salon her medeniyete açıktır; her medeniyetin ayrıca kendine ait 2 salonu vardır ve bunlar yalnızca o medeniyet oynanırken seçilebilir.
  - Ortak: Celestial Throne Hall, Knight's Gambit, Window of Dawn, Clockwork Board, Storm of Kings.
  - Türkler: Dawn over the Steppe, Rose Terrace of the Khagan.
  - Japonya: Sakura Garden, Castle in the Rain.
  - Roma: Forum by Moonlight, The Colosseum.
  - Mısır: Moonlit Nile Terrace, Sands of Giza.
  - Görünüm editörünün Hall kategorisinde önce medeniyetin kendi salonları, sonra ortak salonlar listelenir; diğer medeniyetlerin salonları gösterilmez.
  - Medeniyet değişince, seçili salon eski medeniyete aitse yeni medeniyetin ilk salonuna geçilir ve kullanıcıya bildirilir. Profil doğrulaması (`normalize`) da başka medeniyetin salonunu kabul etmez.
  - Kaynaklar `art/backgrounds/`, oyun dosyaları `python3 -I scripts/build-backgrounds.py` ile üretilir (tablo görseli + bulanık, karartılmış `-soft` kopyası).

  Her birinin oyun ekranları için önceden bulanıklaştırılmış bir `-soft.webp` sürümü vardır. Kaynaklar `art/backgrounds/` içindedir. Dönen halkalar, yıldızlar ve şelale gibi resme hizalı animasyonlar yalnızca Celestial Throne Hall'da çalışır. Diğer arka planlarda yalnızca sis, paralaks ve kamera kayması kalır. Yeni arka plan eklemek için `catalog.ts` içindeki `BACKGROUNDS` listesine bir kayıt eklemek yeterlidir.
- **Ek tahtalar:** `catalog.ts` içindeki `BOARDS` listesine eklenir.



Ana menüdeki medeniyet galerisi ve hazırlık ekranı medeniyet listesinden otomatik üretilir. Yeni bir medeniyet için:

1. `src/civ/CivilizationManager.ts` içinde `CivilizationId` türüne yeni kimliği ekle ve `CIVILIZATIONS` listesine bir kayıt yaz: `id`, `nameKey`, `palette`, `emblemPiece`.
2. `src/i18n/en.ts` içine `civ.<id>` (ad) ve `civ.<id>.tag` (kısa slogan) metinlerini ekle.
3. `public/assets/civilizations/<id>/` klasörüne görselleri koy:
   - 6 portre (`king`, `queen`, `bishop`, `knight`, `rook`, `pawn`; 512×512 önerilir),
   - `banner-cloth` (arka planı şeffaf sancak kumaşı; 480×816 önerilir, galeride hepsi bu orana oturur),
   - `banner` (kartlar ve plakalar için küçük bayrak),
   - `scene` (mimari arka plan şeridi).

   Dosyalar `.png` ya da `.webp` olabilir.

Menüdeki galeri sancakları her zaman aynı boyutta gösterir ve çubuk sancak sayısıyla birlikte uzar. Sancaklar sığmadığında galeri kendiliğinden kaydırılabilir hale gelir: metal ok butonları, kenar soluklaşması, sayfa noktaları, ok tuşları ve dokunmatik kaydırma. Bu davranış uçtan uca testte 8 medeniyetle doğrulanır.

Sancak kumaşları referans görselden `scripts/extract-civ-assets.py --sr <EDSR_x4.pb>` ile EDSR süper çözünürlük (×4) kullanılarak üretildi. Dördü de birebir aynı tuvale (480×816) oturtuldu.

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
