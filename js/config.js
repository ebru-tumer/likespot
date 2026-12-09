// Sitenin bağlandığı Spotify ve Google uygulamalarının kimlikleri.
// Bunlar gizli değildir (her ziyaretçinin tarayıcısına zaten gider); sadece hangi uygulamanın
// kullanıldığını belirtir. Geliştirici ayarlarından tarayıcı bazında değiştirilebilir.
export const SPOTIFY_CLIENT_ID = '43cf1f6ca1324a259dd2c4f7ea049464';
export const GOOGLE_CLIENT_ID = '379546547092-f9r10gj16eln0spqpf5b9pmlmohdse08.apps.googleusercontent.com';
// Çalma listesi linkiyle oynamak için tarayıcı API anahtarı. Google Cloud'da yalnızca
// YouTube Data API'ye ve bu sitenin adresine kısıtlı olmalı.
export const GOOGLE_API_KEY = '';
// Liste linkleriyle oynamak için yardımcı sunucunun adresi (worker/ klasörü; Cloudflare Worker).
// Spotify liste sayfalarını okur ve YouTube API anahtarını gizli tutar.
export const PROXY_URL = 'https://likespot-proxy.ebrutumer0505.workers.dev';
// Liderlik tablosu için ayrı Worker (worker-leaderboard/ klasörü; Cloudflare Worker + D1).
// Sadece takma ad, rastgele anonim kimlik, mod, puan ve en iyi seri tutulur.
export const LEADERBOARD_URL = 'https://likespot-board.ebrutumer0505.workers.dev';
