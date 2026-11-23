import React from "react";
import OpenAI from "openai";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
import { Camera } from "react-native-vision-camera";

const client = new OpenAI({ apiKey: OPENAI_KEY });

export default function App() {
  async function signIn() {
    await GoogleSignin.signIn();
  }
  async function ask(q: string) {
    return client.chat.completions.create({ model: "gpt-5", messages: [{ role: "user", content: q }] });
  }
  return <Camera device={device} isActive />;
}
