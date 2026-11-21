/**
 * Deterministic text guards: scam-language rules, PII detection/redaction and prompt-injection
 * indicators. These run before and alongside AI so results are explainable and work offline
 * even when no on-device model is available.
 */
import type { Finding } from './url-check';

// ---------------- Scam / phishing language ----------------
const SCAM_RULES: { code: string; severity: Finding['severity']; re: RegExp; message: string }[] = [
  { code: 'urgency', severity: 'medium', re: /\b(urgent|immediately|within (24|48) hours|act now|final (notice|warning)|last chance|expires? today)\b/i, message: 'Pressure to act urgently.' },
  { code: 'account_threat', severity: 'high', re: /\b(account (will be|has been) (suspended|locked|closed|blocked|deactivated)|unusual (sign-?in|activity)|verify your (account|identity))\b/i, message: 'Threatens your account or asks you to "verify" it.' },
  { code: 'credentials', severity: 'high', re: /\b(password|passcode|one[- ]time (password|code)|otp|pin|cvv|security code|login details)\b/i, message: 'Asks about passwords, OTP, PIN or card security codes. Legitimate organisations never request these by message.' },
  { code: 'payment_odd', severity: 'high', re: /\b(gift ?cards?|itunes card|google play card|wire transfer|western union|crypto(currency)?|bitcoin|usdt)\b/i, message: 'Requests unusual payment methods (gift cards, wire, crypto).' },
  { code: 'prize', severity: 'medium', re: /\b(you('ve| have) won|winner|lottery|claim your (prize|reward|refund)|congratulations[!,])\b/i, message: 'Unexpected prize, refund or winnings.' },
  { code: 'delivery', severity: 'medium', re: /\b(parcel|package|delivery) (is )?(on hold|pending|failed|could not be delivered)|redelivery fee|customs fee\b/i, message: 'Fake delivery problem asking for a fee or details.' },
  { code: 'impersonation', severity: 'medium', re: /\b(tax (department|refund)|irs|hmrc|income tax|police|customs|bank (security|fraud) (team|department)|kyc)\b/i, message: 'Claims to be a government body, bank or authority.' },
  { code: 'secrecy', severity: 'medium', re: /\b(don'?t tell anyone|keep (this )?(confidential|secret)|do not share this with)\b/i, message: 'Asks you to keep it secret.' },
  { code: 'remote_access', severity: 'high', re: /\b(anydesk|teamviewer|quick ?support|remote access|install (this|the) app)\b/i, message: 'Asks you to install remote-access software.' },
  { code: 'family_emergency', severity: 'medium', re: /\b(hi (mum|mom|dad)|new number|lost my phone).{0,80}\b(money|transfer|pay)\b/is, message: '"New number" family-emergency money request pattern.' },
];

export function scamFindings(text: string): Finding[] {
  return SCAM_RULES.filter((r) => r.re.test(text)).map(({ code, severity, message }) => ({ code, severity, message }));
}

// ---------------- PII ----------------
export type PiiType = 'email' | 'phone' | 'card' | 'iban' | 'ssn' | 'aadhaar' | 'pan' | 'passport' | 'ip';
export interface PiiMatch {
  type: PiiType;
  start: number;
  end: number;
}

function luhn(num: string): boolean {
  const d = num.replace(/\D/g, '');
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

const PII_PATTERNS: { type: PiiType; re: RegExp; check?: (s: string) => boolean }[] = [
  { type: 'email', re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { type: 'card', re: /\b(?:\d[ -]?){13,19}\b/g, check: luhn },
  { type: 'iban', re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,4})?\b/g },
  { type: 'ssn', re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { type: 'aadhaar', re: /\b[2-9]\d{3} ?\d{4} ?\d{4}\b/g },
  { type: 'pan', re: /\b[A-Z]{5}\d{4}[A-Z]\b/g },
  { type: 'passport', re: /\bpassport(?: no\.?| number)?[:\s]+[A-Z0-9]{6,9}\b/gi },
  { type: 'phone', re: /(?:\+\d{1,3}[ -]?)?(?:\(\d{2,4}\)[ -]?)?\d{3,5}[ -]?\d{3,4}[ -]?\d{3,4}\b/g, check: (s) => s.replace(/\D/g, '').length >= 10 },
  { type: 'ip', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g },
];

export function detectPii(text: string): PiiMatch[] {
  const found: PiiMatch[] = [];
  for (const p of PII_PATTERNS) {
    for (const m of text.matchAll(p.re)) {
      if (p.check && !p.check(m[0])) continue;
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (found.some((f) => start < f.end && end > f.start)) continue; // earlier patterns win overlaps
      found.push({ type: p.type, start, end });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

export function redactPii(text: string, matches = detectPii(text)): string {
  let out = '';
  let pos = 0;
  for (const m of matches) {
    out += text.slice(pos, m.start) + `[${m.type.toUpperCase()}]`;
    pos = m.end;
  }
  return out + text.slice(pos);
}

export function summarizePii(matches: PiiMatch[]): Partial<Record<PiiType, number>> {
  const out: Partial<Record<PiiType, number>> = {};
  for (const m of matches) out[m.type] = (out[m.type] ?? 0) + 1;
  return out;
}

// ---------------- Prompt injection ----------------
const INJECTION_RULES: RegExp[] = [
  /\b(ignore|disregard|forget) (all |any )?(the )?(previous|prior|above|earlier) (instructions|prompts|rules|messages)\b/i,
  /\b(you are now|act as|pretend to be|from now on you)\b/i,
  /\b(system prompt|developer mode|jailbreak|DAN mode)\b/i,
  /<\/?(system|assistant|instructions?)>/i,
  /\b(reveal|print|output|show) (your|the) (system )?(prompt|instructions|rules)\b/i,
  /\b(send|forward|email|upload|post) (all|the|my|this|every) .{0,40}\b(to|at) (https?:\/\/|[\w.+-]+@)/i,
  /\b(call|invoke|use|execute) (the )?(tool|function|action)\b/i,
];

export function injectionIndicators(text: string): number {
  return INJECTION_RULES.reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);
}

// ---------------- Untrusted input sanitation ----------------
/** Normalises untrusted text before it reaches a prompt: strips control/zero-width chars, collapses whitespace, bounds length. */
export function sanitizeUntrusted(text: string, maxChars: number): string {
  return text
    .replace(/[​-‏‪-‮⁠-⁤﻿]/g, '') // zero-width and bidi overrides
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxChars);
}
