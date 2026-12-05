"use client";

import type { PropertyMediaItem } from "./domain";
import {
  finalizePropertyMediaUploadAction,
  preparePropertyMediaUploadAction,
  uploadPropertyMediaAction,
} from "./actions";

const IMAGE_OPTIMIZATION_THRESHOLD_BYTES = 1_200_000; // ~1.2 MB
const MAX_IMAGE_DIMENSION_PX = 1920;
const OPTIMIZED_QUALITY = 0.82;

type AllowedPropertyMediaMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "image/avif"
  | "application/pdf";

const OPTIMIZABLE_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

function isAllowedPropertyMediaMime(
  value: string
): value is AllowedPropertyMediaMime {
  return (
    value === "image/jpeg" ||
    value === "image/png" ||
    value === "image/webp" ||
    value === "image/avif" ||
    value === "application/pdf"
  );
}

function replaceExtension(fileName: string, nextExt: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, "");
  return `${withoutExt || "foto"}.${nextExt}`;
}

function loadHtmlImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("No se pudo decodificar la imagen en el navegador."));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Optimiza fotos pesadas (>1.2 MB) en el navegador usando `<canvas>` nativo
 * (máx. 1920px, WebP/JPEG calidad 0.82) antes de subirlas al bucket privado.
 * Los PDFs y fotos livianas pasan intactos.
 */
export async function optimizePropertyUploadFile(file: File): Promise<File> {
  if (
    typeof window === "undefined" ||
    !OPTIMIZABLE_IMAGE_MIMES.has(file.type) ||
    file.size <= IMAGE_OPTIMIZATION_THRESHOLD_BYTES
  ) {
    return file;
  }

  try {
    const img = await loadHtmlImageFromFile(file);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    if (!naturalWidth || !naturalHeight) return file;

    const scale = Math.min(
      1,
      MAX_IMAGE_DIMENSION_PX / Math.max(naturalWidth, naturalHeight)
    );
    const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    let outputBlob = await canvasToBlob(
      canvas,
      "image/webp",
      OPTIMIZED_QUALITY
    );
    let outputMime = "image/webp";
    let outputExt = "webp";

    if (!outputBlob || outputBlob.type !== "image/webp") {
      outputBlob = await canvasToBlob(canvas, "image/jpeg", OPTIMIZED_QUALITY);
      outputMime = "image/jpeg";
      outputExt = "jpg";
    }

    if (!outputBlob || outputBlob.size === 0 || outputBlob.size >= file.size) {
      return file;
    }

    return new File([outputBlob], replaceExtension(file.name, outputExt), {
      type: outputMime,
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  }
}

export interface UploadPropertyMediaClientResult {
  ok: boolean;
  data?: PropertyMediaItem;
  error?: string;
}

/**
 * Sube un archivo de propiedad de forma segura y resiliente:
 * 1. Optimiza imágenes pesadas (>1.2 MB) en el cliente sin dependencias externas.
 * 2. Solicita una Signed Upload URL encapsulada en `src/shared/storage/index.ts`
 *    y sube directo al bucket privado (evitando cuellos de botella en Server Actions).
 * 3. Registra `storage_path` relativo en `property_media`.
 * 4. Si el PUT directo al storage falla por red/CORS, cae limpiamente a `uploadPropertyMediaAction` (límite 15 MB).
 */
export async function uploadPropertyFileWithOptimization(params: {
  propertyId: string;
  file: File;
  isCover?: boolean;
}): Promise<UploadPropertyMediaClientResult> {
  const optimizedFile = await optimizePropertyUploadFile(params.file);

  if (!isAllowedPropertyMediaMime(optimizedFile.type)) {
    return {
      ok: false,
      error: "Formato no admitido. Sube imágenes (JPG, PNG, WEBP, AVIF) o PDF.",
    };
  }

  const verifiedMime: AllowedPropertyMediaMime = optimizedFile.type;

  // Camino principal: Signed Upload URL directa al bucket privado
  try {
    const prepared = await preparePropertyMediaUploadAction({
      propertyId: params.propertyId,
      fileName: optimizedFile.name,
      mimeType: verifiedMime,
      fileSizeBytes: optimizedFile.size,
    });

    if (!prepared.ok) {
      return {
        ok: false,
        error: prepared.error ?? "No se pudo preparar la subida del archivo.",
      };
    }

    if (prepared.data) {
      const uploadForm = new FormData();
      uploadForm.append("cacheControl", "3600");
      uploadForm.append("", optimizedFile);

      const putResponse = await fetch(prepared.data.signedUrl, {
        method: "PUT",
        headers: {
          "x-upsert": "false",
        },
        body: uploadForm,
      });

      if (putResponse.ok) {
        const finalized = await finalizePropertyMediaUploadAction({
          propertyId: params.propertyId,
          storagePath: prepared.data.storagePath,
          mimeType: verifiedMime,
          fileSizeBytes: optimizedFile.size,
          isCover: params.isCover,
        });

        if (finalized.ok && finalized.data) {
          return { ok: true, data: finalized.data };
        }
        return {
          ok: false,
          error:
            finalized.error ?? "El archivo se subió pero no pudo registrarse.",
        };
      }
    }
  } catch {
    // Fallback controlado a Server Action (hasta 15 MB) si el PUT directo falla
  }

  try {
    const formData = new FormData();
    formData.append("propertyId", params.propertyId);
    formData.append("file", optimizedFile);
    if (params.isCover) {
      formData.append("isCover", "true");
    }

    const fallbackResult = await uploadPropertyMediaAction(formData);
    if (!fallbackResult.ok || !fallbackResult.data) {
      return {
        ok: false,
        error: fallbackResult.error ?? "No se pudo subir el archivo.",
      };
    }

    return { ok: true, data: fallbackResult.data };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Ocurrió un error al subir el archivo.",
    };
  }
}
