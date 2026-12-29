import {readMode} from "../lib/appearance-flow";
import {createContext, useContext, useEffect, useState, type PropsWithChildren} from "react";
import {Alert} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ledger from "../theme";

const themes = {
  shift:{
    pulse:true,
    colors:{canvas:"#F1F3FA",surface:"#FFFFFF",ink:"#131B35",muted:"#53607C",line:"#D9DEEF",
      brand:"#3544D7",blue:"#3141BF",blueSoft:"#E6EBFF",green:"#006E59",greenSoft:"#D9F7E8",
      amber:"#925000",amberSoft:"#FFF0CE",danger:"#B62549",overlay:"rgba(12,17,44,.72)"},
    spacing:ledger.spacing,radius:{sm:9,md:16,lg:24,pill:999},
    type:{...ledger.type,display:"sans-serif-medium"}
  },
  classic: {...ledger, pulse:false},
  pulse: {
    pulse:true,
    colors:{
      canvas:"#F3F7F5", surface:"#FFFFFF", ink:"#102E2D", muted:"#496461",
      green:"#00725D", greenSoft:"#D9F6EA", brand:"#075A53", line:"#CFDCD7",
      amber:"#85480F", amberSoft:"#FFF0D9", danger:"#B42B39", blue:"#10625F",
      blueSoft:"#E0F2EE", overlay:"rgba(9,21,49,0.65)"
    },
    spacing:ledger.spacing,
    radius:{sm:10, md:15, lg:20, pill:999},
    type:{...ledger.type,display:"System"}
  }
};
type Mode = keyof typeof themes;
type Design = typeof themes[Mode];
const key = "alhelli.appearance.v2";
const Context = createContext<(Design & {mode:Mode; busy:boolean; choose:(value:Mode)=>void}) | null>(null);

export function AppearanceProvider({children}:PropsWithChildren) {
  const [mode,setMode] = useState<Mode|null>(null);
  const [busy,setBusy] = useState(false);
  useEffect(()=>{
    let alive=true;
    AsyncStorage.getItem(key).then(value=>{
      if(alive) setMode(readMode(value));
    }).catch(()=>{if(alive) setMode("shift")});
    return ()=>{alive=false};
  },[]);
  if(!mode) return null;
  async function choose(next:Mode){
    if(busy || next===mode) return;
    setBusy(true);
    try { await AsyncStorage.setItem(key,next); setMode(next); }
    catch { Alert.alert("Could not save appearance","Try again."); }
    finally { setBusy(false); }
  }
  return <Context.Provider value={{...themes[mode],mode,busy,choose}}>{children}</Context.Provider>;
}

export function useAppearance(){
  const value=useContext(Context);
  if(!value) throw new Error("Appearance provider missing");
  return value;
}

// Keep screen styles stable across scans and tab switches.
export function screenStyles<T extends object>(create:(design:Design)=>T){
  const cache:Partial<Record<Mode,T>>={};
  return (mode:Mode)=>cache[mode] ?? (cache[mode]=create(themes[mode]));
}
