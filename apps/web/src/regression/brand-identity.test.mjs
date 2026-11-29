import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
// Flat mark uses only absolute M/L/H/V/Z commands. Measure actual path geometry,
// not the coordinates of the retired turquoise logo.
function bounds(path){
 const tokens=path.match(/[A-Za-z]|-?\d+(?:\.\d+)?/g)??[];
 let i=0,x=0,y=0,startX=0,startY=0,cmd='';
 const xs=[],ys=[];
 while(i<tokens.length){
  if(/^[A-Za-z]$/.test(tokens[i]))cmd=tokens[i++];
  if(cmd==='M'||cmd==='L'){x=Number(tokens[i++]);y=Number(tokens[i++]);if(cmd==='M'){startX=x;startY=y;cmd='L';}}
  else if(cmd==='H')x=Number(tokens[i++]);
  else if(cmd==='V')y=Number(tokens[i++]);
  else if(cmd==='Z'){x=startX;y=startY;cmd='';}
  else throw new Error('Unsupported path command: '+cmd);
  assert.ok(Number.isFinite(x)&&Number.isFinite(y));xs.push(x);ys.push(y);
 }
 return {minX:Math.min(...xs),maxX:Math.max(...xs),minY:Math.min(...ys),maxY:Math.max(...ys)};
}
const groupPaths=(asset,id)=>[...(asset.match(new RegExp('<g id="'+id+'"[^>]*>([\\s\\S]*?)</g>'))?.[1]??'').matchAll(/<path[^>]* d="([^"]+)"/g)].map(m=>m[1]);
test('CYRIS uses one orange initial C and four remaining glyphs; favicon shares the mark',()=>{
 const asset=read('../../public/brand/cyris.svg'),icon=read('../app/icon.svg'),brand=read('../components/layout/Brand.tsx');
 const signal=groupPaths(asset,'signal'),letters=groupPaths(asset,'letters');
 assert.equal(signal.length,1);assert.equal(letters.length,4);
 assert.match(asset,/aria-label="CYRIS"/);assert.match(asset,/#e15c19/);assert.match(icon,/#e15c19/);
 assert.ok(icon.includes('d="'+signal[0]+'"'));
 assert.match(brand,/0 0 38 32/);assert.match(brand,/0 0 126 32/);
 assert.match(brand,/cyris\.svg\?v=4#signal/);assert.match(brand,/cyris\.svg\?v=4#letters/);
});
test('flat wordmark has positive optical gap, non-overlapping glyphs and sufficient viewBox margins',()=>{
 const asset=read('../../public/brand/cyris.svg');
 const [width,height]=(asset.match(/viewBox="0 0 (\d+) (\d+)"/)??[]).slice(1).map(Number);
 const all=[...groupPaths(asset,'signal'),...groupPaths(asset,'letters')].map(bounds);
 assert.equal(all.length,5);
 assert.ok(all[1].minX-all[0].maxX>=4&&all[1].minX-all[0].maxX<=7);
 for(let i=1;i<all.length;i++)assert.ok(all[i].minX>all[i-1].maxX);
 for(const box of all)assert.ok(box.minX>=1&&box.maxX<=width-4&&box.minY>=2&&box.maxY<=height-2);
});
