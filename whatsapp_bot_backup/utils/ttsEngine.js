const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

function generateSpeechAudio(text) {
  const clean = String(text || "").replace(/["'`\\]/g, " ").trim();
  const tmpDir = path.join(__dirname, "..", "data", "audio_out");
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
  const outWav = path.join(tmpDir, `tts_${Date.now()}.wav`);

  try {
    const ps = `Add-Type -AssemblyName System.Speech; $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer; $synth.SetOutputToWaveFile('${outWav.replace(/'/g, "''")}'); $synth.Speak('${clean.replace(/'/g, "''")}'); $synth.Dispose();`;
    execSync(`powershell.exe -NoProfile -Command "${ps}"`, { timeout: 15000, windowsHide: true });
    if (fs.existsSync(outWav)) {
      return fs.readFileSync(outWav);
    }
  } catch (e) {
    console.warn("TTS synthesis error:", e.message);
  }
  return null;
}

function handleTTSCommand(cmd) {
  const clean = (cmd || "").trim();
  const ttsMatch = clean.match(/^(?:say|speak|tts|voice\s+say)\s+([\s\S]+)$/i);
  if (!ttsMatch) return null;

  const textToSay = ttsMatch[1].trim();
  const buffer = generateSpeechAudio(textToSay);
  if (!buffer) return null;

  return {
    buffer,
    message: `🎙️ *[TTS AUDIO GENERATED]* 🔊\n\n"${textToSay}"`,
  };
}

module.exports = {
  handleTTSCommand,
  generateSpeechAudio,
};
