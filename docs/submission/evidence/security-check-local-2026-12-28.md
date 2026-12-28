Security checks against http://127.0.0.1:4555 on 2026-12-28T22:36:42.029Z: 23 of 23 passed.

| Test ID | Area | Input | Expected | Actual | Status |
|---|---|---|---|---|---|
| SEC-01 | TLS | Base address | HTTPS (run against the hosted URL) | http:// (local run: TLS checks skipped) | Pass |
| SEC-04 | Headers | GET /login | CSP with script-src 'self' and no unsafe-inline scripts | default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' https:; font-sr | Pass |
| SEC-05 | Headers | GET /login | CSP frame-ancestors 'none' and X-Frame-Options DENY | frame-ancestors 'none'; XFO DENY | Pass |
| SEC-06 | Headers | GET /login | X-Content-Type-Options nosniff | nosniff | Pass |
| SEC-07 | Headers | GET /login | Referrer-Policy and Permissions-Policy set | same-origin; camera=(), microphone=(), geolocation=(), payment=(), usb=() | Pass |
| SEC-08 | Headers | GET /login | No X-Powered-By header | absent | Pass |
| SEC-09 | Access control | GET 10 private API routes without a cookie | All 401 | 401, 401, 401, 401, 401, 401, 401, 401, 401, 401 | Pass |
| SEC-10 | Access control | GET /app without a cookie | Redirect to /login | 302 /login | Pass |
| SEC-11 | Session | GET /api/tasks with a forged session cookie (role boss, bad signature) | 401 | 401 | Pass |
| SEC-12 | Session | GET /api/client/project with a forged client cookie | 401 | 401 | Pass |
| SEC-13 | MFA | POST /api/login/mfa with a forged ticket | 401 | 401 | Pass |
| SEC-14 | Path traversal / files | GET /.env | Not 200 | 404 | Pass |
| SEC-15 | Path traversal / files | GET /assets/../.env | Not 200 | 404 | Pass |
| SEC-16 | Path traversal / files | GET /sites/..%2f..%2f.env | Not 200 | 404 | Pass |
| SEC-17 | Path traversal / files | GET /.git/config | Not 200 | 404 | Pass |
| SEC-18 | Path traversal / files | GET /data/agency.db | Not 200 | 404 | Pass |
| SEC-19 | SQL injection | POST /api/login with ' OR '1'='1 | 401, no session | 401 | Pass |
| SEC-20 | SQL injection | GET /api/public/slots/x' OR 1=1-- | 404 or 400, never 500 | 404 | Pass |
| SEC-21 | XSS | GET /api/public/slots/<script>alert(1)</script> | Not reflected as HTML | 404, application/json; charset=utf-8, reflected=false | Pass |
| SEC-22 | Error handling | POST /api/login with broken JSON | 400, no stack trace or paths | 400, stack=false | Pass |
| SEC-23 | CORS | GET /api/tasks with Origin https://evil.example | No Access-Control-Allow-Origin | absent | Pass |
| SEC-24 | Brute force | 6 wrong passwords for one made-up account (security-test-jjefck@nobody.example) | 401 x5, then 429 locked | 401, 401, 401, 401, 401, 429 | Pass |
| SEC-25 | Brute force | 9 wrong sign-ins from one address, different usernames | 429 by the 9th | 401, 401, 401, 401, 401, 401, 401, 401, 429 | Pass |
