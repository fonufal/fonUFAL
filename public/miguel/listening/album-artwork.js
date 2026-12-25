/* Shared album artwork resolver for every Listening view. */
(function(root){
 "use strict";
 const assetBase=new URL("./",document.currentScript.src);
 const norm=s=>String(s??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/\s+/g," ");
 const valid=s=>/^\/cover\/[a-f0-9]{64}$/.test(s||"");
 const overrides=[
  {album:"a musica de paulinho da viola",artists:["teresa cristina","teresa cristina e grupo semente","teresa cristina & grupo semente"],year:2002,cover:"/cover/27d768ee6d127128ed47ea8a0863a258f4b740f95f14e9cf4878d87066a7a158"},
  {album:"mundano",artists:["arthur nogueira"],year:2009,url:new URL("covers/arthur-nogueira-mundano-2009.jpg",assetBase).href},
  {album:"mulheres de pericles",artists:["mulheres de pericles","various artists","diversos interpretes","pericles cavalcanti"],year:2012,url:"https://www.discografia.discosdobrasil.com.br/storage/capas/DI06450.jpg"},
  {album:"mulher cromaqui",artists:["catarina","catarina dee jah"],year:2013,url:"https://m.media-amazon.com/images/I/51z0gUdWfXL._UXNaN_FMjpg_QL85_.jpg"}
 ];
 function urls(a,base,additional=[]){
  const artist=norm(a.artist),album=norm(a.album),year=Number(a.year);
  const match=overrides.find(x=>x.album===album&&x.year===year&&x.artists.includes(artist));
  const native=base?[a.cover,...additional].filter(valid).map(p=>new URL(p,base).href):[];
  return [...new Set([...native,...(match?.url?[match.url]:match?.cover&&base?[new URL(match.cover,base).href]:[])])];
 }
 function mount(container,a,base,options={}){
  const candidates=urls(a,base,options.additional||[]);
  if(candidates.length)return root.MediaArtwork.mount(container,{type:"album",urls:candidates,width:options.width,height:options.height});
 }
 root.ListeningArtwork=Object.freeze({urls,mount,valid});
})(globalThis);
