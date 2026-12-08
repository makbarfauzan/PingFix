/**
 * Pure IPv4 and subnetting utilities using unsigned 32-bit bitwise arithmetic.
 */

/**
 * Parses an IPv4 dotted-decimal string into an unsigned 32-bit integer.
 * Returns null if the string is not a valid IPv4 address.
 * @param {string} str
 * @returns {number | null}
 */
export function parseIp(str) {
  if (typeof str !== "string") return null;
  const trimmed = str.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 4) return null;

  let result = 0;
  for (let i = 0; i < 4; i++) {
    const part = parts[i];
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = ((result << 8) | octet) >>> 0;
  }
  return result >>> 0;
}

/**
 * Formats an unsigned 32-bit integer as an IPv4 dotted-decimal string.
 * @param {number} num
 * @returns {string}
 */
export function formatIp(num) {
  const u = num >>> 0;
  return [
    (u >>> 24) & 0xff,
    (u >>> 16) & 0xff,
    (u >>> 8) & 0xff,
    u & 0xff,
  ].join(".");
}

/**
 * Converts a CIDR prefix length (0..32) to an unsigned 32-bit subnet mask.
 * @param {number} prefix
 * @returns {number}
 */
export function prefixToMaskInt(prefix) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new RangeError(`Invalid prefix length: ${prefix}`);
  }
  if (prefix === 0) return 0;
  return (0xffffffff << (32 - prefix)) >>> 0;
}

/**
 * Converts a CIDR prefix length (0..32) to a dotted-decimal subnet mask string.
 * @param {number} prefix
 * @returns {string}
 */
export function prefixToMask(prefix) {
  return formatIp(prefixToMaskInt(prefix));
}

/**
 * Returns the CIDR prefix length (0..32) for a valid contiguous netmask integer,
 * or -1 if the mask has non-contiguous bits.
 * @param {number} maskInt
 * @returns {number}
 */
export function getPrefixFromMaskInt(maskInt) {
  const m = maskInt >>> 0;
  if (m === 0) return 0;
  if (m === 0xffffffff) return 32;
  const inv = (~m) >>> 0;
  // If m has trailing 0s of length k, inv = (2^k - 1), so inv & (inv + 1) === 0.
  if ((inv & (inv + 1)) !== 0) return -1;
  return Math.clz32(inv);
}

/**
 * Validates whether a string is a valid host subnet mask (contiguous 1s, prefix 1..30).
 * @param {string} maskStr
 * @returns {boolean}
 */
export function isValidSubnetMask(maskStr) {
  const m = parseIp(maskStr);
  if (m === null) return false;
  const prefix = getPrefixFromMaskInt(m);
  return prefix >= 1 && prefix <= 30;
}

/**
 * Computes the network address for an IPv4 integer and mask integer.
 * @param {number} ipInt
 * @param {number} maskInt
 * @returns {number}
 */
export function networkAddress(ipInt, maskInt) {
  return (ipInt & maskInt) >>> 0;
}

/**
 * Computes the broadcast address for an IPv4 integer and mask integer.
 * @param {number} ipInt
 * @param {number} maskInt
 * @returns {number}
 */
export function broadcastAddress(ipInt, maskInt) {
  return (ipInt | ((~maskInt) >>> 0)) >>> 0;
}

/**
 * Checks if two IP integers belong to the same subnet using the given mask integer.
 * @param {number} ipA
 * @param {number} ipB
 * @param {number} maskInt
 * @returns {boolean}
 */
export function sameSubnetInt(ipA, ipB, maskInt) {
  return ((ipA & maskInt) >>> 0) === ((ipB & maskInt) >>> 0);
}

/**
 * Checks whether an IPv4 integer is a valid, usable unicast host address within its subnet.
 * Excludes network address, broadcast address, 0.0.0.0/8, loopback 127.0.0.0/8, and >= 224.0.0.0.
 * @param {number} ipInt
 * @param {number} maskInt
 * @returns {boolean}
 */
export function isUsableHostIp(ipInt, maskInt) {
  const firstOctet = (ipInt >>> 24) & 0xff;
  if (firstOctet === 0 || firstOctet === 127 || firstOctet >= 224) return false;
  const net = networkAddress(ipInt, maskInt);
  const bcast = broadcastAddress(ipInt, maskInt);
  return ipInt !== net && ipInt !== bcast;
}

/**
 * Returns true if an IPv4 string represents a valid usable host address under the given mask string.
 * @param {string} ipStr
 * @param {string} maskStr
 * @returns {boolean}
 */
export function validateHostIpAndMask(ipStr, maskStr) {
  const ip = parseIp(ipStr);
  const mask = parseIp(maskStr);
  if (ip === null || mask === null) return false;
  const prefix = getPrefixFromMaskInt(mask);
  if (prefix < 1 || prefix > 30) return false;
  return isUsableHostIp(ip, mask);
}
