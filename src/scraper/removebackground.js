async function removeBg(buffer) {
  const form = new FormData();
  form.append('image', new Blob([buffer], { type: 'image/jpeg' }), 'image.jpg');
  form.append('format', 'png');
  form.append('model', 'v1');

  const res = await fetch('https://api2.pixelcut.app/image/matte/v1', {
    method: 'POST',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
      'Accept': 'application/json, text/plain, */*',
      'x-locale': 'en',
      'x-client-version': 'web:pixa.com:4a5b0af2',
      'origin': 'https://www.pixa.com',
      'referer': 'https://www.pixa.com/'
    },
    body: form
  });
  if (!res.ok) throw new Error(`removebg HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
module.exports = { removeBg };
