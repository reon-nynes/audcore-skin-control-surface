import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
  source = path.join(root, "control-surface"),
  fixtures = path.join(root, "tests/fixtures/host");
const types = {
  ".html": "text/html",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1"),
      name = decodeURIComponent(url.pathname);
    let base = source,
      relative = name === "/" ? "index.html" : name.slice(1);
    if (name === "/dev/preview-bridge.mjs") {
      base = path.join(root, "tools");
      relative = "preview-bridge.mjs";
    } else if (name.startsWith("/assets/")) {
      base = path.join(root, "assets");
      relative = name.slice(8);
    } else if (name.startsWith("/fixtures/")) {
      base = fixtures;
      relative = name.slice(10);
    }
    const file = path.resolve(base, relative),
      real = await fs.realpath(file);
    if (!real.startsWith(base + path.sep)) throw Error("Outside preview roots");
    let data = await fs.readFile(real);
    if (real === path.join(source, "index.html"))
      data = Buffer.from(
        data
          .toString()
          .replace(
            '<script type="module" src="main.mjs"></script>',
            '<script type="module">import {bootPreview} from "/dev/preview-bridge.mjs";await bootPreview();await import("/main.mjs");</script>',
          ),
      );
    res.writeHead(200, {
      "Content-Type": types[path.extname(real)] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
});
const port = Number(process.env.AUDCORE_PREVIEW_PORT || 54700);
server.listen(port, "127.0.0.1", () =>
  console.log(
    `Preview (simulated bridge): http://127.0.0.1:${server.address().port}/`,
  ),
);
