import { Capacitor } from '@capacitor/core';
import { ScannedInvoiceResult } from '../types';

const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';

function normalizeResult(raw: Record<string, unknown>): ScannedInvoiceResult {
  const items = Array.isArray(raw.items)
    ? raw.items.map((item: Record<string, unknown>) => {
        const quantity = Math.max(0.001, Number(item.quantity) || 1);
        const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
        const rawSubtotal = Number(item.subtotal);
        const subtotal =
          Number.isFinite(rawSubtotal) && rawSubtotal > 0
            ? rawSubtotal
            : Number((quantity * unitPrice).toFixed(2));
        return {
          name: String(item.name || 'Producto sin nombre').trim(),
          quantity,
          unitPrice: unitPrice > 0 ? unitPrice : Number((subtotal / quantity).toFixed(2)),
          subtotal,
          suggestedCategory: String(item.suggestedCategory || 'General').trim(),
        };
      })
    : [];

  return {
    supplier: typeof raw.supplier === 'string' ? raw.supplier : '',
    invoiceDate: typeof raw.invoiceDate === 'string' ? raw.invoiceDate : '',
    invoiceTotal: Number(raw.invoiceTotal) || 0,
    items,
  };
}

function toDataUrl(dataUrlOrBase64: string, mimeType: string): string {
  if (dataUrlOrBase64.startsWith('data:')) {
    return dataUrlOrBase64;
  }
  const safeMime = mimeType || 'image/jpeg';
  return `data:${safeMime};base64,${dataUrlOrBase64.trim()}`;
}

async function scanViaGroqMobileApi(
  dataUrl: string,
  mimeType: string,
  categories: string[],
  userApiKey: string
): Promise<ScannedInvoiceResult> {
  const cleanKey = userApiKey.trim();
  if (!cleanKey) {
    throw new Error(
      'Ingresa tu Groq API Key (gsk_...) en Ajustes para escanear facturas desde la app móvil.'
    );
  }

  const imageUrl = toDataUrl(dataUrl, mimeType);
  const categoryHint =
    categories.length > 0
      ? `Categorías disponibles del negocio: ${categories.join(', ')}. Asigna la categoría más adecuada de esa lista cuando corresponda, o sugiere una categoría corta en español si ninguna aplica.`
      : 'Sugiere una categoría comercial corta en español (ej. Bebidas, Abarrotes, Lácteos, Limpieza, Electrónica, Ferretería, Otros).';

  const promptText = [
    'Eres un sistema experto en digitalización contable y lectura OCR de facturas comerciales en español.',
    'Analiza esta imagen de factura, ticket o comprobante de compra y extrae con precisión cada línea de producto comprada.',
    'Reglas importantes:',
    '- Si un producto tiene cantidad y precio total de línea pero no muestra precio unitario explícito, calcula unitPrice = subtotal / quantity.',
    '- Si quantity no es explícita, usa 1.',
    '- Asegúrate de que todos los valores numéricos (quantity, unitPrice, subtotal, invoiceTotal) sean números decimales válidos sin símbolos de moneda.',
    '- Normaliza el nombre del producto limpiando códigos internos innecesarios si dificultan la lectura, pero conservando marca, presentación o peso/volumen.',
    `- ${categoryHint}`,
    '- Extrae también el nombre del proveedor (supplier), la fecha (invoiceDate) y el total impreso final de la factura (invoiceTotal) si aparecen.',
    'Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:',
    '{"supplier":"string","invoiceDate":"string","invoiceTotal":0,"items":[{"name":"string","quantity":1,"unitPrice":0,"subtotal":0,"suggestedCategory":"string"}]}',
  ].join('\n');

  const res = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cleanKey}`,
    },
    body: JSON.stringify({
      model: GROQ_VISION_MODEL,
      temperature: 0.2,
      max_completion_tokens: 2048,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: promptText,
            },
            {
              type: 'image_url',
              image_url: {
                url: imageUrl,
              },
            },
          ],
        },
      ],
    }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiMsg = payload?.error?.message || 'Error al conectar con la API de Groq.';
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new Error(
        'La Groq API Key ingresada no es válida o no tiene permisos. Verifica tu clave en Ajustes.'
      );
    }
    if (res.status === 429) {
      throw new Error(
        'Se alcanzó el límite de solicitudes o tokens de tu cuenta en Groq. Intenta nuevamente en unos segundos.'
      );
    }
    throw new Error(apiMsg);
  }

  const rawContent = payload?.choices?.[0]?.message?.content;
  const rawText =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent
            .map((part: { text?: string }) => part?.text ?? '')
            .join('')
        : '{}';

  const cleanedJson = String(rawText)
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = JSON.parse(cleanedJson || '{}') as Record<string, unknown>;
  return normalizeResult(parsed);
}

export async function scanInvoiceImage(
  dataUrl: string,
  mimeType: string,
  categories: string[],
  userApiKey: string
): Promise<ScannedInvoiceResult> {
  if (Capacitor.isNativePlatform()) {
    return scanViaGroqMobileApi(dataUrl, mimeType, categories, userApiKey);
  }

  const response = await fetch('/api/scan-invoice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageBase64: dataUrl,
      mimeType,
      categories,
      userApiKey: userApiKey.trim() || undefined,
    }),
  });

  if (response.status === 404 || response.status === 405) {
    return scanViaGroqMobileApi(dataUrl, mimeType, categories, userApiKey);
  }

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error || 'Error al analizar la factura.');
  }

  return normalizeResult(payload as Record<string, unknown>);
}
```[cite: 4, 5, 8]

### Pasos para probarlo
1. **Guarda el cambio en `src/lib/mobileScan.ts` en `main`:** al hacer commit, GitHub Actions debería disparar automáticamente el workflow de compilación del APK.
2. **Espera la compilación y descarga el nuevo APK:** ve a la pestaña **Actions** en GitHub, espera a que el build termine en verde, descarga el nuevo artefacto/APK e instálalo en el teléfono.
3. **Prueba en la app:** pega tu clave `gsk_...` de Groq en Ajustes y saca o elige una foto de factura.

¿Quieres que revisemos también `SettingsView.tsx` o `ScannerView.tsx` por si el texto de ayuda en Ajustes todavía dice "Gemini API Key" o si hay algún detalle al pasar la foto?
