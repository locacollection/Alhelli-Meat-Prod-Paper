import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AuthProvider } from "../providers/auth-provider";
import { AppearanceProvider, useAppearance } from "../providers/appearance";

function Navigation(){
  const {colors,pulse}=useAppearance();
  return <>
    <StatusBar style="dark" backgroundColor={colors.canvas}/>
    <Stack screenOptions={{headerShown:false,contentStyle:{backgroundColor:colors.canvas},animation:pulse?"slide_from_right":"fade"}}>
      <Stack.Screen name="(tabs)"/>
      <Stack.Screen name="temporary-media"/>
    </Stack>
  </>;
}

export default function RootLayout(){
  return <AppearanceProvider><AuthProvider><Navigation/></AuthProvider></AppearanceProvider>;
}
