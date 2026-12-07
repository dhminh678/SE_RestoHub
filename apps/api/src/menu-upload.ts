import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { permit } from './auth.js';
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

function createDefaultStore(): MenuImageStore {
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
