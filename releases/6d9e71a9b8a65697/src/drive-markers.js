import {loadDriveTexture} from './drive-texture.js';
import * as T from '../vendor/three/three.module.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';

const UP=new T.Vector3(0,1,0),v=(x,y,z)=>new T.Vector3(x,y,z);
function tube(parts,a,b,r){
  const d=b.clone().sub(a),g=new T.CylinderGeometry(r,r,d.length(),10).toNonIndexed();
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(UP,d.clone().normalize()));g.translate(...a.clone().add(b).multiplyScalar(.5));parts.push(g);
}
function finish(parts){const g=mergeGeometries(parts);for(const p of parts)p.dispose();g.computeBoundingBox();g.computeBoundingSphere();return g;}
export function gateStructure(width=10,bases=[-.4,-.4]){
  const parts=[],inside=width/2+.3,outside=inside+1.3;
  // A deep continuous motorsport arch, with broad pylons and radiused shoulders.
  // The opening stays wider than the carriageway and 5.7 m high at the centre.
  const shape=new T.Shape();shape.moveTo(-outside,bases[0]);shape.lineTo(-outside,4.9);
  shape.bezierCurveTo(-outside,6.7,-outside+.6,7.35,-outside+2,7.35);
  shape.lineTo(outside-2,7.35);shape.bezierCurveTo(outside-.6,7.35,outside,6.7,outside,4.9);
  shape.lineTo(outside,bases[1]);shape.lineTo(inside,bases[1]);shape.lineTo(inside,4.55);
  shape.bezierCurveTo(inside,5.4,inside-.4,5.75,inside-1.2,5.75);
  shape.lineTo(-inside+1.2,5.75);shape.bezierCurveTo(-inside+.4,5.75,-inside,5.4,-inside,4.55);
  shape.lineTo(-inside,bases[0]);shape.closePath();
  const shell=new T.ExtrudeGeometry(shape,{depth:.85,bevelEnabled:true,bevelSize:.07,bevelThickness:.07,bevelSegments:3,curveSegments:16});shell.translate(0,0,-.425);
  const uv=shell.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/2.5,uv.getY(i)/2.5);parts.push(shell);
  // Rear ties make the housing read as a three-dimensional installed fixture.
  for(const side of [-1,1])for(const y of [1.4,3.8,5.1])tube(parts,v(side*(inside+.6),y,-.44),v(side*(inside+.6),y,-.5),.085);
  return finish(parts);
}
export function clothPanel(width=9.5){
  const g=new T.PlaneGeometry(width,1.16,80,12),p=g.attributes.position,uv=g.attributes.uv;
  for(let i=0;i<p.count;i++){
    const u=uv.getX(i),w=uv.getY(i);
    p.setXYZ(i,p.getX(i),p.getY(i)+6.52-.035*Math.sin(Math.PI*u),.535+.035*Math.sin(u*Math.PI*6+w*2)*Math.sin(Math.PI*u)*Math.sin(Math.PI*w));
    // Poly Haven's scanned cloth covers approximately 0.265 m, not a giant weave.
    uv.setXY(i,u*width/.265,w*1.16/.265);
  }
  g.computeVertexNormals();return g.toNonIndexed();
}
export function signStructure(){
  const parts=[];
  // One planted post sits inside the board thickness, never across its graphic.
  tube(parts,v(0,-.35,0),v(0,3.2,0),.115);
  return finish(parts);
}
function signBoard(){
  const s=new T.Shape(),x=1.35,y=1.2,r=.14;
  s.moveTo(-x+r,-y);s.lineTo(x-r,-y);s.lineTo(x,-y+r);s.lineTo(x,y-r);s.lineTo(x-r,y);s.lineTo(-x+r,y);s.lineTo(-x,y-r);s.lineTo(-x,-y+r);s.closePath();
  const g=new T.ExtrudeGeometry(s,{depth:.16,bevelEnabled:true,bevelThickness:.025,bevelSize:.025,bevelSegments:2,curveSegments:12});g.translate(0,3.4,-.08);return g;
}
// Remove the former coloured boxes from both display and collider geometry.
export function stripGateFrame(geometry,kind){
  const target=new T.Color(kind==='Start'?0x4fc691:kind==='Finish'?0xdde5e4:0xe3b349),colors=geometry.attributes.color,keep=[];
  for(let i=0;i<geometry.attributes.position.count;i+=3){
    const matches=Math.abs(colors.getX(i)-target.r)+Math.abs(colors.getY(i)-target.g)+Math.abs(colors.getZ(i)-target.b)<1e-5;
    if(!matches)keep.push(i,i+1,i+2);
  }
  const result=new T.BufferGeometry();
  for(const [name,a] of Object.entries(geometry.attributes)){
    const array=new a.array.constructor(keep.length*a.itemSize);
    keep.forEach((index,i)=>array.set(a.array.subarray(index*a.itemSize,(index+1)*a.itemSize),i*a.itemSize));
    result.setAttribute(name,new T.BufferAttribute(array,a.itemSize,a.normalized));
  }
  result.userData={...geometry.userData};result.computeBoundingBox();result.computeBoundingSphere();return result;
}
function printTexture(text,arrow,trackName){
  const trackLabel=Array.from(trackName.toUpperCase()).join(' ');
  const canvas=document.createElement('canvas');canvas.width=arrow?1024:2048;canvas.height=arrow?640:256;
  const c=canvas.getContext('2d');
  if(arrow){
    // High-contrast racing chevrons, a recessed face and a narrow yellow rim.
    c.fillStyle='#c5a13e';c.fillRect(0,0,1024,640);c.fillStyle='#141b20';c.fillRect(16,16,992,608);
    c.save();c.translate(512,300);if(/Down/.test(text))c.rotate(Math.PI/2);else if(/Up/.test(text))c.rotate(-Math.PI/2);else if(/Left/.test(text))c.rotate(Math.PI);
    c.fillStyle='#edf1e9';for(const x of [-155,25]){c.beginPath();c.moveTo(x-70,-150);c.lineTo(x+15,-150);c.lineTo(x+145,0);c.lineTo(x+15,150);c.lineTo(x-70,150);c.lineTo(x+60,0);c.closePath();c.fill();}c.restore();
    c.fillStyle='#c5a13e';c.font='500 30px sans-serif';c.textAlign='center';c.fillText(trackLabel,512,594);
  }else{
    const finish=text==='FINISH',start=text==='START',number=/\d+$/.exec(text)?.[0]??'';
    if(finish){
      c.fillStyle='#eeeae1';c.fillRect(0,0,2048,256);c.fillStyle='#172025';
      for(let y=0;y<4;y++)for(let x=0;x<32;x++)if((x+y)%2===0)c.fillRect(x*64,y*64,64,64);
      c.fillRect(620,24,808,208);c.fillStyle='#eeeae1';c.font='italic 900 144px sans-serif';c.textBaseline='middle';c.textAlign='center';c.fillText('FINISH',1024,134);
      const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;return texture;
    }
    c.fillStyle=finish?'#eeeae1':'#172025';c.textBaseline='middle';c.textAlign='left';
    c.font='italic 900 144px sans-serif';c.fillText(finish?'FINISH':start?'START':'CHECKPOINT',finish||start?740:270,128,1350);
    c.font='600 23px sans-serif';c.fillText(trackLabel,finish||start?743:280,229);
    if(number){c.fillStyle='#172025';c.fillRect(1732,0,316,256);c.fillStyle='#f2d681';c.font='italic 800 184px sans-serif';c.textAlign='center';c.fillText(number,1880,139);}
    c.fillStyle=finish?'#eeeae1':'#172025';
    if(finish){for(const x of [70,1732])for(let row=0;row<4;row++)for(let col=0;col<4;col++)if((row+col)%2===0)c.fillRect(x+col*52,24+row*52,52,52);}
    else{for(const x of [40,108]){c.beginPath();c.moveTo(x,72);c.lineTo(x+36,72);c.lineTo(x+80,128);c.lineTo(x+36,184);c.lineTo(x,184);c.lineTo(x+44,128);c.closePath();c.fill();}}
  }
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;return texture;
}
function pylonTexture(kind,number){
  const c=document.createElement('canvas');c.width=256;c.height=1024;const x=c.getContext('2d');
  x.fillStyle=kind==='Finish'?'#eeeae1':kind==='Start'?'#73b299':'#c5a13e';x.fillRect(0,0,256,1024);
  x.fillStyle='#172025';x.fillRect(12,12,232,390);x.fillStyle='#f1eee4';x.textAlign='center';x.textBaseline='middle';x.font='italic 800 190px sans-serif';x.fillText(number,124,192,210);
  if(kind==='Finish'){x.fillStyle='#172025';for(let row=7;row<16;row++)for(let col=0;col<4;col++)if((row+col)%2===0)x.fillRect(col*64,row*64,64,64);}
  else {x.fillStyle='#172025';for(let y=490;y<940;y+=160){x.beginPath();x.moveTo(45,y);x.lineTo(128,y+68);x.lineTo(211,y);x.lineTo(211,y+52);x.lineTo(128,y+120);x.lineTo(45,y+52);x.closePath();x.fill();}}
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;
}
export function createDriveMarkers(renderer){
  let pending;
  const load=()=>pending??=(async()=>{
    const maps=await Promise.allSettled(['bi_stretch','blue_metal_plate'].flatMap(asset=>['diff','nor_gl','rough'].map(async channel=>{
      const texture=await loadDriveTexture(new URL(`../assets/materials/${asset.replaceAll('_','-')}/${asset}_${channel}_2k.jpg`,import.meta.url).href);
      texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.colorSpace=channel==='diff'?T.SRGBColorSpace:T.NoColorSpace;
      texture.anisotropy=Math.min(8,renderer?.capabilities.getMaxAnisotropy()??1);return texture;
    })));
    const failure=maps.find(r=>r.status==='rejected');if(failure){for(const r of maps)if(r.status==='fulfilled')r.value.dispose();throw failure.reason;}
    const [cloth,clothNormal,clothRough,metal,metalNormal,metalRough]=maps.map(r=>r.value);
    return {cloth,clothNormal,clothRough,metal,metalNormal,metalRough};
  })().catch(e=>{pending=null;throw e;});
  return {preload:load,async attach(root,document,{deferTextures=false}={}){
    if(root.userData.driveMarkers)return;
    // The arch, sign posts and their collision shapes must be final before
    // driving. Only their six high-resolution texture maps may arrive later.
    const maps=deferTextures?{metal:null,metalNormal:null,metalRough:null,cloth:null,clothNormal:null,clothRough:null}:await load();
    const geometries=[],materials=[],prints=[],staged=[],remove=[],replacements=[],metals=[],fabrics=[];
    const metal=new T.MeshStandardMaterial({map:maps.metal,normalMap:maps.metalNormal,roughnessMap:maps.metalRough,metalness:.35,roughness:.8,normalScale:new T.Vector2(.35,.35)});materials.push(metal);
    metals.push(metal);
    const own=g=>(geometries.push(g),g);
    function add(g,material,matrix,collision=true){
      const mesh=new T.InstancedMesh(own(g),material,1);mesh.setMatrixAt(0,matrix);mesh.userData.indices=[];mesh.userData.collision=collision;
      mesh.userData.realisticMarker=true;mesh.castShadow=collision;mesh.receiveShadow=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();staged.push(mesh);return mesh;
    }
    function ink(texture){prints.push(texture);const mat=new T.MeshStandardMaterial({map:texture,transparent:true,alphaTest:.1,roughness:.95,depthWrite:false,side:T.DoubleSide});materials.push(mat);return mat;}
    for(const batch of [...root.children]){
      const ids=batch.userData.indices;if(!batch.isInstancedMesh||!ids?.length)continue;
      const first=document.blocks[ids[0]],match=/^tr:(Start|Checkpoint|Finish)(Wide)?$/.exec(first.t),sign=/^tr:Sign/.test(first.t);
      if(!match&&!sign)continue;
      if(sign)remove.push(batch);
      else{
        const g=own(stripGateFrame(batch.geometry,match[1]));g.userData.collisionGeometry=own(stripGateFrame(batch.geometry.userData.collisionGeometry||batch.geometry,match[1]));
        replacements.push([batch,g]);
      }
      for(let i=0;i<batch.count;i++){
        const block=document.blocks[ids[i]],matrix=new T.Matrix4();batch.getMatrixAt(i,matrix);
        if(sign){
          const paint=metal.clone();metals.push(paint);paint.metalness=.15;paint.roughness=.9;
          paint.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>\n diffuseColor.rgb=vec3(0.04,0.055,0.065)*clamp(dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))/.12,.65,1.25);`);};
          paint.customProgramCacheKey=()=> 'marker-dark-painted-metal';materials.push(paint);
          const print=ink(printTexture(block.t,true,document.name));
          // Paired verge markers frame the lane. Keep all posts outside the
          // barriers and seat them on terrain rather than the old floating sign.
          for(const side of [-1,1]){
            const transform=matrix.clone().multiply(new T.Matrix4().makeTranslation(side*7.7,0,-9.35));
            const point=v(0,0,0).applyMatrix4(transform),floor=root.userData.terrain?.surface(point.x,point.z);
            if(floor)transform.elements[13]=floor.point.y;
            const post=add(signStructure(),metal,transform);post.userData.directionPost=true;
            add(signBoard(),paint,transform);
            for(const face of [-1,1]){
              const g=new T.PlaneGeometry(2.5,2.2);if(face<0)g.rotateY(Math.PI);g.translate(0,3.4,face*.112);add(g.toNonIndexed(),print,transform,false);
            }
          }
        }else{
          const width=block.widths?(block.widths[0]+block.widths[1])/2:match[2]?30:10,offset=match[2]?10:0,transform=matrix.clone().multiply(new T.Matrix4().makeTranslation(offset,0,0));
          const inverse=transform.clone().invert(),inside=width/2+.3;
          const bases=[-1,1].map(side=>Math.min(...[inside+.1,inside+1.2].flatMap(x=>[-.5,.5].map(z=>{
            const p=v(side*x,0,z).applyMatrix4(transform),floor=root.userData.terrain?.surface(p.x,p.z);if(floor)p.y=floor.point.y-.25;else p.y-=.25;return p.applyMatrix4(inverse).y;
          }))));
          const housing=add(gateStructure(width,bases),metal,transform);housing.userData.markerBases=bases;
          const number=match[1]==='Checkpoint'?String((block.checkpointOrder??0)+1).padStart(2,'0'):match[1]==='Finish'?'F':'S';
          const pylon=ink(pylonTexture(match[1],number));
          for(const side of [-1,1])for(const face of [-1,1]){
            const g=new T.PlaneGeometry(1.02,4.1);if(face<0)g.rotateY(Math.PI);g.translate(side*(inside+.65),2.5,face*.515);add(g.toNonIndexed(),pylon,transform,false);
          }
          const fabric=new T.MeshStandardMaterial({map:maps.cloth,normalMap:maps.clothNormal,roughnessMap:maps.clothRough,roughness:1,metalness:0,side:T.DoubleSide,normalScale:new T.Vector2(.25,.25),color:match[1]==='Finish'?0xffffff:match[1]==='Start'?0x5caa85:0xc5bdab});materials.push(fabric);
          fabrics.push(fabric);
          const cloth=clothPanel(width-.5);add(cloth,fabric,transform,false);
          const rearCloth=cloth.clone();rearCloth.scale(1,1,-1);rearCloth.computeVertexNormals();add(rearCloth,fabric,transform,false);
          const label=match[1]==='Checkpoint'?`CHECKPOINT ${String((block.checkpointOrder??0)+1).padStart(2,'0')}`:match[1].toUpperCase(),print=ink(printTexture(label,false,document.name));
          for(const side of [-1,1]){
            const g=cloth.clone(),p=g.attributes.position,uv=g.attributes.uv;
            for(let j=0;j<p.count;j++){p.setZ(j,side*(p.getZ(j)+.012));uv.setXY(j,side>0?uv.getX(j)*.265/(width-.5):1-uv.getX(j)*.265/(width-.5),uv.getY(j)*.265/1.16);}
            // Separate front/back labels avoid mirrored text through the fabric.
            const mat=print.clone();mat.side=side>0?T.FrontSide:T.BackSide;materials.push(mat);add(g,mat,transform,false);
          }
        }
      }
    }
    for(const [batch,g] of replacements)batch.geometry=g;
    for(const batch of remove){root.remove(batch);batch.dispose();}
    root.add(...staged);
    if(deferTextures){
      metal.color.setHex(0x596775);
      const apply=(list,map,normalMap,roughnessMap)=>{
        for(const m of list){Object.assign(m,{map,normalMap,roughnessMap});m.needsUpdate=true;}
      };
      const detail=async()=>{
        const t=await load();
        metal.color.setHex(0xffffff);
        apply(metals,t.metal,t.metalNormal,t.metalRough);
        apply(fabrics,t.cloth,t.clothNormal,t.clothRough);
      };
      root.userData.loadMarkerTextures=detail;
    }
    root.userData.driveMarkers={count:replacements.reduce((n,[b])=>n+b.count,0)+remove.reduce((n,b)=>n+b.count,0),dispose(){for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of prints)t.dispose();}};
  }};
}
