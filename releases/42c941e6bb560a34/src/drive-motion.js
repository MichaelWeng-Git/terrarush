import * as THREE from '../vendor/three/three.module.js';

// Size the race once per viewport. A second, lower-resolution pass would
// resample the car and the course twice on high-density displays.
export function racePixelRatio(width,height,dpr,desert=false){
  const pixels=desert?2048*1536:2560*1440;
  return Math.min(dpr,2,Math.sqrt(pixels/(width*height)));
}

// A sparse layer of short air trails only at the sides of the driving view.
// Project each strip from its distance in metres. Advance by actual travel,
// so a constant speed keeps producing motion after the lens has settled.
// One draw, with no scene capture, blur or dependence on the frame rate.
export class DriveAirflow {
  constructor(){
    const strips=new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry());
    const count=96,seed=new Float32Array(count*4);
    for(let i=0;i<count;i++){
      const side=i%2===0?1:-1;
      seed.set([side*(4.1+(i*.4142%1)*2.7),i*.61803%1,i*.75488%1,i*.381%1],4*i);
    }
    strips.setAttribute('seed',new THREE.InstancedBufferAttribute(seed,4));
    strips.instanceCount=count;
    this.uniforms={travel:{value:0},strength:{value:0},speed:{value:0},aspect:{value:1}};
    const material=new THREE.ShaderMaterial({
      uniforms:this.uniforms,transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
      vertexShader:`
        attribute vec4 seed;
        uniform float travel,strength,speed,aspect;
        varying float fade;
        varying vec2 coord;
        void main(){
          float z=mod(seed.z*48.-travel,48.);
          float depth=max(1.,z+(1.-uv.x)*speed*(.013+.025*seed.w));
          vec2 edge=vec2(sign(seed.x),1.72*(seed.y-.5));
          vec2 horizon=vec2(0.,.105*projectionMatrix[1][1]);
          vec2 p=mix(horizon,edge,abs(seed.x)/depth);
          vec2 normal=normalize(vec2(horizon.y-edge.y,edge.x*aspect));
          coord=uv*2.-1.;
          p+=normal*coord.y*(.002+.003*seed.w)/vec2(aspect,1.);
          fade=strength*(.09+.14*seed.w)*smoothstep(.48,.82,abs(p.x));
          gl_Position=vec4(p,0.,1.);
        }`,
      fragmentShader:`
        varying float fade;
        varying vec2 coord;
        void main(){
          float taper=max(0.,1.-dot(coord,coord));
          gl_FragColor=vec4(.88,.95,1.,fade*taper*taper);
        }`
    });
    this.mesh=new THREE.Mesh(strips,material);
    this.mesh.frustumCulled=false;this.mesh.renderOrder=10;this.mesh.visible=false;
  }
  update(camera,pose,dt,blend){
    const u=this.uniforms;
    const speed=blend&&pose.forwardSpeed>0?Math.hypot(pose.vel.x,pose.vel.z):0;
    u.strength.value=blend*THREE.MathUtils.smoothstep(speed,20,58);
    this.mesh.visible=u.strength.value>0;
    if(!this.mesh.visible)return;
    u.travel.value=(u.travel.value+speed*Math.min(dt,.25))%48;
    u.speed.value=speed;u.aspect.value=camera.aspect;
  }
  dispose(){this.mesh.removeFromParent();this.mesh.geometry.dispose();this.mesh.material.dispose();}
}

// A short exposure from actual world translation. No frame history, radial
// streaks, camera shake, or velocity amplification. Nearby scenery produces
// more image motion than distant scenery; the car and HTML HUD stay sharp.
export const MOTION_SHUTTER=1/100;
// A gentle exposure ramp, rather than reaching full streaking around 100 km/h.
export const motionAmount=speed=>.6*THREE.MathUtils.smoothstep(speed,8,50);
export function exposureMatrix(camera,velocity,out=new THREE.Matrix4()){
  const prior=camera.matrixWorld.clone();
  prior.elements[12]-=velocity.x*MOTION_SHUTTER;
  prior.elements[13]-=velocity.y*MOTION_SHUTTER;
  prior.elements[14]-=velocity.z*MOTION_SHUTTER;
  return out.multiplyMatrices(camera.projectionMatrix,prior.invert());
}

export class DriveMotion {
  constructor(renderer,allowMotion=true){
    this.renderer=renderer;
    this.supported=allowMotion&&renderer.capabilities.isWebGL2&&renderer.extensions.has('EXT_color_buffer_float');
    if(!this.supported)return;
    this.size=new THREE.Vector2();this.bounds=new THREE.Box3();this.point=new THREE.Vector3();
    this.target=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:true});
    this.target.samples=Math.min(2,renderer.capabilities.maxSamples);
    this.target.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
    this.uniforms={
      colorFrame:{value:this.target.texture},depthFrame:{value:this.target.depthTexture},
      invViewProjection:{value:new THREE.Matrix4()},priorViewProjection:{value:new THREE.Matrix4()},
      resolution:{value:new THREE.Vector2()},carMin:{value:new THREE.Vector2()},carMax:{value:new THREE.Vector2()},
      amount:{value:0},nearPlane:{value:.15},farPlane:{value:10000},hdrBackground:{value:0},
    };
    this.material=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,uniforms:this.uniforms,
      vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}`,
      fragmentShader:`
        uniform sampler2D colorFrame,depthFrame;
        uniform mat4 invViewProjection,priorViewProjection;
        uniform vec2 resolution,carMin,carMax;
        uniform float amount,nearPlane,farPlane,hdrBackground;
        varying vec2 vUv;
        float viewDepth(float d){return nearPlane*farPlane/(farPlane-d*(farPlane-nearPlane));}
        float carMask(vec2 uv){
          vec2 outside=max(max(carMin-uv,uv-carMax),vec2(0.0));
          return smoothstep(0.0,0.035,length(outside));
        }
        void main(){
          vec4 base=texture2D(colorFrame,vUv);float depth=texture2D(depthFrame,vUv).x;
          gl_FragColor=base;
          if(amount>0.0){
            vec4 world=invViewProjection*vec4(vUv*2.0-1.0,depth*2.0-1.0,1.0);
            world/=world.w;vec4 prior=priorViewProjection*world;
            vec2 motion=prior.xy/max(prior.w,0.001)*0.5+0.5-vUv;
            float peripheral=smoothstep(0.15,0.65,length((vUv-0.5)*vec2(1.25,1.0)));
            motion*=amount*peripheral*carMask(vUv)*step(depth,0.99998)*step(0.0,prior.w);
            float pixels=length(motion*resolution);
            motion*=min(1.0,18.0/max(pixels,0.001));
            vec4 total=base;float weights=1.0,z=viewDepth(depth);
            if(pixels>.5)for(int i=1;i<=6;i++){
              float t=float(i)/6.0;vec2 uv=clamp(vUv+motion*t,vec2(0.001),vec2(0.999));
              float sampleZ=viewDepth(texture2D(depthFrame,uv).x);
              // Do not smear a foreground wall, wheel or sky over another surface.
              float weight=(1.0-t*0.45)*(1.0-smoothstep(0.035,0.16,abs(sampleZ-z)/max(z,0.1)))*carMask(uv);
              total+=texture2D(colorFrame,uv)*weight;weights+=weight;
            }
            gl_FragColor=total/weights;
          }
          // HDR skies need tone mapping in the final pass, just like the world.
          // Flat-color backgrounds retain their previous treatment.
          if(depth<0.9999999||hdrBackground>0.5){
            #include <tonemapping_fragment>
          }
          #include <colorspace_fragment>
        }`,
    });
    this.scene=new THREE.Scene();this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2),this.material));
    this.camera=new THREE.Camera();
    renderer.compile(this.scene,this.camera);
  }
  // Compile the same shader variants the first full-detail race frame uses.
  // Restore the previous target synchronously so the menu can keep rendering.
  compile(scene,camera,enabled){
    const renderer=this.renderer;
    if(!this.supported||!enabled)return renderer.compileAsync(scene,camera);
    const previous=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(this.target);
      return renderer.compileAsync(scene,camera);
    }finally{renderer.setRenderTarget(previous);}
  }
  render(scene,camera,pose,carObject,enabled,moving=true){
    const renderer=this.renderer;
    // Keep a single color space from grid to finish. Switching render targets
    // at speed thresholds or the gate recompiled the entire scene mid-race.
    if(!this.supported||!enabled||!pose){renderer.render(scene,camera);return;}
    renderer.getDrawingBufferSize(this.size);
    if(this.target.width!==this.size.x||this.target.height!==this.size.y)this.target.setSize(this.size.x,this.size.y);
    camera.updateMatrixWorld();
    this.uniforms.resolution.value.copy(this.size);
    this.uniforms.nearPlane.value=camera.near;this.uniforms.farPlane.value=camera.far;
    this.uniforms.hdrBackground.value=scene.userData?.raceSky||(scene.background?.isTexture&&scene.background.colorSpace===THREE.LinearSRGBColorSpace)?1:0;
    this.uniforms.amount.value=moving?motionAmount(pose.vel.length()):0;
    if(this.uniforms.amount.value>0){
      this.uniforms.invViewProjection.value.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
      exposureMatrix(camera,pose.vel,this.uniforms.priorViewProjection.value);
      // Protect the actual projected car bounds, including turns and suspension.
      carObject.updateMatrixWorld(true);this.bounds.setFromObject(carObject);
      const lo=this.uniforms.carMin.value.set(1,1),hi=this.uniforms.carMax.value.set(0,0);
      for(let i=0;i<8;i++){
        this.point.set(i&1?this.bounds.max.x:this.bounds.min.x,i&2?this.bounds.max.y:this.bounds.min.y,i&4?this.bounds.max.z:this.bounds.min.z).project(camera);
        lo.x=Math.min(lo.x,this.point.x*.5+.5);lo.y=Math.min(lo.y,this.point.y*.5+.5);
        hi.x=Math.max(hi.x,this.point.x*.5+.5);hi.y=Math.max(hi.y,this.point.y*.5+.5);
      }
      lo.addScalar(-.012);hi.addScalar(.012);
    }
    renderer.setRenderTarget(this.target);renderer.render(scene,camera);
    renderer.setRenderTarget(null);renderer.render(this.scene,this.camera);
  }
}
