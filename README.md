## Info ##
Một trang web hiển thị thông tin mua hàng công nghệ + nhiều thứ khác chưa tìm hiểu
## Progress ##
Đã làm xong phần SQL để login và chính trang login, đang làm việc hoàn thành form signup và tạo trang chính.

## Icecat feature popularity ##
The search page calls the feature-popularity endpoint through `workers/icecat-proxy.js`.
Configure the Cloudflare Worker secret `ICECAT_FEATURE_POPULARITY_ACCESS_KEY` with an
Icecat Access-Key, then redeploy the Worker. Keep this key in Worker secrets; do not
put it in browser scripts or `scripts/config.js`.

The search page also loads the feedback-sorted Computers & Peripherals catalog from
Icecat's search endpoint through `/api/catalog-search` on the same Worker. Redeploy
the Worker after updating `workers/icecat-proxy.js` for live catalog results. Product
details continue to load through the existing Icecat API proxy, and catalog cards
using Icecat's logo or a missing-image placeholder are excluded.

## Login
The login form sends credentials to `/api/login` on the same Worker. Configure the
Cloudflare Worker secret `USERS_DATABASE_AUTH_TOKEN` with a Turso token that can read
the `users` table, then redeploy. Revoke and replace the old database token that was
previously included in `scripts/config.js`.

The current `users` table stores plaintext passwords, and the Worker compares them
directly. This is only suitable for a prototype; use salted password hashes before
using real accounts.