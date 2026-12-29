import {useAppearance} from "../providers/appearance";
import { StyleSheet, Text, View, Image } from "react-native";
type Props = { size?: "small" | "large"; inverted?: boolean };
export function AlhelliSeal({ size = "small", inverted = false }: Props) {
  const {pulse,mode}=useAppearance();
  const edge=size==="large"?56:42;
  if(mode==="shift")return <View accessible={false} style={{width:edge,height:edge,backgroundColor:"#3544D7",borderRadius:edge*.31,alignItems:"center",justifyContent:"center"}}>
    <View style={{flexDirection:"row",gap:edge*.06,transform:[{skewX:"-17deg"}]}}>
      {[.27,.51,.38].map((h,i)=><View key={i} style={{height:edge*h,alignSelf:"flex-end",width:edge*.115,borderRadius:2,backgroundColor:i===1?"#D5FC73":"white"}}/>)}
    </View>
  </View>;
  if(pulse) return <Image source={require("../assets/icon.png")} accessible={false}
    style={{width:edge,height:edge,borderRadius:edge*0.28}}/>;
  return <View style={[styles.seal,size==="large"&&styles.large,inverted&&styles.inverted]}>
    <View style={[styles.inner,inverted&&styles.innerInverted]}>
      <Text style={[styles.initials,size==="large"&&styles.largeInitials,inverted&&styles.invertedText]}>AH</Text>
      <View style={[styles.rule,inverted&&styles.ruleInverted]}/>
      <Text style={[styles.caption,size==="large"&&styles.largeCaption,inverted&&styles.invertedText]}>MEAT</Text>
    </View>
  </View>;
}
const styles=StyleSheet.create({
 seal:{width:42,height:42,borderWidth:1,borderColor:"#974C38",padding:3,backgroundColor:"transparent"},
 large:{width:58,height:58,padding:4},inverted:{borderColor:"#F0EBDD"},
 inner:{flex:1,alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:"#974C38"},
 innerInverted:{borderColor:"#F0EBDD"},
 initials:{color:"#974C38",fontFamily:"Georgia",fontSize:15,fontWeight:"700",lineHeight:17},
 largeInitials:{fontSize:21,lineHeight:24},
 caption:{color:"#974C38",fontSize:5,fontWeight:"900",letterSpacing:1.1,marginTop:1},
 largeCaption:{fontSize:6,letterSpacing:1.4},
 rule:{width:"58%",height:1,backgroundColor:"#974C38",marginTop:1},
 ruleInverted:{backgroundColor:"#F0EBDD"},invertedText:{color:"#F0EBDD"}
});
