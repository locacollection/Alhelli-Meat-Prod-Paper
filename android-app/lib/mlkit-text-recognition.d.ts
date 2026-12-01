declare module "@react-native-ml-kit/text-recognition" {
  type TextRecognitionResult = {
    text: string;
    blocks: Array<{
      text: string;
      frame?: { x: number; y: number; width: number; height: number };
      lines?: Array<{ text: string }>;
    }>;
  };
  const TextRecognition: {
    recognize(uri: string): Promise<TextRecognitionResult>;
  };
  export default TextRecognition;
}
