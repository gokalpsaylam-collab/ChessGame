# Chess Game – 2D Civilizations

Medeniyet temalı, yapay zekâya karşı oynanan satranç oyunu (v1.1). Arayüz sinematik, koyu metalik, 2.5D bir strateji oyunu estetiğindedir; tüm arayüz metinleri İngilizcedir.
Türk, Japon, Mısır ve Roma medeniyetleri yalnızca görsel farklılık sağlar; kurallar ve güç dengesi herkes için aynıdır.


**Unity sürümü:** oyunun Unity (C#) ile yeniden yazılmış hâli `unity/ChessCivilizations` klasöründedir. Çevrimdışı her şey oradadır (bilgisayara karşı, aynı cihazda maç, dersler, özel konum, koleksiyon ve menü temaları, oyun puanı, seviye ve başarımlar, Türkçe arayüz); çevrim içi oyun (arkadaşla, sıralı) web sunucusunu kullanır; bilgisayara karşı her oyun, ipucu ve maç analizi her platformda (iOS dahil) oyunun kendi motoru Kale ile oynanır (`Core/Kale.cs`, web sürümüyle hamle hamle aynı). Hesap ve hesaba bağlı ilerleme web ile aynıdır (aynı sunucu, aynı bulut kaydı biçimi). Açma talimatı ve farklar için `unity/README.md`.

**Canlıya geçiş:** oyunu yayına almak için yapılacak her şey, sırasıyla ve maliyetleriyle: [`docs/canliya-gecis.md`](docs/canliya-gecis.md).

**iOS uygulaması (Capacitor):** web oyunu `ios/` klasöründeki Xcode projesiyle iPhone ve iPad uygulaması olarak derlenir (`npm run ios`). Kurulum, çevrimiçi sunucu ayarı, imzalama ve App Store adımları için `docs/ios.md`.

**Android uygulaması:** Google Play sürümü, iPhone gibi Unity'den derlenir (`docs/android.md`). Geliştirme için aynı web oyunu `android/` klasöründeki Android Studio projesiyle derlenir (`npm run android`). Ayrıntı: `docs/android.md`.

**Web sitesi (GitHub Pages):** sunucusuz bir sürüm `npm run build:pages` ile `dist-pages/` klasörüne üretilir ve `.github/workflows/pages.yml` her push'ta testleri çalıştırıp siteyi yayınlar (`https://gokalpsaylam-collab.github.io/ChessGame/`). Çevrimiçi bölümler oyunun kendi sunucusunu (`https://chesscivilization.com`) kullanır; başka bir sunucu için depo değişkeni `VITE_ONLINE_SERVER` ayarlanır. Bütün sürümler (web, iOS, Android, masaüstü) aynı sunucuya bağlandığı için hesap puanı, başarımları ve ilerlemeyi her yerde taşır. Ayrıntı: `docs/canliya-gecis.md` §4.

**Windows uygulaması (Electron):** aynı web oyunu bir masaüstü penceresinde çalışır (`npm run desktop`), Windows kurulum dosyası `npm run win:build` ile üretilir. Ayrıntı: `docs/windows.md`.

## Teknoloji

| Katman | Seçim | Lisans |
|---|---|---|
| Dil / derleme | TypeScript + Vite (tarayıcıda çalışır, düşük sistem gereksinimi) | MIT / Apache-2.0 |
| Satranç kuralları | [chess.js](https://github.com/jhlywa/chess.js) 1.4.0 + kendi beraberlik katmanımız | BSD-2-Clause |
| Yapay zekâ | **Kale** – oyunun kendi motoru (`src/ai/kale.ts`, Web Worker içinde; Unity'de birebir aynısı `Core/Kale.cs`) | proje lisansı |

Oyunda üçüncü taraf bir satranç motoru yoktur; bilgisayar rakip, ipucu ve maç analizi tamamen bize ait kodla çalışır ve her platformda (web, iOS, Android, Windows, Unity) aynıdır. Proje **MIT** lisanslıdır (bkz. `LICENSE`); App Store, Google Play ve kapalı kaynak dağıtıma engel yoktur.

## Görsel tasarım sistemi (v1.2)

- **Temel materyaller:** Antique Gold, Imperial Silver, Titanium, Gunmetal ve Obsidian. Hepsi `src/styles.css` başındaki `:root` tokenlarıdır. Siyah tonlar açıldı; en derin yüzey bile saf siyah değil, obsidyendir.
- **Altın kullanımı:** yalnızca ana eylemler (Play, Begin Battle, Play Again, Yes) ile seçim durumlarında kullanılır: seçili kart, seçenek ve taş, geçerli hamleler, açık anahtarlar, kaydırıcı dolgusu ve odak halkası. Süsler, çizgiler ve ikonlar Titanium/Imperial Silver'dır. Sıra göstergesi gümüştür.
- **Yüzeyler:**
  - Gunmetal metal paneller ve butonlar: fırçalanmış ve mat.
  - Taş tabletler: hazırlık seçenekleri, ayarlar, yan panel.
  - Ceviz ahşap: tahta çerçevesi, hamle geçmişi.
  - Damarlı mermer: açık kareler beyaz, koyu kareler gri mermer.
- **Derinlik:** paneller ve plakalar katmanlı gölge (temas, yakın, ortam), bevel ve emboss iç gölgeleri ile ince bir titanyum kenar yansıması taşır. Parlak ve plastik görünüm yoktur; parlama efektleri kısıktır.
- **Tipografi:** oyunun tamamında tek yazı tipi kullanılır: Spectral (SIL Open Font License; `@fontsource/spectral` ile oyunla birlikte paketlenir, dış yazı tipi isteği yapılmaz). Başlıklar, etiketler, düğmeler, açıklamalar ve isimler aynı yazı tipindedir; Türkçe ve İngilizce harflerin tamamını içerir (Ç Ğ İ ı Ö Ş Ü, â î û, ₺). `src/styles.css` içindeki `--f-main` değişkeni tek kaynaktır; `--f-display`, `--f-ui`, `--f-body` ve `--f-name` yalnızca metnin rolünü adlandırır. Unity sürümü aynı yazı tipinin TTF dosyalarını kullanır.
- **Bileşenler:** pahlı metal butonlar (`primary` eskitilmiş altın, `secondary` gunmetal, `ghost` koyu gunmetal), titanyum köşeli paneller, süslemeli başlıklar, madalyon portreler, metal anahtar/kaydırıcılar. Hepsi `src/ui/UIManager.ts` içindeki küçük bileşen yardımcılarından üretilir.
- **İkonlar:** `src/ui/icons.ts` – 24px ızgara, tek çizgi kalınlığı, `currentColor`.
- **Maç ekranı (v25, imparatorluk salonu):** dört medeniyet ve bütün modlar (bilgisayara karşı, yerel maç, arkadaş, sıralı, ders, bulmaca, özel pozisyon, analiz ve geçmiş inceleme) aynı şablonu kullanır; tema değişince yalnızca renkler ve görseller değişir. Yerleşim `src/match.css` dosyasındadır (`src/styles.css`'ten sonra yüklenir).
  - **Ölçek (pencereden hesaplanır, `transform: scale` yok):** masaüstünde (en az 1000 px genişlik, en-boy ≥ 5/4) üç bölge vardır: üst çubuk (`--hdr` = 48–64 px; solda logo ve CHESS CIVILIZATIONS, ortada mod · süre · seviye, sağda ayarlar ve maç menüsü), sancak | tahta | sancak, alt panel (`--dock` = 96–124 px). Tahta çerçevesinin dış ölçüsü `--B = min(yükseklik − üst çubuk − alt panel − 3 boşluk − 8 px, (genişlik − 2 kenar boşluğu) / 1,9, 1120 px)`; sancaklar `0,30 × B` genişliğinde ve tahta kadar uzundur, aradaki boşluk `0,08 × B` (çubuk uçları tahtaya değmez). Örnek: 1440×900 → 687 (eski 594), 1920×1080 → 839 (792), 1600×900 → 687 (660), 1366×768 → 584 (563), 1280×720 → 538 (528). Sayfa kaymaz.
  - **Dikey ekran (telefon, tablet):** üst çubuk · rakip şeridi · tahta · oyuncu şeridi · oyun durumu satırı · kontroller · katlanır hamle geçmişi ve alınan taşlar. Şerit: portre · isim · saat, altında medeniyet · taraf. Tahta genişliğe ve kalan yüksekliğe göre hesaplanır (390×844 → 378); 390×844, 375×812, 360×740'ta sayfa kaymaz, 320×568 sıkı moda geçer. 901 px'ten geniş tabletlerde geçmiş açık başlar ve yer ayrılır. `100dvh` ve güvenli alan boşlukları kullanılır.
  - **Yatay telefon:** iki sütun: solda tahta (844×390 → 374), sağda üst çubuk, iki şerit, oyun durumu, kontroller ve geçmiş.
  - **Ev sahibi:** oyundaki ev sahibi profilin oyuncusudur (yapay zekâya karşı oynayan insan), hangi renkle oynarsa oynasın. Pelerinler, alt panel, metal tonları ve hamle vurguları ev sahibinin medeniyetini izler (`data-mtheme`). Tahta profilde seçili tahtadır. Her sancak kendi medeniyetinin paletini korur; farklı medeniyetlerle oynanınca rakibin kimliği değişmez.
  - **Sancak sütunu:** sembol (`civilizations/<civ>/symbol.webp`), rakipte medeniyetin boyalı portresi (`civilizations/<civ>/portrait-man.webp`), oyuncu tarafında kendi profil resmi; ikisi de aynı işlemeli metal halkada (aşağıda "Oyuncu çerçevesi"), isim (iki satıra kadar; satır yeri iki sancakta da ayrılır, sancaklar ayna simetrisini korur), "Medeniyet · Taraf", gerçek rütbe nişanı ve adı, süreli oyunda saat, en altta sıra göstergesi. Yazılar kumaşın üzerindedir, arkalarında kutu yoktur. Küçük tekrar bayrakları ve V'deki mühür kaldırıldı. Sancak kumaşı `banner-plain.webp`, CSS `border-image` ile dokuz parçalı çizilir. Her sancak kendi medeniyet paletini kullanır (`--civ-<civ>-1…4`: Türk `#711824 #9B2933 #D4A654 #F0D29A`, Japon `#EADFC8 #253A58 #A9272A #C9A365`, Mısır `#073F46 #11666A #D6A747 #F0D08B`, Roma `#17191D #34383F #A9ADB4 #D2D4D8`); Japon sancağında yazı koyudur.
  - **Oyuncu çerçevesi, konuşma baloncuğu, sonuç penceresi (`src/frames.css`, `match.css`'ten sonra; telefon uygulamasındaki `PlayerFrame.cs` ile aynı tasarım):** `ringPortrait` (`src/ui/kit.ts`) resmi yuvarlak bir metal halkaya koyar: koyu kenar, metal, medeniyet renginde kuşak ve üstünde işleme (`ui/match/frame-ring.webp`), parlak iç kenar. Maçta halka altındır, profilde seçili çerçevenin metalidir. Telefon ve tablette şerit altın kenarlı koyu plakadır; medeniyet rengi portreden içeri yayılır, unvan ismin altındadır (alçak ekranlarda gizlenir). Sırası gelenin çerçevesi ışır; çevrimiçi maçta rakibinki de. Hazır söz, söyleyenin portresinden çıkan baloncukta 4 saniye durur (masaüstünde altta, telefonda sağda); altındaki yazılar o sürede çekilir. Sonuç penceresi "Zafer / Mağlubiyet" yerine kazananın medeniyetinin şahını, adını, medeniyetini ve tarafını gösterir; beraberlikte iki şah yan yanadır. Düğmeler iki eşit sütundadır ve pencere ekrandan uzun olamaz, içi kayar.
  - **Saat:** sancakta, isim ve rütbenin altında (30–42 px masaüstü, 21–28 px telefon, `tabular-nums`, sabit genişlik). Pasif: koyu zemin, fildişi rakam; işleyen: kehribar zemin, koyu rakam. ≤30 sn kehribar, ≤10 sn kırmızı ve uyarı simgesi (yalnız renge dayanmaz), 0'da sabit son durum. Süresiz oyunda saat yoktur. Süre mantığı değişmedi; aynı `renderClocks` yalnızca metin değişince DOM'a yazar, tahta saat tıkında yeniden çizilmez.
  - **Sıra:** aktif tarafta sancak hafif ışır, portre halkası altınlanır, saat işler, sıra plakası görünür, durum satırı yazar; pasif sancağın yalnız kumaşı hafifçe gölgelenir (yazı kontrastı düşmez). Geçiş 280 ms. Sancaklar canlı oyunu izler: geçmiş incelenirken saat ve sıra canlı oyundan gelir, inceleme durumu panelde "İnceleme" olarak yazar. Ekran gerçek durumu `data-state` (turn, thinking, check, mate, draw, over) ve `data-review` ile taşır.
  - **Tahta işaretleri:** seçili kare `#CDA45D`, yasal hamle noktası `#193433`, alma halkası, ipucu `#409B82`, şah `#B73535` (halka ve dolgu), son hamle `#E4B866` köşe işaretleri ve hafif dolgu.
  - **Pelerinler:** arka plan dört katmandır: koyu dumanlı salon (`public/assets/ui/match/backdrop-base.webp`, herkes için aynı) → eski, ağır savaşçı pelerininin iki parçası (`cloak-left-<ton>.webp`, `cloak-right-<ton>.webp`, saydam) → sis (CSS) → oyun arayüzü. Pelerin, onaylı Mısır referansından (`art/match-reference/egyptian.webp`) yalnızca kumaş olarak kesilmiştir: sancak, bayrak, çubuk ve düğmeler maskelenip altları kumaşla doldurulur, iki büyük parça dışındaki kırıntılar atılır. Tek bir kıvrım/aydınlık katmanı her medeniyet için düşük doygunluklu bir renk haritasıyla boyanır, yani biçim, konum ve ölçek bütün temalarda aynıdır: Japonya solmuş koyu lacivert (`navy`), Roma kömür siyahı ve kül grisi (`charcoal`), Türkler solmuş koyu bordo (`crimson`), Mısır solmuş koyu petrol mavisi (`teal`). Parçalar pencere genişliğiyle orantılı yerleşir, sancakların arkasında kalır, esnetilmez; üstte bir vinyet ve tahtanın arkasında sakin, koyu bir alan vardır. Tıklamayı engellemez. Üretim: `python3 scripts/build-match-cloaks.py` (numpy, scipy, opencv-python-headless, pillow; Unity için birleşik `match-backdrop-<ton>.png` dosyalarını da yazar) ve zemin için `node scripts/build-match-backdrop.mjs out.png`.
  - **Alt panel:** dört bölüm: Hamle Geçmişi (ECO ve açılış adı, hizalı hamle numaraları, gösterilen hamle altın, kendi içinde kayar, tıklanınca o konum incelenir) | Oyun Durumu (sıra, şah, mat, beraberlik, süre bitti, yeniden bağlanma, ders/bulmaca görevi, çevrimiçi talepler) | Alınan Taşlar (iki ayrı satır, sıralı, +N malzeme, analizde gösterilen konumu izler) | Kontroller. Koyu mat zemin, üstte ince altın çizgi, ince ayraçlar; boyu sabittir. Kontroller tek bileşendir (`toolButton` → `src/ui/window.ts`; taban stil `.tool-btn` → `src/styles.css` v15, ölçü ve durumlar `src/match.css`): koyu metal yüz, bronz/altın kenar, ikon üstte etiket altta, ortak yükseklik (dokunmatikte ≥44 px), üzerine gelme/basma/odak/devre dışı/yükleniyor durumları 100–150 ms; devre dışı düğmeler gerçekten `disabled`'dır ve Redo artık gizlenmez, soluk durur. Modların kuralları değişmedi (sıralıda ipucu ve geri alma yok).
  - **Yazı tipi:** Spectral (400–800, italik 400/500), oyunla birlikte paketli (Latin ve Latin Genişletilmiş alt kümeleri; çevrimdışı ve iOS uygulamasında da çalışır). Bütün yazılar gerçek metindir ve dil sistemine bağlıdır.
  - **Referanslar:** `art/match-reference/<civ>.webp` (1672 × 941). Görseller yalnızca tasarım ve tahta kesimi için kullanılır; ekran bir arka plan resmi değildir, tahta, taşlar ve kontroller gerçek bileşenlerdir.
  - **Test:** `tests/e2e/layout.mjs` dört temada aynı sınırları, tahtanın pencereden hesaplanan ölçüsünü ve ortalanmasını, sancakların tahta boyunda ve ona değmeden durduğunu, küçük bayrak/mühür olmadığını, sancak sütununda çakışma olmadığını, karışık medeniyet kimliğini, uzun isimleri, dolu hamle geçmişini, çevirmeyi, ayarlara gidip dönünce oyunun sürdüğünü, klavye odağını ve 1280×720, 1024×768, 768×1024, 390×844, 360×740, 844×390'da sayfanın kaymadığını sınar.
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
    - **Hint:** Kale tam güçte kısa bir arama yapar (0,7 sn) ve önerilen hamleyi tahtada yeşil kareyle gösterir. Tahtanın üst çerçevesinde hamlenin ne sağladığını anlatan kısa bir cümle çıkar (öncelik: şah çekmek, taş almak, rakip taşa yeni saldırı; hiçbiri yoksa yalnızca hamle). Gerekçe gerçek konumun bir kopyasından okunur (`src/core/explain.ts`), metin arayüz dilindedir (`src/i18n/explainText.ts`). Konum değişince temizlenir.
    - **Geçersiz hamle gerekçesi:** reddedilen hamlede aynı yerde 3 saniyelik kısa bir açıklama çıkar. Öncelik şahın güvenliğidir (açmazdaki taş, karşılanmayan şah, şahın tehdit altındaki kareye gitmesi), sonra yasak rok (hak yok, arada taş, şah altında, tehdit altındaki kareden geçme veya kareye inme), sonra taşın o kareye gidememesi. Tahta değişmez; ardından geçerli hamle oynanabilir.
    - **Hamle geçmişini inceleme:** geçmişteki bir hamleye tıklamak o hamleden sonraki konumu gösterir. İnceleme sırasında hamle yapılamaz, kayıt değişmez; Back / Next / Resume araçları ve Escape ile maça dönülür.
    - **Sürükle-bırak:** fare, kalem ve dokunmatik ile çalışır; tıklayarak oynama da devam eder.
    - **Klavye:** tahtaya odaklanınca ok tuşları imleci taşır, Enter/Space taşı seçer ve oynar, Escape seçimi kaldırır. Seçili kare ekran okuyucuya bildirilir.
    - **Copy PGN:** maç menüsünden oyunu başlıklarıyla birlikte panoya kopyalar.
    - **Rakip adları:** medeniyete ve zorluğa göre (ör. "Marcus the Legionary", "Shogun Nobunaga", "Pharaoh Ramesses").
    - **Rövanş:** sonuç ekranında taraf değiştirerek yeniden oynama.
    - **Sonuç penceresi kapanır:** × veya "Tahtaya bak" (Esc, Android geri tuşu ve pencerenin yanı da) son konumu gösterir; araç satırında Geri / İleri / Sonuç / Çevir olur, "Sonuç" pencereyi geri açar. Bu sırada rakip rövanş isterse bildirim çıkar.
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
- **Animasyonlar:** ekran geçişleri, sıralı giriş, buton parlaması, taş zıplaması, alınan taşın çözülmesi, terfi parlaması, sinematik sonuç ekranı (letterbox + ışık huzmeleri). Ayarlardaki "Animations" anahtarı ve `prefers-reduced-motion` hepsini kapatır.
- **Taş setleri:** Profil → Koleksiyon → Taşlar'da setler açıldıkları seviyeye göre sıralıdır: Ivory & Ebony baştan açık, Cut Stone oyuncu seviyesi 3'te (150 oyun puanı), Palace Seal seviye 5'te (500 oyun puanı) açılır (`STARTER_SET_LEVELS`, `src/core/balance.ts`).
- **Ana menü temaları** (`src/profile/menuThemes.ts`, veri tabanlı; şimdilik yalnızca başlangıç temaları var, kayıtlı eski medeniyet teması Sonsuz Rasathane'ye döner):
  - *Başlangıç Temaları* – `public/assets/wallpapers/main-menu-background-1…5.webp` (WebP, kalite 90; PNG asılları 7,8 MB idi, şimdi toplam 1,1 MB): 1 Sonsuz Rasathane, 2 Tahtanın Kalbi, 3 Fırtına Öncesi, 4 Hamlenin Yankısı, 5 Son Savunma. Yeni oyuncu Sonsuz Rasathane ile başlar; diğerleri oyuncu seviyesi 5, 10, 15 ve 20'de açılır. Her dosyanın yanında diğer ekranların arkasında kullanılan bulanık bir kopyası (`-soft.webp`) vardır.
  - Galeri: Profil → Koleksiyon → Menü Teması. Kilitli kartlar koşulu ve oyuncunun ilerlemesini gösterir; tema açıldığında etkin tema değişmez, oyuncu kendisi seçer. Seçim profilde (`menuThemeId`) saklanır; eski kayıtlardaki menü arka planı aynı sahnenin yeni temasına taşınır, kaldırılmış ya da koşulu karşılanmayan tema Sonsuz Rasathane'ye döner.
  - Hareketli WebP / APNG duvar kağıtları oynar; menüdeki duraklat düğmesi, Ayarlar'daki "Arka plan hareketi", "Animations" anahtarı ve `prefers-reduced-motion` ilk kareyi sabit gösterir (`src/ui/wallpaper.ts`). Yeni tema: dosyayı ekleyip `menuThemes.ts` listesine bir satır eklemek yeter.
  - Ana menü temayı kendi sahnesinde gösterir. Diğer ekranların arkasında aynı tema karartılmış olarak durur; Sonsuz Rasathane'de orada resme sabitlenmiş animasyonlu detaylar (dönen halkalar, yıldızlar, mangallar, şelale, sis; `src/ui/hall.ts`) çalışır. Ana menü açıkken bu katman gizlenir ve animasyonları durur.
- **Sancaklar:** dört medeniyetin elle hazırlanmış sancak görselleri `art/banners/<civ>.webp` içindedir (şeffaf arka plan, çubuk dahil). `python3 -I scripts/build-banners.py` bunlardan aynı tuvale (600×960) oturan `banner-cloth.webp`, küçük `banner.webp` ve sembolden kırpılan `emblem.webp` dosyalarını üretir. Sancaklar hafifçe salınır, kıvrım gölgeleri ve duvara düşen gölgeleri vardır. Referans sayfadan kesilen eski sancaklar artık kullanılmıyor.
- **Oyun simgesi:** onaylı piyon simgesi `public/assets/brand/piyon.png` (olduğu gibi). `python3 -I scripts/build-brand-icons.py` bundan sekme simgesi `favicon-32.png` dosyasını ve ana menünün üst çubuğu için piyonun antrasit zeminden ayrıldığı şeffaf `piyon-mark.png` dosyasını (168 px, kare) üretir; piyon çubukta çerçevesiz, zeminsiz ve gölgesiz durur. Aynı betik uygulama simgelerini de üretir: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (güvenli alan için kenar boşluklu) ve `apple-touch-icon.png` (180 px).
- **Logo:** kabartmalı, cilalı çelik yüz, kademeli derinlik gölgesi, ince kenar yansıması ve yavaş bir parlama geçişi.
- **Butonlar:** tüm butonlar mat, kabartmalı metal plakalardır: `primary` eskitilmiş altın, `secondary` gunmetal, `ghost` koyu gunmetal; ikon butonları da gunmetal. Oyma yazı, kalın bevel, parlama yok; üzerine gelince hafifçe yükselir, basınca çöker.
- **Ana menü (panoramik):** salon görseli (profilin menü teması) tüm genişliğe yayılır, yüzen altın şah ve ışık halkaları ortada görünür kalır.
  - **Üst çubuk** (ekranın ~%6'sı): piyon + CHESS CIVILIZATIONS, PLAY / RANKED sekmeleri. Sağda kimlik alanı: altın halkalı yuvarlak avatar, yanında aynı sol kenara hizalı iki satır — üstte kullanıcı adı, altta medeniyeti (katalogdaki bayrak ve ad). Medeniyet buradan değiştirilmez. Ardından ince ayraç ve çıkış düğmesi. Telefonda ad gizlenir, avatar ve bayrak kalır.
  - **Sıralama tabloları:** iki tablo, üst çubuğun altındaki kornişten doğrudan sarkan eskitilmiş birer sancaktır (yan flamalar yoktur): solda Ranked (güncel MMR, kızıl sancak, genişliğin %2,6–31,6'sı), sağda Achievement (toplanan başarım puanı, mavi sancak, %68,4–97,4); ikisi simetriktir. Sancak kumaşı yarı saydamdır (arkasındaki salonu hafif bulanık gösterir), solmuş dokuma, lekeler, yıpranmış kenarlar, birkaç güve deliği ve kırlangıç kuyruklu bir ucu vardır; yalnız yanlarda ve uçta altın sırma bulunur, üst kenarda çizgi yoktur. Kumaş yukarıdan hafifçe dalgalanır, kıvrımlarındaki ışık yavaşça kayar (`public/assets/ui/menu/banner-cloth-*.svg`).
    - Her tablo bir **Şampiyonlar Salonu**dur (`src/ui/hallOfChampions.ts`, stiller `src/styles.css` içindeki "v31–v32 · The Hall of Champions" bloğu): ilk üç oyuncu bir **kürsü**dedir (birinci altın madalyon, defne, taç ve yavaşça dönen ışık; ikinci gümüş; üçüncü bronz; madalyonların altında sıra sikkesi). Madalyonda oyuncunun avatarı, yoksa medeniyet simgesi medeniyetin renkleri üzerinde durur. Üçünün altındaki satırlar aynı taban çizgisindedir: ad, bayrak + medeniyet, puan; birinci yalnız madalyonuyla daha yüksekte durur ve üçünün altından tek bir altın iplik geçer. 4–10. sıralar plakasız, tek bir eşit ızgaradadır: sıra · profil fotoğrafı · kullanıcı adı · medeniyet simgesi · puan (Ranked'de puanın altında küçük maç sayısı); sütunlar her satırda hizalıdır, fotoğraf satıra sığar, sıralar arasında uçları solan ince altın iplik vardır. Oyuncunun kendi yeri iki tabloda da yumuşak altın bir parıltıyla vurgulanır ve "You" etiketi taşır. Oyuncu ilk 10'da değilse tablonun altında kendi sırası yazar ("Senin yerin: 40 oyuncu içinde 33. · 1097 MMR"); o tabloda henüz yoksa oraya nasıl gireceğini söyler (sıralı bir maç oyna / başarım kazan).
    - Medeniyet renkleri: Türkler kırmızı-beyaz, Japonya mavi (kırmızı ve beyaz ayrıntı), Mısır altın, kum, turkuaz ve beyaz, Roma mat siyah ve metalik gri.
    - Açılışta sancaklar kornişten iner, kürsü sırayla (üçüncü, ikinci, birinci) yükselir, sıralar kayarak gelir; madalyon ışıkları hafifçe nefes alır, kumaşın üzerinde kıvılcımlar yükselir. Animasyonlar kapalıyken ya da azaltılmış harekette dalgalanma dahil hepsi durur.
    - Satırlar `GET /api/leaderboard` yanıtından doldurulur ve menü açıkken her 20 saniyede bir yenilenir.
    - Medeniyet adı ve bayrağı, seçicideki gibi oyunun kataloğundan gelir (`civFlagHtml`, `src/ui/kit.ts`). Bayrak kırpılmaz. Katalogda olmayan bir medeniyetin hücresi boş kalır.
    - Flamalar `public/assets/ui/menu/banner-ranked.webp` (bordo, taç) ve `banner-achievement.webp` (lacivert, kupa) dosyalarıdır; kullanıcının onayıyla tasarım görselinden kesildi ve yalnızca bu iki yanda kullanılır.
    - Üst çubuğun hemen altında ekran boyunca kesintisiz bir bronz silme uzanır; iki tablo bu silmeden sarkan simetrik iki bölme gibidir: solda genişliğin %8–36'sı, sağda %64–92'si, alt kenar yüksekliğin %60'ında. Her bölmede ince bronz sütunlar, koyu arduvaz mavisi zemin üzerinde basık bir kemer ve altta yatay bir kaide vardır; flamalar sütunların dışında asılıdır. Aradaki açıklık şahı ve ışık halkalarını çerçeveler. Salonun ölçüleri bölmenin boyutundan hesaplanır (CSS container query), böylece podyum ve yedi plaka her oranda sığar.
    - Sunucu, isteği yapan oyuncunun kendi satırını `you: true` ile işaretler (oturumdan; başka kimse görmez). Ranked tablosunda bu satır ince kehribar kontur ve hafif altın zeminle gösterilir.
    - 1100 px'ten dar ekranlarda (tablet ve dikey telefon) iki tablo salonun üstünde yana kayan bir şeritte durur: tablette yan yana, telefonda biri tam görünür, diğeri kenardan görünür. Flamalar ve silme yalnızca geniş salonda vardır. 620 px'ten alçak ekranlarda (yatay telefon) tablolar gizlenir.
    - Puan her yerde aynı adla anılır: MMR (tablo sütunu, Ranked sekmesi, profil).
  - **Alt menü** (`src/menu-dock.css`; Unity'de `App/Menu.Bottom.cs`). Web, masaüstü ve telefon aynı tasarımı kullanır. Taş zemin yoktur: düğmeler resmin üzerinde, arkalarında yalnız hafif bir karartmayla durur; yalnızca en alttaki arkadaşlar plakası taştır. Genişlik en çok 1240 px'tir ve ortalanır.
    - **Modlar:** zeminsiz ve çerçevesiz, doğrudan resmin üzerinde beş eşit hücre: Bilgisayar, Yerel, Arkadaş, Dersler, Özel; ikon üstte, kısa ad altta. Seçili modun yazısı altın rengidir ve altında altın çizgi vardır. Dokunmak seçer, Oyna başlatır (çift tıklama hemen başlatır); ok tuşları seçimi taşır, Enter açar.
    - **Oyna:** ekrandaki tek altın plaka; adının altında neyi başlatacağı yazar ("Bilgisayara karşı", "Arkadaşınla"…).
    - **Dört eşit koyu plaka:** Profil, Mağaza, Ayarlar, Ses. Masaüstünde ikişer ikişer Oyna'nın iki yanında, telefonda Oyna'nın altında yan yana dururlar. Ses düğmesi her sesi tek dokunuşla kapatır ve açar (`soundOn`); seviyeler korunur, Ayarlar'da bir ses çubuğunu yükseltmek sesi yeniden açar.
    - **Arkadaşlar plakası** (en altta, ekranı uçtan uca ve alt kenara kadar doldurur): solda taşa gömülü köşeli yuvada oyuncunun kendi durumu (dokununca Çevrimiçi / Meşgul / Çevrimdışı seçimi açılır), ortada Arkadaşlar, sağda kaç arkadaşın çevrimiçi olduğu. Bekleyen istek sayısı köşede altın bir noktayla görünür. Aynı durum seçimi Arkadaşlar ekranının üstünde de vardır.
  - **Ranked sekmesi:** şeritte modların yerine dört eşit hücre görünür: MMR, galibiyet, mağlubiyet, kazanma oranı; ana düğme Maç Bul olur, yeri ve boyu değişmez. Söylenecek bir şey varsa (bağlantı yok, giriş gerekli) not şeridin üstünde durur.
- **Akıcı geçiş:** sesler oyun açılırken bir Web Worker'da üretilir (`src/audio/sounds.worker.ts`); eskiden ilk dokunuşta üretildiği için ekran o an donuyordu. Hazır olmadan istenen ses o anda tek başına üretilir.
- **Kaydırma yeri:** menü ekranlarında yapılan bir seçim ekranı yeniden çizer ama yerinden oynatmaz (`src/ui/keepScroll.ts`: sayfanın, listelerin ve son kullanılan düğmenin yeri korunur). Başka bir ekrana geçmek en üstten başlatır. `tests/e2e/scroll.mjs` her ekrandaki her seçimi üç ekran boyutunda dener. Unity'de aynı işi `App/Window.cs` (`KeepPlace`, `Held`, `ForgetScrolls`) yapar; hareketli arka plan orada ayrı bir tuvalde (canvas) durur, böylece ekran her karede yeniden hesaplanmaz.
- **Dil:** oyun ilk açılışta her zaman İngilizcedir; tarayıcının ya da cihazın diline bakılmaz (web, masaüstü ve Unity uygulamaları aynı). Dil ilk açılışta kaydedilir. Dili hiç seçmemiş ama profili olan eski oyuncular o güne kadar gördükleri dilde kalır (`firstLanguage`). Dil, ilk çizimden önce belirlenir. İlk profil ekranının sağ üstündeki TR / EN seçicisi ve Ayarlar → Language bölümü seçimi kaydeder ve sayfayı yenilemeden uygular (girilen ad, avatar ve medeniyet korunur). Tüm arayüz metinleri `src/i18n/en.ts` ve `src/i18n/tr.ts` içindedir; katalog adları (avatar, tahta, salon, çerçeve, rütbe) `cat.<id>` anahtarlarıyla çevrilir, çevirisi olmayan dil İngilizce adı kullanır. Oyunun adı (Chess Civilizations) her dilde aynıdır.

## Kurulum ve çalıştırma

Gereksinim: Node.js 20 veya üstü.

```bash
npm install
```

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

### Ekran geçişleri

- Yeni ekran ilk karesinden itibaren opaktır (`UIManager.show`, `.screen.enter`): ekranın tamamı saydamdan açılmaz, çünkü arkadaki salon ya da boş sayfa bir an görünüyordu. Yalnızca pencere 8 px yerine oturur.
- Salonun net resmi hiçbir ekranın arkasında gösterilmez; maçın zemin resimleri önceki ekranlarda yüklenir.
- Sunucu (`serveStatic`) resimleri tarayıcıda bir saat tutturur, her dosyaya ETag verir ve parça parça (Range) gönderir: ekranlar resmi yeniden beklemez, Safari açılış filmini oynatabilir.

### Açılış videosu

- Oyun açılırken tanıtım filmi (`public/assets/intro/intro.mp4`, 36 sn, 1280×720 H.264/AAC, ~8,7 MB) tüm pencereyi kaplar; menü altında yüklenir (`src/ui/intro.ts`).
- Web'de ilk kez gelen ziyaretçi önce giriş ekranını görür (oyunun ne olduğu ve ne satıldığı orada yazar); film misafir olarak devam edince oynar. Profili olan oyuncu filmi açılışta görür.
- Her açılışta bir kez oynar (sekme oturumu boyunca). **Geç** düğmesi, Esc, Enter ve Boşluk filmi kapatır; film bitince oyuna yumuşak geçiş yapar.
- Uygulamalarda (iOS, Android, Windows) sesli başlar. Tarayıcılar sesli otomatik oynatmayı engellediği için web'de sessiz başlar ve **Sesi aç** düğmesi gösterilir; filme dokunmak da sesi açar.
- Davet ve izleme bağlantılarında (`#join=`, `#watch=`) oynamaz. Film yüklenemezse oyun hemen açılır; 6 saniyede başlamazsa kapanır.
- **Ayarlar → Açılış videosu** ile kapatılabilir.
- Hizmet çalışanı filmi önbelleğe almaz ve araya girmez (iOS videoyu parça parça, Range istekleriyle ister); film çevrimdışı oynamaz, oyun yine açılır.

### Uygulama olarak yükleme ve çevrimdışı oyun (PWA)

- `public/manifest.webmanifest`: ad, `standalone` görünüm, koyu tema rengi ve üç simge. Chrome / Edge / Android'de adres çubuğundan ya da **Ayarlar → Uygulama ve çevrimdışı oyun → Yükle** düğmesiyle yüklenir (düğme yalnızca tarayıcı yüklemeyi önerdiğinde görünür); iOS Safari'de "Ana Ekrana Ekle" ile açılır.
- Hizmet çalışanı (`src/pwa/sw-template.js`) derlemede üretilir: `vite.config.ts` içindeki `serviceWorker()` eklentisi `dist/` klasöründeki dosyaların listesini ve bu listeden türetilen sürüm anahtarını `dist/sw.js` dosyasına yazar. Kurulumda kabuk (sayfa, betikler, stiller, yazı tipleri, Kale motoru) önbelleğe alınır; sayfa açılınca kalan görseller ve sesler arka planda tek tek indirilir (veri tasarrufu açıksa indirilmez). Yeni bir derleme eski önbelleği siler.
- Sayfa istekleri önce ağdan gelir (bağlantı yoksa önbellekteki sayfa); dosyalar önce önbellekten. `/api`, `/ws` ve `/health` hiçbir zaman önbelleğe alınmaz: çevrim içi modlar bağlantı ister.
- Ayarlar ekranı durumu gösterir: "Çevrimdışı hazırlık: n / toplam" ve bitince "Çevrimdışı hazır." Hizmet çalışanı yalnızca üretim derlemesinde ve tarayıcıda kaydedilir (geliştirme sunucusunda ve iOS uygulamasında yok).
- Test: `tests/e2e/offline.mjs` manifesti ve simgeleri, önbelleğin tamamen dolmasını, sonra bağlantı kesikken menüyü, bilgisayara karşı bir hamleyi, yarım kalan maç teklifini ve ders / bulmaca listesini sınar.

## Oyun modları ve ilerleme (v4.0 – ChessGame v2)

Yeni profil tek formda ad, medeniyet (Türk önceden seçili; Japon, Mısır, Roma da seçilebilir) ve isteğe bağlı avatar ister; klasik tahta, salon ve taşlarla başlar. Avatar listesi ve önizleme seçilen medeniyete göre değişir. Ana menüde dört mod vardır:

- **Dersler:** on iki ders (kısa rok ilk sırada, sonra uzun rok, geçerken alma, terfi, arka sıra matı, at çatalı, şahtan kurtulma, pata tuzağı, açmaz, şiş, boğulmuş mat ve küçük terfi). İlk tamamlama bir kez oyun puanı verir; dersler tekrar oynanabilir. Ders listesi diğer pencerelerle aynı düzendedir: başlık, Dersler / Bulmacalar sekmesi, gömme liste, altta kaç dersin tamamlandığını söyleyen taş şerit ve Geri Dön.
- **Bulmacalar:** Dersler penceresinin ikinci sekmesi. motor oyunlarından seçilip çevrimdışı bir motorla doğrulanmış (oyuna motor kodu girmez) 44 pozisyon: 1, 2 ve 3 hamlede mat (11 tane 3 hamlede mat) ile malzeme kazanma. Yanlış hamle geri alınır ("Daha güçlü bir hamle ara"); karşı taraf cevabını 0,6 sn sonra kendisi oynar; mat bulmacasının son hamlesinde mat eden her hamle kabul edilir. İpucu taşı gösterir ama hatasız çözümü bozar. Bulmacalar oyun puanı vermez ama altı başarıma sayılır (ilk bulmaca, 10/25 farklı bulmaca, 5/15 hatasız, bir 3 hamlede mat, günün bulmacası, art arda günler); çözülenler ve hatasız olanlar ayrıca cihazda saklanır (`chess-civilizations.puzzles.v1`). Liste `src/progress/puzzles.ts` içindedir; birim testi her çizgiyi oynayıp mat ya da malzeme kazancını doğrular.
- **Günün bulmacası:** Bulmacalar sekmesinin en üstündeki kart. Yerel takvim gününe göre herkes için aynı bulmaca (`dailyPuzzle`, her gün başka bir tane); bugün çözüldüyse kart yeşil onay ve "Bugün çözüldü – yenisi yarın" gösterir. Art arda günlerde çözmek seri oluşturur; kartta ve çözüm penceresinde "Art arda gün: n" yazar. Bir gün atlanırsa seri 1'den başlar.
- **Açılış adı:** standart başlangıçtan oynanan maçlarda başlığın altında açılışın ECO kodu ve adı görünür (yaklaşık 160 açılış, Türkçe ve İngilizce; hamle sırası farklı olsa da aynı konum aynı adı alır, `src/core/openings.ts`).
- **Maç analizi:** maç bitince sonuç penceresinden ya da oyun menüsünden "Maçı analiz et". Her konum oyunun kendi motoru Kale ile (tam güç, konum başına ~0,25 sn, arka planda) değerlendirilir; her iki taraf için isabet yüzdesi, küçük hata / hata / büyük hata sayıları, maç boyunca kazanma şansı grafiği ve kritik anlar (daha iyi hamleyle birlikte) gösterilir. Bir ana tıklamak o konumu tahtada açar ve daha iyi hamleyi işaretler. Hesaplar Lichess'in kazanma şansı ve isabet formüllerini izler (`src/ai/analysis.ts`).
- **Mod adları her yerde aynıdır:** Dersler, Bilgisayara Karşı, Yerel Maç, Arkadaşla Oyna, Özel Pozisyon; oyun puanı payları, başarım grupları ve maç geçmişi de bu adları kullanır (iki oyunculu modlar birlikte "Oyuncuya karşı").
- **Single:** bilgisayara karşı üç zorluk (Kolay, Normal, Zor) altında 1–8 seviye, isteğe bağlı saat (5+0, 10+5). Bilgisayar her hamlesini 2 saniye bekledikten sonra yapar (kendi saatinde 30 saniyeden az kaldıysa 0,3 sn); düşünme süresi kendi saatinden düşer. Seçilen seviye ve saat hatırlanır.
- **Yarım kalan maç:** bilgisayara karşı, özel pozisyon ve aynı cihazdaki maçlar her hamleden sonra cihaza kaydedilir; sayfa yenilenir ya da uygulama kapanırsa bir sonraki açılışta "Devam et" / "Bırak" diye sorulur (hamleler ve saatler aynen geri gelir, uzakta geçen süre sayılmaz). Biten maç kaydedilmez.
- **VS:** aynı cihazda iki kişi (profil tarafı ve misafir tarafı, isteğe bağlı saat; ödül yalnızca profil tarafına, MMR yok), **sıralı çevrimiçi** (sunucu doğrular, MMR değişir) veya puansız arkadaş maçı (davet bağlantısı ve kodu).
- **Position:** FEN/PGN'den başlayan eğitim oyunu (ödül yok).

Oyun puanı (mod başına), başarım puanı (54 başarım) ve MMR (yalnızca sıralı maç); MMR ile açılan medeniyet tahtaları, salonları ve taş setleri; sonuç kuralları, denge değerleri ve gerekçeleri, ilk başarımı ve ilk kozmetiği yerelde deneme adımları: **[docs/progression.md](docs/progression.md)**.

Çevrimiçi modlar `server/` klasöründeki Node + PostgreSQL sunucusunu kullanır. Kurulum, PostgreSQL göçü, ortam değişkenleri, HTTPS/WSS yapılandırması, testler ve açık kabul maddeleri için: **[docs/online.md](docs/online.md)**.

```bash
DATABASE_URL=postgres://chess:chess-dev@localhost:5432/chess_dev npm run server
```

**Arkadaşlar ve centilmenlik:** hesabı olan oyuncular arkadaş ekler (maç sonundan, oyuncu kartından ya da kodla), kimin çevrimiçi ve oyunda olduğunu görür, davet eder ve maçını izler. Maçtan sonra rakibe 1–5 yıldız verilir; en iyi on oyuncu, isminin başında rozet taşır (`scripts/build-fair-rosette.mjs`). Ayrıntılar: [docs/online.md](docs/online.md) → Arkadaşlar ve centilmenlik.

**Güvenli sohbet:** çevrimiçi maçta serbest metin yoktur; oyuncular sekiz sabit hızlı mesajdan birini gönderir (sancağın üstünde 4 sn balon, 3 sn'de bir, Ayarlar → Rakip mesajları ile gizlenebilir). Kullanıcı adları Türkçe ve İngilizce bir dil filtresinden geçer (benzer görünen harfler, uzatmalar ve araya konan noktalar dahil); yetkili gibi görünen adlar da reddedilir. Ayrıntılar: [docs/online.md](docs/online.md) → Ad filtresi, Hızlı mesajlar.

**İzleyici modu:** oyuncular maç menüsünden izleme bağlantısını (`#watch=KOD`) ya da 10 karakterlik kodu paylaşır; arkadaşlar lobide **Maç izle** ile girer. İzleyici tahtayı salt okunur ve 3 sn gecikmeli görür, oyuncular "N kişi izliyor" göstergesini görür ve herhangi biri maçı izleyicilere kapatabilir. Sunucu maç başına 50 izleyiciyle sınırlar, izleyiciden gelen her komutu reddeder ve izleme kodunu günlüğe yazmaz. Ayrıntılar: [docs/online.md](docs/online.md) → İzleyici modu.

**Rekabet adaleti:** sunucu ağ gecikmesini oyuncuya geri verir (hamle başına en çok 1 sn, maç başına 10 sn), kilitli piyon duvarının arkasında kalan şah, fil, at, kale ya da vezirlerle kimsenin mat edemediği ölü pozisyonları hemen berabere bitirir (süre bitse bile ölü pozisyonda kayıp yoktur) ve bağlantısı kopan rakip 45 sn dönmezse diğer oyuncuya **Galibiyeti al** / **Berabere bitir** seçeneği sunar. Ayrıntılar: [docs/online.md](docs/online.md) → Rekabet adaleti.

**İşletim:** sunucu, aynı PostgreSQL'i paylaşan birden çok süreç olarak bir yük dengeleyicinin arkasında çalışabilir (yapışkan oturum gerekmez; kilitler, bağlantılar, eşleştirme sırası, izleyiciler ve hız sınırları veritabanında, yayın `LISTEN/NOTIFY` ile). Çöken sürecin maçlarını diğerleri sürdürür; bütün süreçler kapalıyken saatler işlemez. `scripts/db-backup.sh` / `scripts/db-restore.sh` yedek alır ve boş bir veritabanına geri yükler. Hatalar kişisel veri olmadan bir webhook'a ya da Sentry'ye bildirilir. `/health` ve `/metrics` (Prometheus) uçları vardır. Ayrıntılar: [docs/online.md](docs/online.md) → Birden fazla süreç, Hata bildirimi, Yedekleme ve geri yükleme. Gerçek sunucuda yapılacak denemeler: [docs/release-checklist.md](docs/release-checklist.md).

**Gizlilik ve koşullar:** `public/legal/` altında Türkçe ve İngilizce gizlilik politikası (KVKK aydınlatma metni: hangi veri, ne zaman, neden, ne kadar süre; haklar ve oyun içinden veri indirme/silme) ve kullanım koşulları (adil oyun, hesap, sorumluluk) bulunur; Ayarlar ekranının altından ve hesap açma formundan bağlantı verilir. Unvan, adres, destek adresi gibi alanlar sarı `[…]` işaretiyle doldurulmayı bekler: [docs/canliya-gecis.md](docs/canliya-gecis.md) → 6.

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

### Son test sonuçları (v4.7)

- **Tür denetimi:** istemci ve sunucu (`tsc --noEmit`) temiz. **Derleme:** `npm run build` başarılı.
- **Birim testleri: 282/282** – analizde alınan taşlar ve materyal farkının incelenen hamleyi izlemesi (Çoban matı, terfi, geçerken alma, özel başlangıç), ilk açılışın her zaman İngilizce olması ve eski oyuncunun dilini koruması, Android uygulamasında "Şah!" sesinin sistem motoruyla söylenmesi (yüklü dil eşleşmesi, dil yoksa yalnızca yazı), bulut kaydı (web ile Unity'nin ortak örnek belgesi, gidiş-dönüş, MMR'nin aynı hesapta kalması), ölü pozisyon (kilitli piyon duvarı, duvarın arkasında kalan fil, Kale gezintisinin web ile Unity arasında aynılığı ve ölü sayılmaması gereken durumlar), açılış adları, analiz hesapları, 44 bulmacanın her çizgisi, bulmaca başarımları ve günün bulmacası serisi, 12 ders, kurallar, yapay zekâ, inceleme, profil (eski XP'nin taşınması, kilitli görünümün klasiğe dönmesi, yeniden girişte kalıcılık), dersler (her cevap yasal ve görevi yapıyor), ilerleme (denge değerleri, 54 başarım ve 12'lik ilk dilim, desteklenen koşullar, katalogla genişletme, aynı olayın tek uygulanması, mod başına puan, becerinin hamleyi yapana yazılması, en yüksek MMR ile açılış, sunucu görünümünden sıralı olay, 54 başarımın tamamının ulaşılabilirliği).
- **Sunucu testleri: 147/147** – PostgreSQL ile; gönderilen isteğin listelenmesi ve geri alınması, kodla gelen isteğin kabulü ve hiç maç yapılmamış göndericinin engellenmesi; hesabın adının değişmemesi ve tek hesaba ait olması; tek hesap, iki giriş (aynı adresle Apple ve Google, sonradan bağlama, iki hesabı birleştirme, açık cihaza haber, bütün oyuncuların sıfırlanması); iki oyuncunun aynı anda (ya da biri yavaş bağlantıdan) **Hazır** demesi; hesaplar (sahte sağlayıcıyla Google ve Apple ile giriş: yeni kimliğin misafiri hesaba çevirmesi, bilinen kimliğin cihazı taşıması, iptal, ret, yabancı nonce, başka cihazın ya da süresi geçmiş denemenin reddi, deneme sınırı, eski şifreli hesapların misafire dönmesi, hesap silme, hesaba bağlı ilerlemenin birleştirilmesi, MMR'nin hesapla gelmesi, maç arşivi, engelleme ve bildirme, moderasyon (yeni şikâyet bildirimi, yönetici komutlarıyla yasaklama, yasaklının bağlantısının kapanması ve giriş yapamaması, ad kilitleme), veri dışa aktarma, günlükte e-posta/kimlik/kod olmaması); iki süreç tek veritabanında (farklı süreçlerdeki oyuncular, aynı anda gelen aynı komut, süreçler arası izleyici ve eşleştirme, ortak hız sınırı, çöken süreç sonrası çevrimiçi durumu, terk sayacı ve bayrak), yedekten boş veritabanına geri yükleme ve maçın sürmesi, kesintide saatin durması, kişisel veri içermeyen hata bildirimi (webhook ve Sentry), `/health` ve `/metrics`, rekabet adaleti (gecikme telafisi ve bütçesi, telafinin sunucunun ölçtüğü gidiş-dönüşle sınırlanması, bayrak payı, ölü pozisyonla beraberlik, kopan rakibe karşı galibiyet / beraberlik talebi ve erken talebin reddi), izleyici modu (gecikmeli maskeli görünüm, salt okunur, sayaç, sınır, kapatma, rövanşa geçiş), sıralı maçta iki tarafta ±20, yenilgide en yüksek değerin korunması, iptal (hamlesiz) maç, puansız arkadaş maçı, puanlı süre kaybı dahil.
- **Uçtan uca:** accounts 30/30 (`npm run test:e2e:accounts`: bilgisayar ve telefon tek hesapta; aynı adres, bağlama, birleştirme, canlı eşitleme, indirme hatası, çıkış, sıfırlama, hesabın değişmeyen adı), intro 34/34 (yeni ziyaretçiye 3 saniye duran ve yavaşça solan tanıtım yazısı, açılış filmi ve büyük Ses/Geç düğmeleri), smoke 127/127, menu 364/364, themes 25/25, pieces 23/23, features 34/34 (Android geri tuşu dahil), layout 43/43, training 15/15, input 7/7, review 24/24, study 22/22 (açılış adı, maç analizi, bulmaca akışı, günün bulmacası ve serisi), scroll 39/39 (seçimden sonra yerinde kalma), offline 12/12 (manifest ve simgeler, önbelleğin dolması, bağlantısız menü, Kale'ye karşı hamle, yarım kalan maç, ders listesi).
  - Yeni profil klasik başlar; kısa rok dersinde yanlış hamle reddi, "+20 game points" ve "First Castle +10 achievement points", tekrar oynamada ödül olmaması.
  - Koleksiyon: üç bağımsız seçim, kilitli öğenin koşulu ve önizlemesi (seçimi değiştirmeden), 1059 MMR'de kilitli / 1060'ta açık ve tek seferlik bildirim, yeniden yüklemede ve MMR düşünce kalıcılık, sonraki maçta seçilen tahtanın kullanılması.
  - Single galibiyetinde zorluk puanı + mat bonusu ve ilk galibiyet başarımı, yenilemede tekrar ödül olmaması; aynı cihazda VS'de profil/misafir tarafı ve yalnızca profile ödül, MMR yok.
- **Yavaş ağ (`npm run test:e2e:network`): 11/11** – iki tarayıcı 40 ms ve 350 ms gecikmeli ayrı bağlantılardan oynar: hamleler ve saatler iki ekranda aynı, gecikme telafisi yavaş oyuncunun saatini korur (telafi kapatılınca test düşer), 8 sn'lik bağlantı kopmasından sonra oyuncu aynı maça döner ve maç sürer; "hiç düşünmedim" diye yalan söyleyen bir istemci yalnızca ölçülen gidiş-dönüş kadar süre geri alır (eski kuralla test düşer) ve iddia ölçümlerde sayılır.
- **Telefon sesi (`npm run test:e2e:phone-audio`): 18/18** – Android ve iPhone gibi davranan sayfada ses yalnızca dokunuşun sonunda (pointerup, touchend, click) veya bir tuşla açılabilir ve telefon sesi arka planda askıya alır: ilk dokunuş sesi açar, maçta başlangıç ve hamle sesleri duyulur, müzik ilk dokunuşla başlar, maçta kısık sürer, maç menüsünden kapanıp açılır, başka uygulamaya geçince susup dönünce devam eder, ses askıya alındıktan sonra bir sonraki dokunuş onu geri getirir (eski kodla 8 kontrol düşer).
- **Açılış videosu (`npm run test:e2e:intro`): 34/34** – otomasyonda film yok; uygulama ayarında sesli oynar, pencereyi kaplar, oyun altında yüklenir; Geç, Esc ve filmin sonu oyuna geçer; ayar kapalıyken oynamaz; masaüstü tarayıcıda ve iPhone'da sessiz başlar, "Sesi aç" ve dokunuş sesi açar, düğmeler 44 px; davet bağlantısında oynamaz; film yüklenemezse oyun açılır; hizmet çalışanı filme dokunmaz.
- **Statik site (`npm run test:e2e:static`): 19/19** – `dist-pages` `/ChessGame/` altında sunulur: sunucusuz menüde 4 oyun modu, sekme ve boş sıralama tablosu yok, bilgisayara karşı oyun, profilde hesap düğmesi yok, `#join` bağlantısı yok sayılır, gizlilik sayfası açılır, service worker kapsamı `/ChessGame/`, `/api` ve `/ws` çağrısı yok, eksik dosya ve sayfa hatası yok; telefon tarayıcısında (iPhone 14, adres çubuğuyla 664 px) maç ekranı en üstten açılır ve tahtanın tamamı görünür.
- **Çevrimiçi (`npm run test:e2e:online`): 108/108** – arkadaşlık isteğinin sonuç penceresinde, listede ve kartta Reddet / Kabul ile yanıtlanması, gönderene kabul bildirimi, reddedilen beraberliğin söylenmesi; misafire sıralı maç için hesap uyarısı, giriş kartında Google ve Apple düğmeleri, koşullar ve gizlilik bağlantıları, Google (açılır pencere, kendiliğinden kapanır) ve Apple (form POST) ile giriş, sahibine tam adres, ilerlemenin hesaba geçmesi, günlükte kişisel veri olmaması, iptal edilen giriş, ikinci cihazda aynı hesapla ilerlemenin gelmesi; rakip kaybolunca geri sayım, talep düğmeleri ve "Rakip maçı terk etti" galibiyeti; izleyici modu (üçüncü tarayıcı izleme bağlantısıyla girer, salt okunur tahta, oyuncularda sayaç, gecikme, sonuç ve rövanşa geçiş, kapatınca menüye dönüş); iki tarayıcı + gerçek sunucu + PostgreSQL: arkadaş maçı akışı (puansız), sıralı kuyrukta eşleşme ve maçın sonuna kadar oynanması, kazananda "+30 game points" ve MMR 1000 → 1020, kaybedende "+8" ve 1000 → 980, iki profilde ve veritabanında aynı değerler, yenilemede ikinci ödül olmaması, profilde MMR ve sonraki kozmetik (1060, 40 kaldı).

## Medeniyet sanatı

Taşlar `public/assets/pieces/` altındadır (`scripts/piece-cutout`, `scripts/build-starter-pieces.py`). Medeniyet klasöründe yalnızca sancak ve arma görselleri durur:

```
public/assets/civilizations/<civ>/
  banner-cloth.webp  banner.webp  emblem.webp   el yapımı sancaktan (scripts/build-banners.py)
  banner-plain.webp  symbol.webp                maç sancağı kumaşı ve sembolü (scripts/build-match-banners.py)
  scene.webp                                    mimari arka plan şeridi (scripts/extract-civ-assets.py)
```

- `scene.webp` referans görselden (`art/reference-sheet.webp`) kesilir; yeniden üretmek için (Pillow gerekir):

```bash
python3 -I scripts/extract-civ-assets.py
```

- Bir dosya eksikse arayüz düz bir yedek çizer (bayrak için renk bloğu); dosyayı aynı adla `.png` veya `.webp` olarak koymak yeterlidir, kod değişikliği gerekmez (`.png` önceliklidir).
- Kullanım yerleri: ana menünün sağ üstünde, oyuncu adının altında ve sıralama tablolarında bayrak (`emblem`, kırpılmadan); profildeki ve ilk açılıştaki medeniyet seçiminde bayrak; maçta sancaklar (kumaş, sembol) ve medeniyetin taş seti.
- Medeniyet adları referanstaki gibidir: **Turkish, Japan, Egypt, Rome**.

### Diğer isteğe bağlı dosyalar

```
public/assets/
  boards/default_board.png   (yoksa CSS ile çizilen tahta)
```

**Şah uyarısı (`src/audio/voice.ts`):** şah çeken taraf yalnızca "Şah!" der; başka cümle veya ek bilgi yoktur. Bilgisayara karşı oynarken iki taraf da söyler: oyuncu şah çekince oyuncunun ordusu, bilgisayar şah çekince bilgisayarın ordusu kendi dilinde. Tahtanın üzerinde yalnızca söylenen kelime ve (arayüz dilinden farklıysa) karşılığı görünür. Settings → Battle cries ile kapatılabilir.
- Türkler: "Şah!" · Japonya: "王手！" (Ōte!) · Roma: "Scacco!" · Mısır: "كش ملك!" (Kish malik!).
- Roma için İtalyanca kullanılır: Latince ses motoru yoktur ve Latincede satrançtaki "şah" için bir kelime yoktur. Mısır için bugünkü Mısır'ın dili (Arapça) kullanılır.
- Ses kaynağı: önce kayıtlı dosya (`public/assets/voices/<civ>/`, `RECORDED` listesi; şu an yok), sonra cihazın o dildeki konuşma sesi (Web Speech API). Cihazda o dilde ses yoksa yalnızca altyazı görünür; başka dilde bir ses asla kullanılmaz.

**Arka plan müziği (`src/audio/music.ts`, dosyalar `public/assets/music`):** telefon uygulamasındaki 17 parçanın aynısı (96 kbit/s MP3, toplam 31 MB; yalnızca çalan parça indirilir). Dokuzu herkese açıktır, her medeniyetin iki parçası yalnızca kendi oyuncusuna 6. ve 12. seviyede açılır.
- Seçilen parça oyun boyunca çalar, maçta biraz kısılır; tanıtım filminde ve sayfa arkadayken susar. Ayarlar → Ses: müzik sesi ve ‹ parça › seçici. Maç menüsündeki "Müziği kapat / aç" yalnızca maçları etkiler (`matchMusic`).
- Telefon: müzik ilk dokunuşla başlar (tarayıcı kuralı), ses düzeyi Web Audio üzerinden ayarlanır (iPhone'da `<audio>` ses düzeyi değiştirilemez). Service worker müziği saklamaz; çevrimdışı oyun müziksizdir.

**Taş sesleri (`src/audio/soundPacks.ts`):** tüm efektler Web Audio ile üretilir; kayıtlı ya da başka oyunlardan alınmış ses yoktur. Arka plan müziği ayrıdır (aşağıda).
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

- **Ana menü:** Play ve Ranked sekmeleri; Play'de ince cam şeritte beş mod, altında ortada Play düğmesi, solda Profil, sağda Ayarlar; medeniyeti sağ üstte oyuncu adının altında, iki yanda Ranked ve Achievement sıralamaları (ayrıntılar yukarıda, "Ana menü (panoramik)").
- **İlk açılış** (`src/ui/WelcomeView.ts`): açılış filminden sonra "Nasıl girmek istersin?" ekranı gelir: Apple, Google veya misafir.
  - Misafir ve yeni hesap profil formuna geçer. Profili olan hesap profilini ve ilerlemesini yükleyip doğrudan ana menüye girer.
  - Sunucuya ulaşılamazsa hesap düğmeleri kapalı kalır, "Tekrar dene" çıkar; misafir girişi yine çalışır. Oyun sunucusu olmayan kopyalar (GitHub Pages) doğrudan profil formuyla açılır.
  - Giriş yapıp profili oluşturmadan çıkan oyuncu, bir sonraki açılışta kaldığı yerden sürer. Giriş mantığı `src/ui/signIn.ts` dosyasında, hesap ekranıyla ortaktır.
- **Profil formu** (`src/ui/SetupView.ts`): kullanıcı adı, medeniyet ve avatar tek formda, yanda canlı önizleme. Altta profilin hesaba mı bu cihaza mı kaydedileceği yazar; misafir buradan giriş ekranına dönebilir.
  - "Create profile" profili bir kez kaydeder (çift tıklama tek kayıt yapar). Ardından *Start a match* veya *Customize appearance* seçilir. Taş, tahta ve salon varsayılan değerlerle gelir.
  - Geri dönüldüğünde ad ve seçimler korunur. Medeniyet değişince uyumsuz avatar o medeniyetin ilk avatarıyla değiştirilir ve kullanıcıya bildirilir. Kaydetmeden önce hiçbir şey saklanmaz. Mevcut profiller kurulumu tekrar görmez.
- **Küçük ekranlar (`src/fit.css`, en son yüklenir):** telefonda düğme yazıları tek satırda kalır; yan tutulan telefonda başlık ve alt çubuk birer ince satırdır, savaş hazırlığında dört medeniyet yan yanadır, maç araçlarında simge yazının yanındadır. Parmakla kullanımda bağlantılar ve küçük düğmeler en az 44 px dokunma alanı alır. Bildirimler (`.toasts`) üst kenarın altında çıkar ve alttaki düğmeleri örtmez.
- **Profil penceresi** (`src/ui/ProfileView.ts`, stiller `src/profile-screens.css`): Profil, İstatistikler, Koleksiyon ve Başarımlar sekmeleri tek malzemeyi paylaşır: pencerenin taşına gömülü yuvalar (`--sunk`, `src/styles.css`; Unity'de `Win.Panel` ve `Win.Cut`). Çubuklar, oran kadranı, ses sürgüsü ve anahtarlar daha derin oluklardır; Ayarlar ve Mağaza da aynı malzemeyi kullanır.
  - **Profil:** rütbe yolu. Üstte altı çerçeve, altta altı unvan, arada koşulları ve oyuncunun yerini gösteren altın yol. İlk iki basamak seviye 1 ve 10, sonrakiler ulaşılan en yüksek MMR ister (1200, 1400, 1600, 1800; `RANK_TIERS`). Kilitli çerçeveye tıklamak onu oyuncunun kendi resminde dener, bir şey kaydetmez.
  - **Son iki çerçeve** (Fatihin Defnesi, Hükümdarın Tacı) 3B çizilmiş resimlerdir (`public/assets/ui/frames/`). Menüde, maçta ve arkadaş kartında da görünürler; sunucu rakiplere yalnızca MMR'si yeten oyuncununkini bildirir (`earnedFrame`). Diğer çerçeveler yalnızca kendi profilindedir.
  - **İstatistikler:** kazanma oranı kadranı, sonuçların tek çubukta payı, MMR ve sıradaki ödül, oyun puanı, başarım puanı, maç geçmişi.
  - **Koleksiyon:** tahta, salon, taşlar ve menü teması dört satırda, canlı önizlemenin yanında; masaüstünde ve 390×844 telefonda kaydırmadan tek ekrana sığar. Kilitli öğe yalnızca önizlenir.
  - **Başarımlar:** altı grup sekmesi; her başarım bir madalyadır (demir: başlanmadı, bronz: sürüyor, altın: kazanıldı).
- **Ayarlar** (`src/ui/SettingsView.ts`): Ses ve Oynanış yan yana, altta dil, uygulama ve belge bağlantıları; tek ekrana sığar. Telefonda açıklama satırları gizlenir.
- **SAVE PROFILE / CANCEL / RESET:** düzenlemeler bir taslakta yapılır. Kaydedilmemiş değişiklik işaretlenir; iptal veya geri dönüşte onay istenir. Reset tüm profili siler ve ilk kurulumu yeniden başlatır.
- **Kalıcılık** (`src/profile/ProfileStore.ts`): localStorage (`chess-civilizations.profile.v1`), sürümlü ve doğrulanarak yüklenir. Kullanıcı adı, medeniyet, avatar, taş seti, tahta, arka plan, çerçeve, unvan, XP, istatistikler ve son 50 maç saklanır. Ayarlar ayrı anahtarda saklanmaya devam eder.
- **İstatistikler ve puanlar:** yalnızca tamamlanan maçlardan hesaplanır; yarıda bırakılan maçlar sayılmaz. XP yerine üç puan türü vardır (oyun puanı, başarım puanı, MMR); ayrıntılar [docs/progression.md](docs/progression.md).
- **Kullanıcı adları:** yazıldığı gibi gösterilir (büyük harfe çevrilmez), böylece İ/i ve I/ı doğru kalır. Unity sürümü de aynı kuralı izler.
- **Rütbe nişanları** (`src/ui/ranks.ts`): her unvanın kendine özgü SVG nişanı vardır: biçim (yuvarlak, kalkan, altıgen, yıldız), metal (demir, bronz, gümüş, titanyum, altın), satranç amblemi (piyon → taç), rütbe noktaları ve üst rütbelerde defne.
- **Kozmetik katalog** (`src/profile/catalog.ts`): avatarlar (medeniyet başına 3), taş setleri, tahtalar, arka planlar, profil çerçeveleri ve unvanlar tek yerde tanımlıdır. Çerçeve ve unvanlar seviyeyle açılır. Yeni bir öğe eklemek için bir kayıt (ve görseli/CSS sınıfı) eklemek yeterlidir.
- **Medeniyet renkleri** (arayüz vurguları):
  - Turkish: koyu kırmızı ve beyaz.
  - Japan: fildişi, kırmızı ve lacivert.
  - Egypt: petrol mavisi ve altın.
  - Rome: mat siyah, metalik gri ve gümüş.
- **Medeniyet amblemleri:** her medeniyetin sancağındaki simgeden kırpılmıştır (`emblem.webp`).

### Bekleyen görseller

- **Avatarlar:** dört medeniyetin 4'er profil fotoğrafı eklendi (toplam 16):
  - Turkish: Master Bowyer, Rider of the Steppe, Keeper of the Yurt, Elder of the Clan.
  - Japan: The Elder Lord, Harbor Merchant, Master Calligrapher, Woodblock Printer.
  - Egypt: Temple Healer, Master Builder, Royal Scribe, Daughter of the Nile.
  - Rome: Harbor Magistrate, Architect of the Forum, Mosaic Artisan, Aqueduct Engineer.

  Kaynaklar `art/avatars/<civ>/` içinde, kırpılmış 512×512 hâlleri `public/assets/avatars/<civ>/avatar-1…4.webp` içinde. İsim ve adet `catalog.ts` içindeki `AVATAR_NAMES` listesinden gelir.
- **Roma:** yeni siyah-gri-gümüş Roma sancağı ve karakterleri eklenecek. Mevcut Roma görselleri hâlâ kırmızı ve altın içeriyor.
- **Satranç tahtaları** (Profil → Koleksiyon → Tahta): Klasik tahta (CSS) ve ortak Stone & Walnut herkese açıktır. Her medeniyetin maç ekranı referansından kesilmiş kendi tahtası vardır; yalnızca o medeniyetle oynanırken görünür ve tahta kategorisinin MMR eşiğinde açılır (`src/profile/looks.ts`).
  - Türkler: Crimson Velvet (kırmızı kadife ve parşömen, altın çizgili çerçeve).
  - Japonya: Navy & Ivory (lacivert ve fildişi, laké çerçeve).
  - Roma: Marble & Silver (siyah-beyaz mermer, gümüş çizgili çerçeve).
  - Mısır: Nile Teal (turkuaz ve papirüs, altın çizgili çerçeve).
  - Referanslar `art/match-reference/<civ>.webp`. `python3 -I scripts/build-boards.py` kareleri referansın 6–3. sıralarından keser; çerçeveyi üst şeritten gönyeli köşelerle kurar ve köşe süslemesini üstüne bindirir. Oyun dosyalarını ve `src/profile/boardArt.ts`'i üretir. Görsel CSS `border-image` ile çerçeveye ve karelere oturtulur.
  - Kayıtlı profilde artık olmayan bir tahta varsa ortak tahtaya dönülür (`normalize`).
- **Salonlar (maç arka planı)** (Profil → Koleksiyon → Salon): Klasik salon herkese açıktır. Her medeniyetin kendine ait 2 salonu vardır; yalnızca o medeniyetle oynanırken görünür ve salon kategorisinin MMR eşiğinde açılır.
  - Türkler: Dawn over the Steppe, Rose Terrace of the Khagan.
  - Japonya: Sakura Garden, Castle in the Rain.
  - Roma: Forum by Moonlight, The Colosseum.
  - Mısır: Moonlit Nile Terrace, Sands of Giza.
  - Eskiden ortak olan tablolar (Celestial Throne Hall vb.) artık ana menü temalarıdır (`public/assets/wallpapers/`).
  - **Medeniyet bir kez, profil oluşturulurken seçilir.** Sonra profilde ve maç hazırlığında yalnızca oyuncunun medeniyeti açıktır, diğer üçü kilitli görünür; rakibin medeniyeti serbestçe seçilir. Kural `ProfileStore.save` içindedir. Misafir, profilini sıfırlarsa yeniden seçer. Hesapta medeniyet sıfırlamadan sonra da kalır: sunucu hesabın ilk kaydındaki medeniyeti korur (`putSave`, `updatePlayer`), istemci ne gönderirse göndersin. Değiştirmenin tek yolu mağazadaki **Medeniyet Değişikliği** paketidir (2,99 USD; iPhone, Android ve web'de; hak sunucuda tutulur ve denetlenir): `docs/online.md` → "Mağaza". Mağazaya ana menünün üst çubuğundan ve Profil → Görünüş'ten girilir.
  - **Oyuncu adı hesapla kalıcıdır.** Misafir adını değiştirebilir; Google ya da Apple ile giriş yapan oyuncunun adı artık değişmez ve başka kimse o adı alamaz (`docs/online.md` → "Oyuncu adı").
  - Kaynaklar `art/backgrounds/`, oyun dosyaları `python3 -I scripts/build-backgrounds.py` ile üretilir (tablo görseli + bulanık, karartılmış `-soft` kopyası). Yeni salon için `catalog.ts` içindeki `BACKGROUNDS` listesine bir kayıt eklemek yeterlidir.
- **Ek tahtalar:** `catalog.ts` içindeki `BOARDS` listesine eklenir.



Medeniyet seçimi (profil ve ilk açılış), maç sancakları ve ana menüdeki medeniyet adı medeniyet listesinden otomatik üretilir. Yeni bir medeniyet için:

1. `src/civ/CivilizationManager.ts` içinde `CivilizationId` türüne yeni kimliği ekle ve `CIVILIZATIONS` listesine bir kayıt yaz: `id`, `nameKey`, `palette`, `emblemPiece`.
2. `src/i18n/en.ts` ve `src/i18n/tr.ts` içine `civ.<id>` (ad) ve `civ.<id>.tag` (kısa slogan) metinlerini ekle.
3. `public/assets/civilizations/<id>/` klasörüne görselleri koy:
   - 6 taş görseli (`king`, `queen`, `bishop`, `knight`, `rook`, `pawn`; 512×512 önerilir),
   - `banner-cloth` (arka planı şeffaf sancak kumaşı, 600×960 tuval; `scripts/build-banners.py` üretir),
   - `banner` (kartlar ve plakalar için küçük bayrak), `emblem` (menüdeki seçicinin yuvarlak arması), `symbol` (maç sancağındaki sembol),
   - `scene` (mimari arka plan şeridi).

   Dosyalar `.png` ya da `.webp` olabilir.

Sancak kumaşları `art/banners/<civ>.webp` kaynaklarından `python3 -I scripts/build-banners.py` ile üretilir; dördü de aynı tuvale (600×960) oturur (ayrıntı: yukarıdaki "Sancaklar").

## Mimari

```
src/
  core/ChessEngine.ts            Chess Engine – kurallar (arayüzden bağımsız, birim testli)
  ai/AIController.ts             AI Controller – seviyeler, ipucu, Kale istemcisi
  ai/kale.ts, ai/kale.worker.ts  Kale: oyunun kendi motoru ve Web Worker'ı
  ai/KaleClient.ts               Worker ile konuşan istemci (worker yoksa ana iş parçacığında kısa arama)
  ai/simpleSearch.ts             Yedek alfa-beta araması
  ai/fallback.worker.ts          Yedek aramanın Worker'ı
  game/GameManager.ts            Game Manager – sıra, hamleler, beraberlik talepleri, sonuç
  board/BoardController.ts       Board Controller – 8x8 tahta, koordinatlar, yön, vurgular, tıklama
  board/PieceController.ts       Piece Controller – taşlar, kayma/alma/terfi animasyonları
  civ/CivilizationManager.ts     Civilization Manager – 4 medeniyet (yalnızca görsel veri)
  assets/AssetManager.ts         Asset Manager – görsel/ses çözümleme ve yer tutucular
  assets/placeholderPortrait.ts  Geçici portre üreticisi
  ui/UIManager.ts                UI Manager – maç ekranı, kurulum ve pencerelerin akışı
  ui/MenuView.ts                 Ana menü (mod tepsisi, sıralama şeritleri)
  ui/SettingsView.ts             Ayarlar ekranı
  ui/TutorialView.ts             Ders / bulmaca listesi ve sonuç pencereleri
  ui/AnalysisView.ts             Maç analizi penceresi (grafik, isabet, kritik anlar)
  ui/rewards.ts                  Sonuç penceresindeki ödül satırları
  core/openings.ts               Açılış adları (ECO)
  ai/analysis.ts, ai/Analyzer.ts Analiz hesapları ve analiz için ayrı Kale worker'ı
  progress/puzzles.ts            Bulmacalar ve çözüm kuralları
  ui/hall.ts                     Diğer ekranların arkasındaki karartılmış tema salonu
  audio/AudioManager.ts          Audio Manager
  settings/SettingsManager.ts    Settings Manager (localStorage)
  i18n/                          Türkçe / İngilizce metinler
```

- Dersler, bulmacalar ve açılış listesi tek kaynaktan gelir: TypeScript dosyaları değişince `npx tsx scripts/gen-unity-data.ts` Unity'nin `Core/Lessons.cs`, `Core/PuzzleData.cs` ve `Core/OpeningData.cs` dosyalarını yeniden üretir.
- `src/styles.css`: kullanılmayan seçiciler, ezilen bildirimler ve gereksiz `!important`'lar temizlendi; kalan `!important`'lar bilerek oradadır (hareket azaltma, odak halkası, `[hidden]` araçlar, sonuç penceresi, telefon şeritleri).
- Medeniyet seçimi yalnızca görünümü (taşlar, renkler, sancaklar) etkiler; `ChessEngine` medeniyetten habersizdir.
- Tahtalar `src/profile/catalog.ts` (`BOARDS`) ve `src/profile/boardArt.ts` ile tanımlanır; boyalı olmayan klasik tahtanın renkleri `BoardTheme`'dan gelir.

### Zorluk seviyeleri

Her zorluk düğmesi kendi grubunun ortadaki seviyesini seçer (Kolay 2, Normal 5, Zor 8); altındaki küçük düğmelerle tam seviye seçilir.

| Seviye | Grup | Kale ayarı (`KALE_LEVELS`) |
|---|---|---|
| 1 | Kolay | derinlik 1, her hamleye ±260 puanlık rastgelelik |
| 2 | Kolay | derinlik 2, ±160 |
| 3 | Normal | derinlik 3, ±100 |
| 4 | Normal | derinlik 4, ±60 |
| 5 | Normal | derinlik 5, ±30 |
| 6 | Zor | derinlik 6, en iyi hamle (en çok 0,7 sn) |
| 7 | Zor | derinlik 9, en iyi hamle (en çok 1 sn) |
| 8 | Zor | tam güç, hamle başına 1,6 sn |

Rastgelelikli seviyeler her kök hamlesini puanlar ve puanlara tohumlu (tekrarlanabilir) bir gürültü ekleyip en yükseğini oynar; böylece insan gibi ara sıra hata yaparlar. Elde mat varsa hiçbir seviye onu kaçırmaz.

**Kale motoru:** 0x88 tahta, iteratif derinleşme, PVS, transpozisyon tablosu, şah uzatması, null-move, geç hamle kısaltması (LMR), killer/history sıralaması, sükûnet araması; değerlendirme oyun ortası/oyun sonu arasında geçişli malzeme ve konum tabloları, fil çifti, hareketlilik, piyon yapısı (çift, izole, geçer piyon), açık hatta kale ve şah önü piyon kalkanı. Yalnızca tam sayı aritmetiği kullanır, bu yüzden TypeScript ve C# sürümleri aynı konumda aynı hamleyi, aynı puanı ve aynı düğüm sayısını verir; `tests/fixtures/kale-bench.json` bu sayıları tutar ve iki test takımı da denetler (motor değişince `npx tsx scripts/kale-bench.ts`). Güç ölçümü (yalnızca test amaçlı, kısa süreli maçlar): tam güçte Kale, Elo'su 1800 / 2100 / 2400'e sınırlanmış Stockfish'e karşı 20'şer maçta %88 / %90 / %75 puan aldı.

### Beraberlik kuralları

- Üç konum tekrarı veya 50 hamle kuralı oluştuğunda oyuncu kenar paneldeki "Beraberlik talep et" düğmesini kullanabilir. Yapay zekâ ise yalnızca kendini kötü durumda gördüğünde beraberlik talep eder.
- Beş konum tekrarı, 75 hamle kuralı, pat ve yetersiz materyal oyunu otomatik olarak bitirir.

## Kapsam dışı (v1)

v1'de çevrimiçi mod, hesap ve sunucu yoktu. Bunlar sonradan eklendi; ayrıntılar [docs/online.md](docs/online.md). Mağaza, özel yetenekler, savaş animasyonları ve 3D hâlâ kapsam dışıdır. "Çıkış" düğmesi yalnızca masaüstü (Electron vb.) kabuğunda görünür; tarayıcıda gizlidir.

## Lisans

Kaynak kod MIT lisanslıdır ([LICENSE](LICENSE)). Oyunun adı, logosu, görselleri, filmi, müzikleri ve sesleri bu lisansın dışındadır ([ASSETS-LICENSE.md](ASSETS-LICENSE.md)). Üçüncü taraf bileşenler: `public/legal/lisanslar.html`.
