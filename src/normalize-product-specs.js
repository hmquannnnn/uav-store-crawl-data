#!/usr/bin/env node

const fs = require("node:fs/promises");
const path = require("node:path");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const DEFAULT_INPUT = path.join(PROJECT_ROOT, "product-data", "products.uav.json");
const DEFAULT_OUTPUT = path.join(
  PROJECT_ROOT,
  "product-data",
  "products.uav.normalized.json",
);
const DEFAULT_TEMPLATES = path.join(PROJECT_ROOT, "spec-templates.uav.json");

const TEMPLATE_BY_CATEGORY = {
  1: "camera_drone_v1",
  2: "agriculture_uav_v1",
  3: "uav_accessory_v1",
};

const REQUIRED_PRESETS = [
  {
    pattern: /\bdji\s+agras\s+t25\b/i,
    values: {
      aircraft: {
        dimensions: "Khoảng 2585×2675×780 mm khi mở cánh",
        weight: "Khoảng 25 kg, chưa bao gồm pin",
        max_takeoff_weight: "Tải phun 20 kg, tải rải 25 kg",
      },
      spraying: {
        tank_capacity: "20 L",
        max_flow_rate: "Tối đa 16 L/phút",
        spray_width: "Khoảng 4-7 m tùy điều kiện bay",
      },
      sensing: {
        system: "Radar mảng pha kết hợp hệ thống quan sát hai mắt",
      },
      battery: {
        model: "Pin bay thông minh DJI Agras T25",
        capacity: "Khoảng 15500 mAh",
        voltage: "52.22 V",
      },
    },
  },
  {
    pattern: /\bdji\s+air\s+2s\b/i,
    values: {
      aircraft: {
        weight: "595 g",
        dimensions: "180×97×77 mm khi gấp gọn",
        max_flight_time: "31 phút",
        max_transmission_distance: "12 km",
      },
      camera: {
        sensor: "CMOS 1 inch, 20 MP",
        max_video_resolution: "5.4K/30fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến chướng ngại vật 4 hướng" },
      battery: { capacity: "3500 mAh" },
    },
  },
  {
    pattern: /\bdji\s+avata\b(?!\s+2|\s+360)/i,
    values: {
      aircraft: {
        weight: "410 g",
        dimensions: "180×180×80 mm",
        max_flight_time: "18 phút",
        max_transmission_distance: "10 km",
      },
      camera: {
        sensor: "CMOS 1/1.7 inch",
        max_video_resolution: "4K/60fps",
      },
      gimbal: {
        stabilization: "Gimbal cơ học 1 trục kết hợp RockSteady/HorizonSteady",
      },
      sensing: { system: "Cảm biến hồng ngoại và cảm biến hướng xuống" },
      battery: { capacity: "2420 mAh" },
    },
  },
  {
    pattern: /\bdji\s+avata\s+2\b/i,
    values: {
      aircraft: {
        weight: "377 g",
        max_transmission_distance: "13 km",
      },
      camera: {
        sensor: "CMOS 1/1.3 inch",
        max_video_resolution: "4K/60fps",
      },
      gimbal: {
        stabilization: "Gimbal cơ học 1 trục kết hợp RockSteady/HorizonSteady",
      },
      sensing: { system: "Cảm biến hướng xuống và cảm biến hồng ngoại" },
      battery: { capacity: "2150 mAh" },
    },
  },
  {
    pattern: /\bdji\s+flip\b/i,
    values: {
      aircraft: {
        weight: "Dưới 249 g",
        max_transmission_distance: "13 km",
      },
      camera: {
        sensor: "CMOS 1/1.3 inch, 48 MP",
        max_video_resolution: "4K/60fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến hồng ngoại 3D phía trước và cảm biến hướng xuống" },
      battery: { capacity: "3110 mAh" },
    },
  },
  {
    pattern: /\bdji\s+inspire\s+3\b/i,
    values: {
      aircraft: {
        weight: "Khoảng 3995 g",
        dimensions: "Khoảng 685×695×176 mm",
        max_flight_time: "28 phút",
        max_transmission_distance: "15 km",
      },
      camera: {
        sensor: "Zenmuse X9-8K Air, full-frame",
        max_video_resolution: "8K/75fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Hệ thống cảm biến đa hướng" },
      battery: { capacity: "Pin TB51, 4280 mAh mỗi pin" },
    },
  },
  {
    pattern: /\bdji\s+mavic\s+3\s+classic\b/i,
    values: {
      aircraft: {
        weight: "895 g",
        dimensions: "221×96.3×90.3 mm khi gấp gọn",
        max_flight_time: "46 phút",
        max_transmission_distance: "15 km",
      },
      camera: {
        sensor: "CMOS 4/3 inch Hasselblad, 20 MP",
        max_video_resolution: "5.1K/50fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến chướng ngại vật đa hướng" },
      battery: { capacity: "5000 mAh" },
    },
  },
  {
    pattern: /\bdji\s+mavic\s+4\s+pro\b/i,
    values: {
      aircraft: {
        weight: "Khoảng 1063 g",
        max_transmission_distance: "30 km",
      },
      camera: {
        sensor: "Camera chính Hasselblad CMOS 4/3 inch, 100 MP",
        max_video_resolution: "6K/60fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến chướng ngại vật đa hướng" },
      battery: { capacity: "6654 mAh" },
    },
  },
  {
    pattern: /\bdji\s+mavic\s+3\s+pro\b/i,
    values: {
      aircraft: {
        weight: "958 g",
        dimensions: "231.1×98×95.4 mm khi gấp gọn",
        max_flight_time: "43 phút",
        max_transmission_distance: "15 km",
      },
      camera: {
        sensor: "Hệ thống 3 camera, camera chính CMOS 4/3 inch Hasselblad",
        max_video_resolution: "5.1K/50fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến chướng ngại vật đa hướng" },
      battery: { capacity: "5000 mAh" },
    },
  },
  {
    pattern: /\bdji\s+mavic\s+3\b/i,
    values: {
      aircraft: {
        weight: "895 g",
        dimensions: "221×96.3×90.3 mm khi gấp gọn",
        max_flight_time: "46 phút",
        max_transmission_distance: "15 km",
      },
      camera: {
        sensor: "CMOS 4/3 inch Hasselblad, 20 MP",
        max_video_resolution: "5.1K/50fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến chướng ngại vật đa hướng" },
      battery: { capacity: "5000 mAh" },
    },
  },
  {
    pattern: /\bdji\s+mini\s+2\s+se\b/i,
    values: {
      aircraft: {
        weight: "Dưới 249 g",
        dimensions: "138×81×58 mm khi gấp gọn",
        max_flight_time: "31 phút",
        max_transmission_distance: "10 km",
      },
      camera: {
        sensor: "CMOS 1/2.3 inch, 12 MP",
        max_video_resolution: "2.7K/30fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến hướng xuống" },
      battery: { capacity: "2250 mAh" },
    },
  },
  {
    pattern: /\bdji\s+mini\s+2\b/i,
    values: {
      aircraft: {
        weight: "Dưới 249 g",
        dimensions: "138×81×58 mm khi gấp gọn",
        max_flight_time: "31 phút",
        max_transmission_distance: "10 km",
      },
      camera: {
        sensor: "CMOS 1/2.3 inch, 12 MP",
        max_video_resolution: "4K/30fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến hướng xuống" },
      battery: { capacity: "2250 mAh" },
    },
  },
  {
    pattern: /\bdji\s+mini\s+3\s+pro\b/i,
    values: {
      aircraft: {
        weight: "Dưới 249 g",
        dimensions: "145×90×62 mm khi gấp gọn",
        max_flight_time: "34 phút",
        max_transmission_distance: "12 km",
      },
      camera: {
        sensor: "CMOS 1/1.3 inch, 48 MP",
        max_video_resolution: "4K/60fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến chướng ngại vật 3 hướng" },
      battery: { capacity: "2453 mAh" },
    },
  },
  {
    pattern: /\bdji\s+mini\s+3\b/i,
    values: {
      aircraft: {
        weight: "Dưới 249 g",
      },
      camera: {
        sensor: "CMOS 1/1.3 inch, 48 MP",
        max_video_resolution: "4K/30fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến hướng xuống" },
      battery: { capacity: "2453 mAh" },
    },
  },
  {
    pattern: /\bdji\s+mini\s+4\s+pro\b/i,
    values: {
      aircraft: {
        weight: "Dưới 249 g",
        max_transmission_distance: "20 km",
      },
      camera: {
        sensor: "CMOS 1/1.3 inch, 48 MP",
        max_video_resolution: "4K/100fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến chướng ngại vật đa hướng" },
      battery: { capacity: "2590 mAh" },
    },
  },
  {
    pattern: /\bdji\s+mini\s+5\s+pro\b/i,
    values: {
      aircraft: {
        weight: "Dưới 249 g",
        max_transmission_distance: "20 km",
      },
      camera: {
        sensor: "CMOS 1 inch",
        max_video_resolution: "4K/120fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến chướng ngại vật đa hướng" },
      battery: { capacity: "2788 mAh" },
    },
  },
  {
    pattern: /\bdji\s+air\s+3s\b/i,
    values: {
      aircraft: {
        weight: "724 g",
        max_transmission_distance: "20 km",
      },
      camera: {
        sensor: "Camera chính CMOS 1 inch và camera tele CMOS 1/1.3 inch",
        max_video_resolution: "4K/120fps",
      },
      gimbal: { stabilization: "Gimbal cơ học 3 trục" },
      sensing: { system: "Cảm biến chướng ngại vật đa hướng" },
      battery: { capacity: "4276 mAh" },
    },
  },
];

function printHelp() {
  console.log(`
Usage:
  node src/normalize-product-specs.js [options]

Options:
  --input <path>       Raw UAV product JSON. Default: product-data/products.uav.json
  --output <path>      Normalized JSON output. Default: product-data/products.uav.normalized.json
  --templates <path>   Spec template file. Default: spec-templates.uav.json
`);
}

function parseArgs(argv) {
  const args = {
    input: DEFAULT_INPUT,
    output: DEFAULT_OUTPUT,
    templates: DEFAULT_TEMPLATES,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[i];
    };

    if (arg === "--input") args.input = path.resolve(next());
    else if (arg === "--output") args.output = path.resolve(next());
    else if (arg === "--templates") args.templates = path.resolve(next());
    else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return args;
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, "utf8"));
}

function compact(value) {
  return String(value ?? "")
    .replace(/&nbsp;/gi, " ")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeHeading(value) {
  return compact(value).toUpperCase();
}

function rawSpecs(product) {
  if (product.specs && typeof product.specs === "object" && !Array.isArray(product.specs)) {
    return product.specs;
  }
  return {};
}

function findSection(product, matchers) {
  const specs = rawSpecs(product);
  for (const [key, value] of Object.entries(specs)) {
    const heading = normalizeHeading(key);
    for (const matcher of matchers) {
      if (typeof matcher === "string" && heading === normalizeHeading(matcher)) {
        return compact(value);
      }
      if (matcher instanceof RegExp && matcher.test(heading)) {
        return compact(value);
      }
    }
  }
  return "";
}

function findProductSection(product) {
  const productName = normalizeHeading(product.name);
  const specs = rawSpecs(product);

  for (const [key, value] of Object.entries(specs)) {
    const heading = normalizeHeading(key);
    if (heading === "MÁY BAY" || heading === productName || /^DJI\s+/.test(heading)) {
      return compact(value);
    }
  }

  return "";
}

function firstMatch(text, patterns) {
  const source = compact(text);
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match?.[1]) return compact(match[1]);
  }
  return "";
}

function extractDimension(text) {
  return firstMatch(text, [
    /(\d+(?:[,.]\d+)?\s*[×x]\s*\d+(?:[,.]\d+)?\s*[×x]\s*\d+(?:[,.]\d+)?\s*mm)/i,
  ]);
}

function extractWeight(text) {
  return firstMatch(text, [
    /(?:Trọng lượng|Cân nặng)\s*(?:cất cánh)?\s*(?:xấp xỉ|khoảng|dưới)?\s*([<>]?\s*\d+(?:[,.]\d+)?\s*(?:g|kg))/i,
  ]);
}

function extractMaxFlightTime(text) {
  return firstMatch(text, [
    /Thời gian bay tối đa\s*([^.;]{1,80}?phút)/i,
    /Thời gian bay\s*([^.;]{1,80}?phút)/i,
  ]);
}

function extractDistance(text) {
  return firstMatch(text, [
    /Khoảng cách truyền tối đa\s*([^.;]{1,90}?\bkm\b)/i,
    /Khoảng cách bay tối đa\s*([^.;]{1,90}?\bkm\b)/i,
  ]);
}

function extractWindResistance(text) {
  return firstMatch(text, [
    /(?:Khả năng chống tốc độ gió tối đa|Sức cản gió tối đa)\s*([^.;]{1,80}?(?:m\/s|Cấp\s*\d))/i,
  ]);
}

function extractTakeoffAltitude(text) {
  return firstMatch(text, [/Độ cao cất cánh tối đa\s*([^.;]{1,80}?\bm\b)/i]);
}

function extractOperatingTemperature(text) {
  return firstMatch(text, [/Nhiệt độ hoạt động\s*([^.;]{1,120}?(?:°\s*C|F\)))/i]);
}

function extractGnss(text) {
  return firstMatch(text, [
    /(?:Hệ thống vệ tinh dẫn đường toàn cầu|GNSS)\s*([^.;]{1,120})/i,
  ]);
}

function extractCameraSensor(text) {
  return firstMatch(text, [
    /Cảm biến\s*([^.;]{1,140}?)(?=\s+(?:Ống kính|Phạm vi ISO|Tốc độ|Độ phân giải|Video|Ảnh)\b|$)/i,
  ]);
}

function extractLens(text) {
  return firstMatch(text, [
    /Ống kính\s*([^.;]{1,180}?)(?=\s+(?:Khẩu độ|Tiêu cự|Phạm vi ISO|Tốc độ|Độ phân giải)\b|$)/i,
  ]);
}

function extractAperture(text) {
  return firstMatch(text, [/(?:Khẩu độ|Aperture):?\s*(f\/\d(?:[,.]\d)?)/i]);
}

function extractPhotoResolution(text) {
  return firstMatch(text, [
    /Độ phân giải ảnh tối đa\s*([^.;]{1,120})/i,
    /Độ phân giải tối đa\s*([^.;]{1,120})/i,
  ]);
}

function extractVideoResolution(text) {
  const source = compact(text);
  const priority = [
    /8K[^.;,\s]*(?:@\d+\s*fps)?/i,
    /6K[^.;,\s]*(?:@\d+\s*fps)?/i,
    /5[,.]4K[^.;,\s]*(?:@\d+\s*fps)?/i,
    /5[,.]1K[^.;,\s]*(?:@\d+\s*fps)?/i,
    /4K[^.;,\s]*(?:@\d+\s*fps)?/i,
    /2[,.]7K[^.;,\s]*(?:@\d+\s*fps)?/i,
  ];

  for (const pattern of priority) {
    const match = source.match(pattern);
    if (match?.[0]) return compact(match[0]);
  }

  return "";
}

function extractFormat(text, label) {
  const pattern = new RegExp(`${label}\\s*([^.;]{1,120})`, "i");
  return firstMatch(text, [pattern]);
}

function extractGimbalStabilization(text) {
  const source = compact(text);
  if (/3\s*trục/i.test(source)) return "Gimbal cơ học 3 trục";
  if (/1\s*trục/i.test(source)) return "Gimbal cơ học 1 trục";
  if (/gimbal/i.test(source)) return "Gimbal chống rung";
  return "";
}

function extractMechanicalRange(text) {
  return firstMatch(text, [/Phạm vi cơ học\s*([^.;]{1,160})/i]);
}

function extractControllableRange(text) {
  return firstMatch(text, [/Phạm vi điều khiển\s*([^.;]{1,160})/i]);
}

function extractSensingSystem(text) {
  const source = compact(text);
  if (/đa hướng|omnidirectional/i.test(source)) return "Hệ thống cảm biến đa hướng";
  if (/hai mắt/i.test(source)) return "Hệ thống quan sát hai mắt";
  if (/hướng xuống|đi xuống/i.test(source)) return "Cảm biến hướng xuống";
  if (/cảm biến|radar/i.test(source)) return source.slice(0, 180);
  return "";
}

function extractCapacity(text) {
  return firstMatch(text, [/Dung lượng\s*([^.;]{1,80}?\bmAh\b)/i, /(\d{3,6}\s*mAh)/i]);
}

function extractVoltage(text) {
  return firstMatch(text, [/Điện áp(?: định danh)?\s*([^.;]{1,80}?\bV\b)/i]);
}

function extractModel(text) {
  return firstMatch(text, [/Model\s*([^.;]{1,100})/i]);
}

function extractTankCapacity(text) {
  return firstMatch(text, [
    /(?:Thể tích|Dung tích)\s*([^.;]{1,60}?(?:lít|L)\b)/i,
  ]);
}

function extractFlowRate(text) {
  return firstMatch(text, [/Lưu lượng tối đa\s*([^.;]{1,90}?(?:L\/phút|L\/min))/i]);
}

function extractSprayWidth(text) {
  return firstMatch(text, [/Chiều rộng phun hiệu quả\s*([^.;]{1,90}?\bm\b)/i]);
}

function extractDropletSize(text) {
  return firstMatch(text, [/Kích thước giọt\s*([^.;]{1,80})/i]);
}

function extractMaxTakeoffWeight(text) {
  return firstMatch(text, [
    /Trọng lượng cất cánh tối đa\s*([^.;]{1,160})/i,
    /Trọng lượng cất cánh\s*([^.;]{1,160})/i,
  ]);
}

function setValue(specs, meta, source, group, field, value) {
  const clean = compact(value);
  if (!clean) return false;

  specs[group] = specs[group] || {};
  if (!specs[group][field]) {
    specs[group][field] = clean;
    meta.field_sources[`${group}.${field}`] = source;
    if (source === "generated") meta.generated_fields.push(`${group}.${field}`);
    return true;
  }

  return false;
}

function mergePreset(specs, meta, product) {
  const preset = REQUIRED_PRESETS.find((item) => item.pattern.test(product.name || ""));
  if (!preset) return;

  for (const [group, fields] of Object.entries(preset.values)) {
    for (const [field, value] of Object.entries(fields)) {
      setValue(specs, meta, "generated", group, field, value);
    }
  }
}

function requiredPaths(template) {
  const paths = [];
  for (const [groupKey, group] of Object.entries(template.groups)) {
    for (const [fieldKey, field] of Object.entries(group.fields)) {
      if (field.required) paths.push(`${groupKey}.${fieldKey}`);
    }
  }
  return paths;
}

function fillMissingRequired(specs, meta, template) {
  for (const specPath of requiredPaths(template)) {
    const [group, field] = specPath.split(".");
    if (specs[group]?.[field]) continue;

    const fieldSchema = template.groups[group].fields[field];
    setValue(
      specs,
      meta,
      "generated",
      group,
      field,
      `Đang cập nhật ${fieldSchema.label.toLowerCase()}`,
    );
    meta.fallback_fields.push(specPath);
  }
}

function removeEmptyGroups(specs) {
  for (const [key, value] of Object.entries(specs)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).length === 0
    ) {
      delete specs[key];
    }
  }
}

function normalizeCameraDrone(product, specs, meta) {
  const aircraft = findProductSection(product);
  const camera = findSection(product, ["CAMERA", "Camera sau"]);
  const video = findSection(product, ["VIDEO"]);
  const gimbal = findSection(product, ["GIMBAL"]);
  const sensing = findSection(product, ["CẢM BIẾN", "HỆ THỐNG CẢM BIẾN"]);
  const transmission = findSection(product, ["TRUYỀN VIDEO"]);
  const battery = findSection(product, ["PIN", "PIN THÔNG MINH", "PIN BAY THÔNG MINH"]);
  const storage = findSection(product, ["LƯU TRỮ", "Bộ nhớ, lưu trữ"]);

  setValue(specs, meta, "parsed", "aircraft", "dimensions", extractDimension(aircraft));
  setValue(specs, meta, "parsed", "aircraft", "weight", extractWeight(aircraft));
  setValue(specs, meta, "parsed", "aircraft", "max_flight_time", extractMaxFlightTime(aircraft));
  setValue(
    specs,
    meta,
    "parsed",
    "aircraft",
    "max_transmission_distance",
    extractDistance(`${transmission} ${aircraft}`),
  );
  setValue(specs, meta, "parsed", "aircraft", "max_takeoff_altitude", extractTakeoffAltitude(aircraft));
  setValue(specs, meta, "parsed", "aircraft", "max_wind_resistance", extractWindResistance(aircraft));
  setValue(specs, meta, "parsed", "aircraft", "operating_temperature", extractOperatingTemperature(aircraft));
  setValue(specs, meta, "parsed", "aircraft", "gnss", extractGnss(aircraft));

  setValue(specs, meta, "parsed", "camera", "sensor", extractCameraSensor(camera));
  setValue(specs, meta, "parsed", "camera", "max_video_resolution", extractVideoResolution(`${camera} ${video}`));
  setValue(specs, meta, "parsed", "camera", "lens", extractLens(camera));
  setValue(specs, meta, "parsed", "camera", "aperture", extractAperture(camera));
  setValue(specs, meta, "parsed", "camera", "max_photo_resolution", extractPhotoResolution(camera));
  setValue(specs, meta, "parsed", "camera", "photo_format", extractFormat(camera, "Định dạng ảnh"));
  setValue(specs, meta, "parsed", "camera", "video_format", extractFormat(camera, "Định dạng video"));

  setValue(specs, meta, "parsed", "gimbal", "stabilization", extractGimbalStabilization(gimbal));
  setValue(specs, meta, "parsed", "gimbal", "mechanical_range", extractMechanicalRange(gimbal));
  setValue(specs, meta, "parsed", "gimbal", "controllable_range", extractControllableRange(gimbal));

  setValue(specs, meta, "parsed", "sensing", "system", extractSensingSystem(sensing));
  setValue(specs, meta, "parsed", "transmission", "system", firstMatch(transmission, [/Hệ thống truyền video\s*([^.;]{1,100})/i]));
  setValue(specs, meta, "parsed", "transmission", "frequency", firstMatch(transmission, [/Tần số hoạt động\s*([^.;]{1,140})/i]));
  setValue(specs, meta, "parsed", "battery", "capacity", extractCapacity(battery));
  setValue(specs, meta, "parsed", "battery", "battery_type", firstMatch(battery, [/Loại pin\s*([^.;]{1,120})/i]));
  setValue(specs, meta, "parsed", "storage", "internal_storage", firstMatch(`${aircraft} ${storage}`, [/Lưu trữ nội bộ\s*([^.;]{1,80})/i]));
}

function normalizeAgricultureUav(product, specs, meta) {
  const aircraft = findProductSection(product);
  const tank = findSection(product, [/BÌNH PHUN/]);
  const sprayer = findSection(product, [/MÁY PHUN/]);
  const pump = findSection(product, [/BƠM/]);
  const spreader = findSection(product, [/HỆ THỐNG RẢI/]);
  const radar = findSection(product, [/RADAR/]);
  const vision = findSection(product, [/QUAN SÁT/]);
  const battery = findSection(product, [/PIN BAY/]);
  const controller = findSection(product, [/ĐIỀU KHIỂN/]);

  setValue(specs, meta, "parsed", "aircraft", "dimensions", extractDimension(aircraft));
  setValue(specs, meta, "parsed", "aircraft", "weight", extractWeight(aircraft));
  setValue(specs, meta, "parsed", "aircraft", "max_takeoff_weight", extractMaxTakeoffWeight(aircraft));
  setValue(specs, meta, "parsed", "aircraft", "rtk_gnss", extractGnss(aircraft));
  setValue(specs, meta, "parsed", "aircraft", "max_wind_resistance", extractWindResistance(aircraft));

  setValue(specs, meta, "parsed", "spraying", "tank_capacity", extractTankCapacity(tank));
  setValue(specs, meta, "parsed", "spraying", "max_flow_rate", extractFlowRate(pump));
  setValue(specs, meta, "parsed", "spraying", "spray_width", extractSprayWidth(sprayer));
  setValue(specs, meta, "parsed", "spraying", "droplet_size", extractDropletSize(sprayer));
  setValue(specs, meta, "parsed", "spraying", "pump_type", firstMatch(pump, [/Kiểu\s*([^.;]{1,100})/i]));

  setValue(specs, meta, "parsed", "spreading", "tank_capacity", extractTankCapacity(spreader));
  setValue(specs, meta, "parsed", "spreading", "payload", firstMatch(spreader, [/Tải trọng[^0-9]*(\d+(?:[,.]\d+)?\s*kg)/i]));
  setValue(specs, meta, "parsed", "spreading", "material_diameter", firstMatch(spreader, [/Đường kính vật liệu tương thích\s*([^.;]{1,80})/i]));
  setValue(specs, meta, "parsed", "spreading", "spreading_width", firstMatch(spreader, [/Chiều rộng lan truyền\s*([^.;]{1,80}?\bm\b)/i]));

  setValue(specs, meta, "parsed", "sensing", "system", extractSensingSystem(`${radar} ${vision}`));
  setValue(specs, meta, "parsed", "sensing", "obstacle_detection_range", firstMatch(radar, [/Phạm vi cảm biến chướng ngại vật[^:]*:\s*([^.;]{1,80}?\bm\b)/i]));
  setValue(specs, meta, "parsed", "sensing", "terrain_following", firstMatch(radar, [/Địa hình theo dõi\s*([^.;]{1,120})/i]));

  setValue(specs, meta, "parsed", "battery", "model", extractModel(battery));
  setValue(specs, meta, "parsed", "battery", "capacity", extractCapacity(battery));
  setValue(specs, meta, "parsed", "battery", "voltage", extractVoltage(battery));
  setValue(specs, meta, "parsed", "battery", "weight", extractWeight(battery));

  setValue(specs, meta, "parsed", "remote_controller", "model", extractModel(controller));
  setValue(specs, meta, "parsed", "remote_controller", "screen", firstMatch(controller, [/Màn hình\s*([^.;]{1,140})/i]));
  setValue(specs, meta, "parsed", "remote_controller", "transmission_distance", extractDistance(controller));
}

function normalizeAccessory(product, specs, meta) {
  setValue(specs, meta, "generated", "accessory", "type", "Phụ kiện UAV");
  setValue(specs, meta, "generated", "accessory", "compatible_models", "Các dòng UAV DJI tương thích");
  setValue(specs, meta, "generated", "accessory", "main_function", compact(product.description) || "Hỗ trợ vận hành UAV");
}

function normalizeProduct(product, templates) {
  const templateKey = TEMPLATE_BY_CATEGORY[product.category_id] || "camera_drone_v1";
  const template = templates[templateKey];
  const specs = {
    template: templateKey,
    template_version: 1,
    category_id: product.category_id ?? template.category_id,
  };
  const meta = {
    normalized_from: "crawler",
    field_sources: {},
    generated_fields: [],
    fallback_fields: [],
  };

  if (templateKey === "agriculture_uav_v1") {
    normalizeAgricultureUav(product, specs, meta);
  } else if (templateKey === "uav_accessory_v1") {
    normalizeAccessory(product, specs, meta);
  } else {
    normalizeCameraDrone(product, specs, meta);
  }

  mergePreset(specs, meta, product);
  fillMissingRequired(specs, meta, template);
  removeEmptyGroups(specs);

  specs._meta = {
    ...meta,
    generated_fields: [...new Set(meta.generated_fields)].sort(),
    fallback_fields: [...new Set(meta.fallback_fields)].sort(),
  };

  return {
    ...product,
    spec_template: templateKey,
    specs,
    raw_specs_migrated: true,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const products = await readJson(args.input);
  const templates = await readJson(args.templates);
  if (!Array.isArray(products)) throw new Error("Input file must contain a JSON array");

  const normalized = products.map((product) => normalizeProduct(product, templates));
  await fs.mkdir(path.dirname(args.output), { recursive: true });
  await fs.writeFile(args.output, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");

  const counts = normalized.reduce((acc, product) => {
    acc[product.spec_template] = (acc[product.spec_template] || 0) + 1;
    return acc;
  }, {});
  const fallbackCount = normalized.filter((product) => product.specs._meta.fallback_fields.length > 0).length;
  const generatedCount = normalized.filter((product) => product.specs._meta.generated_fields.length > 0).length;

  console.log(`Input products: ${products.length}`);
  console.log(`Output products: ${normalized.length}`);
  console.log("Template counts:", counts);
  console.log(`Products with generated fields: ${generatedCount}`);
  console.log(`Products with fallback placeholders: ${fallbackCount}`);
  console.log(`Wrote ${args.output}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
