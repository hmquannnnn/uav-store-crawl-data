# UAV Store Product Crawler

Collects public DJI product data into local seed files for UAV Store.

The crawler writes:

```text
uav-store-crawl-product/
  product-data/
    products.json
    images/
      dji-mini-4-pro/
        01-dji-mini-4-pro.jpg
        ...
```

Each product in `products.json` includes:

- `name`
- `description`
- `specs`
- `spec_sections`
- `images`
- `source_urls`
- optional seed fields like `category_id`, `price`, `stock_quantity`

## Usage

### 1. Discover DJI Product URLs

Install Playwright once:

```bash
npm install
npx playwright install chromium
```

Run discovery:

```bash
node src/discover-dji-urls.js
```

This writes:

```text
product-data/products.seed.generated.json
product-data/products.seed.generated.rejected.json
```

Discovery sources live in `discover.sources.json`.

Useful options:

```bash
node src/discover-dji-urls.js --headed
node src/discover-dji-urls.js --max-sources 1 --max-products 10
node src/discover-dji-urls.js --no-verify-specs
```

Review `product-data/products.seed.generated.json` before crawling details. It may include accessories or non-UAV products depending on the source pages DJI exposes.

### 2. Keep UAV-Related Products Only

The DJI Vietnam collection contains non-UAV products such as Osmo, Mic, RS, ROMO, and memory cards. Filter the generated seed before crawling details:

```bash
npm run filter:uav-seed
```

This writes:

```text
product-data/products.seed.generated.uav.json
product-data/products.seed.generated.uav.rejected.json
```

Category IDs are configured in `category-map.uav.json`:

```json
{
  "Drone/UAV": 1,
  "UAV nông nghiệp": 2,
  "Phụ kiện UAV": 3
}
```

If you already crawled details, filter the detailed product file:

```bash
npm run filter:uav-products
```

### 3. Crawl Product Details

From this folder:

```bash
node src/crawl-dji.js
```

Dry run without downloading images:

```bash
node src/crawl-dji.js --dry-run --skip-images
```

Custom input/output:

```bash
node src/crawl-dji.js \
  --input products.seed.json \
  --output product-data/products.json \
  --images-dir product-data/images \
  --max-images 8
```

Use discovered URLs as crawler input:

```bash
node src/crawl-dji.js \
  --input product-data/products.seed.generated.uav.json \
  --max-images 8
```

### 4. Normalize Specs

Normalize raw crawler specs into fixed UAV templates before importing:

```bash
npm run normalize:specs
```

This writes:

```text
product-data/products.uav.normalized.json
```

Spec templates live in:

```text
spec-templates.uav.json
```

The normalizer keeps the backend `specs` as JSONB, but changes the JSON shape
from free-form raw text into versioned groups such as `aircraft`, `camera`,
`gimbal`, `sensing`, `battery`, `spraying`, and `spreading`. Missing required
fields are generated so every product is ready for import.

### 5. Import Products Into UAV Store

The import script uses the same flow as the admin UI:

1. `GET /api/products/new-id`
2. `POST /api/files/presigned-url`
3. `PUT` local image bytes to MinIO presigned URL
4. `POST /api/products`
5. `PATCH /api/inventory/:product_id/stock`

Dry run first:

```bash
npm run import:dry -- --limit 2
```

Import with an existing admin token:

```bash
ADMIN_TOKEN="<admin-access-token>" npm run import:products -- \
  --skip-imported
```

Or let the script login as admin:

```bash
npm run import:products -- \
  --skip-imported
```

Useful options:

```bash
npm run import:products -- --api-base http://api.uav-store.io.vn/api
npm run import:products -- --storage-base http://storage.uav-store.io.vn
npm run import:products -- --default-price 1000000
npm run import:products -- --max-images 5
```

Import progress is written after every product:

```text
product-data/import-results.normalized.json
```

Use `--skip-imported` when rerunning after a failure. Products with missing `price`
use `--default-price` because the product API requires a non-negative price.

## Input Format

Edit `products.seed.json`:

```json
[
  {
    "name": "DJI Mini 4 Pro",
    "page_url": "https://www.dji.com/mini-4-pro",
    "specs_url": "https://www.dji.com/mini-4-pro/specs",
    "category_id": 1,
    "price": 18990000,
    "stock_quantity": 20
  }
]
```

## Notes

- The script only uses public pages.
- It does not call private DJI store APIs.
- Images are downloaded locally so the import step can upload them into MinIO later.
- Be polite when crawling: keep the default delay and avoid large repeated runs.
