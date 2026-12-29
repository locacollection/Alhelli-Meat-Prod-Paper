import {useRef,useState} from "react";
import {ActivityIndicator,Alert,Image,Modal,Pressable,StyleSheet,Text,View} from "react-native";
import {SafeAreaProvider,SafeAreaView} from "react-native-safe-area-context";
import {Ionicons} from "@expo/vector-icons";
import type {ImagePickerAsset as Photo} from "expo-image-picker";
import {manipulateAsync,SaveFormat,type Action} from "expo-image-manipulator";
import {adjust,fit,grip,pixels,type Frame,type Grip} from "../lib/crop-frame";

type Props = {photos:Photo[]; cancel:()=>void; scan:(photos:Photo[],deep:boolean)=>void};
const full = ({width,height}:Photo) => ({x:0,y:0,width,height});

export function SheetEditor({photos,cancel,scan}:Props) {
  const [index,setIndex]=useState(0);
  const [photo,setPhoto]=useState(photos[0]);
  const [rect,setRect]=useState(()=>full(photo));
  const [area,setArea]=useState({width:0,height:0});
  const [busy,setBusy]=useState(false);
  const [deep,setDeep]=useState(false);
  const lock=useRef(false);
  const prepared=useRef<Photo[]>([]);
  const drag=useRef<{rect:Frame;handle:Grip;x:number;y:number}|null>(null);
  const frame=fit(photo,area);
  const scale=frame.width/photo.width;
  const x=frame.x+rect.x*scale, y=frame.y+rect.y*scale;
  const w=rect.width*scale, h=rect.height*scale;
  const crop=pixels(rect,photo);
  const last=index===photos.length-1;
  const close=()=>{if(!lock.current) cancel()};
  async function apply(action:"rotate"|"next"|"all") {
    if(lock.current) return;
    lock.current=true;
    setBusy(true);
    try {
      const actions:Action[]=action==="rotate" ? [{rotate:90}] :
        crop.width===photo.width && crop.height===photo.height ? [] : [{crop}];
      const result=actions.length ? {...photo,...await manipulateAsync(photo.uri,actions,{format:SaveFormat.JPEG,compress:1}),exif:undefined} : photo;
      if(action==="rotate") {
        setPhoto(result);
        setRect({x:photo.height-rect.y-rect.height,y:rect.x,width:rect.height,height:rect.width});
        return;
      }
      prepared.current[index]=result;
      if(last || action==="all") scan([...prepared.current,...photos.slice(index+1)],deep);
      else {
        setIndex(index+1);
        setPhoto(photos[index+1]);
        setRect(full(photos[index+1]));
      }
    } catch {
      Alert.alert("Photo could not be prepared","Reset the frame and try again.");
    } finally {lock.current=false;setBusy(false)}
  }
  return <Modal visible animationType="slide" onRequestClose={close}>
    <SafeAreaProvider style={s.screen}><SafeAreaView style={s.screen}>
      <View style={s.row}>
        <Text style={[s.title,{flex:1}]}>Sheet {index+1} / {photos.length}</Text>
        <Pressable onPress={close} accessibilityLabel="Cancel photos" hitSlop={12}><Ionicons name="close" color="white" size={26}/></Pressable>
      </View>
      <View style={{flex:1,margin:4}} onLayout={({nativeEvent:{layout}})=>setArea(layout)}
        onStartShouldSetResponder={()=>!busy && scale>0}
        onResponderGrant={({nativeEvent:e})=>{
          drag.current={rect,handle:grip({x,y,width:w,height:h},e.locationX,e.locationY),x:e.pageX,y:e.pageY};
        }}
        onResponderMove={({nativeEvent:e})=>{
          const d=drag.current;
          if(d && scale>0) setRect(adjust(d.rect,photo,d.handle,(e.pageX-d.x)/scale,(e.pageY-d.y)/scale,Math.max(80,54/scale)));
        }}
        onResponderRelease={()=>{drag.current=null}} onResponderTerminate={()=>{drag.current=null}}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image source={{uri:photo.uri}} resizeMode="contain" style={StyleSheet.absoluteFill}/>
          <View style={[s.dim,{top:0,height:y}]}/><View style={[s.dim,{top:y+h,bottom:0}]}/>
          <View style={[s.dim,{top:y,height:h,width:x}]}/><View style={[s.dim,{top:y,height:h,left:x+w}]}/>
          <View style={{position:"absolute",left:x,top:y,width:w,height:h,borderColor:"#53f1c2",borderWidth:2}}>
            {[1,2].map(i=><View key={i} style={[s.rule,{left:i*w/3,width:1,height:"100%"}]}/>)}
            {[1,2].map(i=><View key={i} style={[s.rule,{top:i*h/3,height:1,width:"100%"}]}/>)}
          </View>
          {[0,1].flatMap(i=>[0,1].map(j=><View key={i+"-"+j} style={[s.handle,{left:x+w*i-8,top:y+h*j-8}]}/>))}
        </View>
      </View>
      <Text style={s.note}>Drag edges or corners · Move inside</Text>
      <Text style={s.note}>{crop.width} × {crop.height} px</Text>
      <View style={[s.row,{paddingVertical:4}]}>
        {([false,true] as const).map(value=><Pressable key={String(value)} disabled={busy}
          accessibilityRole="radio" accessibilityState={{checked:deep===value}}
          style={[s.mode,deep===value && s.modeActive]} onPress={()=>setDeep(value)}>
          <Text style={s.label}>{value?"Deep scan (slower)":"Fast scan"}</Text>
        </Pressable>)}
      </View>
      <View style={s.row}>
        <Pressable disabled={busy} style={s.tool} onPress={()=>{setPhoto(photos[index]);setRect(full(photos[index]))}}><Text style={s.label}>Reset</Text></Pressable>
        <Pressable disabled={busy} style={s.tool} onPress={()=>void apply("rotate")}><Ionicons name="refresh" size={18} color="white"/><Text style={s.label}>Rotate</Text></Pressable>
        <Pressable disabled={busy} style={[s.tool,{backgroundColor:"#087b67"}]} onPress={()=>void apply("next")}>{busy?<ActivityIndicator color="white"/>:<Text style={s.label}>{last?"Scan":"Next"}</Text>}</Pressable>
      </View>
      {!last && <Pressable disabled={busy} style={s.skip} onPress={()=>void apply("all")}><Text style={s.label}>Apply & scan remaining photos as is</Text></Pressable>}
    </SafeAreaView></SafeAreaProvider>
  </Modal>;
}
const s=StyleSheet.create({
  screen:{flex:1,backgroundColor:"#0c1727"},row:{flexDirection:"row",alignItems:"center",padding:14,gap:8},
  title:{color:"white",fontWeight:"800",fontSize:19},note:{color:"#cad9ec",textAlign:"center",fontSize:13,marginTop:5},
  dim:{position:"absolute",left:0,right:0,backgroundColor:"#06101ba6"},
  rule:{position:"absolute",backgroundColor:"#ffffff80"},
  handle:{position:"absolute",borderRadius:8,width:16,height:16,backgroundColor:"white",borderColor:"#087b67",borderWidth:2},
  tool:{flex:1,flexDirection:"row",gap:5,alignItems:"center",justifyContent:"center",backgroundColor:"#243750",borderRadius:12,minHeight:48},
  mode:{flex:1,minHeight:40,borderRadius:10,alignItems:"center",justifyContent:"center",backgroundColor:"#243750"},modeActive:{backgroundColor:"#087b67"},
  label:{color:"white",fontSize:14,fontWeight:"700"},skip:{minHeight:48,alignItems:"center",justifyContent:"center"}
});
