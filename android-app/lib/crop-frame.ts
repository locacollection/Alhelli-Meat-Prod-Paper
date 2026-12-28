export type Size = {width:number; height:number};
export type Frame = Size & {x:number; y:number};
export type Grip = {horizontal:number; vertical:number};

export function fit(photo:Size, area:Size):Frame {
  const scale = Math.min(area.width/photo.width, area.height/photo.height);
  const width = photo.width*scale, height = photo.height*scale;
  return {x:(area.width-width)/2, y:(area.height-height)/2, width, height};
}
const clamp = (n:number, low:number, high:number) => Math.max(low,Math.min(n,high));

export function grip(rect:Frame, x:number, y:number):Grip {
  function edge(delta:number, size:number) {
    const zone = Math.min(25, size/3);
    return delta <= zone ? -1 : delta >= size-zone ? 1 : 0;
  }
  return {horizontal:edge(x-rect.x,rect.width),vertical:edge(y-rect.y,rect.height)};
}

// Work from the initial touch, never the last move. Reversing after a
// boundary hit cannot accumulate drift or invert the rectangle.
export function adjust(rect:Frame, photo:Size, handle:Grip, dx:number, dy:number, minimum:number):Frame {
  const move = !handle.horizontal && !handle.vertical;
  function axis(start:number,length:number,limit:number,side:number,delta:number) {
    const min = Math.min(minimum,length);
    if(move) return [clamp(start+delta,0,limit-length),length];
    if(side<0) {
      const next=clamp(start+delta,0,start+length-min);
      return [next,start+length-next];
    }
    return [start,side>0 ? clamp(length+delta,min,limit-start) : length];
  }
  const [x,width]=axis(rect.x,rect.width,photo.width,handle.horizontal,dx);
  const [y,height]=axis(rect.y,rect.height,photo.height,handle.vertical,dy);
  return {x,y,width,height};
}
export function pixels(rect:Frame,photo:Size) {
  const originX=clamp(Math.round(rect.x),0,photo.width-1);
  const originY=clamp(Math.round(rect.y),0,photo.height-1);
  return {originX,originY,width:clamp(Math.round(rect.x+rect.width)-originX,1,photo.width-originX),
    height:clamp(Math.round(rect.y+rect.height)-originY,1,photo.height-originY)};
}
