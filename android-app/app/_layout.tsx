import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AuthProvider } from "../providers/auth-provider";
import { colors } from "../theme";
export default function RootLayout(){return <AuthProvider><StatusBar style="dark" backgroundColor={colors.canvas}/><Stack screenOptions={{headerShown:false,contentStyle:{backgroundColor:colors.canvas},animation:"fade"}}><Stack.Screen name="(tabs)"/><Stack.Screen name="temporary-media"/></Stack></AuthProvider>;}