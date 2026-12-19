# Canlıya geçiş rehberi

Bu belge, oyunu internete ve mağazalara çıkarmak için yapılacakları **sırasıyla** anlatır. Teknik bilgi gerektiren adımlar komutlarıyla birlikte verilmiştir; kopyalayıp yapıştırmanız yeterlidir. Her bölümün sonunda "bitti" sayılması için neyi görmeniz gerektiği yazar.

Kısaca yol haritası:

| Adım | Ne | Süre | Maliyet (yaklaşık) |
|---|---|---|---|
| 1 | Kararlar ve hesaplar | 1 gün | — |
| 2 | Alan adı | 1 saat | 300–700 TL / yıl |
| 3 | Sunucu (VPS) kurulumu | yarım gün | 5–10 € / ay |
| 4 | Web oyununu yayına alma | 1 saat | — |
| 5 | Yedekleme ve izleme | 1 saat | 0–5 € / ay |
| 6 | Gizlilik politikası, koşullar, destek adresi | 1 gün | — (hukuki görüş isteğe bağlı) |
| 7 | Android (Google Play) | 1 hafta + 14 gün kapalı test | 25 $ (tek sefer) |
| 8 | iOS (App Store) | 1–2 hafta | 99 $ / yıl + bir Mac |
| 9 | Windows | 1 gün | 0 $ (Store) ya da imza sertifikası |
| 10 | Yayın günü ve sonrası | sürekli | — |

---

## 1. Kararlar ve hesaplar

**Hangi sürümü mağazaya koyacağız?** Depoda iki istemci var: web oyunu (tarayıcı, iOS/Android uygulaması, Windows uygulaması) ve Unity sürümü. İkisi de aynı sunucuyu, aynı hesabı ve aynı bulut kaydını kullanır; oyuncu hangisinden girerse girsin ilerlemesi ve MMR'si aynıdır. Ancak bir mağazada aynı ad ve paket kimliğiyle **tek uygulama** olur.

- **Önerim:** ilk sürümde mağazalara **web tabanlı uygulamaları** (Capacitor ve Electron) koyun. En çok test edilen yol budur (birim, sunucu ve tarayıcı testleri), tek kod tabanından dört platform çıkar.
- Unity sürümü hazır kalır. İleride daha zengin 3B/animasyonlu bir sürüm isterseniz aynı paket kimliğiyle güncelleme olarak yayınlanabilir; oyuncuların hesapları ve ilerlemeleri kaybolmaz.

**Açmanız gereken hesaplar** (hepsi şirket ya da şahıs adına açılabilir; şirket hesabı Google'ın kapalı test şartını kaldırır ve mağazada geliştirici adı olarak şirket görünür):

- [x] Bir **destek e-posta adresi**: `chesscivilizations@gmail.com`. Mağazalar ister; şifre sıfırlama talepleri buraya gelir.
- [ ] **GitHub** (depo zaten orada). Windows ve Android paketleri GitHub Actions ile otomatik üretilir.
- [ ] **Google Play Console**: https://play.google.com/console (25 $, kimlik doğrulaması birkaç gün sürebilir).
- [ ] **Apple Developer Program**: https://developer.apple.com/programs (99 $/yıl; şirket için D-U-N-S numarası gerekir, birkaç gün sürer).
- [ ] İsteğe bağlı: **Microsoft Partner Center** (Microsoft Store için).
- [ ] İsteğe bağlı: **Sentry** (ücretsiz katman yeterli) – sunucu hatalarını size bildirir.

**Paket kimliği:** şu an `com.chesscivilizations.game`. Kendi alan adınıza göre değiştirin (ör. `com.sirketiniz.chesscivilizations`). Mağazaya ilk yüklemeden **sonra değiştirilemez.** Değiştirilecek yerler: `capacitor.config.json`, `android/app/build.gradle` (`applicationId`), Xcode → Signing, `package.json` → `build.appId`, Unity → Player Settings.

✅ Bitti sayılır: hesaplar açık, paket kimliği seçildi.

## 2. Alan adı

Bir alan adı alın (ör. `chesscivilizations.com` ya da `.com.tr`). Türkiye'de Natro, İsimtescil, Turhost; yurt dışında Cloudflare, Namecheap kullanılabilir.

DNS'te bir **A kaydı** oluşturun: `oyun.alanadiniz.com` (ya da doğrudan `alanadiniz.com`) → sunucunuzun IP adresi (3. adımda öğreneceksiniz).

Bu rehberde örnek adres `chess.example.com` olarak geçer; her yerde kendi adresinizi yazın.

## 3. Sunucu kurulumu

Oyun sunucusu tek bir küçük sanal sunucuda (VPS) rahatça çalışır. Öneri: **Hetzner CX22** (2 çekirdek, 4 GB, ~5 €/ay) ya da DigitalOcean / Vultr'da benzeri. İşletim sistemi: **Ubuntu 24.04**. Oyuncuların çoğu Türkiye'deyse Almanya ya da Finlandiya veri merkezi iyi bir gecikme verir.

Sunucuyu açtıktan sonra bilgisayarınızdan bağlanın:

```bash
ssh root@SUNUCU_IP
```

### 3.1 Programlar

```bash
apt update && apt upgrade -y
```

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
```

```bash
apt install -y nodejs postgresql caddy git
```

### 3.2 Veritabanı

```bash
sudo -u postgres createuser --pwprompt chess
```

(İstediği şifreyi bir yere not edin; aşağıda `VERITABANI_SIFRESI` yerine yazılacak.)

```bash
sudo -u postgres createdb -O chess chess
```

### 3.3 Oyunun kodu

```bash
adduser --system --group --home /srv/chess chess
```

```bash
sudo -u chess git clone https://github.com/HESABINIZ/ChessGame.git /srv/chess/app
```

(Depo gizliyse GitHub bir erişim anahtarı ister: GitHub → Settings → Developer settings → Fine-grained tokens, yalnızca bu depo için "Contents: Read".)

```bash
cd /srv/chess/app && sudo -u chess npm ci && sudo -u chess npm run build
```

### 3.4 Sırlar ve ayarlar

Rastgele bir sır üretin:

```bash
openssl rand -hex 32
```

`/etc/chess.env` dosyasını oluşturun (`nano /etc/chess.env`) ve şunu yazın:

```
NODE_ENV=production
DATABASE_URL=postgres://chess:VERITABANI_SIFRESI@127.0.0.1:5432/chess
INVITE_SECRET=YUKARIDAKI_RASTGELE_DEGER
PORT=8787
HOST=127.0.0.1
COOKIE_SECURE=1
TRUST_PROXY=1
ALLOWED_ORIGINS=https://chess.example.com
APP_ORIGINS=capacitor://localhost,https://localhost,app://chess-civilizations
STATIC_DIR=/srv/chess/app/dist
# isteğe bağlı: her yeni şikâyette bu adrese kısa bir bildirim gider (ad, adres ya da kimlik içermez)
# REPORT_WEBHOOK_URL=https://...
# isteğe bağlı ama önerilir: "Şifremi unuttum" kodlarını gönderen Gmail adresi ve onun UYGULAMA şifresi (aşağıya bakın)
# SMTP_USER=chesscivilizations@gmail.com
# SMTP_PASS=GMAIL_UYGULAMA_SIFRESI
```

```bash
chmod 600 /etc/chess.env
```

Bu dosya **asla** depoya girmez ve kimseyle paylaşılmaz.

### 3.5 Sunucuyu servis olarak çalıştırma

`/etc/systemd/system/chess.service` dosyasını oluşturun:

```
[Unit]
Description=Chess Civilizations server
After=network.target postgresql.service

[Service]
User=chess
WorkingDirectory=/srv/chess/app
EnvironmentFile=/etc/chess.env
ExecStart=/usr/bin/npm run server
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
```

Veritabanı tablolarını bir kez kurun, sonra servisi başlatın:

```bash
cd /srv/chess/app && sudo -u chess env $(cat /etc/chess.env | xargs) MIGRATE_ONLY=1 npm run server
```

```bash
systemctl daemon-reload && systemctl enable --now chess
```

### 3.6 HTTPS (Caddy)

`/etc/caddy/Caddyfile` dosyasının içeriğini şununla değiştirin:

```
chess.example.com {
  reverse_proxy 127.0.0.1:8787
}
```

```bash
systemctl reload caddy
```

Caddy, Let's Encrypt sertifikasını kendisi alır ve yeniler.

✅ Bitti sayılır: tarayıcıda `https://chess.example.com/health` adresi `{"ok":true,…}` gösteriyor.

## 4. Web oyununu yayına alma

Sunucu `dist/` klasörünü de sunar; ayrıca bir şey gerekmez. `https://chess.example.com` açıldığında oyun gelir, oyuncular üye olup çevrimiçi oynayabilir. Oyun ayrıca PWA'dır: telefonda "Ana ekrana ekle" ile uygulama gibi kurulabilir.

**Güncelleme** (yeni bir sürüm yayınlamak):

```bash
cd /srv/chess/app && sudo -u chess git pull && sudo -u chess npm ci && sudo -u chess npm run build && systemctl restart chess
```

Yeni bir veritabanı göçü varsa sunucu açılışta kendisi uygular. Daha büyük trafikte ikinci bir süreç ve sıfır kesintili güncelleme için `docs/online.md` → "Birden fazla süreç".

### GitHub Pages (sunucusuz web sitesi)

Oyunun sunucusuz bir sürümü `https://gokalpsaylam-collab.github.io/ChessGame/` adresinde yayınlanır. `.github/workflows/pages.yml` ("Web site") her push'ta birim testlerini çalıştırır, `npm run build:pages` ile `dist-pages/` üretir, `npm run test:e2e:static` ile sınar ve siteyi yayınlar.

1. **Bir kez:** depoda Settings → Pages → Build and deployment → Source: **GitHub Actions** seçin. (Dal seçeneği "Deploy from a branch" ham geliştirme `index.html`'ini sunar ve site açılmaz.)
2. Actions → Web site → Run workflow ile ilk yayını başlatın. Sonraki push'lar kendiliğinden yayınlanır.
3. Sunucu yokken menüde arkadaşla oyun, sıralı sekmesi, sıralama tabloları ve hesap gizlenir (menüde yalnız salon görseli kalır); geri kalan her şey tarayıcıda çalışır ve site çevrimdışı da açılır (PWA).
4. **Sunucu kurulunca:** Settings → Secrets and variables → Actions → Variables → `VITE_ONLINE_SERVER` = `https://chess.example.com`. Sunucunun `.env` dosyasında `APP_ORIGINS` listesine `https://gokalpsaylam-collab.github.io` ekleyin (yol olmadan). Site uygulamalar gibi taşıyıcı jetonla bağlanır. Sonra iş akışını yeniden çalıştırın.

## 5. Yedekleme ve izleme

**Günlük yedek** (her gece 03:00, 14 gün saklanır). `crontab -e` ile:

```
0 3 * * * cd /srv/chess/app && DATABASE_URL=postgres://chess:VERITABANI_SIFRESI@127.0.0.1:5432/chess scripts/db-backup.sh /var/backups/chess-$(date +\%F).dump && find /var/backups -name 'chess-*.dump' -mtime +14 -delete
```

Yedekleri sunucu dışına da kopyalayın (Hetzner Storage Box, Backblaze B2 ya da Google Drive). Sunucu kaybolursa yedek de kaybolmasın. Geri yükleme: `docs/online.md` → "Yedekleme ve geri yükleme". **Ayda bir kez** bir yedeği boş bir veritabanına geri yükleyip deneyin.

**İzleme:**
- Ücretsiz bir "uptime" hizmeti (UptimeRobot, Better Stack) `https://chess.example.com/health` adresini dakikada bir yoklasın; düşerse size e-posta/SMS atsın.
- Hata bildirimi için `/etc/chess.env` içine `SENTRY_DSN=…` ekleyin. Bildirimlerde kişisel veri yoktur.

## 6. Gizlilik politikası, kullanım koşulları, destek

Mağazalar bir **gizlilik politikası adresi** ister. Türkiye'de **KVKK** gereği oyunculara bir aydınlatma metni sunulmalıdır.

Oyunun topladığı veriler (politikaya yazılacaklar):
- Hesap açılırsa: e-posta adresi ve/veya telefon numarası, şifrenin geri döndürülemez özeti (scrypt).
- Oyun verisi: kullanıcı adı, medeniyet, maçlar (hamleler, sonuç, MMR), ilerleme ve başarımlar.
- Oturum belirteci (yalnızca özeti saklanır). IP adresi saklanmaz; yalnızca hız sınırı için geçici ve tek yönlü özeti kullanılır.
- Reklam, izleme ya da üçüncü taraf analitiği **yoktur**.
- Oyuncu verisini oyundan indirebilir (**Verilerimi indir**) ve hesabını oyundan silebilir (**Hesabı sil**). Apple, hesap açılabilen uygulamalarda uygulama içinden silmeyi şart koşar; bu hazırdır.
- Maçlar 365 gün saklanır (`ARCHIVE_DAYS`).

**Taslaklar hazır:** `public/legal/` altında Türkçe ve İngilizce gizlilik politikası (KVKK aydınlatma metni) ve kullanım koşulları var. Web oyunuyla birlikte yayınlanırlar:

| Sayfa | Türkçe | İngilizce |
|---|---|---|
| Gizlilik politikası | `/legal/gizlilik.html` | `/legal/privacy.html` |
| Kullanım koşulları | `/legal/kosullar.html` | `/legal/terms.html` |

Oyun içinde **Ayarlar** ekranının altından ve hesap açma formundan bu sayfalara bağlantı verilir (Unity: Ayarlar'daki **Gizlilik / Destek / Koşullar** düğmeleri ve Hesap ekranındaki eşit boyutlu üç düğme; web: Ayarlar ve Hesap ekranındaki üç gömülü rozet). Mağazalara gizlilik politikası adresi olarak `https://chesscivilization.com/legal/privacy.html` (Türkçe: `gizlilik.html`), destek adresi olarak `https://chesscivilization.com/legal/support.html` (Türkçe: `destek.html`) yazılır.

Yayından önce sizin doldurmanız gerekenler (sayfalarda sarı işaretli `[…]` alanlar):
- unvan, adres, destek e-posta adresi, tarih;
- sunucu sağlayıcısı ve ülkesi; hata raporlama hizmeti (Sentry) ve ülkesi; hata raporlarının saklama süresi;
- yaş sınırı (öneri: 13) ve yetkili mahkeme.

Bunları doldurduktan sonra metni bir hukukçuya göstermeniz önerilir: taslak, oyunun gerçekte tuttuğu verilere göre yazıldı ama hukuki görüş değildir. Mobil uygulamalarda bağlantılar `VITE_PUBLIC_URL` adresine (Unity'de `Core/Legal.cs` → `SiteUrl`) gider; bu adres boşsa uygulamanın içindeki kopya açılır (Unity'de çevrimiçi sunucu adresi kullanılır).

### Şifremi unuttum: e-postayla kod (Gmail, ücretsiz)

Oyuncu giriş ekranında **Şifremi unuttum**'a basar, hesabındaki e-posta adresini yazar. Sunucu bu adrese 6 haneli bir kod gönderir (15 dakika geçerli, en çok 5 deneme; aynı adrese saatte en çok 3 kod). Oyuncu kodu ve yeni şifresini yazar, şifre değişir, bütün cihazlardaki oturumlar kapanır ve bu cihaz yeni şifreyle giriş yapar. Kayıtlı olmayan bir adres için de aynı yanıt verilir; böylece kimin hesabı olduğu anlaşılmaz. Kodlar ve adresler sunucu günlüğüne yazılmaz.

Kurulum (bir kez):

1. `chesscivilizations@gmail.com` hesabında **2 adımlı doğrulamayı** açın (Google hesabı → Güvenlik).
2. Google hesabı → Güvenlik → **Uygulama şifreleri** sayfasında "Chess Civilizations sunucu" adıyla bir uygulama şifresi oluşturun. 16 harflik bu şifre yalnızca e-posta göndermek içindir; hesabın asıl şifresi değildir. Kimseyle paylaşmayın, sohbete ya da depoya yapıştırmayın.
3. Sunucuda `/etc/chess.env` dosyasına iki satır ekleyin (`nano /etc/chess.env`):

   ```
   SMTP_USER=chesscivilizations@gmail.com
   SMTP_PASS=buraya-uygulama-sifresi
   ```

4. Sunucuyu yeniden başlatın:

   ```bash
   systemctl restart chess-civ
   ```

5. Deneme: oyunda Profil → Hesap → Giriş yap → **Şifremi unuttum**. Bağlantı görünmüyorsa SMTP satırları okunmamıştır (dosya yolu ya da yeniden başlatma). Kod gelmezse `journalctl -u chess-civ -n 50` içinde `reset_mail_failed` satırına bakın; çoğu zaman uygulama şifresi yanlış yazılmıştır.

İsteğe bağlı: `MAIL_FROM` (gönderen adı, öntanımlı "Chess Civilizations <SMTP_USER>"), `SMTP_HOST`/`SMTP_PORT` (Gmail dışında bir sağlayıcı için). Gmail ücretsiz hesapta günde yaklaşık 500 e-posta gönderir; bu oyunun ihtiyacından çok fazladır.

SMTP ayarlı değilse "Şifremi unuttum" bağlantısı görünmez ve oyunda eski not ("destek ekibine yaz") kalır. **Yalnızca telefonla kaydolmuş** oyuncular (e-posta adresi olmayan eski hesaplar) için destek süreci hâlâ geçerlidir:

1. Oyuncu, **hesabındaki telefondan** ya da adresten destek adresine yazar.
2. Siz eşleşmeyi kontrol edersiniz:

   ```bash
   cd /srv/chess/app && sudo -u chess env $(cat /etc/chess.env | xargs) npm run admin -- find oyuncu@ornek.com
   ```

3. Geçici şifre verirsiniz (oyuncunun bütün oturumları kapanır):

   ```bash
   cd /srv/chess/app && sudo -u chess env $(cat /etc/chess.env | xargs) npm run admin -- reset-password oyuncu@ornek.com
   ```

4. Geçici şifreyi **aynı adrese ya da numaraya** yanıt olarak gönderirsiniz; oyuncu giriş yapıp **Şifreyi değiştir** ile kendi şifresini belirler.

Başkasının hesabını ele geçirmek isteyen biri farklı bir adresten yazabilir. Bu yüzden yanıtı yalnızca hesabın kendi adresine gönderin.

### Moderasyon: şikâyetler (App Store kuralı 1.2)

Oyuncular rakiplerini maç sonu ekranındaki **Şikâyet et veya engelle** düğmesinden ya da maç arşivinden şikâyet eder (hile, taciz, uygunsuz ad, diğer). Apple şikâyetlere **24 saat içinde** bakılmasını ister. Günde bir kez açık şikâyetleri kontrol edin. `REPORT_WEBHOOK_URL` ayarlıysa (örneğin bir Discord ya da Slack webhook adresi) her yeni şikâyette oraya kısa bir bildirim gelir.

Sunucuda, uygulama klasöründe (`A` = `sudo -u chess env $(cat /etc/chess.env | xargs) npm run admin --`):

```bash
cd /srv/chess/app && sudo -u chess env $(cat /etc/chess.env | xargs) npm run admin -- reports
```

Her şikâyet edilen oyuncu için oyuncu kimliği, adı, kaç kişinin neden şikâyet ettiği ve maçların kimlikleri yazılır. Sonra:

| Ne | Komut |
|---|---|
| Maçın hamlelerine bakmak (hile şikâyeti) | `A game <maç kimliği>` |
| Uygunsuz adı değiştirmek (ad "Guest" olur ve oyuncu değiştiremez) | `A rename <oyuncu kimliği>` |
| Çevrimiçi oyunu kapatmak (açık bağlantısı hemen kapanır, giriş yapamaz, sıralamalardan çıkar) | `A ban <oyuncu kimliği>` |
| Yasağı kaldırmak | `A unban <oyuncu kimliği>` |
| Bir sorun yoksa şikâyeti kapatmak | `A dismiss <oyuncu kimliği>` |

`ban`, `rename` ve `dismiss` o oyuncunun açık şikâyetlerini kapatır. Yasaklı oyuncu bilgisayara karşı oynamaya, derslere ve bulmacalara devam edebilir; verilerini indirebilir ve hesabını silebilir.

Mağaza açıklamaları (TR/EN, karakter sınırları denetlendi) ve form yanıtları: [`docs/magaza-metinleri.md`](magaza-metinleri.md).

## 7. Android (Google Play)

Ayrıntılı adımlar: [`docs/android.md`](android.md). Özetle:

1. GitHub'da **Settings → Secrets and variables → Actions → Variables**: `VITE_ONLINE_SERVER = https://chess.example.com`, `VITE_PUBLIC_URL = https://chess.example.com/`.
2. **Actions → Build apps → Run workflow**: deneme APK'sı çıkar, telefona kurup deneyin.
3. Mağaza paketi (imzalı `.aab`) Android Studio'da üretilir (`npm run android`).
4. Play Console: mağaza girişi, ekran görüntüleri, gizlilik politikası adresi, **Veri güvenliği** formu, içerik derecelendirmesi.
5. Kişisel hesapta: **12 test kullanıcısıyla 14 gün kapalı test**, sonra üretim başvurusu.

## 8. iOS (App Store)

Ayrıntılı adımlar: [`docs/ios.md`](ios.md). Bir **Mac** gerekir (kendi Mac'iniz, bir arkadaşınızınki ya da MacinCloud gibi kiralık bir bulut Mac). Özetle:

1. Mac'te depoyu indirip: `VITE_ONLINE_SERVER=https://chess.example.com VITE_PUBLIC_URL=https://chess.example.com/ npm run ios`.
2. Xcode'da Team seçin, paket kimliğini ayarlayın, gerçek bir iPhone'da deneyin.
3. **Product → Archive → Distribute** ile App Store Connect'e yükleyin; önce **TestFlight** ile deneyin.
4. App Store Connect: ekran görüntüleri (6,9" iPhone ve 13" iPad), açıklama, gizlilik politikası, "App Privacy" (e-posta/telefon: hesap için, izleme yok), yaş derecelendirmesi.
5. **Lisans:** Oyun artık Stockfish içermez (kendi motorumuz Kale), proje MIT lisanslı; App Store engeli yok (`docs/ios.md` → "Lisans").

## 9. Windows

Ayrıntılı adımlar: [`docs/windows.md`](windows.md). Özetle:

1. **Actions → Build apps → Run workflow** → `windows-installer` (`ChessCivilizations-Setup-1.0.0.exe`).
2. Dağıtım yolu seçin:
   - **Microsoft Store** (önerilir; imza ve güncelleme Store'dan),
   - ya da kurulum dosyasını sitenizden indirtmek (imza sertifikası yoksa SmartScreen uyarısı çıkar).

## 10. Yayın günü ve sonrası

- [ ] [`docs/release-checklist.md`](release-checklist.md) listesindeki her madde gerçek sunucu ve iki gerçek cihazla denendi.
- [ ] Web, Android ve (varsa) iOS ile aynı hesaba girildiğinde ilerleme ve MMR aynı.
- [ ] Yedek alındı ve bir kez geri yüklenip denendi.
- [ ] Uptime izleme ve Sentry açık.
- [ ] Destek adresi çalışıyor; şifre sıfırlama bir kez denendi.

Sonrası için:
- **Sürüm numaraları:** her mağaza yüklemesinde Android `versionCode` ve iOS Build numarası bir artar. `package.json` → `version` Windows sürümüdür.
- **Sunucu önce güncellenir**, uygulamalar sonra. Sunucu eski uygulamaları desteklemeye devam eder (bulut kaydı sürümlüdür, `v: 1`).

## 2. aşama (sonra)

- **Doğrulama kodları:** "şifremi unuttum" kodu artık Gmail ile e-postayla gönderiliyor (yukarıdaki "Şifremi unuttum" bölümü). Kayıtta adres doğrulama ve SMS (Twilio) henüz yok; eski altyapı git geçmişinde duruyor (commit `b88de1f`). Türkiye'ye SMS için İYS/BTK kaydı ve alfanümerik gönderici adı gerekir.
- **Apple ile giriş / Google ile giriş:** isteğe bağlı. Google ile giriş eklenirse Apple, iOS'ta "Apple ile giriş"i de şart koşar.
- **Ölçek:** binlerce eşzamanlı oyuncuda ikinci bir süreç ve yönetilen PostgreSQL (`docs/online.md` → "Birden fazla süreç").

## Kim ne yapar?

| Sizin yapmanız gerekenler | Benim yapabileceklerim |
|---|---|
| Hesapları açmak ve ödemeleri yapmak (alan adı, VPS, Apple, Google) | Gizlilik politikası ve kullanım koşulları taslağı |
| Paket kimliğine ve uygulama adına karar vermek | Paket kimliğini her yerde değiştirmek |
| VPS'e bağlanıp yukarıdaki komutları çalıştırmak (isterseniz ekran paylaşarak birlikte) | Mağaza açıklamaları (TR/EN) ve ekran görüntüleri |
| Mac ile iOS derlemesi, Android Studio ile imzalı paket | Sunucu kurulumunu tek komuta indiren bir betik |
| Mağaza formlarını göndermek | 2. aşama doğrulama kodları |
