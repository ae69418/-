const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_DIMENSION = 1280;
const MAX_OUTPUT_BYTES = 1.2 * 1024 * 1024; // 1.2 MB

export async function compressImageFile(file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('يُسمح برفع ملفات الصور فقط (JPG أو PNG أو WebP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('حجم الصورة الأصلي كبير جداً (الحد الأقصى 15 ميجابايت قبل الضغط).');
  }

  const bitmap = await loadImageFromFile(file);
  let width = bitmap.width;
  let height = bitmap.height;

  if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
    if (width >= height) {
      height = Math.round((height * MAX_DIMENSION) / width);
      width = MAX_DIMENSION;
    } else {
      width = Math.round((width * MAX_DIMENSION) / height);
      height = MAX_DIMENSION;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تجهيز أداة ضغط الصور في المتصفح.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);

  let quality = 0.82;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (estimateDataUrlBytes(dataUrl) > MAX_OUTPUT_BYTES && quality > 0.45) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }

  if (estimateDataUrlBytes(dataUrl) > MAX_OUTPUT_BYTES) {
    throw new Error('تعذر ضغط الصورة للحد المطلوب، يرجى اختيار صورة أصغر.');
  }

  return dataUrl;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx === -1) return 0;
  return Math.ceil((dataUrl.length - idx - 1) * 0.75);
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('الملف المحدد ليس صورة صالحة.'));
    };
    img.src = objectUrl;
  });
}

export async function prepareDocumentOrImageUpload(
  file: File,
): Promise<{ dataUrl: string; fileName: string }> {
  if (file.type === 'application/pdf') {
    if (file.size === 0 || file.size > 4 * 1024 * 1024) {
      throw new Error('حجم ملف PDF يجب ألا يتجاوز 4 ميجابايت.');
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('تعذر قراءة ملف PDF.'));
      reader.readAsDataURL(file);
    });
    return { dataUrl, fileName: file.name };
  }
  const dataUrl = await compressImageFile(file);
  return { dataUrl, fileName: file.name };
}

