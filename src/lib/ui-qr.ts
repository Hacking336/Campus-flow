import QRCode from "qrcode";

/** Generate a data URL for a QR code encoding the given token string.
 *  Uses the qrcode library to produce a real, scannable QR code.
 *
 * @param token The raw QR token to encode (the actual token, not a hash)
 * @returns A data URL string for the QR code image
 */
export async function qrCode(token: string): Promise<string> {
  // Use default options - qrcode will produce a 256x256 QR code
  const dataUrl = await QRCode.toDataURL(token);
  return dataUrl;
}