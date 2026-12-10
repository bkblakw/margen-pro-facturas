import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '20mb' }));

interface ScanRequestBody {
  imageBase64?: string;
  mimeType?: string;
  categories?: string[];
  userApiKey?: string;
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    hasServerKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
  });
});

app.post('/api/scan-invoice', async (req, res) => {
  try {
    const { imageBase64, mimeType, categories = [], userApiKey } = req.body as ScanRequestBody;

    if (!imageBase64 || !mimeType) {
      res.status(400).json({ error: 'Falta la imagen de la factura para procesar.' });
      return;
    }

    const activeKey = (userApiKey && userApiKey.trim()) || (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
    if (!activeKey) {
      res.status(400).json({
        error: 'No hay una Gemini API Key configurada. Ingresa tu clave en Ajustes para escanear facturas.',
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey: activeKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;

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

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: cleanBase64,
            },
          },
          {
            text: promptText,
          },
        ],
      },
      config: {
        systemInstruction:
          'Eres un sistema experto en digitalización contable y lectura OCR de facturas comerciales en español. Devuelve exclusivamente JSON estricto que cumpla con el esquema solicitado.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            supplier: {
              type: Type.STRING,
              description: 'Nombre del proveedor o tienda emisora de la factura. Cadena vacía si no es legible.',
            },
            invoiceDate: {
              type: Type.STRING,
              description: 'Fecha de la factura en formato YYYY-MM-DD o tal como aparece. Cadena vacía si no es legible.',
            },
            invoiceTotal: {
              type: Type.NUMBER,
              description: 'Total final impreso en la factura. Usa 0 si no aparece.',
            },
            items: {
              type: Type.ARRAY,
              description: 'Lista de productos o ítems detectados en la factura.',
              items: {
                type: Type.OBJECT,
                properties: {
                  name: {
                    type: Type.STRING,
                    description: 'Nombre descriptivo del producto.',
                  },
                  quantity: {
                    type: Type.NUMBER,
                    description: 'Cantidad comprada (número mayor a 0).',
                  },
                  unitPrice: {
                    type: Type.NUMBER,
                    description: 'Precio de compra por unidad.',
                  },
                  subtotal: {
                    type: Type.NUMBER,
                    description: 'Subtotal de la línea (cantidad * precio unitario).',
                  },
                  suggestedCategory: {
                    type: Type.STRING,
                    description: 'Categoría sugerida en español.',
                  },
                },
                required: ['name', 'quantity', 'unitPrice', 'subtotal', 'suggestedCategory'],
              },
            },
          },
          required: ['supplier', 'invoiceDate', 'invoiceTotal', 'items'],
        },
      },
    });

    const rawText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(rawText);

    res.json({
      supplier: typeof parsed.supplier === 'string' ? parsed.supplier : '',
      invoiceDate: typeof parsed.invoiceDate === 'string' ? parsed.invoiceDate : '',
      invoiceTotal: Number(parsed.invoiceTotal) || 0,
      items: Array.isArray(parsed.items)
        ? parsed.items.map((item: Record<string, unknown>) => {
            const quantity = Math.max(0.001, Number(item.quantity) || 1);
            const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
            const rawSubtotal = Number(item.subtotal);
            const subtotal = Number.isFinite(rawSubtotal) && rawSubtotal > 0 ? rawSubtotal : Number((quantity * unitPrice).toFixed(2));
            return {
              name: String(item.name || 'Producto sin nombre').trim(),
              quantity,
              unitPrice: unitPrice > 0 ? unitPrice : Number((subtotal / quantity).toFixed(2)),
              subtotal,
              suggestedCategory: String(item.suggestedCategory || 'General').trim(),
            };
          })
        : [],
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al procesar la factura con Gemini.';
    console.error('Error in /api/scan-invoice:', err);

    if (message.includes('API_KEY_INVALID') || message.includes('400') || message.includes('403') || message.includes('PERMISSION_DENIED')) {
      res.status(401).json({
        error: 'La Gemini API Key ingresada no es válida o no tiene permisos. Verifica tu clave en Ajustes.',
      });
      return;
    }

    if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({
        error: 'Se alcanzó el límite de solicitudes de tu Gemini API Key. Intenta nuevamente en unos segundos.',
      });
      return;
    }

    res.status(500).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MargenPro server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
