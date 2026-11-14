export async function startSurface({adapter,store,renderFirstFrame}) {
  let stopped=false,unlisten;
  const stop=()=>{if(stopped)return;stopped=true;unlisten?.();store.stop();};
  try {
    const cover=adapter.window.requiresStartup?.();
    if(cover)await adapter.window.showUnderCover();
    await store.start();
    if(!store.getState().ready)await new Promise(resolve=>{unlisten=store.subscribe(({after})=>{if(after.ready){unlisten();resolve();}});});
    await renderFirstFrame();
    if(cover)await adapter.window.presentFrame();
    return stop;
  } catch(error){stop();adapter.window.startupFailed?.();throw error;}
}
