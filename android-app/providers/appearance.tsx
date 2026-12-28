import {readMode} from "../lib/appearance-flow";
import {createContext, useContext, useEffect, useState, type PropsWithChildren} from "react";
import {Alert} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ledger from "../theme";

const themes = {
  classic: {...ledger, pulse:false},
  pulse: {
    pulse:true,
    colors:{
      canvas:"#EFF4F9", surface:"#FFFFFF", ink:"#10213C", muted:"#475E76",
      green:"#007363", greenSoft:"#DBF5EE", brand:"#3844BB", line:"#C7D5E4",
      amber:"#885007", amberSoft:"#FFF0D6", danger:"#BC2449", blue:"#2450B9",
      blueSoft:"#E4EBFF", overlay:"rgba(9,21,49,0.65)"
    },
    spacing:ledger.spacing,
    radius:{sm:8, md:12, lg:16, pill:999},
    type:{...ledger.type,display:"System"}
  }
};
type Mode = keyof typeof themes;
type Design = typeof themes[Mode];
const key = "alhelli.appearance.v1";
const Context = createContext<(Design & {mode:Mode; busy:boolean; choose:(value:Mode)=>void}) | null>(null);

export function AppearanceProvider({children}:PropsWithChildren) {
  const [mode,setMode] = useState<Mode|null>(null);
  const [busy,setBusy] = useState(false);
  useEffect(()=>{
    let alive=true;
    AsyncStorage.getItem(key).then(value=>{
      if(alive) setMode(readMode(value));
    }).catch(()=>{if(alive) setMode("classic")});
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
