const fs = require("fs");
const path = require("path");
const modulePath = path.join(__dirname, "..", "node_modules", "@react-native-ml-kit", "barcode-scanning", "android", "src", "main", "java", "com", "rnmlkit", "barcodescanning", "BarcodeScanningModule.java");
if (!fs.existsSync(modulePath)) { console.error("Barcode scanner native module was not found: " + modulePath); process.exit(1); }
let source = fs.readFileSync(modulePath, "utf8");
if (source.includes('map.putMap("boundingBox"')) process.exit(0);
const importLine = "import android.graphics.Bitmap;\n";
if (!source.includes(importLine)) throw new Error("Unexpected ML Kit scanner source: Bitmap import not found.");
source = source.replace(importLine, importLine + "import android.graphics.Rect;\n");
const target = '                                map.putString("rawValue", barcode.getRawValue());';
if (!source.includes(target)) throw new Error("Unexpected ML Kit scanner source: result mapping not found.");
source = source.replace(target, target + `
                                Rect bounds = barcode.getBoundingBox();
                                if (bounds != null) {
                                    WritableMap boundingBox = Arguments.createMap();
                                    boundingBox.putInt("x", bounds.left);
                                    boundingBox.putInt("y", bounds.top);
                                    boundingBox.putInt("width", bounds.width());
                                    boundingBox.putInt("height", bounds.height());
                                    map.putMap("boundingBox", boundingBox);
                                }`);
fs.writeFileSync(modulePath, source);
console.log("Patched ML Kit barcode results with bounding-box coordinates.");
