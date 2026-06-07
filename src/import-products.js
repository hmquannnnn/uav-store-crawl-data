#!/usr/bin/env node

const fs = require('node:fs/promises');
const path = require('node:path');

const PROJECT_ROOT = path.resolve(__dirname, '..');

const DEFAULTS = {
  input: 'product-data/products.uav.normalized.json',
  results: 'product-data/import-results.normalized.json',
  apiBase: process.env.API_BASE_URL || 'http://api.uav-store.io.vn/api',
  storageBase: process.env.STORAGE_BASE_URL || 'http://storage.uav-store.io.vn',
  token: '',
  email: process.env.ADMIN_EMAIL || 'admin@gmail.com',
  password: process.env.ADMIN_PASSWORD || '@Quanminh2003',
  defaultPrice: Number(process.env.DEFAULT_PRODUCT_PRICE || 100000),
  maxImages: Number(process.env.MAX_IMAGES || 8),
  limit: 0,
  dryRun: false,
  skipImported: true,
};

function printHelp() {
  console.log(`Usage:
  node src/import-products.js [options]

Options:
  --input <path>             Product JSON array. Default: ${DEFAULTS.input}
  --results <path>           Import result file. Default: ${DEFAULTS.results}
  --api-base <url>           API base URL. Default: ${DEFAULTS.apiBase}
  --storage-base <url>       Public MinIO base URL. Default: ${DEFAULTS.storageBase}
  --token <jwt>              Admin access token. If omitted, script logs in with the hard-coded admin.
  --email <email>            Admin email for login. Or set ADMIN_EMAIL.
  --password <password>      Admin password for login. Or set ADMIN_PASSWORD.
  --default-price <number>   Used when product.price is missing. Default: ${DEFAULTS.defaultPrice}
  --max-images <number>      Max images uploaded per product. Default: ${DEFAULTS.maxImages}
  --limit <number>           Import only first N products.
  --dry-run                  Validate and print actions without calling APIs.
  --skip-imported            Skip products already marked success in results file.
  --help                     Show this help.

Examples:
  node src/import-products.js --dry-run --limit 2
  node src/import-products.js --skip-imported
`);
}

function parseArgs(argv) {
  const args = { ...DEFAULTS };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[i];
    };

    switch (arg) {
      case '--input':
        args.input = next();
        break;
      case '--results':
        args.results = next();
        break;
      case '--api-base':
        args.apiBase = next();
        break;
      case '--storage-base':
        args.storageBase = next();
        break;
      case '--token':
        args.token = next();
        break;
      case '--email':
        args.email = next();
        break;
      case '--password':
        args.password = next();
        break;
      case '--default-price':
        args.defaultPrice = Number(next());
        break;
      case '--max-images':
        args.maxImages = Number(next());
        break;
      case '--limit':
        args.limit = Number(next());
        break;
      case '--dry-run':
        args.dryRun = true;
        break;
      case '--skip-imported':
        args.skipImported = true;
        break;
      case '--help':
      case '-h':
        args.help = true;
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!Number.isFinite(args.defaultPrice) || args.defaultPrice < 0) {
    throw new Error('--default-price must be a non-negative number');
  }
  if (!Number.isInteger(args.maxImages) || args.maxImages < 0) {
    throw new Error('--max-images must be a non-negative integer');
  }
  if (!Number.isInteger(args.limit) || args.limit < 0) {
    throw new Error('--limit must be a non-negative integer');
  }

  args.apiBase = args.apiBase.replace(/\/+$/, '');
  args.storageBase = args.storageBase.replace(/\/+$/, '');
  args.input = resolveProjectPath(args.input);
  args.results = resolveProjectPath(args.results);

  return args;
}

function resolveProjectPath(filePath) {
  return path.isAbsolute(filePath) ? filePath : path.resolve(PROJECT_ROOT, filePath);
}

async function readJsonArray(filePath) {
  const raw = await fs.readFile(filePath, 'utf8');
  const data = JSON.parse(raw);
  if (!Array.isArray(data)) throw new Error(`${filePath} must contain a JSON array`);
  return data;
}

async function readResults(filePath) {
  try {
    return await readJsonArray(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return [];
    throw err;
  }
}

async function writeResults(filePath, results) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
}

function sourceKey(product) {
  return product?.source_urls?.page || product?.page_url || product?.slug || product?.name;
}

function unwrapApiResponse(json) {
  if (json && typeof json === 'object' && Object.prototype.hasOwnProperty.call(json, 'data')) {
    return json.data;
  }
  return json;
}

async function apiRequest(args, route, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.headers || {}),
  };
  if (args.token) headers.Authorization = `Bearer ${args.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`${args.apiBase}${route}`, {
    method: options.method || 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { message: text };
    }
  }

  if (!response.ok) {
    const message = json?.message || json?.error || text || response.statusText;
    throw new Error(`${options.method || 'GET'} ${route} failed (${response.status}): ${message}`);
  }

  return unwrapApiResponse(json);
}

async function login(args) {
  if (args.token || !args.email || !args.password || args.dryRun) return;

  const data = await apiRequest(
    { ...args, token: '' },
    '/auth/login',
    {
      method: 'POST',
      body: {
        email: args.email,
        password: args.password,
      },
    },
  );

  args.token = data?.access_token || data?.accessToken || data?.token || '';
  if (!args.token) throw new Error('Login succeeded but no access token was returned');
}

async function generateProductId(args) {
  if (args.dryRun) return '00000000-0000-4000-8000-000000000000';
  const data = await apiRequest(args, '/products/new-id');
  if (!data?.product_id) throw new Error('GET /products/new-id did not return product_id');
  return data.product_id;
}

function getImageContentType(image) {
  if (image.content_type) return image.content_type;
  const ext = path.extname(image.local_path || image.file_name || '').toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'application/octet-stream';
}

async function getUploadableImages(product, maxImages) {
  const images = Array.isArray(product.images) ? product.images : [];
  const candidates = images
    .filter((image) => image.downloaded !== false && image.local_path)
    .slice(0, maxImages);

  const uploadable = [];
  for (const image of candidates) {
    const filePath = resolveProjectPath(image.local_path);
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      uploadable.push({
        ...image,
        absolute_path: filePath,
        content_type: getImageContentType(image),
        size_bytes: stat.size,
      });
    } catch {
      console.warn(`  ! Missing image file: ${image.local_path}`);
    }
  }

  return uploadable;
}

async function uploadImage(args, productId, image, index) {
  const presigned = await apiRequest(args, '/files/presigned-url', {
    method: 'POST',
    body: {
      file_type: 'product',
      content_type: image.content_type,
      product_id: productId,
    },
  });

  if (!presigned?.presigned_url || !presigned?.file_path) {
    throw new Error('Presigned URL response is missing presigned_url or file_path');
  }

  const file = await fs.readFile(image.absolute_path);
  const uploadResponse = await fetch(presigned.presigned_url, {
    method: 'PUT',
    headers: {
      'Content-Type': image.content_type,
    },
    body: file,
  });

  if (!uploadResponse.ok) {
    const text = await uploadResponse.text();
    throw new Error(`PUT presigned URL failed (${uploadResponse.status}): ${text || uploadResponse.statusText}`);
  }

  return {
    url: `${args.storageBase}/${presigned.file_path}`,
    display_order: index,
    is_primary: index === 0,
  };
}

function normalizeSpecs(product) {
  if (product.specs && typeof product.specs === 'object' && !Array.isArray(product.specs)) {
    return product.specs;
  }

  if (product.spec_sections && typeof product.spec_sections === 'object') {
    const specs = {};
    for (const [sectionName, section] of Object.entries(product.spec_sections)) {
      if (section && typeof section === 'object' && !Array.isArray(section)) {
        for (const [key, value] of Object.entries(section)) {
          const label = sectionName ? `${sectionName} - ${key}` : key;
          specs[label] = String(value ?? '');
        }
      }
    }
    return specs;
  }

  return {};
}

function buildPayload(product, productId, images, args) {
  const price = Number(product.price ?? args.defaultPrice);
  if (!Number.isFinite(price) || price < 0) {
    throw new Error(`Invalid price for ${product.name}`);
  }

  const name = String(product.name || '').trim();
  if (!name) throw new Error('Product name is required');

  const truncatedName = name.length > 50 ? name.slice(0, 50).trimEnd() : name;
  if (truncatedName !== name) {
    console.warn(`  ! Name is longer than 50 chars. Truncated to: ${truncatedName}`);
  }

  return {
    product_id: productId,
    name: truncatedName,
    description: product.description ? String(product.description) : undefined,
    price,
    specs: normalizeSpecs(product),
    category_id: product.category_id ?? undefined,
    images,
  };
}

async function importProduct(args, product) {
  const productId = await generateProductId(args);
  const uploadableImages = await getUploadableImages(product, args.maxImages);

  if (args.dryRun) {
    const payload = buildPayload(product, productId, [], args);
    return {
      product_id: productId,
      dry_run: true,
      payload,
      images_found: uploadableImages.length,
      images_uploaded: 0,
    };
  }

  const images = [];
  for (let i = 0; i < uploadableImages.length; i += 1) {
    const uploaded = await uploadImage(args, productId, uploadableImages[i], i);
    images.push(uploaded);
  }

  const payload = buildPayload(product, productId, images, args);
  const createdProduct = await apiRequest(args, '/products', {
    method: 'POST',
    body: payload,
  });

  const stockQuantity = Number(product.stock_quantity ?? 0);
  let inventory = null;
  if (Number.isInteger(stockQuantity) && stockQuantity >= 0) {
    inventory = await apiRequest(args, `/inventory/${productId}/stock`, {
      method: 'PATCH',
      body: { stock_quantity: stockQuantity },
    });
  }

  return {
    product_id: productId,
    created_product_id: createdProduct?.id,
    inventory,
    images_uploaded: images.length,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const products = await readJsonArray(args.input);
  const existingResults = await readResults(args.results);
  const succeededKeys = new Set(
    existingResults
      .filter((item) => item.success && !item.dry_run)
      .map((item) => item.source_key)
      .filter(Boolean),
  );

  const selectedProducts = args.limit > 0 ? products.slice(0, args.limit) : products;
  if (!args.dryRun && !args.token && !(args.email && args.password)) {
    throw new Error('Provide --token or --email + --password to call admin APIs');
  }

  if (!args.dryRun && !args.token) {
    console.log(`Logging in as ${args.email}`);
  }
  await login(args);

  console.log(`Input: ${args.input}`);
  console.log(`Products selected: ${selectedProducts.length}`);
  console.log(`API base: ${args.apiBase}`);
  console.log(`Storage base: ${args.storageBase}`);
  console.log(`Mode: ${args.dryRun ? 'dry-run' : 'import'}`);

  const results = [...existingResults];
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  for (const product of selectedProducts) {
    const key = sourceKey(product);
    if (args.skipImported && succeededKeys.has(key)) {
      skipped += 1;
      console.log(`- Skip already imported: ${product.name}`);
      continue;
    }

    console.log(`- Importing: ${product.name}`);
    const startedAt = new Date().toISOString();
    try {
      const result = await importProduct(args, product);
      imported += 1;
      const record = {
        source_key: key,
        name: product.name,
        category_id: product.category_id,
        success: true,
        started_at: startedAt,
        finished_at: new Date().toISOString(),
        ...result,
      };
      results.push(record);
      await writeResults(args.results, results);
      console.log(`  OK product_id=${record.product_id} images=${record.images_uploaded}`);
    } catch (err) {
      failed += 1;
      const record = {
        source_key: key,
        name: product.name,
        category_id: product.category_id,
        success: false,
        started_at: startedAt,
        finished_at: new Date().toISOString(),
        error: err instanceof Error ? err.message : String(err),
      };
      results.push(record);
      await writeResults(args.results, results);
      console.error(`  FAIL ${record.error}`);
      if (!args.dryRun) break;
    }
  }

  console.log(`Done. Imported=${imported} Skipped=${skipped} Failed=${failed}`);
  console.log(`Results: ${args.results}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
