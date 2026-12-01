const fs = require("fs");
const path = require("path");

const modulePath = path.join(
  __dirname,
  "..",
  "node_modules",
  "@react-native-ml-kit",
  "barcode-scanning",
  "android",
  "src",
  "main",
  "java",
  "com",
  "rnmlkit",
  "barcodescanning",
  "BarcodeScanningModule.java"
);

if (!fs.existsSync(modulePath)) {
  throw new Error("Google ML Kit Android barcode scanner source was not found: " + modulePath);
}

let source = fs.readFileSync(modulePath, "utf8");

if (source.includes('map.putMap("boundingBox"')) {
  console.log("Google ML Kit barcode bounds are already exposed.");
  process.exit(0);
}

if (!source.includes("import android.graphics.Bitmap;")) {
  throw new Error("Unsupported Google ML Kit scanner source: Bitmap import not found.");
}

if (!source.includes("import android.graphics.Rect;")) {
  source = source.replace(
    "import android.graphics.Bitmap;",
    "import android.graphics.Bitmap;\nimport android.graphics.Rect;"
  );
}

// Package 1.4.x and 2.x expose the decoded value under slightly different
// result mappings. Match either form without depending on indentation.
const valueMapping = /map\.putString\("(?:rawValue|value)",\s*barcode\.getRawValue\(\)\);/;

if (!valueMapping.test(source)) {
  throw new Error(
    "Unsupported Google ML Kit scanner source: could not find the decoded barcode value mapping."
  );
}

const boundsMapping = [
  "",
  "                                Rect bounds = barcode.getBoundingBox();",
  "                                if (bounds != null) {",
  "                                    WritableMap boundingBox = Arguments.createMap();",
  '                                    boundingBox.putInt("x", bounds.left);',
  '                                    boundingBox.putInt("y", bounds.top);',
  '                                    boundingBox.putInt("width", bounds.width());',
  '                                    boundingBox.putInt("height", bounds.height());',
  '                                    map.putMap("boundingBox", boundingBox);',
  "                                }"
].join("\n");

source = source.replace(valueMapping, (mapping) => mapping + boundsMapping);
fs.writeFileSync(modulePath, source);
console.log("Google ML Kit barcode results now include native bounding-box coordinates.");
