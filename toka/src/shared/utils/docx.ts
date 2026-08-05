import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';

// ── Tipos ──────────────────────────────────────────────────────────

/** Classificação do tipo de dado de uma variável de contrato. */
export type VariableDataType = 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null';

/** Metadado de uma variável extraído dos dados concretos. */
export interface VariableMeta {
  key: string;
  type: VariableDataType;
  /** Prévia do valor para exibição em formulários (máximo ~60 chars). */
  preview: string;
}

// ── Classificação de variáveis ─────────────────────────────────────

/**
 * Classifica o tipo de dado de um valor e gera uma prévia legível.
 * Usado pelo PreviewVariableForm para mostrar o valor real em vez de "Objeto".
 */
export function classifyVariableValue(value: unknown): { type: VariableDataType; preview: string } {
  if (value === null || value === undefined) {
    return { type: 'null', preview: '—' };
  }

  if (Array.isArray(value)) {
    const len = value.length;
    if (len === 0) return { type: 'array', preview: 'Vazio' };
    const names = value
      .slice(0, 3)
      .map((item) => (item && typeof item === 'object' ? (item as any).name || '' : String(item)))
      .filter(Boolean);
    const suffix = len > 3 ? ` +${len - 3}` : '';
    return {
      type: 'array',
      preview: names.length > 0 ? `${names.join(', ')}${suffix}` : `${len} item(ns)`,
    };
  }

  if (typeof value === 'object') {
    const obj = value as Record<string, any>;
    const name = obj.name || obj.label || obj.title || '';
    const extra = obj.email ? ` (${obj.email})` : '';
    return { type: 'object', preview: name ? `${name}${extra}` : 'Objeto' };
  }

  if (typeof value === 'string') {
    return { type: 'string', preview: value.length > 60 ? value.slice(0, 57) + '...' : value };
  }

  if (typeof value === 'number') {
    return { type: 'number', preview: String(value) };
  }

  if (typeof value === 'boolean') {
    return { type: 'boolean', preview: value ? 'Sim' : 'Não' };
  }

  return { type: 'string', preview: String(value) };
}

/**
 * Extrai metadados de todas as variáveis de um objeto de dados.
 * Retorna um mapa chave → VariableMeta.
 */
export function classifyAllVariables(data: Record<string, any>): Record<string, VariableMeta> {
  const result: Record<string, VariableMeta> = {};
  for (const [key, value] of Object.entries(data)) {
    const { type, preview } = classifyVariableValue(value);
    result[key] = { key, type, preview };
  }
  return result;
}

// ── Scanner de uso de variáveis no template ────────────────────────

/**
 * Escaneia o XML do DOCX para detectar quais variáveis são usadas em
 * loops ({#tag}...{{/tag}}) e quais são usadas como escalares ({{tag}}).
 *
 * Retorna um Set com os nomes das variáveis que aparecem em loops.
 * Variáveis que NÃO estão neste set são usadas apenas como escalares.
 */
function scanLoopVariables(zip: PizZip): Set<string> {
  const loopVars = new Set<string>();
  const textParts = [
    'word/document.xml',
    'word/header1.xml',
    'word/header2.xml',
    'word/header3.xml',
    'word/footer1.xml',
    'word/footer2.xml',
    'word/footer3.xml',
  ];

  const loopOpenRe = /\{#([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
  const loopCloseRe = /\{\/([a-zA-Z_][a-zA-Z0-9_]*)\}/g;

  for (const partName of textParts) {
    const file = zip.file(partName);
    if (!file) continue;

    try {
      const text = file.asText();
      let match: RegExpExecArray | null;

      while ((match = loopOpenRe.exec(text)) !== null) {
        loopVars.add(match[1]);
      }
      while ((match = loopCloseRe.exec(text)) !== null) {
        loopVars.add(match[1]);
      }
    } catch {
      // Parte binária ou corrompida — ignora
    }
  }

  return loopVars;
}

/**
 * Converte um array de objetos em uma string legível (join de nomes).
 * Ex: [{name:"João"}, {name:"Maria"}] → "João, Maria"
 */
function arrayToNamesString(arr: any[]): string {
  return arr
    .map((item) => {
      if (item === null || item === undefined) return '';
      if (typeof item === 'object') return (item as any).name || (item as any).label || '';
      return String(item);
    })
    .filter(Boolean)
    .join(', ');
}

// ── Preenchimento do template ──────────────────────────────────────

/**
 * Converte os dados antes de passar ao docxtemplater, aplicando as regras:
 *
 * | Tipo do valor              | Uso no template          | Ação                                    |
 * |----------------------------|--------------------------|-----------------------------------------|
 * | string, number, boolean    | {{var}}                  | Mantém como está                        |
 * | null / undefined           | {{var}}                  | Mantém (nullGetter gerencia)            |
 * | objeto (não-array)         | {{obj}}                  | Converte para String(obj.name \|\| "")   |
 * | array + loop               | {#arr}...{{/arr}}        | Mantém como array                       |
 * | array + scalar             | {{arr}}                  | Converte para "Nome1, Nome2, Nome3"     |
 *
 * A decisão array-loop vs array-scalar é feita escaneando o XML do DOCX
 * em busca das tags {#variavel} e {{/variavel}}. Se o array NÃO aparece
 * em nenhum loop, ele é tratado como escalar e convertido para string.
 */
function buildSafeData(
  data: Record<string, any>,
  loopVars: Set<string>,
): Record<string, any> {
  const safe: Record<string, any> = {};

  for (const [key, value] of Object.entries(data)) {
    if (value === null || value === undefined) {
      safe[key] = value;
    } else if (Array.isArray(value)) {
      if (loopVars.has(key)) {
        safe[key] = value;
      } else {
        safe[key] = arrayToNamesString(value);
      }
    } else if (typeof value === 'object') {
      safe[key] = String(
        (value as any).name ||
        (value as any).label ||
        (value as any).title ||
        ''
      );
    } else {
      safe[key] = value;
    }
  }

  return safe;
}

const DOCX_XML_PARTS = [
  'word/document.xml',
  'word/header1.xml',
  'word/header2.xml',
  'word/header3.xml',
  'word/footer1.xml',
  'word/footer2.xml',
  'word/footer3.xml',
];

/**
 * Preenche um template DOCX (base64) com os dados fornecidos.
 *
 * Regras de substituição:
 * - {{variavel}}         → valor da variável (strings, números, booleanos)
 * - {{objeto}}            → nome do objeto (ex: "João Silva")
 * - {#array}{{name}}{{/array}} → loop docxtemplater sobre itens do array
 *
 * @param base64Content - Template DOCX em base64 (com ou sem prefixo data:)
 * @param data           - Dados para preencher o template
 * @returns DOCX preenchido em base64 (com prefixo data:)
 */
export const fillDocxTemplate = (
  base64Content: string,
  data: Record<string, any>,
): string => {
  try {
    // Decodifica base64
    const base64Data = base64Content.includes(',')
      ? base64Content.split(',')[1]
      : base64Content;
    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    const zip = new PizZip(bytes);

    // Escaneia o template para detectar quais variáveis são usadas em loops
    const loopVars = scanLoopVariables(zip);
    const safeData = buildSafeData(data, loopVars);

    const doc = new Docxtemplater(zip, {
      paragraphLoop: true,
      linebreaks: true,
      delimiters: { start: '{{', end: '}}' },
      errorLogging: 'json',
      nullGetter(part) {
        // Se não tem módulo definido, mantém a tag como placeholder visível
        if (!part.module) {
          return `{{${part.value}}}`;
        }
        // rawxml: retorna vazio para não quebrar XML
        if (part.module === 'rawxml') {
          return '';
        }
        return '';
      },
    });

    doc.render(safeData);

    const out = doc.getZip().generate({ type: 'uint8array' });

    // Converte de volta para base64
    let finalBinary = '';
    for (let i = 0; i < out.byteLength; i++) {
      finalBinary += String.fromCharCode(out[i]);
    }

    return `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${btoa(finalBinary)}`;
  } catch (error: any) {
    console.error('Error filling DOCX template', error);
    if (error.properties?.errors instanceof Array) {
      const messages = error.properties.errors
        .map((e: any) => e.properties?.explanation || e.message)
        .join('\n');
      console.error('Docxtemplater errors:', messages);
    }
    throw error;
  }
};

export const base64ToFile = (base64: string, filename: string): File => {
  try {
    let base64Data = base64.includes(',')
      ? base64.split(',')[1]
      : base64;
    base64Data = base64Data.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
    while (base64Data.length % 4 !== 0) base64Data += '=';

    const bstr = atob(base64Data);
    const u8arr = new Uint8Array(bstr.length);
    for (let i = 0; i < bstr.length; i++) {
      u8arr[i] = bstr.charCodeAt(i);
    }
    return new File([u8arr], filename, {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  } catch (e) {
    console.error('Failed to convert base64 to file', e);
    return new File([], filename);
  }
};
