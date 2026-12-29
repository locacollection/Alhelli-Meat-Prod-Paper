import {useEffect,useRef,useState} from "react";
import {CameraView} from "expo-camera";
import {ActivityIndicator,Modal,Pressable,StyleSheet,Text,View} from "react-native";
import {SafeAreaProvider,SafeAreaView} from "react-native-safe-area-context";
import {Ionicons} from "@expo/vector-icons";
import {File} from "expo-file-system";
import type {ImagePickerAsset} from "expo-image-picker";
import {assessPhoto} from "../lib/vision-photo";

export function GuidedCamera({cancel,accept}:{cancel:()=>void;accept:(photo:ImagePickerAsset)=>void}){
  const cam=useRef<CameraView>(null),lock=useRef(false),mounted=useRef(true);
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false);
  const [torch,setTorch]=useState(false),[status,setStatus]=useState("Frame the entire sheet");
  const [warning,setWarning]=useState(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;}},[]);
  useEffect(()=>{
    if(!ready)return;
    let active=true;
    async function sample(){
      if(lock.current || !cam.current || !active)return;
      lock.current=true;setBusy(true);
      try{
        const p=await cam.current.takePictureAsync({quality:.35,shutterSound:false});
        if(p){
          try{
            const quality=await assessPhoto(p.uri,p.width,p.height);
            if(active && mounted.current){
              setWarning(!!quality.flags.length);
              setStatus(quality.flags[0] || (quality.stickers?"Looks clear · check all edges":"Keep stickers large and inside frame"));
            }
          }finally{try{new File(p.uri).delete();}catch{}}
        }
      }catch{if(active && mounted.current)setStatus("Keep the sheet steady and well lit");}
      finally{lock.current=false;if(active && mounted.current)setBusy(false);}
    }
    const timer=setInterval(()=>void sample(),2800);
    return()=>{active=false;clearInterval(timer)};
  },[ready]);
  async function capture(){
    if(lock.current || !cam.current || !ready)return;
    lock.current=true;setBusy(true);
    try{
      const p=await cam.current.takePictureAsync({quality:1,exif:true,shutterSound:false});
      if(p && mounted.current)accept({uri:p.uri,width:p.width,height:p.height,exif:p.exif});
      else if(p)try{new File(p.uri).delete();}catch{}
    }catch{if(mounted.current){setWarning(true);setStatus("Capture failed · try again");}}
    finally{lock.current=false;if(mounted.current)setBusy(false);}
  }
  return <Modal visible animationType="slide" onRequestClose={cancel}>
    <SafeAreaProvider><SafeAreaView style={s.screen}>
      <View style={s.header}>
        <Text style={s.title}>Capture sheet</Text>
        <Pressable accessibilityLabel="Torch" onPress={()=>setTorch(!torch)} style={s.icon}><Ionicons name={torch?"flash":"flash-off"} color="white" size={23}/></Pressable>
        <Pressable accessibilityLabel="Close camera" onPress={cancel} style={s.icon}><Ionicons name="close" color="white" size={26}/></Pressable>
      </View>
      <View style={s.preview}>
        <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" enableTorch={torch}
          onCameraReady={()=>setReady(true)} onMountError={()=>{setReady(false);setWarning(true);setStatus("Camera unavailable");}}/>
        <View pointerEvents="none" style={[s.frame,{borderColor:warning?"#FFD052":"#42E5A1"}]}/>
        <View pointerEvents="none" style={s.guide}>
          <Ionicons name={warning?"alert-circle":"scan-outline"} color={warning?"#FFD052":"#42E5A1"} size={21}/>
          <Text style={s.copy}>{status}</Text>
        </View>
      </View>
      <View style={s.footer}>
        <Pressable accessibilityLabel="Capture sheet photograph" disabled={!ready || busy} onPress={()=>void capture()}
          style={[s.shutter,{opacity:ready && !busy?1:.6}]}>
          {busy?<ActivityIndicator color="#0d1a29"/>:<Ionicons name="camera" size={29} color="#0d1a29"/>}
        </Pressable>
      </View>
    </SafeAreaView></SafeAreaProvider>
  </Modal>;
}
const s=StyleSheet.create({
  screen:{flex:1,backgroundColor:"#0c1727"},header:{flexDirection:"row",alignItems:"center",padding:14,gap:8},
  title:{fontSize:19,fontWeight:"800",color:"white",flex:1},icon:{width:44,height:44,alignItems:"center",justifyContent:"center"},
  preview:{flex:1,overflow:"hidden"},frame:{position:"absolute",left:"7%",right:"7%",top:"9%",bottom:"12%",borderRadius:18,borderWidth:2},
  guide:{position:"absolute",bottom:12,left:14,right:14,borderRadius:12,backgroundColor:"#0d1a29e8",padding:12,flexDirection:"row",alignItems:"center",gap:8},
  copy:{color:"white",flex:1,fontSize:14,fontWeight:"600"},footer:{alignItems:"center",padding:18},
  shutter:{width:66,height:66,borderRadius:33,backgroundColor:"#F1FCF7",alignItems:"center",justifyContent:"center"},
});
