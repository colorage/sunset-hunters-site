// Decides on this computer whether a photo shows a sunset. Photos are not sent anywhere.
// The CLIP image model (89 MB, MIT) is downloaded once, checked by its hash and kept in the browser cache.
import { LABELS, VECTORS } from './sunset-vectors.mjs';

const MODEL_URL =
  'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/onnx/vision_model_quantized.onnx';
const MODEL_SHA256 = '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299';
const THRESHOLD = 0.65;
const SIZE = 224;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];
const PHOTO_HOST = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/;

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = chrome.runtime.getURL('vendor/');

let session = null;
async function loadModel() {
  const cache = await caches.open('sunset-model');
  const saved = await cache.match(MODEL_URL);
  const bytes = await (saved ?? (await fetch(MODEL_URL, { credentials: 'omit' }))).arrayBuffer();
  if (!saved) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if ([...hash].map((b) => b.toString(16).padStart(2, '0')).join('') !== MODEL_SHA256) throw new Error('Wrong model file');
    await cache.put(MODEL_URL, new Response(bytes));
  }
  return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
}

async function pixels(src) {
  const url = new URL(src);
  if (url.protocol !== 'https:' || !PHOTO_HOST.test(url.hostname)) throw new Error('Not a Threads photo');
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) throw new Error(`Photo: ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob());
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  const out = new Float32Array(3 * SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    for (let c = 0; c < 3; c++) out[c * SIZE * SIZE + i] = (data[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  }
  return new ort.Tensor('float32', out, [1, 3, SIZE, SIZE]);
}

async function sunsetScore(src) {
  const input = await pixels(src);
  session ??= loadModel().catch((error) => {
    session = null;
    throw error;
  });
  const { image_embeds: image } = await (await session).run({ pixel_values: input });
  const norm = Math.hypot(...image.data);
  const powers = VECTORS.map((v) => Math.exp((100 * v.reduce((sum, x, i) => sum + x * image.data[i], 0)) / norm));
  return powers.slice(0, LABELS.positive).reduce((a, b) => a + b) / powers.reduce((a, b) => a + b);
}

// One post at a time. The page closes itself when idle to free the memory.
let chain = Promise.resolve();
let idle = null;
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.to !== 'offscreen' || sender.id !== chrome.runtime.id) return;
  clearTimeout(idle);
  chain = chain.then(async () => {
    try {
      const scores = [];
      for (const src of message.srcs) scores.push(await sunsetScore(src));
      reply({ sunset: scores.some((s) => s >= THRESHOLD), scores });
    } catch (error) {
      reply({ error: String(error) });
    }
    clearTimeout(idle);
    idle = setTimeout(() => window.close(), 180000);
  });
  return true;
});
