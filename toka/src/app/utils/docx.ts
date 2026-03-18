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
    const doc = new Docxtemplater(zip, {
      paragraphLoop: true,
      linebreaks: true,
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
  } catch (error) {
    console.error("Error filling DOCX template", error);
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
