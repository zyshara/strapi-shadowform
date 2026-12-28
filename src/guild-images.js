'use strict';
const sharp = require('sharp');
const sizes = { banner: [1600, 400], icon: [256, 256] };

async function convert(kind, encoded) {
  if (typeof encoded !== 'string' || encoded.length > 7000000) return null;
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) return null;
  const signature = bytes.toString('hex', 0, 12);
  if (!/^(ffd8ff|89504e470d0a1a0a|52494646.{8}57454250)/.test(signature)) return null;
  try {
    const input = sharp(bytes, { limitInputPixels: 25000000, failOn: 'warning' });
    const meta = await input.metadata();
    if (!['png', 'jpeg', 'webp'].includes(meta.format) || meta.pages > 1) return null;
    const [width, height] = sizes[kind];
    const image = await input.rotate().resize(width, height, { fit: 'cover' })
      .webp({ quality: 88 }).toBuffer();
    return image.toString('base64');
  } catch { return null; }
}

module.exports = ({ strapi, images, permissions }) => {
  async function flags(keys) {
    if (!keys.length) return new Set();
    const rows = await images.findMany({
      where: { imageKey: { $in: keys.flatMap(key => ['banner','icon'].map(kind => key + ':' + kind)) } },
      select: ['imageKey'],
    });
    return new Set(rows.map(r => r.imageKey));
  }
  async function image({ actor, key, kind, operation, data }) {
    if (!Object.hasOwn(sizes, kind)) return { status: 404 };
    const rights = await permissions(actor, key);
    if (!rights) return { status: 403 };
    const imageKey = key + ':' + kind;
    if (operation === 'read') {
      const row = await images.findOne({ where: { imageKey } });
      return row ? { status: 200, data: row.webp } : { status: 404 };
    }
    if (!rights.edit || !['save','remove'].includes(operation)) return { status: 403 };
    const webp = operation === 'save' ? await convert(kind, data) : null;
    if (operation === 'save' && !webp) return { status: 422 };
    return strapi.db.transaction(async ({ trx }) => {
      await trx('sf_guilds').where({ id: rights.guild.id }).forUpdate().first();
      if (!(await permissions(actor, key))?.edit) return { status: 403 };
      const existing = await images.findOne({ where: { imageKey }, select: ['id'] });
      if (!webp) {
        if (existing) await images.delete({ where: { id: existing.id } });
      } else if (existing) await images.update({ where: { id: existing.id }, data: { webp } });
      else await images.create({ data: { guild: rights.guild.id, imageKey, webp } });
      return { status: 204 };
    });
  }
  return { flags, image };
};
