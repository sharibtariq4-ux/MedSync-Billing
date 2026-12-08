// API › Platform › common · helper · used by: all portals
/**
 * The one place MedSync sends WhatsApp messages.
 *
 * Today it makes a wa.me "click to chat" link with the message filled in: the screen opens it,
 * and the administrator presses Send in WhatsApp on the hospital's phone.
 *
 * To send automatically from the hospital's number later, get the WhatsApp Business (Cloud)
 * API, then change only this function: POST the text to
 * https://graph.facebook.com/v20.0/<WHATSAPP_PHONE_NUMBER_ID>/messages with the access token,
 * and return { mode: "sent" }. The screens already handle both answers.
 */
export type WhatsAppResult = { mode: "link"; url: string } | { mode: "sent" };

/** Pakistani numbers may be typed as 0300...; wa.me needs the country code and digits only. */
export function whatsappDigits(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, "");
  return digits.startsWith("0") ? `92${digits.slice(1)}` : digits;
}

export async function sendWhatsApp(to: string, text: string): Promise<WhatsAppResult> {
  const digits = whatsappDigits(to);
  const base = digits.length >= 8 ? `https://wa.me/${digits}` : "https://wa.me/";
  return { mode: "link", url: `${base}?text=${encodeURIComponent(text)}` };
}
