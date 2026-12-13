import * as THREE from '../vendor/three/three.module.js';
import {orientation} from './layout-models.js';

export function gateFromBlock(block,index){
  const match=/^tr:(?:Plane)?(Start|Checkpoint|Finish)(?:Wide)?$/.exec(block.t);if(!match)return null;
  const wide=block.t.endsWith('Wide'),plane=block.t.includes('Plane');
  const quaternion=orientation(block.r,block.axis),position=new THREE.Vector3(block.x*5,block.y*5,block.z*5);
  return {index,kind:match[1].toLowerCase(),order:block.checkpointOrder??0,position,quaternion,inverse:quaternion.clone().invert(),center:wide?10:0,width:block.widths?(block.widths[0]+block.widths[1])/2:wide?(plane?38:30):(plane?18:10)};
}
export function gateSpawn(gate,direction=1){return{position:new THREE.Vector3(gate.center,1.08,-5*direction).applyQuaternion(gate.quaternion).add(gate.position),quaternion:gate.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),direction<0?Math.PI:0))};}
export function findDriveSpawn(race,world){
  // An authored direction takes priority over the imported-layout heuristic.
  // It is local to this start gate, so reversing one map cannot flip others.
  if(race.spawnDirection!==undefined)return gateSpawn(race.start,race.spawnDirection);
  const gate=race.start,up=new THREE.Vector3(0,1,0).applyQuaternion(gate.quaternion),forward=new THREE.Vector3(0,0,1).applyQuaternion(gate.quaternion);
  const next=race.gates.filter(g=>g.kind==='checkpoint'&&g.order===race.orders[0]).sort((a,b)=>a.position.distanceToSquared(gate.position)-b.position.distanceToSquared(gate.position))[0];
  function score(direction){
    let result=0;
    for(const distance of [16,28,40,52,64]){
      const origin=gate.position.clone().addScaledVector(forward,distance*direction).addScaledVector(up,8),hit=world.raycast(origin,up.clone().negate(),14);
      if(hit){const height=8-hit.distance;if(height<6.5)result+=Math.max(.5,3-Math.abs(height)*.3);}
    }
    if(next)result+=next.position.clone().sub(gate.position).normalize().dot(forward)*direction*4;
    return result;
  }
  // Gate direction is ambiguous in imported layouts. Choose the supported exit
  // and first checkpoint direction without editing the gate or any track block.
  return gateSpawn(gate,score(-1)>score(1)+.5?-1:1);
}
export function crossedGate(gate,from,to){
  const a=from.clone().sub(gate.position).applyQuaternion(gate.inverse),b=to.clone().sub(gate.position).applyQuaternion(gate.inverse);
  if(a.z*b.z>0||Math.abs(b.z-a.z)<1e-8)return false;
  const t=-a.z/(b.z-a.z),x=THREE.MathUtils.lerp(a.x,b.x,t),y=THREE.MathUtils.lerp(a.y,b.y,t);
  return t>=0&&t<=1&&Math.abs(x-gate.center)<=gate.width/2+.5&&y>=-.3&&y<=7;
}
export class DriveRace{
  constructor(document){
    this.gates=document.blocks.map(gateFromBlock).filter(Boolean);
    this.start=this.gates.find(g=>g.kind==='start');if(!this.start)throw new Error('This track has no start. Add a start gate before driving.');
    this.spawnDirection=document.blocks[this.start.index].spawnDirection;
    this.orders=[...new Set(this.gates.filter(g=>g.kind==='checkpoint').map(g=>g.order))].sort((a,b)=>a-b);this.initialSpawn=gateSpawn(this.start,this.spawnDirection??1);this.restart();
  }
  setSpawn(spawn){this.initialSpawn={position:spawn.position.clone(),quaternion:spawn.quaternion.clone()};this.restart();}
  restart(){this.elapsed=0;this.passed=0;this.finished=false;this.resets=0;this.splits=[];this.respawn={position:this.initialSpawn.position.clone(),quaternion:this.initialSpawn.quaternion.clone()};}
  step(dt,from,to,quaternion){
    if(this.finished)return null;this.elapsed+=dt;
    const next=this.orders[this.passed];let event=null;
    if(next!==undefined){const gate=this.gates.find(g=>g.kind==='checkpoint'&&g.order===next&&crossedGate(g,from,to));if(gate){this.passed++;this.splits.push(this.elapsed);this.respawn={position:to.clone().add(new THREE.Vector3(0,.12,0).applyQuaternion(quaternion)),quaternion:quaternion.clone()};event='checkpoint';}}
    if(this.passed===this.orders.length&&this.gates.some(g=>g.kind==='finish'&&crossedGate(g,from,to))){this.finished=true;event='finish';}
    return event;
  }
}
export function formatTime(seconds){if(!Number.isFinite(seconds))return '—';return Math.floor(seconds/60).toString().padStart(2,'0')+':'+(seconds%60).toFixed(3).padStart(6,'0');}

// A separate short straight for learning the controls and testing the race loop.
// This does not replace or modify any imported community map.
export const PRACTICE={format:'terrarush-procedural-layout-v1',name:'Driving practice',env:'summer',cellSize:5,levelHeight:5,source:{kind:'TerraRush original control-test lane'},blocks:Array.from({length:13},(_,i)=>({t:'tr:'+(i===0?'Start':i===6?'Checkpoint':i===12?'Finish':'Straight'),x:0,y:2,z:i*4,r:0,axis:0,color:0,...(i===6?{checkpointOrder:0}:{})}))};
