const phoneFromJid = (value) => /^\d{6,15}@c\.us$/.test(value ?? '') ? value.slice(0, -5) : null;

export function messageId(message) {
  const id = message?.id;
  if (typeof id?._serialized === 'string' && id._serialized) return id._serialized;
  if (typeof id?.$1 === 'string' && id.$1) return id.$1;
  const remote = typeof id?.remote === 'string' ? id.remote : id?.remote?._serialized;
  if (typeof id?.fromMe !== 'boolean' || !remote || typeof id.id !== 'string' || !id.id) return null;
  return `${id.fromMe}_${remote}_${id.id}`;
}

export async function resolveSenderPhone(client, senderId) {
  const direct = phoneFromJid(senderId);
  if (direct || !senderId?.endsWith('@lid')) return direct;
  const mappings = await client.getContactLidAndPhone([senderId]);
  return phoneFromJid(mappings.find((item) => item?.lid === senderId)?.pn);
}
