export type Zoom={scale:number;x:number;y:number};
export const initialZoom:Zoom={scale:1,x:0,y:0};
export type Size={width:number;height:number};
export function clampZoom(z:Zoom,area:Size){
  const scale=Math.min(5,Math.max(1,z.scale)),maxX=area.width*(scale-1)/2,maxY=area.height*(scale-1)/2;
  return {scale,x:Math.min(maxX,Math.max(-maxX,z.x)),y:Math.min(maxY,Math.max(-maxY,z.y))};
}
export function pinchZoom(base:Zoom,area:Size,anchor:{x:number;y:number},current:{x:number;y:number},ratio:number){
  const scale=Math.max(1,Math.min(5,base.scale*ratio)),f=scale/base.scale;
  const cx=area.width/2,cy=area.height/2;
  return clampZoom({scale,x:current.x-cx-(anchor.x-cx-base.x)*f,y:current.y-cy-(anchor.y-cy-base.y)*f},area);
}
export function unzoom(z:Zoom,area:Size,x:number,y:number){
  return {x:area.width/2+(x-area.width/2-z.x)/z.scale,y:area.height/2+(y-area.height/2-z.y)/z.scale};
}
