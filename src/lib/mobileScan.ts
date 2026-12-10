import { Capacitor } from '@capacitor/core';
import { ScannedInvoiceResult } from '../types';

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

async function scanViaDirectMobileApi(
  dataUrl: string,
  mimeType: string,
  categories: string[],
  userApiKey: string
): Promise<ScannedInvoiceResult> {
  const cleanKey = userApiKey.trim();
  if (!cleanKey) {
    throw new Error(
      'Ingresa tu Gemini API Key en Ajustes para escanear facturas desde la app móvil.'
    );
  }

  const cleanBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const categoryHint =
    categories.length > 0
      ? `Categorías disponibles del negocio: ${categories.join(', ')}. Asigna la categoría más adecuada de esa lista cuando corresponda, o sugiere una categoría corta en español si ninguna aplica.`
      : 'Sugiere una categoría comercial corta en español (ej. Bebidas, Abarrotes, Lácteos, Limpieza, Electrónica, Ferretería, Otros).';

  const promptText = [
    'Analiza esta imagen de factura, ticket o comprobante de compra.',
    'Extrae con precisión cada línea de producto comprada.',
    'Reglas importantes:',
    '- Si un producto tiene cantidad y precio total de línea pero no muestra precio unitario explícito, calcula unitPrice = subtotal / quantity.',
    '- Si quantity no es explícita, usa 1.',
    '- Asegúrate de que todos los valores numéricos (quantity, unitPrice, subtotal, invoiceTotal) sean números decimales válidos sin símbolos de moneda.',
    '- Normaliza el nombre del producto limpiando códigos internos innecesarios si dificultan la lectura, pero conservando marca, presentación o peso/volumen.',
    `- ${categoryHint}`,
    '- Extrae también el nombre del proveedor (supplier), la fecha (invoiceDate) y el total impreso final de la factura (invoiceTotal) si aparecen.',
  ].join('\n');

  const requestBody = {
    systemInstruction: {
      parts: [
        {
          text: 'Eres un sistema experto en digitalización contable y lectura OCR de facturas comerciales en español. Devuelve exclusivamente JSON estricto que cumpla con el esquema solicitado.',
        },
      ],
    },
    contents: [
      {
        parts: [
          {
            inlineData: {
              mimeType,
              data: cleanBase64,
            },
          },
          { text: promptText },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          supplier: { type: 'STRING' },
          invoiceDate: { type: 'STRING' },
          invoiceTotal: { type: 'NUMBER' },
          items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                name: { type: 'STRING' },
                quantity: { type: 'NUMBER' },
                unitPrice: { type: 'NUMBER' },
                subtotal: { type: 'NUMBER' },
                suggestedCategory: { type: 'STRING' },
              },
              required: ['name', 'quantity', 'unitPrice', 'subtotal', 'suggestedCategory'],
            },
          },
        },
        required: ['supplier', 'invoiceDate', 'invoiceTotal', 'items'],
      },
    },
  };

  const modelsToTry = ['gemini-4-hydrogen', 'gemini-2.5-flash'];
  let lastError = 'Error al conectar con Gemini API.';

  for (const model of modelsToTry) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify(requestBody),
    });

    if (res.status === 404) {
      lastError = `Modelo ${model} no disponible para esta clave.`;
      continue;
    }

    const payload = await res.json();
    if (!res.ok) {
      const apiMsg = payload?.error?.message || lastError;
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        throw new Error(
          'La Gemini API Key ingresada no es válida o no tiene permisos. Verifica tu clave en Ajustes.'
        );
      }
      if (res.status === 429) {
        throw new Error(
          'Se alcanzó el límite de solicitudes de tu Gemini API Key. Intenta nuevamente en unos segundos.'
        );
      }
      throw new Error(apiMsg);
    }

    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    const parsed = JSON.parse(String(rawText).trim()) as Record<string, unknown>;
    return normalizeResult(parsed);
  }

  throw new Error(lastError);
}

export async function scanInvoiceImage(
  dataUrl: string,
  mimeType: string,
  categories: string[],
  userApiKey: string
): Promise<ScannedInvoiceResult> {
  if (Capacitor.isNativePlatform()) {
    return scanViaDirectMobileApi(dataUrl, mimeType, categories, userApiKey);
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
    return scanViaDirectMobileApi(dataUrl, mimeType, categories, userApiKey);
  }

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error || 'Error al analizar la factura.');
  }

  return normalizeResult(payload as Record<string, unknown>);
}
