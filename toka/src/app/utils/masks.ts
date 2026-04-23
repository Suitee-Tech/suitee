export const onlyDigits = (value: string) => value.replace(/\D/g, "");

export const parseCnpj = (value: string) => onlyDigits(value).slice(0, 14);

export const formatCnpj = (value: string) => {
  const digits = parseCnpj(value);
  const p1 = digits.slice(0, 2);
  const p2 = digits.slice(2, 5);
  const p3 = digits.slice(5, 8);
  const p4 = digits.slice(8, 12);
  const p5 = digits.slice(12, 14);

  let out = p1;
  if (digits.length > 2) out += "." + p2;
  if (digits.length > 5) out += "." + p3;
  if (digits.length > 8) out += "/" + p4;
  if (digits.length > 12) out += "-" + p5;
  return out;
};

export const parseCpf = (value: string) => onlyDigits(value).slice(0, 11);

export const formatCpf = (value: string) => {
  const digits = parseCpf(value);
  const p1 = digits.slice(0, 3);
  const p2 = digits.slice(3, 6);
  const p3 = digits.slice(6, 9);
  const p4 = digits.slice(9, 11);

  let out = p1;
  if (digits.length > 3) out += "." + p2;
  if (digits.length > 6) out += "." + p3;
  if (digits.length > 9) out += "-" + p4;
  return out;
};

export const parsePhoneBR = (value: string) => onlyDigits(value).slice(0, 11);

export const formatPhoneBR = (value: string) => {
  const digits = parsePhoneBR(value);
  const ddd = digits.slice(0, 2);
  const isMobile = digits.length > 10;
  const p1 = isMobile ? digits.slice(2, 7) : digits.slice(2, 6);
  const p2 = isMobile ? digits.slice(7, 11) : digits.slice(6, 10);

  if (!digits) return "";
  if (digits.length <= 2) return `(${ddd}`;
  if (digits.length <= (isMobile ? 7 : 6)) return `(${ddd}) ${p1}`;
  return `(${ddd}) ${p1}-${p2}`;
};

export const parseCep = (value: string) => onlyDigits(value).slice(0, 8);

export const formatCep = (value: string) => {
  const digits = parseCep(value);
  const p1 = digits.slice(0, 5);
  const p2 = digits.slice(5, 8);
  if (digits.length <= 5) return p1;
  return `${p1}-${p2}`;
};
