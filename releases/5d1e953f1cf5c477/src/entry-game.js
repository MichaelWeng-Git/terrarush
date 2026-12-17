import {preloadModel} from './menu-model.js';
import {preloadDrive} from './drive-preload.js';

// Keep the login animation on screen while preparing the existing game
// document. Only the game's local static template and styles are used.
export async function prepareMenu(url){
 // Start the largest scripts in parallel with the menu and styles.
 for(const path of ['../vendor/three/three.module.js','./menu-view.js','./play.js','./play-boot.js','./track-card-input.js']){
  const preload=document.createElement('link');
  preload.rel='modulepreload';preload.href=import.meta.resolve?.(path)??new URL(path,import.meta.url).href;
  document.head.append(preload);
 }
 void preloadModel(url);
 preloadDrive(url);
 // modulepreload alone need not fetch nested imports. Load the stateless
 // modules now, leaving WebGL and all DOM bindings to the mounted game.
 void Promise.allSettled([
  import('./car-visual.js'),import('./layout-runtime.js'),import('./accounts.js'),
  import('./drive-world.js'),import('./drive-terrain.js'),import('./drive-environment.js'),
  import('./menu-geometry.js'),import('./drive-markers.js'),import('./drive-race.js'),
  import('./drive-effects.js')
 ]);
 const response=await fetch(url,{mode:'same-origin',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw new Error('Could not load the game menu.');
 const template=new DOMParser().parseFromString(await response.text(),'text/html');
 if(!template.querySelector('body[data-phase="menu"] #track-preview #game'))throw new Error('Invalid game template.');
 template.body.querySelectorAll('script,noscript').forEach(node=>node.remove());
 const styles=['play.css','accounts.css'].map(name=>{
  const link=document.createElement('link');
  link.rel='stylesheet';link.href=new URL('./'+name,import.meta.url).href;
  link.media='not all';
  return link;
 });
 await Promise.all(styles.map(link=>new Promise((resolve,reject)=>{
  link.onload=resolve;link.onerror=reject;
  document.head.append(link);
 })));
 return ()=>{
  history.replaceState(null,'',url);
  document.getElementById('entry-theme').remove();
  for(const link of styles)link.media='all';
  document.body=document.adoptNode(template.body);
  return import('./play-boot.js');
 };
}
