// Shows one message on every path with a 200, so a wrong variable gives a page saying what
// to fix (and a deploy that settles) instead of a crash loop. The same text goes to the logs.
import http from 'node:http'
const msg = process.argv[2] || 'Titra is not configured.'
console.error(`railway: ${msg}`)
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Titra needs a fix</title><body style="font:16px/1.5 system-ui,sans-serif;max-width:40em;margin:4em auto;padding:0 1em">
<h1>Titra needs a fix before it can start</h1><p>${esc(msg)}</p>
<p>Change the variable on the Titra service in Railway; it redeploys by itself.</p>`
http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
  res.end(page)
}).listen(Number(process.env.PORT || 3000), '::')
