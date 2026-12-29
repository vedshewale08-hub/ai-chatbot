// Browser ki speech service ke bina: khud record karo, Gemini se text banwao
class Recorder {
  async start() {
    if (this.busy) return;
    this.busy = true; this.cancelled = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const context = new AudioContext();
      const meter = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(meter);
      const data = new Uint8Array(meter.fftSize), chunks = [];
      this.media = new MediaRecorder(stream);
      let heard = false, last = Date.now();
      const began = last;
      // bolna ruk jaye to apne aap band
      const timer = setInterval(() => {
        meter.getByteTimeDomainData(data);
        if (data.some((v) => Math.abs(v - 128) > 8)) { heard = true; last = Date.now(); }
        const now = Date.now();
        if ((heard && now - last > 1500) || (!heard && now - began > 8000) || now - began > 45000) this.stop();
      }, 100);
      this.media.ondataavailable = (e) => chunks.push(e.data);
      this.media.onstop = async () => {
        clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        try {
          if (!this.cancelled && heard) {
            this.onprocessing?.();
            const form = new FormData();
            form.append("audio", await toWav(await new Blob(chunks).arrayBuffer(), context), "voice.wav");
            const { text } = await api("/api/transcribe/", { method: "POST", body: form });
            if (text && !this.cancelled) this.onresult({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
          }
        } catch (error) {
          this.onerror({ error: error.message });
        } finally {
          context.close(); this.busy = false; this.onend();
        }
      };
      this.media.start();
      this.onstart();
    } catch (error) {
      this.busy = false;
      this.onerror({ error: error.name === "NotAllowedError" ? "not-allowed" : error.message });
    }
  }
  stop() { if (this.media?.state === "recording") this.media.stop(); }
  abort() { this.cancelled = true; this.stop(); }
}

// 16 kHz mono WAV, jo Gemini samajhta hai
async function toWav(buffer, context) {
  const audio = await context.decodeAudioData(buffer);
  const offline = new OfflineAudioContext(1, Math.ceil(audio.duration * 16000), 16000);
  const source = offline.createBufferSource();
  source.buffer = audio; source.connect(offline.destination); source.start();
  const pcm = (await offline.startRendering()).getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const word = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF"); view.setUint32(4, 36 + pcm.length * 2, true); word(8, "WAVEfmt ");
  [[16, 16, 4], [20, 1, 2], [22, 1, 2], [24, 16000, 4], [28, 32000, 4], [32, 2, 2], [34, 16, 2]]
    .forEach(([at, v, n]) => view[n === 4 ? "setUint32" : "setUint16"](at, v, true));
  word(36, "data"); view.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return new Blob([view], { type: "audio/wav" });
}
const Recognition = navigator.mediaDevices && window.MediaRecorder ? Recorder : null;
