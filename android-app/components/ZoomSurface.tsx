import {useRef,useState,type ReactNode} from "react";
import {View,StyleSheet,Pressable,Text,type GestureResponderEvent} from "react-native";
import {initialZoom,clampZoom,pinchZoom,unzoom,type Zoom} from "../lib/zoom-frame";

type Props={children:ReactNode;enabled?:boolean;onTap?:(x:number,y:number)=>void;onLayout?:(size:{width:number;height:number})=>void};
export function ZoomSurface({children,enabled=true,onTap,onLayout}:Props){
  const [area,setArea]=useState({width:0,height:0});
  const [zoom,draw]=useState(initialZoom);
  const live=useRef(initialZoom);
  const gesture=useRef<{base:Zoom;x:number;y:number;n:number;d:number;ox:number;oy:number;moved:boolean}|null>(null);
  function apply(next:Zoom){live.current=next;draw(next);}
  function read(event:GestureResponderEvent){
    const touches=event.nativeEvent.touches;
    const first=touches[0]??event.nativeEvent,second=touches[1];
    return {n:touches.length||1,x:second?(first.pageX+second.pageX)/2:first.pageX,
      y:second?(first.pageY+second.pageY)/2:first.pageY,d:second?Math.hypot(first.pageX-second.pageX,first.pageY-second.pageY):1};
  }
  return <View style={StyleSheet.absoluteFill} onLayout={e=>{const {width,height}=e.nativeEvent.layout;
    setArea({width,height});onLayout?.({width,height});apply(initialZoom);}}>
    <View style={StyleSheet.absoluteFill} pointerEvents={enabled?"auto":"none"}
      onStartShouldSetResponder={()=>enabled}
      onMoveShouldSetResponder={()=>enabled}
      onResponderGrant={e=>{
        const p=read(e),t=e.nativeEvent;
        gesture.current={...p,base:live.current,ox:t.pageX-t.locationX,oy:t.pageY-t.locationY,moved:p.n>1};
      }}
      onResponderMove={e=>{
        const g=gesture.current;if(!g)return;
        const p=read(e);
        if(g.n!==p.n){gesture.current={...g,...p,base:live.current,moved:true};return;}
        if(Math.hypot(p.x-g.x,p.y-g.y)>6)g.moved=true;
        if(p.n>1){
          g.moved=true;
          apply(pinchZoom(g.base,area,{x:g.x-g.ox,y:g.y-g.oy},{x:p.x-g.ox,y:p.y-g.oy},p.d/Math.max(1,g.d)));
        }else if(live.current.scale>1){apply(clampZoom({...g.base,x:g.base.x+p.x-g.x,y:g.base.y+p.y-g.y},area));}
      }}
      onResponderRelease={e=>{
        const g=gesture.current;gesture.current=null;
        if(g && !g.moved && g.n===1){const p=unzoom(live.current,area,e.nativeEvent.pageX-g.ox,e.nativeEvent.pageY-g.oy);onTap?.(p.x,p.y);}
      }}
      onResponderTerminate={()=>{gesture.current=null}}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill,{transform:[{translateX:zoom.x},{translateY:zoom.y},{scale:zoom.scale}]}]}>
        {children}
      </View>
    </View>
    {enabled && <View style={{position:"absolute",top:7,right:7,flexDirection:"row",gap:4}}>
      {[["−",()=>apply(clampZoom({...live.current,scale:live.current.scale-.5},area))],
        [zoom.scale.toFixed(1)+"×",()=>apply(initialZoom)],
        ["+",()=>apply(clampZoom({...live.current,scale:live.current.scale+.5},area))]].map(([text,action],i)=>
          <Pressable key={i} accessibilityRole="button" accessibilityLabel={["Zoom out","Reset zoom","Zoom in"][i]}
            onPress={action as ()=>void} style={{backgroundColor:"#142336dd",minWidth:36,minHeight:36,borderRadius:8,alignItems:"center",justifyContent:"center"}}>
            <Text style={{color:"white",fontSize:14,fontWeight:"700"}}>{text as string}</Text>
          </Pressable>)}
    </View>}
  </View>;
}
