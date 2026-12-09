# LikeSpot yardımcı sunucusu

Spotify liste linklerini ve YouTube Music liste linklerini siteden okutabilmek için küçük bir Cloudflare Worker.

```bash
cd worker
npx wrangler login
npx wrangler secret put YT_KEY   # YouTube Data API anahtarı (sadece burada durur)
npx wrangler deploy
```

Deploy sonrası çıkan adresi `js/config.js` içindeki `PROXY_URL` alanına yaz.
