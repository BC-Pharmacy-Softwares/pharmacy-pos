/* ============================================================
   photo.js — the ONE place a product photo is re-encoded.

   Every stored product photo is a base64 JPEG in product_photos,
   capped at MAX_CHARS. That cap and the quality ladder used to
   reach it were written out three times (the Products card's
   Rotate, the bulk photo review's rotate/crop, and the website
   shop's photo upload). Three copies of a size limit is three
   chances for a photo to be saved at one size and sent at
   another, so they all come through here.

   The ladder is tried highest-quality first and stops at the
   first result that fits; if none fits, it throws rather than
   returning something oversized.
   ============================================================ */
const Photo = (() => {
  /* Base64 characters, not bytes: ~210 KB of JPEG. main.js refuses a
     generated photo over 210000 BYTES, which always fits inside this. */
  const MAX_CHARS = 280000;
  const QUALITIES = [0.9, 0.8, 0.7, 0.6, 0.45];

  function encode(canvas, max = MAX_CHARS) {
    for (const quality of QUALITIES) {
      const jpeg = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      if (jpeg && jpeg.length <= max) return jpeg;
    }
    throw new Error('Photo exceeds the storage limit.');
  }

  async function decode(jpeg) {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${jpeg}`;
    await image.decode();
    return image;
  }

  /* Re-encodes at the same pixel size, for a photo that is already
     stored but is too large to send somewhere. */
  async function recompress(jpeg, max = MAX_CHARS) {
    const image = await decode(jpeg);
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return encode(canvas, max);
  }

  return { MAX_CHARS, QUALITIES, encode, decode, recompress };
})();
