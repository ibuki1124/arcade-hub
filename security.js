const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;
const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRoomCode(length = 6) {
  let code = "";
  const array = new Uint32Array(length);
  crypto.getRandomValues(array);
  for (let i = 0; i < length; i++) {
    code += CHARS[array[i] % CHARS.length];
  }
  return code;
}

export function normalizeRoomCode(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}

export function isValidRoomCode(code) {
  return ROOM_CODE_REGEX.test(code);
}

export function sanitizePlayerName(raw) {
  const cleaned = String(raw || "")
    .replace(/[\u0000-\u001F\u007F<>]/g, "")
    .trim()
    .slice(0, 16);
  return cleaned || "ゲスト";
}

export function sanitizeWordInput(raw) {
  return String(raw || "")
    .replace(/[\u0000-\u001F\u007F<>]/g, "")
    .trim()
    .slice(0, 30);
}