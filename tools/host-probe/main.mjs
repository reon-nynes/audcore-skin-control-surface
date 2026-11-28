const host = window.audcore;
const trace = (window.probeTrace = []);
const log = document.querySelector("#log");
const show = (value) => {
  log.textContent = JSON.stringify(value, null, 2);
};
function capture(event) {
  trace.push(structuredClone(event));
  if (trace.length > 300) trace.shift();
  show(event);
}
document.querySelector("#drag").onpointerdown = (e) => {
  if (e.button === 0) host.window.startDrag();
};
document.querySelector("#settings").onclick = () => host.settings.open();
document.querySelector("#export").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(trace, null, 2)], { type: "application/json" }),
  );
  a.download = "audcore-host-trace.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
document.querySelector("#file").onchange = (e) =>
  show({ file: e.target.files[0]?.name });
document.querySelector("#storage").onclick = async () => {
  try {
    localStorage.setItem("probe", "ok");
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("audctl-probe", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("data");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    db.close();
    show({ localStorage: localStorage.getItem("probe"), indexedDB: true });
  } catch (e) {
    show({ error: String(e) });
  }
};
let stop;
const portList = document.querySelector("#midi-port");
const midiStatus = document.querySelector("#midi-status");
let midiAccess, currentPort;
async function closeInput() {
  if (!currentPort) return;
  const port = currentPort;
  currentPort = undefined;
  port.onmidimessage = null;
  await port.close();
}
portList.onchange = async () => {
  try {
    await closeInput();
    const port = midiAccess.inputs.get(portList.value);
    if (!port) return;
    await port.open();
    currentPort = port;
    midiStatus.textContent = `Open: ${port.name}. Waiting for a message.`;
    port.onmidimessage = ({data}) => {
      midiStatus.textContent = JSON.stringify({input:port.name, id:port.id, bytes:[...data]});
      port.onmidimessage = null;
    };
  } catch (error) { midiStatus.textContent = String(error); }
};
document.querySelector("#check-midi").onclick = async () => {
  midiStatus.textContent = `Secure context: ${isSecureContext}. MIDI API: ${typeof navigator.requestMIDIAccess}. Requesting access…`;
  try {
    await closeInput();
    midiAccess = await navigator.requestMIDIAccess({sysex:false});
    portList.replaceChildren(new Option("Choose input", ""));
    for (const port of midiAccess.inputs.values()) portList.add(new Option(port.name, port.id));
    midiStatus.textContent = `Access granted. Inputs: ${midiAccess.inputs.size}`;
  } catch (error) { midiStatus.textContent += " " + String(error); }
};
window.addEventListener("pagehide", closeInput, {once:true});
try {
  if (host.window.requiresStartup()) host.window.showUnderCover();
  let first;
  const snapshot = new Promise((r) => (first = r));
  stop = await host.state.subscribe((e) => {
    capture(e);
    if (e.type === "snapshot") first();
  });
  window.probeCapabilities = Object.fromEntries(
    Object.entries(host).map(([k, v]) => [
      k,
      typeof v === "object" ? Object.keys(v) : typeof v,
    ]),
  );
  await snapshot;
  await document.fonts.ready;
  await new Promise((r) =>
    requestAnimationFrame(() => requestAnimationFrame(r)),
  );
  if (host.window.requiresStartup()) host.window.presentFrame();
} catch (e) {
  show({ error: String(e) });
  host?.window.startupFailed();
}
window.addEventListener("pagehide", () => stop?.(), { once: true });
