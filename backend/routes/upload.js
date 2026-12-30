import { Router } from "express";
import multer from "multer";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { v4 as uuid } from "uuid";
import { requireAuth } from "../middleware/auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.join(__dirname, "..", "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

// V4 security fix: this endpoint previously accepted ANY file type with no validation —
// an attacker could upload an .html/.svg file containing <script>, which express.static
// would then serve with a text/html content-type, executing as stored XSS in the victim's
// browser the moment they opened the "document" link. Fixed with a strict allowlist below
// (kind by mimetype AND extension, so a renamed .html can't sneak through as .jpg).
const ALLOWED = {
  image: { mimes: ["image/jpeg", "image/png", "image/gif", "image/webp"], exts: [".jpg", ".jpeg", ".png", ".gif", ".webp"] },
  video: { mimes: ["video/mp4", "video/webm", "video/quicktime"], exts: [".mp4", ".webm", ".mov"] },
  voice: { mimes: ["audio/webm", "audio/mpeg", "audio/ogg", "audio/wav", "audio/mp4", "audio/x-m4a", "audio/aac"], exts: [".webm", ".mp3", ".ogg", ".wav", ".m4a", ".aac"] },
  document: { mimes: ["application/pdf", "text/plain", "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv"], exts: [".pdf", ".txt", ".doc", ".docx", ".xls", ".xlsx", ".csv"] },
};
// Explicitly never allowed regardless of the lists above — belt-and-suspenders against
// anything that could execute in a browser if served directly.
const BLOCKED_EXTS = [".html", ".htm", ".svg", ".js", ".mjs", ".exe", ".sh", ".bat", ".php"];

function kindFromMime(mime = "") {
  const baseMime = String(mime).split(";")[0].trim().toLowerCase();
  for (const [kind, spec] of Object.entries(ALLOWED)) {
    if (spec.mimes.includes(baseMime)) return kind;
  }
  return null;
}

const DEFAULT_EXT_BY_MIME = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
  "audio/webm": ".webm",
  "audio/mpeg": ".mp3",
  "audio/ogg": ".ogg",
  "audio/wav": ".wav",
  "audio/mp4": ".m4a",
  "audio/x-m4a": ".m4a",
  "audio/aac": ".aac",
  "application/pdf": ".pdf",
  "text/plain": ".txt",
  "text/csv": ".csv",
};

function resolvedExt(file) {
  const raw = path.extname(file.originalname || "").toLowerCase();
  if (raw) return raw;
  const baseMime = String(file.mimetype || "").split(";")[0].trim().toLowerCase();
  return DEFAULT_EXT_BY_MIME[baseMime] || "";
}

function fileFilter(req, file, cb) {
  const ext = resolvedExt(file);
  if (BLOCKED_EXTS.includes(ext)) return cb(new Error("This file type isn't allowed."));

  const kind = kindFromMime(file.mimetype);
  if (!kind) return cb(new Error("Unsupported file type. Allowed: images, video, audio, PDF/Word/Excel/text documents."));
  if (!ALLOWED[kind].exts.includes(ext)) return cb(new Error("File extension doesn't match its content type."));

  file._kind = kind; // stash for the route handler
  cb(null, true);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    // Always a fresh UUID name — the original filename is never used on disk (prevents
    // path traversal and filename-based attacks); it's only echoed back as display text,
    // which React renders as text (auto-escaped), not HTML, so it can't inject markup.
    const ext = resolvedExt(file);
    cb(null, `${uuid()}${ext}`);
  },
});

const upload = multer({ storage, fileFilter, limits: { fileSize: 10 * 1024 * 1024 } });

const router = Router();
router.use(requireAuth);

// POST /api/upload  (multipart/form-data, field name "file")
router.post("/", (req, res) => {
  upload.single("file")(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    res.status(201).json({
      fileUrl: `/uploads/${req.file.filename}`,
      kind: kindFromMime(req.file.mimetype),
      originalName: req.file.originalname,
      size: req.file.size,
    });
  });
});

export default router;
