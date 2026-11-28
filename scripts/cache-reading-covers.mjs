import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
const root=resolve('dist/miguel/reading');
const books=JSON.parse(await readFile(resolve(root,'books.json'),'utf8'));
function jpegDimensions(buf){
  if(buf.length<4||buf[0]!==255||buf[1]!==216||buf.at(-2)!==255||buf.at(-1)!==217)throw Error('Not a complete JPEG');
  for(let i=2;i<buf.length-8;){
    if(buf[i++]!==255)throw Error('Invalid JPEG marker');
    while(buf[i]===255)i++;
    const marker=buf[i++];
    if(marker===218||marker===217)break;
    if(marker===1||(marker>=208&&marker<=215))continue;
    const len=buf.readUInt16BE(i);
    if(len<2||i+len>buf.length)throw Error('Invalid JPEG segment');
    if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){
      if(len<8)throw Error('Invalid JPEG frame');
      return {height:buf.readUInt16BE(i+3),width:buf.readUInt16BE(i+5)};
    }
    i+=len;
  }
  throw Error('JPEG dimensions missing');
}
for(const book of books){
  const cover=book.cover;
  if(!cover?.local)continue;
  if(!/^covers\/[a-z0-9-]+\.jpg$/.test(cover.local)||!/^https:\/\//.test(cover.src))throw Error('Invalid cover paths for '+book.id);
  const dest=resolve(root,cover.local);
  let data,dimensions,lastError;
  for(let attempt=0;attempt<3;attempt++){
    try{
      const response=await fetch(cover.src,{signal:AbortSignal.timeout(25000),headers:{'User-Agent':'fonUFAL reading journal cover cache','Accept':'image/jpeg,image/*'}});
      if(!response.ok)throw Error('HTTP '+response.status);
      const bytes=Buffer.from(await response.arrayBuffer());
      if(bytes.length<1024||bytes.length>5000000)throw Error('Unexpected file size');
      const d=jpegDimensions(bytes);
      if(d.width<120||d.height<180||d.height<=d.width)throw Error('Invalid portrait dimensions');
      data=bytes;dimensions=d;break;
    }catch(error){lastError=error;}
  }
  if(!data)throw Error('Cover download failed for '+book.id+': '+lastError);
  await mkdir(dirname(dest),{recursive:true});await writeFile(dest,data);
  console.log('Verified local cover: '+book.id+' '+dimensions.width+'x'+dimensions.height+' ('+data.length+' bytes)');
}
