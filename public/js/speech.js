export class SpeechService {
  constructor() {
    this.synth = "speechSynthesis" in globalThis ? globalThis.speechSynthesis : null;
    this.voices = [];
    this.listeners = new Set();
  }

  get supported() {
    return Boolean(
      this.synth &&
        typeof globalThis.SpeechSynthesisUtterance === "function"
    );
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    for (const listener of this.listeners) listener(this.voices);
  }

  async loadVoices() {
    if (!this.supported) return [];
    const collect = () => {
      this.voices = this.synth
        .getVoices()
        .filter((voice) => /^en(?:-|_)/i.test(voice.lang))
        .sort((a, b) => {
          if (a.lang.toLowerCase() === "en-us" && b.lang.toLowerCase() !== "en-us") return -1;
          if (b.lang.toLowerCase() === "en-us" && a.lang.toLowerCase() !== "en-us") return 1;
          return a.name.localeCompare(b.name);
        });
      this.notify();
      return this.voices;
    };

    const current = collect();
    if (current.length) return current;
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve(collect());
      };
      this.synth.addEventListener?.("voiceschanged", finish, { once: true });
      setTimeout(finish, 1500);
    });
  }

  speak(text, { voiceURI = "", rate = 0.85 } = {}) {
    if (!this.supported) {
      return { ok: false, message: "当前浏览器不支持语音合成。" };
    }
    const word = String(text ?? "").trim();
    if (!word) return { ok: false, message: "没有可朗读的单词。" };

    this.synth.cancel();
    const utterance = new SpeechSynthesisUtterance(word);
    const voice = this.voices.find((item) => item.voiceURI === voiceURI);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || "en-US";
    utterance.rate = Math.min(1.5, Math.max(0.5, Number(rate) || 0.85));
    utterance.pitch = 1;
    utterance.volume = 1;
    this.synth.speak(utterance);
    return { ok: true };
  }

  stop() {
    if (this.supported) this.synth.cancel();
  }
}
