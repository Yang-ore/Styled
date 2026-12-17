// Styled server. Run with:  node server.js   then open http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');

const MODELS = ['gemini-3.8-flash', 'gemini-3.7-flash']; // tries the second if the first is busy
const wait = ms => new Promise(r => setTimeout(r, ms));
const file = n => path.join(__dirname, n);
const KEY = (process.env.GEMINI_API_KEY || (fs.existsSync(file('key.txt')) ? fs.readFileSync(file('key.txt'), 'utf8') : '')).trim();
if (!KEY) { console.log('No key. Put your Gemini key in key.txt next to server.js'); process.exit(1); }

async function suggest(image, style) {
  const prompt = `You are a friendly stylist for young people in Nigeria. Look at the clothing item in the photo. The person wants a ${style} look.
Rules for the suggestions:
- Use ordinary pieces that are easy to find in Nigerian markets, thrift (okrika) stalls and everyday shops, and that are comfortable in hot weather.
- Use plain everyday words for pieces, like "white sneakers", "black flat sandals", "denim jacket", "brown belt". Avoid fashion jargon and trendy or rare items.
- Keep colours easy to match, like black, white, cream, denim blue, brown or one simple accent.
- Church means modest and neat. Corporate means office-ready. Street means relaxed and trendy but still realistic.
Reply with JSON only: {"item":"short name of the item","looks":[{"why":"one short simple sentence on why it works","pieces":[{"name":"piece name","kind":"Top|Bottom|Skirt|Shoes|Bag|Jacket","color":"#rrggbb"}]}]}
Give 3 looks, each with 2 or 3 pieces that go WITH the item (do not repeat the item).
If there is no clothing in the photo, reply {"item":"","looks":[]}.`;
  let lastError = 'Gemini request failed';
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
        body: JSON.stringify({
          contents: [{ parts: [{ inline_data: { mime_type: 'image/jpeg', data: image } }, { text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      });
      const data = await res.json();
      if (res.ok) return JSON.parse(data.candidates[0].content.parts.map(p => p.text || '').join(''));
      lastError = data.error?.message || lastError;
      console.error(model, res.status, lastError);
      if (res.status !== 503 && res.status !== 429) break; // only retry when busy
      await wait(2000);
    }
  }
  throw new Error(lastError);
}

const send = (res, code, type, body) => { res.writeHead(code, { 'Content-Type': type }); res.end(body); };

http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/')
    return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(file('index.html')));
  if (req.method === 'POST' && req.url === '/suggest') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 6e6) req.destroy(); });
    req.on('end', async () => {
      try {
        const { image, style } = JSON.parse(body);
        if (!['Casual', 'Church', 'Corporate', 'Street'].includes(style)) throw new Error('Unknown style');
        send(res, 200, 'application/json', JSON.stringify(await suggest(image, style)));
      } catch (e) {
        console.error(e.message);
        send(res, 500, 'application/json', JSON.stringify({ error: e.message }));
      }
    });
    return;
  }
  send(res, 404, 'text/plain', 'Not found');
}).listen(process.env.PORT || 3000, () => console.log('Styled is running on http://localhost:3000'));
