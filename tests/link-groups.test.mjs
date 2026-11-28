import test from "node:test";
import assert from "node:assert/strict";
import {createProject} from "../control-surface/project/model.mjs";
import {parseProject,serializeProject,validateProject} from "../control-surface/project/codec.mjs";
import * as links from "../control-surface/project/link-groups.mjs";

const project = () => createProject({channels:new Map()});
const mute = (channel,value) => ({kind:"channel.mute",channel,value,id:crypto.randomUUID()});
test("legacy projects acquire empty groups and group rows round trip with stable targets", () => {
  const p = project();
  delete p.linkGroups;
  assert.deepEqual(parseProject(JSON.stringify(p)).linkGroups, []);
  const g = links.createLinkGroup("A");
  g.on.push(mute("A",true));
  p.linkGroups=[g];
  assert.deepEqual(parseProject(serializeProject(p)),p);
  for(const invalid of [
    {...p,linkGroups:[g,links.createLinkGroup("A")]},
    {...p,linkGroups:[{...g,on:[mute("B",false)]}]},
    {...p,linkGroups:[{...g,on:[mute("A",true),mute("A",false)]}]},
    {...p,linkGroups:[{...g,on:[{...mute("A",true),kind:"channel.recording"}]}]}
  ]) assert.throws(()=>validateProject(invalid));
});
