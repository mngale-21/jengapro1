import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
const root = resolve(".local/jengapro-demo/out");
const types = {
  ".css": "text/css",
  ".js": "text/javascript",
  ".html": "text/html",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".woff2": "font/woff2",
};
export function serve() {
  return createServer((req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      const file = resolve(root, "." + (path === "/" ? "/index.html" : decodeURIComponent(path)));
      const type = types[extname(file)];
      if (!file.startsWith(root + sep) || !type || req.method !== "GET") throw Error();
      const bytes = readFileSync(file);
      res.writeHead(200, { "Content-Type": type });
      res.end(bytes);
    } catch {
      res.writeHead(404);
      res.end();
    }
  }).listen(4173, "127.0.0.1");
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  serve().on("listening", () => console.log("Demo http://127.0.0.1:4173"));
