<div align="center">

# 🧩 Saudi Invoice API

**REST API for Saudi simplified tax invoices: VAT totals, ZATCA (Fatoora) QR codes, amounts in Arabic words, and IBAN / national ID / VAT number validation.**

**واجهة برمجية (REST API) للفواتير الضريبية المبسطة: حساب الضريبة، رمز QR حسب هيئة الزكاة، التفقيط، والتحقق من الآيبان والهوية والرقم الضريبي.**

### [📖 API docs | التوثيق](https://amenalseady11.github.io/saudi-invoice-api/)

![CI](https://github.com/amenalseady11/saudi-invoice-api/actions/workflows/ci.yml/badge.svg) ![License: MIT](https://img.shields.io/badge/license-MIT-green) ![Node 20+](https://img.shields.io/badge/node-20%2B-339933) ![Zero dependencies](https://img.shields.io/badge/dependencies-0-blue) ![OpenAPI 3.1](https://img.shields.io/badge/OpenAPI-3.1-6ba539) ![Docker](https://img.shields.io/badge/docker-ready-2496ed)

</div>

---

## ✨ What it does

| Endpoint | What you get |
|---|---|
| `POST /v1/invoices/calculate` | Line, VAT and invoice totals (VAT-exclusive or VAT-inclusive prices, discounts), plus the total in Arabic and English words |
| `POST /v1/invoices` | A stored, numbered invoice (`INV-000001`…) with the ZATCA QR payload |
| `GET /v1/invoices` · `GET /v1/invoices/{id}` · `DELETE …` | List (paging and search), read by id or number, delete |
| `GET /v1/invoices/{id}/qr.svg` | The invoice QR code as an SVG image |
| `POST /v1/zatca/qr` · `POST /v1/zatca/qr/decode` | Build or read a TLV + Base64 ZATCA QR payload, with checks for common mistakes |
| `GET /v1/validate/{iban\|national-id\|vat\|mobile}/{value}` | Saudi IBAN with bank name, national ID / Iqama, VAT number, mobile number |
| `GET /v1/tafqeet?amount=1235.5&currency=SAR` | فقط ألف ومائتان وخمسة وثلاثون ريالاً سعودياً وخمسون هللة لا غير |

## 🏗️ Engineering

- **Zero runtime dependencies:** plain Node.js `http`, no framework, no `npm install`.
- **OpenAPI 3.1 spec** (`openapi.json`) with a built-in docs page at `/docs`. A test checks that every documented path is actually served.
- **Consistent errors:** `{ "error": { "code", "message", "details": [{ "field", "message" }] } }` with proper status codes (400, 401, 404, 405, 413, 415, 422, 429).
- **Input validation** that names every bad field, a body size limit and content-type checks.
- **Security basics:** optional API key (`x-api-key`, constant-time compare), per-IP rate limiting with `ratelimit-*` and `retry-after` headers, CORS with preflight, `nosniff`.
- **Observability:** JSON access logs with a request id (`x-request-id`, passed through when the client sends one), `/health` endpoint, graceful shutdown on `SIGTERM`.
- **Storage:** JSON file with atomic writes and serialized saves, or `:memory:`. The store has a small interface (`create`, `get`, `list`, `remove`) so it can be swapped for PostgreSQL or SQL Server.
- **Docker** image on `node:22-alpine`, running as a non-root user with a health check, and **GitHub Actions CI** on Node 20 and 22 plus a Docker build and smoke test.
- The invoice, QR, validation and tafqeet logic comes from three of my open-source libraries, bundled in `src/lib`: [zatca-qr-invoice](https://github.com/amenalseady11/zatca-qr-invoice), [saudi-validators](https://github.com/amenalseady11/saudi-validators) and [tafqeet-js](https://github.com/amenalseady11/tafqeet-js).

## 🚀 Run it

```bash
git clone https://github.com/amenalseady11/saudi-invoice-api.git
cd saudi-invoice-api
npm start          # http://localhost:3000/docs  (Node 20+)
npm test           # 11 test groups against a real server on a random port
```

With Docker:

```bash
docker build -t saudi-invoice-api .
docker run -p 3000:3000 -e API_KEY=change-me -v invoices:/data saudi-invoice-api
```

Settings (environment variables, see `.env.example`): `PORT`, `API_KEY`, `DATA_FILE`, `RATE_LIMIT_PER_MINUTE`, `CORS_ORIGIN`, `LOG`.

## 🧪 Example

```bash
curl -X POST http://localhost:3000/v1/invoices \
  -H 'content-type: application/json' \
  -d '{
    "seller": { "name": "Sample Trading Est.", "vatNumber": "310122393500003" },
    "buyer":  { "name": "Customer Co." },
    "issuedAt": "2026-12-14T10:30:00+03:00",
    "lines": [
      { "name": "Website design", "quantity": 1, "unitPrice": 2500 },
      { "name": "Annual hosting", "quantity": 1, "unitPrice": 600, "discount": 100 }
    ]
  }'
```

```json
{
  "id": "6f0c…",
  "number": "INV-000001",
  "issuedAt": "2026-12-14T07:30:00Z",
  "totals": {
    "subtotal": 3100, "discount": 100, "taxable": 3000, "vatTotal": 450, "total": 3450, "currency": "SAR",
    "amountInWords": {
      "ar": "فقط ثلاثة آلاف وأربعمائة وخمسون ريالاً سعودياً لا غير",
      "en": "Three thousand four hundred fifty Saudi Riyals only"
    }
  },
  "zatcaQr": "ARNTYW1wbGUgVHJhZGluZyBFc3QuAg8zMTAx…"
}
```

Then `GET /v1/invoices/INV-000001/qr.svg` returns the QR code to print on the invoice.

## 📁 Layout

```
src/
  server.js     # reads env, starts the server, graceful shutdown
  app.js        # routes, auth, rate limit, CORS, logging
  http.js       # JSON body parsing, responses, errors, tiny router
  invoices.js   # input validation and invoice building
  store.js      # JSON file store (swap for a database)
  lib/          # bundled MIT libraries
test/api.test.js
openapi.json · index.html (docs) · Dockerfile · .github/workflows/ci.yml
```

## ⚠️ Scope

The QR code covers ZATCA's phase 1 (generation) requirements. Phase 2 (integration) also needs signed UBL XML invoices, a cryptographic stamp and reporting to ZATCA through an onboarded solution; that is not part of this project.

## 📄 License

[MIT](LICENSE). Not affiliated with ZATCA. ⭐ إذا أفادك المشروع، النجمة تساعد غيرك يلقاه.
