// Tiny shared flag so the OLED preview can animate the mouth while the
// laptop speaker is speaking (no prop-drilling through every view).
let speaking = false;

export const voiceState = {
  isSpeaking: () => speaking,
  setSpeaking: (value: boolean) => {
    speaking = value;
  },
};
