import { parseProject, serializeProject, LIMITS } from "../project/codec.mjs";
import { createProject } from "../project/model.mjs";
export function createFileActions({
  getProject,
  replaceProject,
  getGeneration = () => 0,
  savePicker = (options) => {
    if (typeof globalThis.showSaveFilePicker !== "function")
      throw Error("Save dialog is not available in this browser");
    return globalThis.showSaveFilePicker(options);
  },
  onSaved = () => {},
}) {
  return {
    async importFile(file) {
      const generation = getGeneration();
      if (!file || file.size > LIMITS.file)
        throw Error("Project file is too large (maximum 32 MiB)");
      const text = await file.text();
      if (generation !== getGeneration())
        throw Error(
          "Project changed while the file was loading; choose it again",
        );
      const next = parseProject(text);
      await replaceProject(next, file.name);
      return next;
    },
    async exportProject() {
      const project = getProject(),
        text = serializeProject(project);
      let writable;
      try {
        const handle = await savePicker({
          suggestedName: `${project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_") || "surface"}.audctl`,
          types: [
            {
              description: "Audcore control surface",
              accept: { "application/json": [".audctl"] },
            },
          ],
        });
        writable = await handle.createWritable();
        await writable.write(text);
        await writable.close();
        writable = undefined;
        onSaved(handle.name, project.id);
        return text;
      } catch (error) {
        if (writable) {
          try {
            await writable.abort?.();
          } catch {}
        }
        if (error.name === "AbortError") return null;
        throw error;
      }
    },
    newProject(hostState) {
      return replaceProject(createProject(hostState), "");
    },
    async importIcon(file) {
      if (
        !file ||
        file.size > LIMITS.icon ||
        ![
          "image/png",
          "image/jpeg",
          "image/webp",
          "image/gif",
          "image/bmp",
        ].includes(file.type)
      )
        throw Error("Choose a raster image up to 2 MiB");
      const bitmap = await createImageBitmap(file);
      try {
        if (bitmap.width > 8192 || bitmap.height > 8192)
          throw Error("Icon dimensions exceed 8192 pixels");
        const ratio = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
        canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
        canvas
          .getContext("2d")
          .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(Error("Cannot encode icon"))),
            "image/png",
          ),
        );
        if (blob.size > LIMITS.icon) throw Error("Encoded icon is too large");
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 8192)
          binary += String.fromCharCode(
            ...bytes.subarray(offset, offset + 8192),
          );
        return {
          id: crypto.randomUUID(),
          asset: { mime: "image/png", encoding: "base64", data: btoa(binary) },
        };
      } finally {
        bitmap.close();
      }
    },
  };
}
