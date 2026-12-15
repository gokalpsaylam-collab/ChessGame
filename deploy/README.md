# Chess Civilizations oyun sunucusu

Ubuntu 22.04, 24.04, 26.04 veya Debian 12/13 üzerinde root hesabıyla çalıştırın.
Kurulum Docker ve Compose gerektirir. Docker yoksa betik resmi APT deposunu kullanır.
Mevcut Docker kurulumunda Compose v2 veya sonrası bulunmalıdır. Eski containerd veya runc paketlerini otomatik kaldırmaz.

~~~bash
apt-get update && apt-get install -y git ca-certificates
git clone --depth 1 --filter=blob:none --sparse https://github.com/gokalpsaylam-collab/ChessGame.git /opt/chess-civilizations
cd /opt/chess-civilizations
git sparse-checkout set deploy server src
bash deploy/install.sh
curl -fsS http://127.0.0.1:18787/health
~~~

Sağlık yanıtında `"ok":true` beklenir. PostgreSQL yalnızca Compose ağında çalışır.
Veriler chess-civilizations_chessdata biriminde kalır. Veritabanını ve
/etc/chess-civilizations/server.env dosyasını ayrı, güvenli bir yerde yedekleyin.
Bu dosyayı Git'e eklemeyin. Testleri canlı veritabanında çalıştırmayın.

## Güncelleme

Önce yedek alın. Veritabanı geçişleri sunucu başlarken otomatik uygulanır.

~~~bash
cd /opt/chess-civilizations
git pull --ff-only && bash deploy/install.sh
docker compose --env-file /etc/chess-civilizations/server.env -f deploy/compose.yaml logs --tail 50 game
~~~

## İnternete açma

Kurulum mevcut web sitesini veya Nginx ayarlarını değiştirmez. Yeni oyun alan adını
sunucuya yönlendirin ve geçerli TLS sertifikası hazırlayın. server.env dosyasında
CHESS_HOST değerini chess.invalid yerine yalnızca alan adı olarak ayarlayın.
Kurulum betiğini tekrar çalıştırın. chess-nginx.conf dosyasını yalnızca oyuna
ayrılan HTTPS server bloğuna dahil edin. Nginx yapılandırmasını nginx -t ile
doğruladıktan sonra yeniden yükleyin. Dışarıdan HTTPS /health ve WSS /ws bağlantısını
doğrulayın. Unity ayarlarındaki sunucu adresine HTTPS kök adresini girin.
Arkadaş maçı davet koduyla çalışır. Sıralı maçta iki oyuncu da hesap açmalıdır.
