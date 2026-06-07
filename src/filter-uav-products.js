#!/usr/bin/env node

const fs = require("fs/promises");
const path = require("path");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const DEFAULT_INPUT = path.join(
  PROJECT_ROOT,
  "product-data",
  "products.seed.generated.json",
);
const DEFAULT_OUTPUT = path.join(
  PROJECT_ROOT,
  "product-data",
  "products.seed.generated.uav.json",
);
const DEFAULT_CATEGORY_MAP = path.join(PROJECT_ROOT, "category-map.uav.json");

const UAV_PRODUCT_PATTERNS = [
  /\bdji\s+agras\b/i,
  /\bdji\s+air\b/i,
  /\bdji\s+avata\b/i,
  /\bdji\s+flip\b/i,
  /\bdji\s+inspire\b/i,
  /\bdji\s+mavic\b/i,
  /\bdji\s+mini\b/i,
  /\bdji\s+neo\b/i,
];

const NON_UAV_PATTERNS = [
  /\badapter\b/i,
  /\bdji\s+mic\b/i,
  /\bdji\s+osmo\b/i,
  /\bdji\s+power\b/i,
  /\bdji\s+rs\b/i,
  /\bdji\s+romo\b/i,
  /\bdji\s+sdr\b/i,
  /\bgimbal\b/i,
  /\bmic\b/i,
  /\bromo\b/i,
  /\bsandisk\b/i,
  /\bthẻ nhớ\b/i,
  /\bmicro\s*sd/i,
  /robot hút bụi/i,
  /lau sàn/i,
  /găng tay/i,
];

const UAV_ACCESSORY_INCLUDE = [
  /drone/i,
  /fly more/i,
  /pin\s+.*dji\s+(mini|air|mavic|avata|neo|flip|inspire|agras)/i,
  /cánh quạt/i,
  /propeller/i,
  /bảo vệ cánh/i,
  /landing gear/i,
  /remote controller/i,
  /tay điều khiển/i,
  /\bdji\s+rc\b/i,
  /intelligent flight battery/i,
  /charging hub/i,
];

const UAV_ACCESSORY_EXCLUDE = [
  /\bdji\s+mic\b/i,
  /\bdji\s+osmo\b/i,
  /\bdji\s+rs\b/i,
  /\bdji\s+romo\b/i,
  /\bsandisk\b/i,
  /\bthẻ nhớ\b/i,
  /robot hút bụi/i,
  /lau sàn/i,
];

function parseArgs(argv) {
  const args = {
    input: DEFAULT_INPUT,
    output: DEFAULT_OUTPUT,
    categoryMap: DEFAULT_CATEGORY_MAP,
    writeRejected: true,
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
    } else if (arg === "--category-map" && next) {
      args.categoryMap = path.resolve(next);
      i += 1;
    } else if (arg === "--no-rejected") {
      args.writeRejected = false;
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
  node src/filter-uav-products.js [options]

Options:
  --input <path>         Input JSON array. Default: product-data/products.seed.generated.json
  --output <path>        Filtered output JSON. Default: product-data/products.seed.generated.uav.json
  --category-map <path>  Category name -> id JSON. Default: category-map.uav.json
  --no-rejected          Do not write rejected JSON
`);
}

async function readJson(filePath) {
  const raw = await fs.readFile(filePath, "utf8");
  return JSON.parse(raw);
}

function textForProduct(product) {
  return [
    product.name,
    product.slug,
    product.page_url,
    product.source_urls?.page,
    product.description,
  ]
    .filter(Boolean)
    .join(" ");
}

function matchesAny(value, patterns) {
  return patterns.some((pattern) => pattern.test(value));
}

function classifyProduct(product) {
  const text = textForProduct(product);

  if (/\bdji\s+agras\b/i.test(text)) {
    return {
      keep: true,
      category: "UAV nông nghiệp",
      reason: "agricultural UAV",
    };
  }

  if (matchesAny(text, UAV_PRODUCT_PATTERNS)) {
    return {
      keep: true,
      category: "Drone/UAV",
      reason: "DJI UAV product line",
    };
  }

  if (
    matchesAny(text, UAV_ACCESSORY_INCLUDE) &&
    !matchesAny(text, UAV_ACCESSORY_EXCLUDE)
  ) {
    return {
      keep: true,
      category: "Phụ kiện UAV",
      reason: "UAV accessory",
    };
  }

  if (matchesAny(text, NON_UAV_PATTERNS)) {
    return {
      keep: false,
      category: null,
      reason: "non-UAV DJI category",
    };
  }

  return {
    keep: false,
    category: null,
    reason: "no UAV signal",
  };
}

function withCategory(product, classification, categoryMap) {
  return {
    ...product,
    category: classification.category,
    category_id:
      categoryMap[classification.category] ?? product.category_id ?? null,
    classification_reason: classification.reason,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const products = await readJson(args.input);
  const categoryMap = await readJson(args.categoryMap);

  if (!Array.isArray(products)) {
    throw new Error("Input file must contain a JSON array");
  }

  const kept = [];
  const rejected = [];

  for (const product of products) {
    const classification = classifyProduct(product);
    if (classification.keep) {
      kept.push(withCategory(product, classification, categoryMap));
    } else {
      rejected.push({
        ...product,
        classification_reason: classification.reason,
      });
    }
  }

  await fs.mkdir(path.dirname(args.output), { recursive: true });
  await fs.writeFile(args.output, `${JSON.stringify(kept, null, 2)}\n`, "utf8");

  if (args.writeRejected) {
    const rejectedPath = args.output.replace(/\.json$/i, ".rejected.json");
    await fs.writeFile(
      rejectedPath,
      `${JSON.stringify(rejected, null, 2)}\n`,
      "utf8",
    );
  }

  const counts = kept.reduce((acc, product) => {
    acc[product.category] = (acc[product.category] ?? 0) + 1;
    return acc;
  }, {});

  console.log(`Input: ${products.length}`);
  console.log(`Kept UAV-related: ${kept.length}`);
  console.log(`Rejected: ${rejected.length}`);
  console.log("Category counts:", counts);
  console.log(`Wrote ${args.output}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
