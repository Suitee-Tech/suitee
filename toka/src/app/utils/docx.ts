import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';

export const fillDocxTemplate = (base64Content: string, data: Record<string, any>): string => {
  try {
    const base64Data = base64Content.includes(',') ? base64Content.split(',')[1] : base64Content;
    const binaryString = atob(base64Data);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    
    const zip = new PizZip(bytes);
    
    // Custom parser to handle malformed tags if needed, or we just configure delimiters
    const doc = new Docxtemplater(zip, {
      paragraphLoop: true,
      linebreaks: true,
      // Se usarmos { } (padrão), o usuário no Word deve digitar {nome}.
      // Para evitar que o usuário tenha que reescrever todo o template que já tem {{nome}},
      // e também para evitar o erro de "duplicate open tags" caso ele misture as coisas,
      // a forma mais segura no Docxtemplater de permitir chaves que podem ter erros de digitação
      // é definindo um parser customizado ou configurando corretamente os delimitadores.
      // Se voltarmos para as chaves originais do docxtemplater que é apenas { e }, ele vai tratar
      // a chave extra como texto literal SE for devidamente tratada, MAS o erro "duplicate open tags"
      // acontece justamente porque o parser padrão enxerga {{ e acha que você abriu a tag duas vezes.
      // Vamos tentar forçar delimitadores exóticos internamente que o usuário não usa,
      // e antes de passar pro DocxTemplater, a gente NÃO PODE alterar o XML.
      // A solução oficial da documentação para lidar com chaves duplas sem erro é:
      delimiters: { start: '{{', end: '}}' },
      errorLogging: 'json',
      nullGetter: (part) => {
        if (!part.module) {
            return `{{${part.value}}}`; // Keep the tag as is if it's undefined
        }
        if (part.module === "rawxml") {
            return "";
        }
        return "";
      }
    });
    
    doc.render(data);
    
    const out = doc.getZip().generate({
      type: "uint8array",
    });
    
    // Convert back to base64
    let finalBinary = "";
    for (let i = 0; i < out.byteLength; i++) {
      finalBinary += String.fromCharCode(out[i]);
    }
    return `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${btoa(finalBinary)}`;
  } catch (error: any) {
    console.error("Error filling DOCX template", error);
    if (error.properties && error.properties.errors instanceof Array) {
        const errorMessages = error.properties.errors.map((e: any) => e.properties.explanation).join("\n");
        console.error("Docxtemplater specific errors:", errorMessages);
    }
    throw error;
  }
};

export const base64ToFile = (base64: string, filename: string): File => {
    try {
      const base64Data = base64.includes(',') ? base64.split(',')[1] : base64;
      const bstr = atob(base64Data);
      let n = bstr.length;
      const u8arr = new Uint8Array(n);
      while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
      }
      return new File([u8arr], filename, { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    } catch (e) {
      console.error("Failed to convert base64 to file", e);
      return new File([], filename); 
    }
};
