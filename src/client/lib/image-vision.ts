import type { MultimodalImageInput } from '../../core/ports';
import type { QuickListImageAttachment } from '../../core/quick-list';
import { api } from './api';

export interface PreparedListingImage {
  attachment: QuickListImageAttachment;
  visionImage?: MultimodalImageInput;
}

export function isSupportedImageFile(file: File): boolean {
  return file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
}

export function fileToVisionImage(file: File): Promise<MultimodalImageInput> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error(`Could not encode ${file.name || 'image'}`));
        return;
      }
      const header = result.slice(0, commaIdx);
      const mimeMatch = header.match(/^data:([^;]+);base64$/i);
      const mimeType = mimeMatch?.[1] || file.type || 'image/png';
      const base64 = result.slice(commaIdx + 1);
      resolve({
        mimeType,
        base64,
        name: file.name || undefined,
      });
    };
    reader.onerror = () => reject(reader.error ?? new Error(`Failed reading ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export async function uploadAndPrepareImages(
  files: File[],
  opts?: { includeBase64?: boolean; maxCount?: number }
): Promise<{
  attachments: QuickListImageAttachment[];
  visionImages: MultimodalImageInput[];
}> {
  const maxCount = Math.max(1, opts?.maxCount ?? 5);
  const validFiles = files.filter(isSupportedImageFile).slice(0, maxCount);
  const attachments: QuickListImageAttachment[] = [];
  const visionImages: MultimodalImageInput[] = [];

  for (const file of validFiles) {
    const uploaded = await api.uploadImage(file);
    attachments.push({
      url: uploaded.url,
      key: uploaded.key,
      name: file.name || undefined,
      mimeType: file.type || undefined,
    });
    if (opts?.includeBase64) {
      visionImages.push(await fileToVisionImage(file));
    }
  }

  return { attachments, visionImages };
}
