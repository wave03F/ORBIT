/**
 * Dialing codes for the phone-number country selector. Thailand first (the
 * primary market), then common corridors. `flag` is a plain emoji so no icon
 * asset is needed. Keep this list focused; add entries as markets expand.
 */
export interface DialingCountry {
  iso: string;
  name: string;
  dialCode: string; // without the leading "+"
  flag: string;
}

export const DIALING_COUNTRIES: DialingCountry[] = [
  { iso: "TH", name: "Thailand", dialCode: "66", flag: "🇹🇭" },
  { iso: "US", name: "United States", dialCode: "1", flag: "🇺🇸" },
  { iso: "GB", name: "United Kingdom", dialCode: "44", flag: "🇬🇧" },
  { iso: "SG", name: "Singapore", dialCode: "65", flag: "🇸🇬" },
  { iso: "MY", name: "Malaysia", dialCode: "60", flag: "🇲🇾" },
  { iso: "VN", name: "Vietnam", dialCode: "84", flag: "🇻🇳" },
  { iso: "ID", name: "Indonesia", dialCode: "62", flag: "🇮🇩" },
  { iso: "PH", name: "Philippines", dialCode: "63", flag: "🇵🇭" },
  { iso: "JP", name: "Japan", dialCode: "81", flag: "🇯🇵" },
  { iso: "KR", name: "South Korea", dialCode: "82", flag: "🇰🇷" },
  { iso: "CN", name: "China", dialCode: "86", flag: "🇨🇳" },
  { iso: "IN", name: "India", dialCode: "91", flag: "🇮🇳" },
  { iso: "AU", name: "Australia", dialCode: "61", flag: "🇦🇺" },
];

export const DEFAULT_DIAL_ISO = "TH";

/**
 * Compose an E.164 string from a dial code + the local number. Strips spaces,
 * dashes, and a single leading zero (common in TH/UK national format) so
 * "091 824 1788" with +66 becomes "+66918241788".
 */
export function toE164(dialCode: string, localNumber: string): string {
  const digits = localNumber.replace(/[^\d]/g, "").replace(/^0+/, "");
  if (!digits) return "";
  return `+${dialCode}${digits}`;
}
