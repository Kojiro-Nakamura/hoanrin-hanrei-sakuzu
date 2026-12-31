import JSZip from 'jszip';
import UTIF from 'utif';
import {
  MAX_ZIP_FILE_BYTES,
  MAX_TIF_BYTES,
  MAX_TFW_BYTES,
  MAX_TIF_DIMENSION,
  MAX_TIF_PIXELS,
} from './security';

export async function parseTiffZip(file) {
  if (!file || file.size > MAX_ZIP_FILE_BYTES) {
    throw new Error("ZIPファイルが大きすぎます（上限150MB）。");
  }

  const zip = new JSZip();
  let loadedZip;
  try {
    loadedZip = await zip.loadAsync(file);
  } catch (err) {
    throw new Error("ZIPファイルとして読み込めませんでした。TIFF画像とTFWファイルをZIP形式にまとめてからアップロードしてください。");
  }

  let tifFile = null;
  let tfwFile = null;

  for (const [filename, zipEntry] of Object.entries(loadedZip.files)) {
    if (zipEntry.dir) continue;
    const normalizedName = filename.replace(/\\/g, '/');
    const baseName = normalizedName.split('/').pop() || '';
    if (normalizedName.startsWith('__MACOSX/') || baseName.startsWith('._')) continue;
    const lowerName = baseName.toLowerCase();
    if (lowerName.endsWith('.tif') || lowerName.endsWith('.tiff')) {
      tifFile = zipEntry;
    } else if (lowerName.endsWith('.tfw') || lowerName.endsWith('.txt')) {
      tfwFile = zipEntry;
    }
  }

  if (!tifFile) throw new Error("ZIP内にTIFF画像が見つかりません。");
  if (!tfwFile) throw new Error("ZIP内にTFW(またはTXT)ファイルが見つかりません。");

  const declaredTfwSize = tfwFile._data?.uncompressedSize;
  if (Number.isFinite(declaredTfwSize) && declaredTfwSize > MAX_TFW_BYTES) {
    throw new Error("TFWファイルのサイズが大きすぎます（上限1MB）。");
  }
  const declaredTifSize = tifFile._data?.uncompressedSize;
  if (Number.isFinite(declaredTifSize) && declaredTifSize > MAX_TIF_BYTES) {
    throw new Error("展開後のTIFF画像サイズが大きすぎます（上限150MB）。");
  }

  // Parse TFW
  const tfwText = await tfwFile.async('string');
  if (tfwText.length > MAX_TFW_BYTES) {
    throw new Error("TFWファイルのサイズが大きすぎます（上限1MB）。");
  }
  const tfwLines = tfwText.split(/[\r\n]+/).map(line => parseFloat(line.trim())).filter(n => Number.isFinite(n));
  if (tfwLines.length < 6) {
    throw new Error("TFWファイルの形式が正しくありません。");
  }
  const tfw = {
    A: tfwLines[0],
    D: tfwLines[1],
    B: tfwLines[2],
    E: tfwLines[3],
    C: tfwLines[4],
    F: tfwLines[5]
  };
  if (!Object.values(tfw).every(Number.isFinite)) {
    throw new Error("TFWファイルに不正な数値が含まれています。");
  }

  // Parse TIFF using UTIF.js for robust color and format handling
  const tifBuffer = await tifFile.async('arraybuffer');
  if (tifBuffer.byteLength > MAX_TIF_BYTES) {
    throw new Error("展開後のTIFF画像サイズが大きすぎます（上限150MB）。");
  }
  const ifds = UTIF.decode(tifBuffer);
  if (!Array.isArray(ifds) || ifds.length === 0) {
    throw new Error("TIFF画像の解析に失敗しました。");
  }

  const rawW = ifds[0]?.t256?.[0];
  const rawH = ifds[0]?.t257?.[0];
  if (
    !Number.isInteger(rawW) ||
    !Number.isInteger(rawH) ||
    rawW <= 0 ||
    rawH <= 0 ||
    rawW > MAX_TIF_DIMENSION ||
    rawH > MAX_TIF_DIMENSION ||
    rawW * rawH > MAX_TIF_PIXELS
  ) {
    throw new Error("TIFF画像の解像度が上限を超えているか、形式が不正です。");
  }

  UTIF.decodeImage(tifBuffer, ifds[0]);
  const rgba = UTIF.toRGBA8(ifds[0]);
  
  const width = ifds[0].width;
  const height = ifds[0].height;
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    !rgba ||
    rgba.length < width * height * 4
  ) {
    throw new Error("TIFF画像の画素データを展開できませんでした。");
  }
  
  // Detect if image is color (PhotometricInterpretation)
  // 0, 1: Grayscale, 2: RGB, 3: Palette, 5: CMYK, 6: YCbCr
  let isColor = false;
  if (ifds[0].t262 && ifds[0].t262.length > 0) {
    const pi = ifds[0].t262[0];
    if (pi === 2 || pi === 3 || pi === 5 || pi === 6) {
      isColor = true;
    }
  }

  // Heuristic: If it's saved as RGB but visually grayscale (e.g. grayscale drawing saved in RGB format),
  // we want to treat it as grayscale so the layer color stays blue.
  // We sample pixels to see if there is any significant color difference (R != G != B).
  if (isColor && rgba) {
    let colorPixels = 0;
    const threshold = 15; // Ignore slight compression noise
    // Check up to 100,000 pixels distributed across the image
    const step = Math.max(4, Math.floor(rgba.length / 4 / 100000) * 4);
    for (let i = 0; i < rgba.length; i += step) {
      const r = rgba[i];
      const g = rgba[i+1];
      const b = rgba[i+2];
      
      if (Math.abs(r - g) > threshold || Math.abs(r - b) > threshold || Math.abs(g - b) > threshold) {
        colorPixels++;
        if (colorPixels > 100) {
          break; // Definitely color
        }
      }
    }
    if (colorPixels <= 100) {
      isColor = false; // Practically grayscale
    }
  }

  // Downscale if too large to prevent canvas toDataURL crashes
  const MAX_DIM = 4096;
  let scale = 1;
  if (width > MAX_DIM || height > MAX_DIM) {
    scale = Math.max(width / MAX_DIM, height / MAX_DIM);
  }
  
  const canvasWidth = Math.max(1, Math.floor(width / scale));
  const canvasHeight = Math.max(1, Math.floor(height / scale));

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(canvasWidth, canvasHeight);
  const data = imageData.data;

  // Sample pixels from the UTIF RGBA array
  for (let y = 0; y < canvasHeight; y++) {
    for (let x = 0; x < canvasWidth; x++) {
      const srcX = Math.floor(x * scale);
      const srcY = Math.floor(y * scale);
      if (srcX >= width || srcY >= height) continue;
      
      const dstIdx = (y * canvasWidth + x) * 4;
      const srcIdx = (srcY * width + srcX) * 4;
      
      data[dstIdx]   = rgba[srcIdx];
      data[dstIdx+1] = rgba[srcIdx + 1];
      data[dstIdx+2] = rgba[srcIdx + 2];
      data[dstIdx+3] = rgba[srcIdx + 3];
    }
  }

  ctx.putImageData(imageData, 0, 0);
  
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  if (dataUrl === "data:,") throw new Error("画像変換に失敗しました。ファイルが大きすぎる可能性があります。");

  console.log('TIFF Pixel Info:', {
    originalWidth: width,
    originalHeight: height,
    scale,
    canvasWidth,
    canvasHeight,
    rgbaLength: rgba.length,
    isColor
  });

  return {
    name: tifFile.name,
    dataUrl,
    tfw,
    width,
    height,
    isColor
  };
}
