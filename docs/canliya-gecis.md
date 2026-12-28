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

- [x] Bir **destek e-posta adresi**: `chesscivilizations@gmail.com`. Mağazalar ister; Google'ın giriş ekranında da destek adresi olarak görünür.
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
# hesaplar: Google ile giriş ve Apple ile giriş (aşağıdaki "Google ve Apple ile giriş" bölümü)
PUBLIC_URL=https://chess.example.com
GOOGLE_CLIENT_ID=GOOGLE_ISTEMCI_KIMLIGI
GOOGLE_CLIENT_SECRET=GOOGLE_ISTEMCI_GIZLI_ANAHTARI
APPLE_CLIENT_ID=APPLE_SERVICES_ID
APPLE_TEAM_ID=APPLE_TEAM_ID
APPLE_KEY_ID=APPLE_KEY_ID
APPLE_PRIVATE_KEY_FILE=/etc/chess-apple.p8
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

Sunucu `dist/` klasörünü de sunar; ayrıca bir şey gerekmez. `https://chess.example.com` açıldığında oyun gelir, oyuncular Google ya da Apple ile giriş yapıp çevrimiçi oynayabilir. Oyun ayrıca PWA'dır: telefonda "Ana ekrana ekle" ile uygulama gibi kurulabilir.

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

**Günlük yedek** (her gece 03:20; en çok 14 gün saklanır). Sunucuda root olarak bir kez çalıştırın. Şifre istemez ve yazmaz: veritabanının adını çalışan servisten alır, yedeği PostgreSQL'in kendi kullanıcısıyla çeker, ilk yedeği hemen alır. Yedekler `/var/backups/chess` içindedir ve yalnızca root okuyabilir. Sonucu `journalctl -t chess-backup` gösterir.

```bash
bash <<'SON'
set -euo pipefail
pid=$(systemctl show -p MainPID --value chess-civ)
db=$(tr '\0' '\n' < /proc/$pid/environ | sed -nE 's|^DATABASE_URL=[^?]*/([A-Za-z0-9_-]+)([?].*)?$|\1|p')
[ -n "$db" ] || { echo "DUR: veritabanı adı bulunamadı"; exit 1; }
cat > /usr/local/sbin/chess-backup <<BETIK
#!/bin/bash
# Chess Civilizations: nightly database backup, kept for at most 14 days
set -euo pipefail
umask 077
cd /
dir=/var/backups/chess
mkdir -p \$dir
f=\$dir/chess-\$(date +%F).dump
runuser -u postgres -- pg_dump --format=custom --no-owner --no-privileges --exclude-table-data=player_sockets --exclude-table-data=spectators --exclude-table-data=match_queue --exclude-table-data=rate_buckets "$db" > \$f.tmp
pg_restore --list \$f.tmp | grep "TABLE DATA public players" > /dev/null
mv \$f.tmp \$f
find \$dir -name 'chess-*.dump' -mmin +19440 -delete
echo "yedek tamam: \$f"
BETIK
chmod 700 /usr/local/sbin/chess-backup
echo '20 3 * * * root /usr/local/sbin/chess-backup 2>&1 | logger -t chess-backup' > /etc/cron.d/chess-backup
chmod 644 /etc/cron.d/chess-backup
/usr/local/sbin/chess-backup < /dev/null
ls -lh /var/backups/chess
SON
```

Yedekleri sunucu dışına da kopyalayın (Hetzner Storage Box, Backblaze B2 ya da Google Drive). Sunucu kaybolursa yedek de kaybolmasın. Geri yükleme: `docs/online.md` → "Yedekleme ve geri yükleme". **Ayda bir kez** bir yedeği boş bir veritabanına geri yükleyip deneyin.

### Bütün oyuncuları sıfırlama

Deneme döneminden kalan bütün oyuncuları, hesapları, maçları, sıralamaları, arkadaşlıkları, şikâyetleri ve yasakları siler. Satın alma kayıtları (mağaza işlem numaraları) oyuncuya bağlantısı kaldırılarak kalır. Geri dönüş yalnızca yedektendir. Cihazlar bir sonraki bağlantıda eski ilerlemelerini bırakır ve giriş ekranından başlar.

Önce sunucu yeni sürüme güncellenip bir kez başlatılmış olmalıdır. Sonra sırayla (dosya adlarını kendi kurulumunuza göre yazın):

```bash
/usr/local/sbin/chess-backup
```

```bash
systemctl stop chess-civ && sleep 25
```

```bash
cd /srv/chess/app && sudo -u chess env DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' /etc/chess-civ.env | tr -d "\"'")" npm run reset-players
```

Bu yalnızca sayıları gösterir, hiçbir şeyi değiştirmez. Sayılar beklendiği gibiyse:

```bash
cd /srv/chess/app && sudo -u chess env DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' /etc/chess-civ.env | tr -d "\"'")" npm run reset-players -- --erase-all
```

```bash
systemctl start chess-civ
```

**İzleme:**
- Ücretsiz bir "uptime" hizmeti (UptimeRobot, Better Stack) `https://chess.example.com/health` adresini dakikada bir yoklasın; düşerse size e-posta/SMS atsın.
- Hata bildirimi için `/etc/chess.env` içine `SENTRY_DSN=…` ekleyin. Bildirimlerde kişisel veri yoktur.

## 6. Gizlilik politikası, kullanım koşulları, destek

Mağazalar bir **gizlilik politikası adresi** ister. Türkiye'de **KVKK** gereği oyunculara bir aydınlatma metni sunulmalıdır.

Oyunun topladığı veriler (politikaya yazılacaklar):
- Giriş yapılırsa: Google'ın ya da Apple'ın verdiği hesap kimliği (değişmeyen bir numara) ve paylaşılan e-posta adresi. Şifre ve telefon numarası **toplanmaz**; şifreyi Google ya da Apple yönetir.
- Oyun verisi: kullanıcı adı, medeniyet, maçlar (hamleler, sonuç, MMR), ilerleme ve başarımlar.
- Oturum belirteci (yalnızca özeti saklanır). Oyun IP adresi saklamaz (hız sınırı için geçici ve tek yönlü özeti kullanılır); öndeki web sunucusu (nginx) erişim günlüğünde tutar.
- Reklam, izleme ya da üçüncü taraf analitiği **yoktur**.
- Oyuncu verisini oyundan indirebilir (**Verilerimi indir**) ve hesabını oyundan silebilir (**Hesabı sil**). Apple, hesap açılabilen uygulamalarda uygulama içinden silmeyi şart koşar; bu hazırdır.
- Maçlar 365 gün saklanır (`ARCHIVE_DAYS`).

**Metinler hazır:** `public/legal/` altında Türkçe ve İngilizce gizlilik politikası (KVKK aydınlatma metni), kullanım koşulları, destek, hesap silme ve açık kaynak lisansları sayfaları var. Web oyunuyla birlikte yayınlanırlar:

| Sayfa | Türkçe | İngilizce |
|---|---|---|
| Gizlilik politikası | `/legal/gizlilik.html` | `/legal/privacy.html` |
| Kullanım koşulları | `/legal/kosullar.html` | `/legal/terms.html` |
| Destek | `/legal/destek.html` | `/legal/support.html` |
| Hesap ve veri silme (Google Play ister) | `/legal/hesap-silme.html` | `/legal/delete-account.html` |
| Açık kaynak lisansları | `/legal/lisanslar.html` | `/legal/licenses.html` |

Oyun içinde **Ayarlar** ekranının altından ve hesap açma formundan bu sayfalara bağlantı verilir (Unity: Ayarlar'daki **Gizlilik / Destek / Koşullar** düğmeleri ve Hesap ekranındaki eşit boyutlu üç düğme; web: Ayarlar ve Hesap ekranındaki üç gömülü rozet). Mağazalara gizlilik politikası adresi olarak `https://chesscivilization.com/legal/privacy.html` (Türkçe: `gizlilik.html`), destek adresi olarak `https://chesscivilization.com/legal/support.html` (Türkçe: `destek.html`) yazılır.

Sayfalardaki süreler sunucunun gerçekten yaptığı şeylerdir; birini değiştirirseniz öbürünü de değiştirin:

| Politikadaki söz | Nerede |
|---|---|
| Hamleler 365 gün | `ARCHIVE_DAYS`, `purgeArchive` (`server/matchService.ts`) |
| Oturum 180 gün | `sweepInvites` (`server/matchService.ts`) |
| Dönmeyen misafir 180 gün, incelenen şikâyet 180 gün, komut yanıtları 2 gün, oyuncusu kalmamış satın alma kaydı 10 yıl | `retention` (`server/accounts.ts`, saatte bir) |
| Yedekler en çok 14 gün | `/usr/local/sbin/chess-backup` (13,5 günden eskiyi siler); sunucu dışına kopyalanan yedekler de 14 günde silinmeli |
| Web sunucusunun günlüğü en çok 15 gün | nginx: `/etc/logrotate.d/nginx` (`daily`, `rotate 14`); Caddy varsayılan olarak erişim günlüğü tutmaz |

Metinler oyunun gerçekte tuttuğu verilere göre yazıldı ama hukuki görüş değildir. Bir hukukçuya sorulacak başlıca konu: KVKK md. 9'a göre Almanya'daki sunucuya aktarım (barındırma şirketiyle standart sözleşme ve Kurul'a bildirim gerekip gerekmediği). Mobil uygulamalarda bağlantılar `VITE_PUBLIC_URL` adresine (Unity'de `Core/Legal.cs` → `SiteUrl`) gider; bu adres boşsa uygulamanın içindeki kopya açılır (Unity'de çevrimiçi sunucu adresi kullanılır).

### Google ve Apple ile giriş (ücretsiz)

Oyuncular ayrı bir e-posta, telefon ya da şifreyle hesap açmaz: Hesap ekranında **Google ile devam et** ya da **Apple ile devam et** düğmesine basar, sağlayıcının kendi sayfasında (web'de küçük bir pencere, iPhone ve iPad'de oyunun üstünde açılan pencere, diğer uygulamalarda tarayıcı) cihazındaki hesabı seçer ve oyuna döner. İlk girişte o cihazdaki misafir ilerlemesi hesaba geçer; başka bir cihazda aynı hesapla giriş yapınca aynı ilerleme gelir. Şifre değiştirme ve hesap kurtarma Google'ın ya da Apple'ın kendi işidir; oyunda "şifremi unuttum" yoktur.

Sunucu yalnızca sağlayıcının verdiği değişmeyen hesap numarasını ve paylaşılan e-posta adresini tutar. Her iki düğme de görünür. Yalnızca çalışan sağlayıcılarla giriş yapılabilir. İkisi de devre dışıysa misafir özellikleri kullanılabilir. Eski şifreli hesaplar (bu sürümden önce açılanlar) silinmez; girişleri kapanır ve hâlâ açık olan cihazlarda misafir gibi devam eder. O cihazdan Google ya da Apple ile giriş yapılırsa ilerleme o hesaba geçer.

Aşağıdaki anahtarları sohbete ya da depoya **yapıştırmayın**; yalnızca sunucudaki `/etc/chess.env` dosyasına yazın.

**Google (bir kez, ücretsiz):**

1. https://console.cloud.google.com → yeni proje: "Chess Civilizations".
2. **Google Auth Platform** (eski adı "OAuth consent screen") → Başlayın: uygulama adı "Chess Civilizations", destek e-postası `chesscivilizations@gmail.com`, kitle **External**, iletişim adresi aynı. **Branding** sayfasında ana sayfa `https://chesscivilization.com`, gizlilik politikası `https://chesscivilization.com/legal/privacy.html`, koşullar `https://chesscivilization.com/legal/terms.html`, yetkili alan adı `chesscivilization.com`.
3. **Audience** → **Publish app** (durum "In production" olmalı; "Testing" durumunda yalnızca eklediğiniz test kullanıcıları girebilir). Oyun yalnızca `openid` ve `email` ister; bunlar için Google incelemesi gerekmez.
4. **Clients** → **Create client** → tür **Web application**, ad "Chess Civilizations sunucu". **Authorized redirect URIs**: `https://chesscivilization.com/auth/google/callback`. Oluşturun; çıkan **Client ID** ve **Client secret** değerlerini sunucuda `GOOGLE_CLIENT_ID` ve `GOOGLE_CLIENT_SECRET` satırlarına yazın.

**Apple (bir kez; Apple Developer üyeliği yeterli):**

1. https://developer.apple.com/account → Certificates, IDs & Profiles → **Identifiers** → uygulamanın App ID'si (paket kimliği) → **Sign In with Apple** kutusunu işaretleyip kaydedin.
2. Identifiers → **+** → **Services IDs** → açıklama "Chess Civilizations web girişi", kimlik örneğin `com.chesscivilizations.signin` (paket kimliğinden farklı olmalı) → kaydedin. Sonra bu Services ID'yi açın, **Sign In with Apple** → **Configure**: Primary App ID = uygulamanınki, **Domains**: `chesscivilization.com`, **Return URLs**: `https://chesscivilization.com/auth/apple/callback` → kaydedin. Bu kimlik `APPLE_CLIENT_ID` olur.
3. **Keys** → **+** → ad "Chess Civilizations giriş", **Sign In with Apple** → Configure → Primary App ID → kaydedin → **Download**. `.p8` dosyası yalnızca bir kez indirilebilir; güvenli bir yerde saklayın. Sayfadaki **Key ID** `APPLE_KEY_ID` olur. **Team ID** sağ üstte (ya da Membership sayfasında) yazar: `APPLE_TEAM_ID`.
4. `.p8` dosyasını sunucuya kopyalayın (Windows PowerShell'de, dosyanın bulunduğu klasörde; dosya adını kendi dosyanızınkiyle değiştirin):

   ```bash
   scp AuthKey_XXXXXXXXXX.p8 root@chesscivilization.com:/etc/chess-apple.p8
   ```

   Sonra sunucuda yalnızca oyun kullanıcısı okuyabilsin:

   ```bash
   chown chess:chess /etc/chess-apple.p8 && chmod 600 /etc/chess-apple.p8
   ```

**Sunucuda:** servisin okuduğu ayar dosyasına (bu rehberle kurulduysa `/etc/chess.env`; kurulum farklıysa adı başka olabilir, ör. `/etc/chess-civ.env`; doğrusunu `systemctl cat chess-civ | grep EnvironmentFile` gösterir) `PUBLIC_URL=https://chesscivilization.com` ve yukarıdaki altı satırı ekleyin (şablon 5. bölümde), sunucuyu yeniden başlatın:

```bash
systemctl restart chess-civ
```

Deneme:

1. Sunucu ayarları görüyor mu (değerleri göstermez, yalnızca sayar; yalnızca Google kuruluysa 3, Apple da kuruluysa 7 çıkmalı):
   ```bash
   tr '\0' '\n' < /proc/$(systemctl show -p MainPID --value chess-civ)/environ | grep -cE '^(PUBLIC_URL|GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET|APPLE_CLIENT_ID|APPLE_TEAM_ID|APPLE_KEY_ID|APPLE_PRIVATE_KEY_FILE)='
   ```
   Eksikse bir satır yazılmamış, yanlış dosyaya yazılmış ya da servis yeniden başlatılmamıştır.
2. `/api/auth/providers` oturum gerektirir. Oturumsuz isteğin **401** alması beklenir. Oyunda **Profil → Hesap ve maçlar** bölümüne girin. Kullanılamayan sağlayıcının düğmesi pasif görünür. Hizmeti yeniden açtıktan sonra **Tekrar dene** ile durumu güncelleyin.

Oyunda Profil → Hesap → **Google ile devam et**. Giriş sayfası "redirect_uri_mismatch" derse Google'daki dönüş adresi yukarıdakiyle birebir aynı değildir. Hata günlüğü: `journalctl -u chess-civ -n 50` (`oauth_failed` satırları yalnızca hata kodunu içerir; adres ya da kimlik yazılmaz).

iPhone ve iPad'de giriş sayfası oyunun üstünde Apple'ın güvenli penceresinde açılır ve bitince kendiliğinden kapanır. Android ve Windows'ta sayfa tarayıcıda açılır; bittiğinde sayfadaki **Chess Civilizations'ı aç** bağlantısı uygulamayı öne getirir. Oyun her iki saniyede bir sunucuya sorar; bağlantıya basılmasa da oyuna dönülünce giriş tamamlanmış olur.

**Destek:** Oyuncu hesabına giremiyorsa Google'ın ya da Apple'ın hesap kurtarma sayfasına yönlendirin; oyunun tutacağı bir şifre yoktur. Bir oyuncunun hesabını bulmak için (oyuncu kendi adresinden yazdıysa):

```bash
cd /srv/chess/app && sudo -u chess env $(cat /etc/chess.env | xargs) npm run admin -- find oyuncu@ornek.com
```

### Android ve web'de satış (Medeniyet Değişikliği)

iPhone satışı sunucuda ayar istemez. Android ve web'de satış, aşağıdaki satırlar servisin ayar dosyasına yazılıp sunucu yeniden başlatılınca açılır; satır yoksa o satış kapalı kalır ve kimseden ödeme istenmez.

**Google Play**
1. Play Console'da ödeme profilini (satıcı hesabı) oluşturun; yeni derlemeyi bir test kanalına yükleyin.
2. Ürünü oluşturup etkinleştirin: alanlar `docs/magaza-metinleri.md` → "Google Play → uygulama içi ürün".
3. **Play ile para kazanma → Para kazanma kurulumu → Lisanslama** altındaki anahtarı (herkese açık, `MIIB…`) sunucuya yazın:

```
GOOGLE_PLAY_PUBLIC_KEY=PLAY_LISANS_ANAHTARI
```

**Web (Paddle)**
1. [paddle.com](https://www.paddle.com) hesabı açın; işletme ve kimlik doğrulaması Paddle'da yapılır. Önce ücretsiz **sandbox** hesabında deneyin (`sandbox-vendors.paddle.com`; anahtarları `test_` ile başlar).
2. **Catalog:** ürün "Civilization Change", tek seferlik fiyat 2,99 USD, **vergi fiyata dâhil** (oyunda görünen fiyat ödenen fiyat olsun). Fiyatın kimliği `pri_…`.
3. **Checkout → Website approval:** `chesscivilization.com` (Paddle canlı siteyi inceler: ürün ve fiyat sayfası `legal/pricing.html`, iade sayfası `legal/refunds.html`, koşullar ve gizlilik yayında olmalı; web satışında iade süresi 30 gün; ne satıldığı, fiyatı ve alıcının ne aldığı ilk ekranın altındaki tanıtım bölümünde yazar: Paddle başvuruları ürünü göremediği için geri çevirdi: ikincisinde bilgi, açılış filminin altında kalıyordu; üçüncüsünden sonra üst menü, özellik listesi ve makinelerin okuduğu ürün bilgisi (JSON-LD, sitemap) eklendi; sonraki aynı yanıttan sonra ürünün kendi sayfası (`legal/pricing.html`: ne alındığı, görselleri, fiyatı, teslimi) ve giriş ekranında kaybolmayan fiyat satırı eklendi. Yeniden göndermeden önce Paddle'ın ret e-postası yanıtlanıp bir kişinin incelemesi istenir); **Checkout settings → Default payment link:** `https://chesscivilization.com/`.
4. **Developer tools → Authentication → Client-side tokens:** yeni anahtar (`live_…`; herkese açıktır). API anahtarı gerekmez.
5. **Developer tools → Notifications:** adres `https://chesscivilization.com/api/shop/paddle/notifications`, olaylar `transaction.completed`, `adjustment.created`, `adjustment.updated`. Çıkan **secret key** gizlidir; yalnızca sunucuya yazılır.

```
PADDLE_CLIENT_TOKEN=PADDLE_ISTEMCI_ANAHTARI
PADDLE_PRICE_ID=PADDLE_FIYAT_KIMLIGI
PADDLE_WEBHOOK_SECRET=PADDLE_BILDIRIM_GIZLI_ANAHTARI
```

Üçünden biri eksikse ya da yanlış türdeyse sunucu açılmaz ve nedenini günlüğe yazar. Satışı kapatmak için üç satırı da silin.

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
| Bir oyuncuya belirli bir ad vermek (hesaplı oyuncu adını kendisi değiştiremez) | `A rename <oyuncu kimliği> Yeni Ad` |
| Çevrimiçi oyunu kapatmak (açık bağlantısı hemen kapanır, giriş yapamaz, sıralamalardan çıkar) | `A ban <oyuncu kimliği>` |
| Yasağı kaldırmak | `A unban <oyuncu kimliği>` |
| Bir sorun yoksa şikâyeti kapatmak | `A dismiss <oyuncu kimliği>` |

`ban`, `rename` ve `dismiss` o oyuncunun açık şikâyetlerini kapatır. Yasaklı oyuncu bilgisayara karşı oynamaya, derslere ve bulmacalara devam edebilir; verilerini indirebilir ve hesabını silebilir.

Mağaza açıklamaları (TR/EN, karakter sınırları denetlendi) ve form yanıtları: [`docs/magaza-metinleri.md`](magaza-metinleri.md).

## 7. Android (Google Play)

Ayrıntılı adımlar: [`docs/android.md`](android.md). Özetle:

1. Özel derleme deposunda **Actions → Chess Civilizations Android (Unity) → Run workflow**: iPhone'dakiyle aynı Unity oyunu derlenir.
2. `android-apk` çıktısını telefona kurup deneyin.
3. `android-aab` çıktısını yükleme anahtarınızla imzalayın (`jarsigner`), Play Console'da **Dahili test** kanalına yükleyin.
4. Play Console: mağaza girişi, ekran görüntüleri, gizlilik politikası adresi, **Veri güvenliği** formu, içerik derecelendirmesi.
5. Kişisel hesapta: **12 test kullanıcısıyla 14 gün kapalı test**, sonra üretim başvurusu.

## 8. iOS (App Store)

Ayrıntılı adımlar: [`docs/ios.md`](ios.md). Bir **Mac** gerekir (kendi Mac'iniz, bir arkadaşınızınki ya da MacinCloud gibi kiralık bir bulut Mac). Özetle:

1. Mac'te depoyu indirip: `VITE_ONLINE_SERVER=https://chess.example.com VITE_PUBLIC_URL=https://chess.example.com/ npm run ios`.
2. Xcode'da Team seçin, paket kimliğini ayarlayın, gerçek bir iPhone'da deneyin.
3. **Product → Archive → Distribute** ile App Store Connect'e yükleyin; önce **TestFlight** ile deneyin.
4. App Store Connect: ekran görüntüleri (6,9" iPhone ve 13" iPad), açıklama, gizlilik politikası, "App Privacy" (e-posta adresi, kullanıcı kimliği ve satın alma geçmişi; izleme yok), yaş derecelendirmesi.
   - **Uygulama içi satın alma:** Paid Apps sözleşmesi, banka ve vergi bilgileri; Medeniyet Değişikliği ürünü. Alan alan değerler: [`docs/magaza-metinleri.md`](magaza-metinleri.md) → "App Store → uygulama içi satın alma". Sunucuda ek ayar ya da gizli değişken gerekmez.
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
- [ ] Destek adresi çalışıyor; Google ve Apple ile giriş web'de ve bir telefonda bir kez denendi.

Sonrası için:
- **Sürüm numaraları:** her mağaza yüklemesinde Android `versionCode` ve iOS Build numarası bir artar. `package.json` → `version` Windows sürümüdür.
- **Sunucu önce güncellenir**, uygulamalar sonra. Sunucu eski uygulamaları desteklemeye devam eder (bulut kaydı sürümlüdür, `v: 1`).

## 2. aşama (sonra)

- **Yerel Apple düğmesi:** iOS'ta Google ve Apple ile giriş, oyunun üstünde açılan güvenli pencerede sağlayıcının web sayfasıyla yapılıyor (`ASWebAuthenticationSession`). Apple'ın tamamen yerel girişi (`ASAuthorizationController`) istenirse ayrıca eklenir; bunun için sunucunun paket kimliğine verilen jetonları da kabul etmesi gerekir.
- **Ölçek:** binlerce eşzamanlı oyuncuda ikinci bir süreç ve yönetilen PostgreSQL (`docs/online.md` → "Birden fazla süreç").

## Kim ne yapar?

| Sizin yapmanız gerekenler | Benim yapabileceklerim |
|---|---|
| Hesapları açmak ve ödemeleri yapmak (alan adı, VPS, Apple, Google) | Gizlilik politikası ve kullanım koşulları taslağı |
| Paket kimliğine ve uygulama adına karar vermek | Paket kimliğini her yerde değiştirmek |
| VPS'e bağlanıp yukarıdaki komutları çalıştırmak (isterseniz ekran paylaşarak birlikte) | Mağaza açıklamaları (TR/EN) ve ekran görüntüleri |
| Mac ile iOS derlemesi, Android Studio ile imzalı paket | Sunucu kurulumunu tek komuta indiren bir betik |
| Mağaza formlarını göndermek | 2. aşama doğrulama kodları |
