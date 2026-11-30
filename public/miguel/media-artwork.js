/* Shared renderer: sources remain owned by the existing domain-specific resolvers. */
(function(root){
 "use strict";
 const types=Object.freeze({movie:[2,3],show:[2,3],episode:[2,3],album:[1,1],track:[1,1],book:null,place:null});
 function mount(container,{type,urls=[],alt="",loading="lazy",width,height,onFailure}={}){
  if(!Object.hasOwn(types,type))throw new TypeError("Unknown artwork type: "+type);
  const doc=container.ownerDocument;
  const candidates=[...new Set(urls.flatMap(raw=>{
   if(typeof raw!=="string"||!raw.trim())return [];
   try{const u=new URL(raw,doc.baseURI);const base=new URL(doc.baseURI);const local=u.protocol==="http:"&&u.origin===base.origin&&["localhost","127.0.0.1","[::1]"].includes(u.hostname);return (u.protocol==="https:"||local)&&!u.username&&!u.password?[u.href]:[]}catch{return []}
  }))];
  if(!candidates.length){onFailure?.();return null}
  const img=doc.createElement("img");
  img.alt=alt;img.loading=loading;img.decoding="async";
  if(width&&height){img.width=width;img.height=height}
  else if(types[type]){img.width=types[type][0]*100;img.height=types[type][1]*100}
  img.dataset.artworkType=type;
  let i=0;
  img.addEventListener("error",()=>{if(++i<candidates.length)img.src=candidates[i];else{img.remove();onFailure?.()}});
  container.append(img);img.src=candidates[0];return img;
 }
 root.MediaArtwork=Object.freeze({mount});
 if(typeof module!=="undefined"&&module.exports)module.exports=root.MediaArtwork;
})(globalThis);
