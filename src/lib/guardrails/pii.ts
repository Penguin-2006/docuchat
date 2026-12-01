export type PiiKind = "email" | "phone" | "aadhaar" | "pan" | "card";

function luhn(digits: string) {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

const RULES: { kind: PiiKind; pattern: RegExp; check?: (match: string) => boolean }[] = [
  { kind: "email", pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { kind: "pan", pattern: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g },
  {
    kind: "card",
    pattern: /\b(?:\d[ -]?){13,19}\b/g,
    check: (m) => {
      const digits = m.replace(/\D/g, "");
      return digits.length >= 13 && digits.length <= 19 && luhn(digits);
    },
  },
  { kind: "aadhaar", pattern: /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g },
  { kind: "phone", pattern: /(?:\+91[ -]?)?\b[6-9]\d{4}[ -]?\d{5}\b|\+\d{1,3}[ -]?\(?\d{2,4}\)?[ -]?\d{3,4}[ -]?\d{3,4}\b/g },
];

export function redactPii(text: string) {
  const found: PiiKind[] = [];
  let redacted = text;
  for (const rule of RULES) {
    redacted = redacted.replace(rule.pattern, (match) => {
      if (rule.check && !rule.check(match)) return match;
      found.push(rule.kind);
      return `[REDACTED_${rule.kind.toUpperCase()}]`;
    });
  }
  return { redacted, found: [...new Set(found)] };
}
