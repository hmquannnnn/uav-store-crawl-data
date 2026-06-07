#!/usr/bin/env node

const fs = require("fs/promises");
const path = require("path");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const DEFAULT_INPUT = path.join(PROJECT_ROOT, "products.seed.json");
const DEFAULT_OUTPUT = path.join(PROJECT_ROOT, "product-data", "products.json");
const DEFAULT_IMAGES_DIR = path.join(PROJECT_ROOT, "product-data", "images");
const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (compatible; UAVStoreProductCrawler/0.1; +https://uav-store.io.vn)";

function parseArgs(argv) {
  const args = {
    input: DEFAULT_INPUT,
    output: DEFAULT_OUTPUT,
    imagesDir: DEFAULT_IMAGES_DIR,
    maxImages: 8,
    delayMs: 1200,
    limit: 0,
    dryRun: false,
    skipImages: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];

    if (arg === "--input" && next) {
      args.input = path.resolve(next);
      i += 1;
    } else if (arg === "--output" && next) {
      args.output = path.resolve(next);
      i += 1;
    } else if (arg === "--images-dir" && next) {
      args.imagesDir = path.resolve(next);
      i += 1;
    } else if (arg === "--max-images" && next) {
      args.maxImages = Number(next);
      i += 1;
    } else if (arg === "--delay-ms" && next) {
      args.delayMs = Number(next);
      i += 1;
    } else if (arg === "--limit" && next) {
      args.limit = Number(next);
      i += 1;
    } else if (arg === "--dry-run") {
      args.dryRun = true;
    } else if (arg === "--skip-images") {
      args.skipImages = true;
    } else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return args;
}

function printHelp() {
  console.log(`
Usage:
  node src/crawl-dji.js [options]

Options:
  --input <path>       Seed JSON file. Default: products.seed.json
  --output <path>      Output products JSON. Default: product-data/products.json
  --images-dir <path>  Output image root. Default: product-data/images
  --max-images <n>     Max downloaded images per product. Default: 8
  --delay-ms <n>       Delay between products. Default: 1200
  --limit <n>          Limit number of seed products. Default: all
  --dry-run            Parse and write JSON, but mark downloaded=false
  --skip-images        Do not download image files
`);
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

function decodeHtmlEntities(value) {
  if (!value) return "";
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(parseInt(num, 10)));
}

function compactText(value) {
  return decodeHtmlEntities(value || "")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
}

function sanitizeSlug(value) {
  return compactText(value)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function parseAttrs(tag) {
  const attrs = {};
  const attrRegex = /([:@\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;

  while ((match = attrRegex.exec(tag))) {
    attrs[match[1].toLowerCase()] = decodeHtmlEntities(
      match[2] || match[3] || match[4] || "",
    );
  }

  return attrs;
}

function extractMeta(html, keys) {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));
  const metaRegex = /<meta\b[^>]*>/gi;
  let match;

  while ((match = metaRegex.exec(html))) {
    const attrs = parseAttrs(match[0]);
    const key = (
      attrs.property ||
      attrs.name ||
      attrs.itemprop ||
      ""
    ).toLowerCase();
    if (wanted.has(key) && attrs.content) {
      return compactText(attrs.content);
    }
  }

  return "";
}

function extractTitle(html) {
  const metaTitle = extractMeta(html, ["og:title", "twitter:title"]);
  if (metaTitle) return cleanProductName(metaTitle);

  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1) return cleanProductName(stripTags(h1[1]));

  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (title) return cleanProductName(stripTags(title[1]));

  return "";
}

function cleanProductName(value) {
  return compactText(value)
    .replace(/^buy\s+/i, "")
    .replace(/\s*\|\s*DJI.*$/i, "")
    .replace(/\s+-\s+DJI.*$/i, "")
    .replace(/\s+-\s+.*Official.*$/i, "")
    .trim();
}

function extractDescription(html, productName, highlights) {
  const candidates = [
    extractMeta(html, ["og:description"]),
    extractMeta(html, ["description"]),
    extractMeta(html, ["twitter:description"]),
    ...htmlToMarkedLines(html).filter(
      (line) => line.length >= 70 && line.length <= 420,
    ),
  ].filter(Boolean);

  const tokens = sanitizeSlug(productName)
    .split("-")
    .filter(
      (token) =>
        token.length > 2 && !["dji", "pro", "drone", "combo"].includes(token),
    );

  const scored = candidates
    .map((candidate) => {
      const lower = candidate.toLowerCase();
      const score = tokens.reduce(
        (total, token) => total + (lower.includes(token) ? 1 : 0),
        0,
      );
      return { candidate, score };
    })
    .sort((a, b) => b.score - a.score);

  if (scored[0]?.score > 0) {
    return compactText(scored[0].candidate);
  }

  if (highlights.length > 0) {
    return `${productName} features ${highlights.slice(0, 4).join(", ")}.`;
  }

  return `${productName} is a DJI UAV product.`;
}

function stripTags(value) {
  return decodeHtmlEntities(value || "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
}

function htmlToMarkedLines(html) {
  const marked = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<h1\b[^>]*>/gi, "\n# ")
    .replace(/<h2\b[^>]*>/gi, "\n## ")
    .replace(/<h3\b[^>]*>/gi, "\n### ")
    .replace(/<h4\b[^>]*>/gi, "\n#### ")
    .replace(/<h5\b[^>]*>/gi, "\n#### ")
    .replace(/<dt\b[^>]*>/gi, "\n#### ")
    .replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<\/dt>/gi, "\n")
    .replace(/<dd\b[^>]*>/gi, "\n")
    .replace(/<\/dd>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n* ")
    .replace(/<\/(p|div|section|article|tr|li)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n");

  return stripTags(marked)
    .split(/\n+/)
    .map((line) => compactText(line))
    .filter(Boolean);
}

function extractHighlights(html) {
  const lines = htmlToMarkedLines(html).map((line) =>
    line.replace(/^#+\s*/, ""),
  );
  const startIndex = lines.findIndex((line) =>
    /product highlights|highlights|overview/i.test(line),
  );
  if (startIndex < 0) return [];

  const highlights = [];
  for (const line of lines.slice(startIndex + 1)) {
    if (/specs|faq|downloads|buy now|where to buy/i.test(line)) break;
    if (line.length >= 8 && line.length <= 160)
      highlights.push(line.replace(/^\*\s*/, ""));
    if (highlights.length >= 8) break;
  }

  return [...new Set(highlights)];
}

function extractSpecs(html) {
  const lines = htmlToMarkedLines(html);
  const startIndex = lines.findIndex(
    (line) => /^#{0,2}\s*specs$/i.test(line) || /^specifications$/i.test(line),
  );
  const relevant = startIndex >= 0 ? lines.slice(startIndex + 1) : lines;
  const sections = {};
  const flat = {};
  let currentSection = "General";
  let currentLabel = "";
  let currentValue = [];

  const stopPatterns = [
    /^faq$/i,
    /^downloads$/i,
    /^related products$/i,
    /^where to buy$/i,
    /^product support$/i,
    /^contact us$/i,
  ];

  function flushSpec() {
    if (!currentLabel || currentValue.length === 0) return;
    const value = compactText(currentValue.join(" "));
    if (!value) return;

    if (!sections[currentSection]) sections[currentSection] = {};
    sections[currentSection][currentLabel] = value;

    const flatKey = flat[currentLabel]
      ? `${currentSection} - ${currentLabel}`
      : currentLabel;
    flat[flatKey] = value;
  }

  for (const rawLine of relevant) {
    const line = rawLine.replace(/^\*\s*/, "").trim();
    if (!line) continue;
    if (
      stopPatterns.some((pattern) => pattern.test(line.replace(/^#+\s*/, "")))
    )
      break;

    const h3 = line.match(/^###\s+(.+)/);
    const h4 = line.match(/^####\s+(.+)/);

    if (h3) {
      flushSpec();
      currentSection = compactText(h3[1]);
      currentLabel = "";
      currentValue = [];
      continue;
    }

    if (h4) {
      flushSpec();
      currentLabel = compactText(h4[1]);
      currentValue = [];
      continue;
    }

    if (currentLabel) {
      currentValue.push(line);
    }
  }

  flushSpec();
  return { specs: flat, specSections: sections };
}

function normalizeUrl(rawUrl, baseUrl) {
  if (!rawUrl) return "";
  const cleaned = decodeHtmlEntities(rawUrl)
    .replace(/\\u002F/g, "/")
    .replace(/\\\//g, "/")
    .trim();

  if (!cleaned || cleaned.startsWith("data:")) return "";

  try {
    if (cleaned.startsWith("//")) return new URL(`https:${cleaned}`).toString();
    return new URL(cleaned, baseUrl).toString();
  } catch {
    return "";
  }
}

function splitSrcSet(srcset) {
  return srcset
    .split(",")
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);
}

function extractImageCandidates(html, baseUrl, productName) {
  const candidates = [];
  const productTokens = sanitizeSlug(productName)
    .split("-")
    .filter((token) => token.length > 2);

  const metaImages = [
    extractMeta(html, ["og:image"]),
    extractMeta(html, ["twitter:image"]),
    extractMeta(html, ["image"]),
  ];
  candidates.push(...metaImages);

  const imgRegex = /<img\b[^>]*>/gi;
  let imgMatch;
  while ((imgMatch = imgRegex.exec(html))) {
    const attrs = parseAttrs(imgMatch[0]);
    ["src", "data-src", "data-original", "data-lazy-src"].forEach((attr) => {
      if (attrs[attr]) candidates.push(attrs[attr]);
    });
    if (attrs.srcset) candidates.push(...splitSrcSet(attrs.srcset));
    if (attrs["data-srcset"])
      candidates.push(...splitSrcSet(attrs["data-srcset"]));
  }

  const urlRegex =
    /(https?:\\?\/\\?\/[^"'\s<>]+?\.(?:jpe?g|png|webp)(?:\?[^"'\s<>]*)?)/gi;
  let urlMatch;
  while ((urlMatch = urlRegex.exec(html))) {
    candidates.push(urlMatch[1]);
  }

  const unique = new Map();
  for (const candidate of candidates) {
    const url = normalizeUrl(candidate, baseUrl);
    if (!url || !isLikelyProductImage(url)) continue;
    unique.set(stripQueryForDedupe(url), url);
  }

  return [...unique.values()]
    .map((url) => ({ url, score: scoreImage(url, productTokens) }))
    .sort((a, b) => b.score - a.score)
    .map((item) => item.url);
}

function stripQueryForDedupe(url) {
  try {
    const parsed = new URL(url);
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url;
  }
}

function isLikelyProductImage(url) {
  const lower = url.toLowerCase();
  if (!/\.(jpe?g|png|webp)(\?|$)/.test(lower)) return false;
  if (!/(dji|djicdn|skypixel|djivietnam|hstatic|haravan)/.test(lower))
    return false;
  if (
    /(logo|icon|sprite|avatar|wechat|facebook|twitter|youtube|instagram|tiktok|qrcode|footer|nav|store-app)/.test(
      lower,
    )
  ) {
    return false;
  }
  return true;
}

function scoreImage(url, productTokens) {
  const lower = url.toLowerCase();
  let score = 0;

  for (const token of productTokens) {
    if (lower.includes(token)) score += 12;
  }
  if (/\.(jpe?g|webp)(\?|$)/.test(lower)) score += 4;
  if (/\/uploads\/|\/product\//.test(lower)) score += 8;
  if (/thumb|thumbnail|small|logo|icon/.test(lower)) score -= 20;
  if (/1920|1440|1280|large|pc/.test(lower)) score += 8;

  return score;
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": DEFAULT_USER_AGENT,
      Accept: "text/html,application/xhtml+xml",
    },
    redirect: "follow",
  });

  if (!res.ok) {
    throw new Error(`GET ${url} failed with ${res.status}`);
  }

  return res.text();
}

function extensionFromContentType(contentType) {
  if (contentType.includes("image/png")) return ".png";
  if (contentType.includes("image/webp")) return ".webp";
  if (contentType.includes("image/jpeg")) return ".jpg";
  return "";
}

function extensionFromUrl(url) {
  const pathname = new URL(url).pathname.toLowerCase();
  const ext = path.extname(pathname);
  if ([".jpg", ".jpeg", ".png", ".webp"].includes(ext))
    return ext === ".jpeg" ? ".jpg" : ext;
  return ".jpg";
}

async function downloadImage(url, outputFile) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": DEFAULT_USER_AGENT,
      Accept:
        "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
    },
    redirect: "follow",
  });

  if (!res.ok) {
    throw new Error(`GET image ${url} failed with ${res.status}`);
  }

  const contentType = res.headers.get("content-type") || "";
  const buffer = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(outputFile, buffer);

  return {
    content_type: contentType,
    size_bytes: buffer.length,
  };
}

async function collectImages({
  imageUrls,
  productSlug,
  productImageDir,
  maxImages,
  skipImages,
  dryRun,
}) {
  await ensureDir(productImageDir);

  const images = [];
  const selected = imageUrls.slice(0, maxImages);

  for (let index = 0; index < selected.length; index += 1) {
    const sourceUrl = selected[index];
    const ext = extensionFromUrl(sourceUrl);
    const fileName = `${String(index + 1).padStart(2, "0")}-${productSlug}${ext}`;
    const absolutePath = path.join(productImageDir, fileName);

    if (skipImages || dryRun) {
      images.push({
        source_url: sourceUrl,
        file_name: fileName,
        local_path: path
          .relative(PROJECT_ROOT, absolutePath)
          .replace(/\\/g, "/"),
        downloaded: false,
      });
      continue;
    }

    try {
      const meta = await downloadImage(sourceUrl, absolutePath);
      const contentExt = extensionFromContentType(meta.content_type);
      let finalFileName = fileName;
      let finalPath = absolutePath;

      if (contentExt && contentExt !== ext) {
        finalFileName = `${String(index + 1).padStart(2, "0")}-${productSlug}${contentExt}`;
        finalPath = path.join(productImageDir, finalFileName);
        await fs.rename(absolutePath, finalPath);
      }

      images.push({
        source_url: sourceUrl,
        file_name: finalFileName,
        local_path: path.relative(PROJECT_ROOT, finalPath).replace(/\\/g, "/"),
        downloaded: true,
        ...meta,
      });
    } catch (error) {
      images.push({
        source_url: sourceUrl,
        file_name: fileName,
        local_path: path
          .relative(PROJECT_ROOT, absolutePath)
          .replace(/\\/g, "/"),
        downloaded: false,
        error: error.message,
      });
    }
  }

  return images;
}

function deriveSpecsUrl(pageUrl) {
  const url = new URL(pageUrl);
  if (url.hostname === "djivietnam.com.vn") {
    return null;
  }
  url.pathname = url.pathname.replace(/\/$/, "") + "/specs";
  url.search = "";
  url.hash = "";
  return url.toString();
}

async function crawlProduct(seed, args) {
  const pageUrl = seed.page_url || seed.url;
  if (!pageUrl) throw new Error("Seed product is missing page_url");

  const hasSpecsUrl = Object.prototype.hasOwnProperty.call(seed, "specs_url");
  const specsUrl = hasSpecsUrl ? seed.specs_url : deriveSpecsUrl(pageUrl);
  const pageHtml = await fetchText(pageUrl);
  const specsHtml = specsUrl ? await fetchText(specsUrl) : pageHtml;

  const name = cleanProductName(seed.name || extractTitle(pageHtml));
  if (!name) throw new Error(`Could not extract product name from ${pageUrl}`);

  const productSlug = sanitizeSlug(name);
  const productImageDir = path.join(args.imagesDir, productSlug);
  const highlights = extractHighlights(pageHtml);
  const description = compactText(
    seed.description || extractDescription(pageHtml, name, highlights),
  );
  const { specs, specSections } = extractSpecs(specsHtml);
  const imageUrls = [
    ...extractImageCandidates(pageHtml, pageUrl, name),
    ...extractImageCandidates(specsHtml, specsUrl, name),
  ];
  const uniqueImageUrls = [
    ...new Map(
      imageUrls.map((url) => [stripQueryForDedupe(url), url]),
    ).values(),
  ];
  const images = await collectImages({
    imageUrls: uniqueImageUrls,
    productSlug,
    productImageDir,
    maxImages: args.maxImages,
    skipImages: args.skipImages,
    dryRun: args.dryRun,
  });

  return {
    source: "dji",
    name,
    slug: productSlug,
    description,
    highlights,
    category_id: seed.category_id ?? null,
    price: seed.price ?? null,
    stock_quantity: seed.stock_quantity ?? null,
    specs,
    spec_sections: specSections,
    images,
    source_urls: {
      page: pageUrl,
      specs: specsUrl,
    },
    crawled_at: new Date().toISOString(),
  };
}

async function readSeedProducts(inputPath) {
  const raw = await fs.readFile(inputPath, "utf8");
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("Seed file must be a JSON array");
  }
  return parsed;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const seeds = await readSeedProducts(args.input);
  const selectedSeeds = args.limit > 0 ? seeds.slice(0, args.limit) : seeds;
  const products = [];

  await ensureDir(path.dirname(args.output));
  await ensureDir(args.imagesDir);

  for (let index = 0; index < selectedSeeds.length; index += 1) {
    const seed = selectedSeeds[index];
    const label = seed.name || seed.page_url || seed.url || `#${index + 1}`;
    console.log(`[${index + 1}/${selectedSeeds.length}] Crawling ${label}`);

    try {
      const product = await crawlProduct(seed, args);
      products.push(product);
      console.log(
        `  -> ${product.name}: ${product.images.length} images, ${Object.keys(product.specs).length} specs`,
      );
    } catch (error) {
      products.push({
        source: "dji",
        name: seed.name || null,
        source_urls: {
          page: seed.page_url || seed.url || null,
          specs: seed.specs_url || null,
        },
        error: error.message,
        crawled_at: new Date().toISOString(),
      });
      console.error(`  -> failed: ${error.message}`);
    }

    if (index < selectedSeeds.length - 1 && args.delayMs > 0) {
      await sleep(args.delayMs);
    }
  }

  await fs.writeFile(
    args.output,
    `${JSON.stringify(products, null, 2)}\n`,
    "utf8",
  );
  console.log(`Wrote ${products.length} products to ${args.output}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
