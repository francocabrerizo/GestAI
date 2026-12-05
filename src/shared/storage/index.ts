import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";

export interface UploadAssetInput {
  organizationId: string;
  folder: string;
  fileName: string;
  fileBody: Blob | File | ArrayBuffer | Uint8Array;
  contentType: string;
  upsert?: boolean;
}

export interface UploadAssetResult {
  /** Ruta relativa agnóstica de proveedor (sin dominio ni URL completa). */
  storagePath: string;
  contentType: string;
}

export interface SignedUploadUrlInput {
  organizationId: string;
  folder: string;
  fileName: string;
  upsert?: boolean;
}

export interface SignedUploadUrlResult {
  /** Ruta relativa agnóstica de proveedor (sin dominio ni URL completa). */
  storagePath: string;
  /** URL firmada temporal para subida directa desde el cliente. */
  signedUrl: string;
  /** Token emitido por el proveedor para autenticar la subida. */
  token: string;
}

export interface SignedAssetUrlOptions {
  expiresInSeconds?: number;
  downloadFileName?: string;
}

export interface StorageProvider {
  uploadAsset(input: UploadAssetInput): Promise<UploadAssetResult>;
  createSignedUploadUrl(
    input: SignedUploadUrlInput
  ): Promise<SignedUploadUrlResult>;
  getSignedAssetUrl(
    storagePath: string,
    options?: SignedAssetUrlOptions
  ): Promise<string>;
  deleteAsset(storagePath: string): Promise<void>;
}

const DEFAULT_BUCKET = process.env.GESTAI_STORAGE_BUCKET || "gestai-assets";

export function assertRelativeStoragePath(storagePath: string): string {
  const trimmed = storagePath.trim();

  if (
    !trimmed ||
    trimmed.startsWith("/") ||
    trimmed.includes("..") ||
    /^https?:\/\//i.test(trimmed)
  ) {
    throw new Error(
      `Ruta de storage inválida ("${storagePath}"). Solo se permiten storage_path relativos sin URL completa.`
    );
  }

  return trimmed;
}

function sanitizeSegment(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function buildRelativeStoragePath(
  organizationId: string,
  folder: string,
  fileName: string
): string {
  const safeOrg = sanitizeSegment(organizationId);
  const safeFolder = folder
    .split("/")
    .map(sanitizeSegment)
    .filter(Boolean)
    .join("/");
  const safeFile = sanitizeSegment(fileName) || "asset";
  const uniquePrefix = crypto.randomUUID();

  return assertRelativeStoragePath(
    `${safeOrg}/${safeFolder || "general"}/${uniquePrefix}-${safeFile}`
  );
}

/**
 * Adaptador inicial sobre Supabase Storage.
 * Persiste y recibe únicamente storage_path relativos para permitir
 * migrar a Cloudflare R2 (u otro bucket S3) cambiando solo esta implementación.
 */
class SupabaseStorageAdapter implements StorageProvider {
  constructor(private readonly bucketName: string = DEFAULT_BUCKET) {}

  async uploadAsset(input: UploadAssetInput): Promise<UploadAssetResult> {
    const supabase = createAdminSupabaseClient();
    const storagePath = buildRelativeStoragePath(
      input.organizationId,
      input.folder,
      input.fileName
    );

    const { error } = await supabase.storage
      .from(this.bucketName)
      .upload(storagePath, input.fileBody, {
        contentType: input.contentType,
        upsert: input.upsert ?? false,
      });

    if (error) {
      throw new Error(`Error al subir archivo al storage: ${error.message}`);
    }

    return {
      storagePath,
      contentType: input.contentType,
    };
  }

  async createSignedUploadUrl(
    input: SignedUploadUrlInput
  ): Promise<SignedUploadUrlResult> {
    const supabase = createAdminSupabaseClient();
    const storagePath = buildRelativeStoragePath(
      input.organizationId,
      input.folder,
      input.fileName
    );

    const { data, error } = await supabase.storage
      .from(this.bucketName)
      .createSignedUploadUrl(storagePath, {
        upsert: input.upsert ?? false,
      });

    if (error || !data?.signedUrl || !data?.token) {
      throw new Error(
        `Error al generar URL firmada de carga: ${error?.message ?? "respuesta vacía"}`
      );
    }

    return {
      storagePath,
      signedUrl: data.signedUrl,
      token: data.token,
    };
  }

  async getSignedAssetUrl(
    storagePath: string,
    options?: SignedAssetUrlOptions
  ): Promise<string> {
    const relativePath = assertRelativeStoragePath(storagePath);
    const supabase = createAdminSupabaseClient();
    const expiresIn = options?.expiresInSeconds ?? 60 * 15;

    const { data, error } = await supabase.storage
      .from(this.bucketName)
      .createSignedUrl(relativePath, expiresIn, {
        download: options?.downloadFileName,
      });

    if (error || !data?.signedUrl) {
      throw new Error(
        `Error al firmar URL de archivo: ${error?.message ?? "URL vacía"}`
      );
    }

    return data.signedUrl;
  }

  async deleteAsset(storagePath: string): Promise<void> {
    const relativePath = assertRelativeStoragePath(storagePath);
    const supabase = createAdminSupabaseClient();

    const { error } = await supabase.storage
      .from(this.bucketName)
      .remove([relativePath]);

    if (error) {
      throw new Error(`Error al eliminar archivo del storage: ${error.message}`);
    }
  }
}

const activeStorageProvider: StorageProvider = new SupabaseStorageAdapter();

export function uploadAsset(input: UploadAssetInput): Promise<UploadAssetResult> {
  return activeStorageProvider.uploadAsset(input);
}

export function createSignedUploadAssetUrl(
  input: SignedUploadUrlInput
): Promise<SignedUploadUrlResult> {
  return activeStorageProvider.createSignedUploadUrl(input);
}

export function getSignedAssetUrl(
  storagePath: string,
  options?: SignedAssetUrlOptions
): Promise<string> {
  return activeStorageProvider.getSignedAssetUrl(storagePath, options);
}

export function deleteAsset(storagePath: string): Promise<void> {
  return activeStorageProvider.deleteAsset(storagePath);
}
