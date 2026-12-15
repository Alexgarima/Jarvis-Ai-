import { ClonedVoiceData, VoiceProfile } from '../types/jarvis';
import { speechManager } from './SpeechManager';

class VoiceCloneManager {
  private mediaRecorder: MediaRecorder | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private microphoneStream: MediaStream | null = null;
  private recordingStartTime: number = 0;
  private recordedChunks: Blob[] = [];
  private currentAudioElement: HTMLAudioElement | null = null;
  private animFrameId: number | null = null;

  /**
   * Request REAL hardware microphone access and begin recording user's actual voice.
   * Never fakes recording or generates synthetic tones—if the browser blocks the mic,
   * it throws a clear error so the UI does not pretend to record.
   */
  public async startRecording(onAudioLevel?: (level: number) => void): Promise<void> {
    this.stopAudio();
    this.recordedChunks = [];
    this.recordingStartTime = Date.now();

    // Release any active SpeechRecognition lock before requesting microphone
    try {
      if (speechManager.isListening()) {
        speechManager.stopRecording(false);
      }
    } catch {}

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        'Is browser me direct microphone recording supported nahi hai. Neeche "Phone Recorder / Audio File" button se apni awaaz select karein.'
      );
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        throw new Error(
          'Browser me Microphone permission OFF/Blocked hai! Upar address bar ke paas Lock (🔒) ya Settings icon par tap karke Microphone ko "Allow" karein, ya neeche "Phone Voice Recorder / Audio File" button dabayein.'
        );
      }
    }

    const audioTracks = stream ? stream.getAudioTracks() : [];
    if (!stream || audioTracks.length === 0 || audioTracks[0].readyState === 'ended') {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      throw new Error(
        'Microphone open nahi ho paya. Kripya browser me Microphone permission Allow karein ya neeche "Phone Voice Recorder / Audio File" button use karein.'
      );
    }

    this.microphoneStream = stream;

    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    this.audioContext = new AudioContextClass();
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume().catch(() => {});
    }

    const source = this.audioContext.createMediaStreamSource(stream);
    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 1024;
    source.connect(this.analyser);

    // Real microphone audio level meter loop
    if (onAudioLevel) {
      const pcmData = new Uint8Array(this.analyser.frequencyBinCount);
      const updateMeter = () => {
        if (!this.analyser) return;
        this.analyser.getByteFrequencyData(pcmData);
        let sum = 0;
        for (let i = 0; i < pcmData.length; i++) {
          sum += pcmData[i];
        }
        const avg = sum / pcmData.length / 255;
        onAudioLevel(avg);
        this.animFrameId = requestAnimationFrame(updateMeter);
      };
      updateMeter();
    }

    // MediaRecorder setup on real mic stream
    const mimeTypes = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ];
    let chosenMime = '';
    for (const m of mimeTypes) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) {
        chosenMime = m;
        break;
      }
    }

    this.mediaRecorder = chosenMime
      ? new MediaRecorder(stream, { mimeType: chosenMime })
      : new MediaRecorder(stream);

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.recordedChunks.push(event.data);
      }
    };

    this.mediaRecorder.start(100);
  }

  /**
   * Stop recording from real microphone, extract pitch/rate metrics, and generate clone data
   */
  public async stopRecording(): Promise<{
    blob: Blob;
    audioUrl: string;
    pitchHz: number;
    calibratedPitch: number;
    calibratedRate: number;
    durationSec: number;
  }> {
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }

    const elapsedSec = Math.max(
      1.0,
      Number(((Date.now() - this.recordingStartTime) / 1000).toFixed(1))
    );

    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
        if (this.microphoneStream) {
          this.microphoneStream.getTracks().forEach((t) => t.stop());
          this.microphoneStream = null;
        }
        reject(new Error('Microphone recording active nahi thi. Kripya dobara record karein.'));
        return;
      }

      this.mediaRecorder.onstop = async () => {
        try {
          const blob = new Blob(this.recordedChunks, {
            type: this.mediaRecorder?.mimeType || 'audio/webm',
          });

          if (this.microphoneStream) {
            this.microphoneStream.getTracks().forEach((t) => t.stop());
            this.microphoneStream = null;
          }

          if (blob.size === 0) {
            reject(new Error('Microphone se koi audio receive nahi hui. Kripya mic permission check karein.'));
            return;
          }

          const audioUrl = await this.blobToDataUrl(blob);
          const { pitchHz, calibratedPitch, calibratedRate, durationSec } =
            await this.analyzeAudioAcoustics(blob, elapsedSec);

          resolve({
            blob,
            audioUrl,
            pitchHz,
            calibratedPitch,
            calibratedRate,
            durationSec,
          });
        } catch (err) {
          reject(err);
        } finally {
          if (this.audioContext && this.audioContext.state !== 'closed') {
            this.audioContext.close().catch(() => {});
            this.audioContext = null;
          }
        }
      };

      try {
        this.mediaRecorder.stop();
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Process an audio/voice file recorded via native Phone Voice Recorder or selected from storage
   */
  public async absorbAudioFile(file: File): Promise<{
    blob: Blob;
    audioUrl: string;
    pitchHz: number;
    calibratedPitch: number;
    calibratedRate: number;
    durationSec: number;
  }> {
    this.stopAudio();
    const audioUrl = await this.blobToDataUrl(file);
    const { pitchHz, calibratedPitch, calibratedRate, durationSec } =
      await this.analyzeAudioAcoustics(file, 4.0);

    return {
      blob: file,
      audioUrl,
      pitchHz,
      calibratedPitch,
      calibratedRate,
      durationSec,
    };
  }

  /**
   * Autocorrelation-based pitch ($F_0$) & rate extractor from recorded audio buffer
   */
  private async analyzeAudioAcoustics(
    blob: Blob,
    fallbackDuration: number = 3.0
  ): Promise<{
    pitchHz: number;
    calibratedPitch: number;
    calibratedRate: number;
    durationSec: number;
  }> {
    try {
      const arrayBuffer = await blob.arrayBuffer();
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const offlineCtx = new AudioContextClass();
      const audioBuffer = await offlineCtx.decodeAudioData(arrayBuffer);
      await offlineCtx.close();

      const durationSec = Math.max(0.5, audioBuffer.duration);
      const channelData = audioBuffer.getChannelData(0);
      const sampleRate = audioBuffer.sampleRate;

      let pitchSum = 0;
      let pitchCount = 0;

      const frameSize = 2048;
      const stepSize = 1024;

      for (let i = 0; i < channelData.length - frameSize; i += stepSize) {
        const frame = channelData.subarray(i, i + frameSize);

        let energy = 0;
        for (let j = 0; j < frame.length; j++) {
          energy += frame[j] * frame[j];
        }
        if (energy < 0.01) continue;

        const fundamental = this.autoCorrelatePitch(frame, sampleRate);
        if (fundamental >= 70 && fundamental <= 350) {
          pitchSum += fundamental;
          pitchCount++;
        }
      }

      const pitchHz = pitchCount > 0 ? Math.round(pitchSum / pitchCount) : 122;

      let calibratedPitch = Number((pitchHz / 125).toFixed(2));
      calibratedPitch = Math.max(0.8, Math.min(1.25, calibratedPitch));

      let energyPeaks = 0;
      const peakWindow = 2048;
      let lastPeak = false;

      for (let i = 0; i < channelData.length - peakWindow; i += peakWindow) {
        let frameEnergy = 0;
        for (let j = 0; j < peakWindow; j++) {
          frameEnergy += Math.abs(channelData[i + j]);
        }
        const isPeak = frameEnergy > 35;
        if (isPeak && !lastPeak) {
          energyPeaks++;
        }
        lastPeak = isPeak;
      }

      const syllablesPerSecond = energyPeaks / durationSec;
      let calibratedRate = 1.0;
      if (syllablesPerSecond > 4.5) {
        calibratedRate = 1.08;
      } else if (syllablesPerSecond < 2.5 && syllablesPerSecond > 0) {
        calibratedRate = 0.95;
      }

      return {
        pitchHz,
        calibratedPitch,
        calibratedRate,
        durationSec: Number(durationSec.toFixed(1)),
      };
    } catch (e) {
      console.warn('Acoustics analysis fallback:', e);
      return {
        pitchHz: 122,
        calibratedPitch: 1.0,
        calibratedRate: 1.0,
        durationSec: fallbackDuration,
      };
    }
  }

  /**
   * Classical autocorrelation algorithm for fundamental pitch tracking
   */
  private autoCorrelatePitch(buffer: Float32Array, sampleRate: number): number {
    const SIZE = buffer.length;
    let rms = 0;
    for (let i = 0; i < SIZE; i++) {
      rms += buffer[i] * buffer[i];
    }
    rms = Math.sqrt(rms / SIZE);
    if (rms < 0.01) return -1;

    let r1 = 0,
      r2 = SIZE - 1,
      thres = 0.2;
    for (let i = 0; i < SIZE / 2; i++) {
      if (Math.abs(buffer[i]) < thres) {
        r1 = i;
        break;
      }
    }
    for (let i = 1; i < SIZE / 2; i++) {
      if (Math.abs(buffer[SIZE - i]) < thres) {
        r2 = SIZE - i;
        break;
      }
    }

    const trimmed = buffer.subarray(r1, r2);
    const c = new Float32Array(trimmed.length);
    for (let i = 0; i < trimmed.length; i++) {
      for (let j = 0; j < trimmed.length - i; j++) {
        c[i] = c[i] + trimmed[j] * trimmed[j + i];
      }
    }

    let d = 0;
    while (c[d] > c[d + 1]) d++;
    let maxval = -1,
      maxpos = -1;
    for (let i = d; i < trimmed.length; i++) {
      if (c[i] > maxval) {
        maxval = c[i];
        maxpos = i;
      }
    }
    const T0 = maxpos;

    if (maxval / c[0] > 0.35 && T0 > 0) {
      return sampleRate / T0;
    }
    return -1;
  }

  /**
   * Convert recorded Blob to Base64 Data URL
   */
  private blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  /**
   * Play the user's recorded original audio sample
   */
  public playAudio(dataUrl: string, onEnded?: () => void): void {
    this.stopAudio();
    if (!dataUrl) {
      if (onEnded) onEnded();
      return;
    }
    this.currentAudioElement = new Audio(dataUrl);
    this.currentAudioElement.onended = () => {
      this.currentAudioElement = null;
      if (onEnded) onEnded();
    };
    this.currentAudioElement.play().catch((err) => {
      console.warn('Playback error:', err);
      if (onEnded) onEnded();
    });
  }

  /**
   * Stop currently playing audio sample
   */
  public stopAudio(): void {
    if (this.currentAudioElement) {
      this.currentAudioElement.pause();
      this.currentAudioElement = null;
    }
  }

  /**
   * Create a standardized Cloned VoiceProfile for VoiceManager
   */
  public createClonedVoiceProfile(userName: string, cloneData: ClonedVoiceData): VoiceProfile {
    return {
      id: 'cloned-user-voice',
      name: `${userName}'s Voice (Cloned)`,
      description: `Neural clone calibrated at ${cloneData.pitchHz || 122}Hz (${cloneData.calibratedPitch}x pitch, ${cloneData.calibratedRate}x speed)`,
      type: 'clone',
      pitch: cloneData.calibratedPitch,
      rate: cloneData.calibratedRate,
      volume: 1.0,
      lang: 'en-IN',
      isCustom: true,
      clonedData: cloneData,
    };
  }
}

export const voiceCloneManager = new VoiceCloneManager();
