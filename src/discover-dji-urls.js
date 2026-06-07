#!/usr/bin/env node

const fs = require("fs/promises");
const path = require("path");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const DEFAULT_INPUT = path.join(PROJECT_ROOT, "discover.sources.json");
const DEFAULT_OUTPUT = path.join(
  PROJECT_ROOT,
  "product-data",
  "products.seed.generated.json",
);
const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (compatible; UAVStoreProductDiscovery/0.1; +https://uav-store.io.vn)";

const EXCLUDED_FIRST_SEGMENTS = new Set([
  "about",
  "agriculture",
  "app",
  "apps",
  "buy",
  "campaign",
  "cart",
  "checkout",
  "compare",
  "comparison",
  "contact",
  "developer",
  "download",
  "downloads",
  "education",
  "enterprise",
  "events",
  "faq",
  "fly-safe",
  "forum",
  "help",
  "media-center",
  "mobile",
  "newsroom",
  "policy",
  "privacy",
  "product",
  "products",
  "repair",
  "search",
  "service",
  "sdk",
  "shop",
  "store",
  "support",
  "terms",
  "user",
  "where-to-buy",
]);

const REGION_SEGMENTS = new Set([
  "au",
  "be",
  "br",
  "ca",
  "ch",
  "cn",
  "de",
  "dk",
  "es",
  "fi",
  "fr",
  "hk",
  "id",
  "ie",
  "it",
  "jp",
  "kr",
  "mx",
  "nl",
  "no",
  "nz",
  "pl",
  "pt",
  "ru",
  "se",
  "sg",
  "tw",
  "uk",
  "us",
]);

function loadPlaywright() {
  try {
    return require("playwright");
  } catch {
    console.error("Missing dependency: playwright");
    console.error("Run these commands from uav-store-crawl-product:");
    console.error("  npm install");
    console.error("  npx playwright install chromium");
    process.exit(1);
  }
}

function parseArgs(argv) {
  const args = {
    input: DEFAULT_INPUT,
    output: DEFAULT_OUTPUT,
    categoryId: 1,
    stockQuantity: 10,
    price: null,
    maxSources: 0,
    maxProducts: 0,
    delayMs: 800,
    timeoutMs: 45000,
    headless: true,
    verifySpecs: true,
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
    } else if (arg === "--category-id" && next) {
      args.categoryId = Number(next);
      i += 1;
    } else if (arg === "--stock-quantity" && next) {
      args.stockQuantity = Number(next);
      i += 1;
    } else if (arg === "--price" && next) {
      args.price = Number(next);
      i += 1;
    } else if (arg === "--max-sources" && next) {
      args.maxSources = Number(next);
      i += 1;
    } else if (arg === "--max-products" && next) {
      args.maxProducts = Number(next);
      i += 1;
    } else if (arg === "--delay-ms" && next) {
      args.delayMs = Number(next);
      i += 1;
    } else if (arg === "--timeout-ms" && next) {
      args.timeoutMs = Number(next);
      i += 1;
    } else if (arg === "--headed") {
      args.headless = false;
    } else if (arg === "--no-verify-specs") {
      args.verifySpecs = false;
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
  node src/discover-dji-urls.js [options]

Options:
  --input <path>         Source listing pages. Default: discover.sources.json
  --output <path>        Generated seed JSON. Default: product-data/products.seed.generated.json
  --category-id <n>      Default category_id for generated products. Default: 1
  --stock-quantity <n>   Default stock_quantity for generated products. Default: 10
  --price <n>            Default price for generated products. Default: null
  --max-sources <n>      Limit source pages. Default: all
  --max-products <n>     Limit generated product URLs. Default: all
  --delay-ms <n>         Delay between network checks. Default: 800
  --timeout-ms <n>       Page timeout. Default: 45000
  --headed               Show browser while discovering
  --no-verify-specs      Do not fetch /specs pages before writing output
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

async function readSources(inputPath) {
  const raw = await fs.readFile(inputPath, "utf8");
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("Source file must be a JSON array");
  }

  return parsed.map((item) => {
    if (typeof item === "string") return { url: item };
    if (item && typeof item.url === "string") return item;
    throw new Error(
      "Each source must be a URL string or an object with a url field",
    );
  });
}

function compactText(value) {
  return (value || "").replace(/\s+/g, " ").trim();
}

function cleanProductName(value) {
  return compactText(value)
    .replace(/^buy\s+/i, "")
    .replace(/\s*\|\s*DJI.*$/i, "")
    .replace(/\s+-\s+DJI.*$/i, "")
    .replace(/\s+-\s+.*Official.*$/i, "")
    .trim();
}

function nameFromSlug(slug) {
  const name = slug
    .split("-")
    .filter(Boolean)
    .map((part) => {
      if (/^\d/.test(part)) return part.toUpperCase();
      if (["dji", "rc", "fpv"].includes(part)) return part.toUpperCase();
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(" ");

  return name.startsWith("DJI ") ? name : `DJI ${name}`;
}

function parseAttrs(tag) {
  const attrs = {};
  const attrRegex = /([:@\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;

  while ((match = attrRegex.exec(tag))) {
    attrs[match[1].toLowerCase()] = match[2] || match[3] || match[4] || "";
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

function extractNameFromHtml(html, fallbackName) {
  const metaTitle = extractMeta(html, ["og:title", "twitter:title"]);
  if (metaTitle) return cleanProductName(metaTitle);

  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1) return cleanProductName(h1[1].replace(/<[^>]+>/g, " "));

  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (title) return cleanProductName(title[1].replace(/<[^>]+>/g, " "));

  return fallbackName;
}

function normalizeProductUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (!["http:", "https:"].includes(parsed.protocol)) return null;

  const hostname = parsed.hostname.toLowerCase();
  if (!["www.dji.com", "dji.com", "djivietnam.com.vn"].includes(hostname)) {
    return null;
  }

  parsed.protocol = "https:";
  parsed.search = "";
  parsed.hash = "";
  parsed.pathname = parsed.pathname.replace(/\/+$/, "");

  let segments = parsed.pathname.split("/").filter(Boolean);

  if (hostname === "djivietnam.com.vn") {
    if (segments.length !== 2 || segments[0] !== "products") return null;
    const slug = segments[1].toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(slug)) return null;
    parsed.hostname = "djivietnam.com.vn";
    parsed.pathname = `/products/${slug}`;
    return parsed.toString();
  }

  parsed.hostname = "www.dji.com";
  if (segments.length === 2 && REGION_SEGMENTS.has(segments[0].toLowerCase())) {
    segments = [segments[1]];
  }

  if (segments.length !== 1) return null;

  const slug = segments[0].toLowerCase();
  if (EXCLUDED_FIRST_SEGMENTS.has(slug)) return null;
  if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(slug)) return null;
  if (slug.length < 3 || slug.length > 80) return null;

  parsed.pathname = `/${slug}`;
  return parsed.toString();
}

function specsUrlForProduct(pageUrl) {
  const url = new URL(pageUrl);
  if (url.hostname === "djivietnam.com.vn") {
    return null;
  }
  url.pathname = `${url.pathname.replace(/\/$/, "")}/specs`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

async function fetchText(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": DEFAULT_USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
      signal: controller.signal,
    });

    if (!res.ok)
      return { ok: false, status: res.status, url: res.url, text: "" };

    const text = await res.text();
    return { ok: true, status: res.status, url: res.url, text };
  } catch (error) {
    return { ok: false, status: 0, url, text: "", error: error.message };
  } finally {
    clearTimeout(timer);
  }
}

async function verifyProduct(candidate, args) {
  const pageUrl = candidate.href;
  const specsUrl = specsUrlForProduct(pageUrl);
  const page = await fetchText(pageUrl, args.timeoutMs);
  if (!page.ok) {
    return {
      ok: false,
      reason: `product page status ${page.status || page.error}`,
    };
  }

  const shouldVerifySpecs =
    args.verifySpecs && candidate.verify_specs !== false && Boolean(specsUrl);

  if (!shouldVerifySpecs) {
    return {
      ok: true,
      name: extractNameFromHtml(
        page.text,
        nameFromSlug(new URL(pageUrl).pathname.slice(1)),
      ),
      specsUrl,
    };
  }

  await sleep(args.delayMs);
  const specs = await fetchText(specsUrl, args.timeoutMs);
  if (!specs.ok) {
    return {
      ok: false,
      reason: `specs page status ${specs.status || specs.error}`,
    };
  }

  const specsLooksValid =
    /\bspecs\b|\bspecifications\b|Takeoff Weight|Dimensions|Camera/i.test(
      specs.text,
    );
  if (!specsLooksValid) {
    return {
      ok: false,
      reason: "specs page did not look like a specs document",
    };
  }

  return {
    ok: true,
    name: extractNameFromHtml(
      page.text,
      nameFromSlug(new URL(pageUrl).pathname.slice(1)),
    ),
    specsUrl,
  };
}

async function acceptCookieBanner(page) {
  const patterns = [/accept all/i, /^accept$/i, /agree/i, /allow all/i];

  for (const pattern of patterns) {
    try {
      await page
        .getByRole("button", { name: pattern })
        .click({ timeout: 1500 });
      return;
    } catch {
      // Cookie banners differ by locale. Keep discovery resilient.
    }
  }
}

async function autoScroll(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      let totalHeight = 0;
      const distance = 700;
      const maxHeight = Math.max(document.body.scrollHeight, 8000);
      const timer = setInterval(() => {
        window.scrollBy(0, distance);
        totalHeight += distance;
        if (
          totalHeight >= maxHeight ||
          totalHeight >= document.body.scrollHeight
        ) {
          clearInterval(timer);
          resolve();
        }
      }, 180);
    });
  });
}

async function collectLinksFromSource(browser, source, args) {
  const context = await browser.newContext({
    userAgent: DEFAULT_USER_AGENT,
    viewport: { width: 1440, height: 1100 },
  });
  const page = await context.newPage();

  try {
    console.log(`Opening ${source.url}`);
    await page.goto(source.url, {
      waitUntil: "domcontentloaded",
      timeout: args.timeoutMs,
    });
    await acceptCookieBanner(page);
    await page
      .waitForLoadState("networkidle", { timeout: 8000 })
      .catch(() => {});
    await autoScroll(page);
    await page.waitForTimeout(500);

    const links = await page.$$eval("a[href]", (anchors) =>
      anchors.map((anchor) => ({
        href: anchor.href,
        text: anchor.textContent || "",
      })),
    );

    return links
      .map((link) => ({
        ...link,
        href: normalizeProductUrl(link.href),
        source_url: source.url,
        category_id: source.category_id,
        price: source.price,
        stock_quantity: source.stock_quantity,
        verify_specs: source.verify_specs,
      }))
      .filter((link) => link.href);
  } finally {
    await context.close();
  }
}

function dedupeLinks(links) {
  const seen = new Map();

  for (const link of links) {
    if (!seen.has(link.href)) {
      seen.set(link.href, link);
    }
  }

  return [...seen.values()].sort((a, b) => a.href.localeCompare(b.href));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sources = await readSources(args.input);
  const selectedSources =
    args.maxSources > 0 ? sources.slice(0, args.maxSources) : sources;
  const { chromium } = loadPlaywright();

  const browser = await chromium.launch({ headless: args.headless });
  const discoveredLinks = [];

  try {
    for (let index = 0; index < selectedSources.length; index += 1) {
      const source = selectedSources[index];
      const links = await collectLinksFromSource(browser, source, args);
      console.log(`  -> ${links.length} candidate links`);
      discoveredLinks.push(...links);

      if (index < selectedSources.length - 1 && args.delayMs > 0) {
        await sleep(args.delayMs);
      }
    }
  } finally {
    await browser.close();
  }

  const candidates = dedupeLinks(discoveredLinks);
  const selectedCandidates =
    args.maxProducts > 0 ? candidates.slice(0, args.maxProducts) : candidates;
  const products = [];
  const rejected = [];

  console.log(`Verifying ${selectedCandidates.length} candidate product URLs`);
  for (const candidate of selectedCandidates) {
    const verification = await verifyProduct(candidate, args);
    if (verification.ok) {
      products.push({
        name: verification.name,
        page_url: candidate.href,
        specs_url: verification.specsUrl,
        category_id: candidate.category_id ?? args.categoryId,
        price: candidate.price ?? args.price,
        stock_quantity: candidate.stock_quantity ?? args.stockQuantity,
      });
      console.log(`  + ${verification.name} (${candidate.href})`);
    } else {
      rejected.push({
        page_url: candidate.href,
        reason: verification.reason,
      });
      console.log(`  - ${candidate.href}: ${verification.reason}`);
    }

    if (args.delayMs > 0) {
      await sleep(args.delayMs);
    }
  }

  await ensureDir(path.dirname(args.output));
  await fs.writeFile(
    args.output,
    `${JSON.stringify(products, null, 2)}\n`,
    "utf8",
  );

  const rejectedPath = args.output.replace(/\.json$/i, ".rejected.json");
  await fs.writeFile(
    rejectedPath,
    `${JSON.stringify(rejected, null, 2)}\n`,
    "utf8",
  );

  console.log(
    `Wrote ${products.length} generated seed products to ${args.output}`,
  );
  console.log(
    `Wrote ${rejected.length} rejected candidates to ${rejectedPath}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
