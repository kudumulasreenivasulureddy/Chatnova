// Live video effects for calls: color filters, background blur/replace (MediaPipe
// Selfie Segmentation), and simple face-landmark overlay filters (MediaPipe Face
// Mesh — glasses / mustache / dog ears). Runs entirely client-side: takes the raw
// camera MediaStream, renders each frame (with the chosen effect) onto a hidden
// <canvas>, and exposes canvas.captureStream() as a drop-in replacement video
// track. CallManager (see webrtc.js) swaps this in via replaceTrack(), the same
// mechanism already used for screen sharing — remote peers see the same track type,
// no signaling changes needed.
//
// Effects are mutually exclusive (one active at a time) by design: running
// segmentation and face-mesh inference on every frame simultaneously is too heavy
// for a typical laptop/phone webcam resolution to stay smooth.

const MEDIAPIPE_CDN = "https://cdn.jsdelivr.net/npm";

export const FILTERS = [
  { id: "none", label: "None" },
  { id: "filter:warm", label: "Warm" },
  { id: "filter:cool", label: "Cool" },
  { id: "filter:bw", label: "B&W" },
  { id: "filter:vintage", label: "Vintage" },
];

export const BACKGROUNDS = [
  { id: "bg:blur", label: "Blur" },
  { id: "bg:office", label: "Office", color: "#3B4A5A" }, // solid-color stand-ins so this
  { id: "bg:beach", label: "Beach", color: "#8FD3E8" },    // works with zero image assets;
  { id: "bg:space", label: "Space", color: "#0B0F2B" },    // swap `color` for an <img> below
];

export const FACE_FILTERS = [
  { id: "face:glasses", label: "Glasses" },
  { id: "face:mustache", label: "Mustache" },
  { id: "face:dogears", label: "Dog ears" },
];

const CSS_FILTER_BY_ID = {
  "filter:warm": "saturate(1.3) sepia(0.15) brightness(1.05)",
  "filter:cool": "saturate(1.1) hue-rotate(15deg) brightness(1.02)",
  "filter:bw": "grayscale(1) contrast(1.1)",
  "filter:vintage": "sepia(0.35) contrast(0.9) brightness(0.95) saturate(0.85)",
};

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.crossOrigin = "anonymous";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

// Both @mediapipe packages ship as UMD globals (window.SelfieSegmentation /
// window.FaceMesh) as well as ES modules; loading the UMD build from a CDN avoids
// bundler-specific wasm/asset path issues with Vite, matching MediaPipe's own docs.
async function loadSelfieSegmentation() {
  if (!window.SelfieSegmentation) {
    await loadScript(`${MEDIAPIPE_CDN}/@mediapipe/selfie_segmentation/selfie_segmentation.js`);
  }
  return window.SelfieSegmentation;
}
async function loadFaceMesh() {
  if (!window.FaceMesh) {
    await loadScript(`${MEDIAPIPE_CDN}/@mediapipe/face_mesh/face_mesh.js`);
  }
  return window.FaceMesh;
}

export class VideoEffectsProcessor {
  constructor(sourceStream) {
    this.sourceStream = sourceStream;
    this.video = document.createElement("video");
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.srcObject = sourceStream;

    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d");

    this.effect = "none";
    this.segmenter = null;
    this.faceMesh = null;
    this.latestSegMask = null;
    this.latestFaceLandmarks = null;
    this._rafId = null;
    this._running = false;
  }

  async start() {
    await this.video.play();
    const track = this.sourceStream.getVideoTracks()[0];
    const settings = track.getSettings();
    this.canvas.width = settings.width || this.video.videoWidth || 640;
    this.canvas.height = settings.height || this.video.videoHeight || 480;
    this._running = true;
    this._loop();
    return this.canvas.captureStream(30);
  }

  async setEffect(effectId) {
    this.effect = effectId;
    this.latestSegMask = null;
    this.latestFaceLandmarks = null;

    const needsSeg = effectId.startsWith("bg:") && effectId !== "bg:none";
    const needsFace = effectId.startsWith("face:");

    if (needsSeg && !this.segmenter) {
      const SelfieSegmentation = await loadSelfieSegmentation();
      this.segmenter = new SelfieSegmentation({
        locateFile: (file) => `${MEDIAPIPE_CDN}/@mediapipe/selfie_segmentation/${file}`,
      });
      this.segmenter.setOptions({ modelSelection: 1 });
      this.segmenter.onResults((results) => { this.latestSegMask = results.segmentationMask; });
    }
    if (needsFace && !this.faceMesh) {
      const FaceMesh = await loadFaceMesh();
      this.faceMesh = new FaceMesh({
        locateFile: (file) => `${MEDIAPIPE_CDN}/@mediapipe/face_mesh/${file}`,
      });
      this.faceMesh.setOptions({ maxNumFaces: 1, refineLandmarks: true, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
      this.faceMesh.onResults((results) => { this.latestFaceLandmarks = results.multiFaceLandmarks?.[0] || null; });
    }
  }

  _loop() {
    if (!this._running) return;
    this._renderFrame()
      .catch((err) => {
        console.warn("[VideoEffects] frame render error:", err?.message || err);
        this._running = false;
      })
      .finally(() => {
        if (this._running) {
          this._rafId = requestAnimationFrame(() => this._loop());
        }
      });
  }

  async _renderFrame() {
    const { ctx, canvas, video, effect } = this;
    if (video.readyState < 2) return;

    if (effect.startsWith("bg:") && this.segmenter) {
      await this.segmenter.send({ image: video });
      this._drawWithBackground(effect);
    } else if (effect.startsWith("face:") && this.faceMesh) {
      await this.faceMesh.send({ image: video });
      ctx.filter = "none";
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (this.latestFaceLandmarks) this._drawFaceFilter(effect, this.latestFaceLandmarks);
    } else {
      ctx.filter = CSS_FILTER_BY_ID[effect] || "none";
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.filter = "none";
    }
  }

  _drawWithBackground(effect) {
    const { ctx, canvas, video } = this;
    const mask = this.latestSegMask;
    if (!mask) { ctx.drawImage(video, 0, 0, canvas.width, canvas.height); return; }

    // Layer 1: background (blurred camera frame, or a solid-color/preset backdrop).
    ctx.save();
    if (effect === "bg:blur") {
      ctx.filter = "blur(14px)";
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.filter = "none";
    } else {
      const preset = BACKGROUNDS.find((b) => b.id === effect);
      ctx.fillStyle = preset?.color || "#222";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.restore();

    // Layer 2: the segmentation mask (white = person) cut out of the sharp camera
    // frame, composited on top via destination-in so only the person shows through.
    const personCanvas = this._personCanvas || (this._personCanvas = document.createElement("canvas"));
    personCanvas.width = canvas.width; personCanvas.height = canvas.height;
    const pctx = personCanvas.getContext("2d");
    pctx.clearRect(0, 0, canvas.width, canvas.height);
    pctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    pctx.globalCompositeOperation = "destination-in";
    pctx.drawImage(mask, 0, 0, canvas.width, canvas.height);
    pctx.globalCompositeOperation = "source-over";

    ctx.drawImage(personCanvas, 0, 0);
  }

  // Simple, proportional overlays anchored to a few stable Face Mesh landmark
  // indices (see MediaPipe's face-mesh landmark map). Not perspective-correct 3D
  // fitting — good enough for a fun call filter, not a photoreal AR try-on.
  _drawFaceFilter(effect, lm) {
    const { ctx, canvas } = this;
    const pt = (i) => ({ x: lm[i].x * canvas.width, y: lm[i].y * canvas.height });
    const leftEye = pt(33), rightEye = pt(263);
    const noseTip = pt(1), upperLip = pt(13), chin = pt(152);
    const eyeDist = Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y);
    const angle = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);
    const midEye = { x: (leftEye.x + rightEye.x) / 2, y: (leftEye.y + rightEye.y) / 2 };

    ctx.save();
    if (effect === "face:glasses") {
      ctx.translate(midEye.x, midEye.y);
      ctx.rotate(angle);
      const w = eyeDist * 2.1, h = eyeDist * 0.75;
      ctx.strokeStyle = "#111"; ctx.lineWidth = Math.max(3, eyeDist * 0.06);
      ctx.beginPath(); ctx.ellipse(-w * 0.27, 0, w * 0.22, h * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(w * 0.27, 0, w * 0.22, h * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-w * 0.05, 0); ctx.lineTo(w * 0.05, 0); ctx.stroke();
    } else if (effect === "face:mustache") {
      ctx.translate(upperLip.x, upperLip.y - eyeDist * 0.08);
      ctx.rotate(angle);
      const w = eyeDist * 1.1, h = eyeDist * 0.35;
      ctx.fillStyle = "#2b1a12";
      ctx.beginPath();
      ctx.moveTo(-w / 2, 0);
      ctx.quadraticCurveTo(-w / 4, -h, 0, -h * 0.3);
      ctx.quadraticCurveTo(w / 4, -h, w / 2, 0);
      ctx.quadraticCurveTo(w / 4, h * 0.5, 0, h * 0.2);
      ctx.quadraticCurveTo(-w / 4, h * 0.5, -w / 2, 0);
      ctx.fill();
    } else if (effect === "face:dogears") {
      const earSize = eyeDist * 1.3;
      ctx.fillStyle = "#8B5A2B";
      [leftEye, rightEye].forEach((eye, i) => {
        const dir = i === 0 ? -1 : 1;
        ctx.save();
        ctx.translate(eye.x + dir * eyeDist * 0.3, eye.y - eyeDist * 1.4);
        ctx.rotate(angle + dir * 0.35);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(earSize * 0.4 * dir, -earSize, 0, -earSize * 1.3);
        ctx.quadraticCurveTo(-earSize * 0.3 * dir, -earSize, 0, 0);
        ctx.fill();
        ctx.restore();
      });
      void noseTip; void chin; // landmarks kept for future refinement (snout/nose overlay)
    }
    ctx.restore();
  }

  stop() {
    this._running = false;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this.video.pause();
    this.video.srcObject = null;
  }
}
