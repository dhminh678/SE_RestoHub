import { randomUUID } from 'node:crypto';
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { permit } from './auth.js';
import type { Connection } from './db.js';
import { HttpError } from './http.js';

const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif', 'avif']);

export const LOCAL_MENU_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'menu');

export type MenuImageStore = (input: {
  buffer: Buffer;
  contentType: string;
  filename: string;
  req: Request;
}) => Promise<string>;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_INPUT_BYTES, files: 1 },
});

function handleUploadMiddleware(req: Request, res: Response, next: NextFunction) {
  upload.single('image')(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return next(new HttpError(400, 'Ảnh tải lên tối đa 10 MB'));
      }
      return next(new HttpError(400, 'Tệp tải lên không hợp lệ'));
    }
    return next(error);
  });
}

async function compressMenuImage(input: Buffer): Promise<{ buffer: Buffer; contentType: string; ext: string }> {
  let metadata: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    metadata = await sharp(input).metadata();
  } catch {
    throw new HttpError(400, 'Tệp phải là ảnh hợp lệ (JPEG, PNG, WebP, GIF, AVIF)');
  }

  if (!metadata.format || !ALLOWED_FORMATS.has(metadata.format) || !metadata.width || !metadata.height) {
    throw new HttpError(400, 'Tệp phải là ảnh hợp lệ (JPEG, PNG, WebP, GIF, AVIF)');
  }

  const attempts = [
    { maxSize: 1600, quality: 82 },
    { maxSize: 1400, quality: 70 },
    { maxSize: 1200, quality: 55 },
    { maxSize: 960, quality: 40 },
  ];

  for (const { maxSize, quality } of attempts) {
    const buffer = await sharp(input)
      .rotate()
      .resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true })
      .webp({ quality })
      .toBuffer();

    if (buffer.length <= MAX_OUTPUT_BYTES) {
      return { buffer, contentType: 'image/webp', ext: 'webp' };
    }
  }

  throw new HttpError(400, 'Không thể nén ảnh xuống dưới 2 MB');
}

const DEFAULT_CLEANUP_MIN_AGE_MS = 24 * 60 * 60 * 1000;

type StorageConfig =
  | { mode: 'supabase'; supabaseUrl: string; serviceKey: string; bucket: string }
  | { mode: 'local'; bucket: string };

function resolveStorageConfig(): StorageConfig {
  const isProduction = process.env.NODE_ENV === 'production';
  const rawSupabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'menu-images';

  let supabaseUrl: string | undefined;
  if (rawSupabaseUrl) {
    try {
      const parsed = new URL(rawSupabaseUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Invalid protocol');
      supabaseUrl = parsed.origin;
    } catch {
      throw new HttpError(500, 'Cấu hình lưu trữ ảnh chưa hợp lệ');
    }
  }

  if (isProduction && (!supabaseUrl || !serviceKey)) {
    throw new HttpError(503, 'Chưa cấu hình dịch vụ lưu trữ ảnh cho môi trường production');
  }

  if (supabaseUrl && serviceKey) {
    return { mode: 'supabase', supabaseUrl, serviceKey, bucket };
  }

  return { mode: 'local', bucket };
}

function createDefaultStore(): MenuImageStore {
  const config = resolveStorageConfig();

  if (config.mode === 'supabase') {
    const { supabaseUrl, serviceKey, bucket } = config;
    return async ({ buffer, contentType, filename }) => {
      const encodedBucket = encodeURIComponent(bucket);
      const objectPath = filename.split('/').map(encodeURIComponent).join('/');
      let response: globalThis.Response;
      try {
        response = await fetch(`${supabaseUrl}/storage/v1/object/${encodedBucket}/${objectPath}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${serviceKey}`,
            apikey: serviceKey,
            'Content-Type': contentType,
            'x-upsert': 'false',
          },
          body: new Uint8Array(buffer),
        });
      } catch (error) {
        console.error({ message: 'Supabase storage request error', name: error instanceof Error ? error.name : 'Error' });
        throw new HttpError(502, 'Không thể lưu ảnh lên máy chủ lưu trữ');
      }
      if (!response.ok) {
        console.error({ message: 'Supabase storage upload failed', status: response.status });
        throw new HttpError(502, 'Không thể lưu ảnh lên máy chủ lưu trữ');
      }
      return `${supabaseUrl}/storage/v1/object/public/${encodedBucket}/${objectPath}`;
    };
  }

  return async ({ buffer, filename, req }) => {
    const targetPath = path.join(LOCAL_MENU_UPLOAD_DIR, filename);
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, buffer);
    const host = req.get('host');
    if (!host) throw new HttpError(400, 'Không xác định được địa chỉ máy chủ');
    const publicPath = filename.split('/').map(encodeURIComponent).join('/');
    return `${req.protocol}://${host}/uploads/menu/${publicPath}`;
  };
}

function extractStorageKey(imageUrl: string, bucket: string): string | null {
  let pathname: string;
  try {
    pathname = new URL(imageUrl).pathname;
  } catch {
    return null;
  }

  const localPrefix = '/uploads/menu/';
  if (pathname.startsWith(localPrefix)) {
    const rawKey = pathname.slice(localPrefix.length);
    try {
      return decodeURIComponent(rawKey) || null;
    } catch {
      return rawKey || null;
    }
  }

  for (const bucketSegment of new Set([encodeURIComponent(bucket), bucket])) {
    const supabasePrefix = `/storage/v1/object/public/${bucketSegment}/`;
    if (pathname.startsWith(supabasePrefix)) {
      const rawKey = pathname.slice(supabasePrefix.length);
      try {
        return decodeURIComponent(rawKey) || null;
      } catch {
        return rawKey || null;
      }
    }
  }

  return null;
}

export type CleanupImagesOptions = {
  minAgeMs?: number;
  dryRun?: boolean;
  now?: number;
  uploadDir?: string;
};

export type CleanupImagesResult = {
  mode: 'supabase' | 'local';
  dryRun: boolean;
  scanned: number;
  referenced: number;
  skippedRecent: number;
  deleted: string[];
};

type SupabaseListedObject = {
  id: string | null;
  name: string;
  created_at?: string | null;
  updated_at?: string | null;
};

/**
 * Deletes stale files under `ingredients/` that are no longer referenced by any ingredient or menu item.
 */
export async function cleanupUnusedIngredientImages(
  db: Connection,
  options: CleanupImagesOptions = {},
): Promise<CleanupImagesResult> {
  const config = resolveStorageConfig();
  const minAgeMs = options.minAgeMs ?? DEFAULT_CLEANUP_MIN_AGE_MS;
  const dryRun = options.dryRun ?? false;
  const now = options.now ?? Date.now();
  const uploadDir = options.uploadDir ?? LOCAL_MENU_UPLOAD_DIR;

  const { rows } = await db.query<{ image_url: string }>(
    `
    SELECT image_url FROM ingredients WHERE image_url IS NOT NULL
    UNION
    SELECT image_url FROM menu_items WHERE image_url IS NOT NULL
    `,
  );

  const referencedKeys = new Set<string>();
  for (const row of rows) {
    const key = extractStorageKey(row.image_url, config.bucket);
    if (key) referencedKeys.add(key);
  }

  const deleted: string[] = [];
  let scanned = 0;
  let skippedRecent = 0;

  if (config.mode === 'supabase') {
    const { supabaseUrl, serviceKey, bucket } = config;
    const encodedBucket = encodeURIComponent(bucket);
    const toDelete: string[] = [];
    const pageSize = 100;

    for (let offset = 0; ; offset += pageSize) {
      let listRes: globalThis.Response;
      try {
        listRes = await fetch(`${supabaseUrl}/storage/v1/object/list/${encodedBucket}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${serviceKey}`,
            apikey: serviceKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ prefix: 'ingredients', limit: pageSize, offset, sortBy: { column: 'name', order: 'asc' } }),
        });
      } catch (error) {
        console.error({ message: 'Supabase storage list error', name: error instanceof Error ? error.name : 'Error' });
        throw new HttpError(502, 'Không thể liệt kê ảnh trên máy chủ lưu trữ');
      }
      if (!listRes.ok) {
        console.error({ message: 'Supabase storage list failed', status: listRes.status });
        throw new HttpError(502, 'Không thể liệt kê ảnh trên máy chủ lưu trữ');
      }

      const items = (await listRes.json()) as SupabaseListedObject[];
      for (const item of items) {
        if (!item.id || !item.name || item.name.endsWith('/')) continue;
        scanned += 1;
        const key = item.name.startsWith('ingredients/') ? item.name : `ingredients/${item.name}`;
        if (referencedKeys.has(key)) continue;

        const timestampRaw = item.updated_at ?? item.created_at;
        const timestampMs = timestampRaw ? Date.parse(timestampRaw) : Number.NaN;
        if (minAgeMs > 0 && (!Number.isFinite(timestampMs) || now - timestampMs < minAgeMs)) {
          skippedRecent += 1;
          continue;
        }
        toDelete.push(key);
      }

      if (items.length < pageSize) break;
    }

    if (!dryRun) {
      for (let i = 0; i < toDelete.length; i += pageSize) {
        const batch = toDelete.slice(i, i + pageSize);
        let deleteRes: globalThis.Response;
        try {
          deleteRes = await fetch(`${supabaseUrl}/storage/v1/object/${encodedBucket}`, {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${serviceKey}`,
              apikey: serviceKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ prefixes: batch }),
          });
        } catch (error) {
          console.error({ message: 'Supabase storage delete error', name: error instanceof Error ? error.name : 'Error' });
          throw new HttpError(502, 'Không thể xóa ảnh thừa trên máy chủ lưu trữ');
        }
        if (!deleteRes.ok) {
          console.error({ message: 'Supabase storage delete failed', status: deleteRes.status });
          throw new HttpError(502, 'Không thể xóa ảnh thừa trên máy chủ lưu trữ');
        }
      }
    }

    return {
      mode: 'supabase',
      dryRun,
      scanned,
      referenced: referencedKeys.size,
      skippedRecent,
      deleted: toDelete,
    };
  }

  const ingredientsDir = path.join(uploadDir, 'ingredients');
  let entries;
  try {
    entries = await readdir(ingredientsDir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { mode: 'local', dryRun, scanned: 0, referenced: referencedKeys.size, skippedRecent: 0, deleted: [] };
    }
    throw error;
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    scanned += 1;
    const key = `ingredients/${entry.name}`;
    if (referencedKeys.has(key)) continue;

    const filePath = path.join(ingredientsDir, entry.name);
    const info = await stat(filePath);
    if (minAgeMs > 0 && now - info.mtimeMs < minAgeMs) {
      skippedRecent += 1;
      continue;
    }
    if (!dryRun) await unlink(filePath);
    deleted.push(key);
  }

  return {
    mode: 'local',
    dryRun,
    scanned,
    referenced: referencedKeys.size,
    skippedRecent,
    deleted,
  };
}

function createUploadHandler(prefix: string, customStore?: MenuImageStore) {
  return async (req: Request, res: Response) => {
    if (!req.file?.buffer?.length) {
      throw new HttpError(400, 'Vui lòng chọn tệp ảnh');
    }

    const { buffer, contentType, ext } = await compressMenuImage(req.file.buffer);
    const filename = `${prefix}${randomUUID()}.${ext}`;
    const store = customStore ?? createDefaultStore();
    const imageUrl = await store({ buffer, contentType, filename, req });

    res.status(201).json({ image_url: imageUrl });
  };
}

/**
 * Registers `POST /menu-images` and `POST /ingredient-images` for manager-only image upload and compression.
 */
export function menuUploadRoutes(customStore?: MenuImageStore) {
  const router = Router();

  router.post('/menu-images', permit('MANAGER'), handleUploadMiddleware, createUploadHandler('', customStore));
  router.post('/ingredient-images', permit('MANAGER'), handleUploadMiddleware, createUploadHandler('ingredients/', customStore));

  return router;
}
