import { randomUUID } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const project = fileURLToPath(new URL("../", import.meta.url));
const skin = join(project, "control-surface");
const icons = join(project, "assets");
const usage = "Usage: node tools/package-skin.mjs [output.skin.audcore]";

function inside(directory, path) {
  const child = relative(directory, path);
  return !isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`);
}

function collect(directory, prefix, files) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const name = `${prefix}${entry.name}`;
    if (entry.isDirectory()) collect(path, `${name}/`, files);
    else {
      if (!entry.isFile()) throw Error(`Not a regular skin file: ${path}`);
      if (entry.name.includes("\\") || Object.hasOwn(files, name))
        throw Error(`Invalid or duplicate ZIP path: ${name}`);
      files[name] = readFileSync(path);
    }
  }
}

function packageSkin(output) {
  const target = output
    ? resolve(output)
    : join(project, "artifacts", "control-surface.skin.audcore");
  if (!target.endsWith(".skin.audcore"))
    throw Error("Destination must end in .skin.audcore");
  const parent = dirname(target);
  const checkDestination = (path) => {
    if (
      [skin, icons].some(
        (root) => inside(root, path) || inside(realpathSync(root), path),
      )
    )
      throw Error(
        "Destination must be outside the skin source and curated icon directory",
      );
  };
  checkDestination(target);

  const files = Object.create(null);
  collect(skin, "", files);
  const manifest = JSON.parse(
    files["manifest.json"]?.toString("utf8") ?? "null",
  );
  if (
    typeof manifest?.entry !== "string" ||
    !Object.hasOwn(files, manifest.entry)
  )
    throw Error("manifest.json must name an entry file inside the skin source");
  if (
    manifest.preview !== undefined &&
    (typeof manifest.preview !== "string" ||
      !Object.hasOwn(files, manifest.preview))
  )
    throw Error("Manifest preview must name a file inside the skin source");
  collect(icons, "assets/", files);
  const ordered = Object.fromEntries(
    Object.keys(files)
      .sort()
      .map((name) => [name, files[name]]),
  );
  const zip = zipSync(ordered, { mtime: new Date(2000, 0, 1) });

  mkdirSync(parent, { recursive: true });
  checkDestination(realpathSync(parent));
  const temp = join(parent, `.${randomUUID()}.tmp`);
  const fd = openSync(temp, "wx");
  try {
    try {
      writeFileSync(fd, zip);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, target);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
  return target;
}

const args = process.argv.slice(2);
try {
  if (args.length === 1 && ["--help", "-h"].includes(args[0]))
    console.log(usage);
  else if (args.length > 1 || args[0]?.startsWith("-")) throw Error(usage);
  else console.log(packageSkin(args[0]));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
