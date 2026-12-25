// Decodes the live stream in the browser (WebCodecs) and plays its sound (Web Audio).

const SESSION = 1
const VIDEO_CONFIG = 2
const VIDEO = 3
const AUDIO_CONFIG = 4
const AUDIO = 5
const NOTICE = 6

export const liveSupported = () => "VideoDecoder" in window && "AudioDecoder" in window

type Events = { onFrame: (frame: VideoFrame) => void; onNotice: (text: string) => void }

function join(a: Uint8Array, b: Uint8Array) {
  const out = new Uint8Array(a.length + b.length)
  out.set(a)
  out.set(b, a.length)
  return out
}

// The codec name comes from the three bytes after the H.264 parameter-set header.
function codecOf(config: Uint8Array) {
  for (let i = 0; i + 6 < config.length; i++) {
    if (config[i] === 0 && config[i + 1] === 0 && config[i + 2] === 1 && (config[i + 3] & 0x1f) === 7) {
      return `avc1.${[...config.subarray(i + 4, i + 7)].map((v) => v.toString(16).padStart(2, "0")).join("")}`
    }
  }
  return "avc1.42e01e"
}

export class LivePlayer {
  private events: Events
  private pending = new Uint8Array(0)
  private video?: VideoDecoder
  private audio?: AudioDecoder
  private config?: Uint8Array
  private needKey = true
  private frameTime = 0
  private audioTime = 0
  private playAt = 0
  private context = new AudioContext({ sampleRate: 48000 })
  private source = this.context.createGain()
  private speaker = this.context.createGain()
  private tap = this.context.createMediaStreamDestination()

  constructor(events: Events) {
    this.events = events
    // Recording listens before the mute control, so muting the PC does not mute the video file.
    this.source.connect(this.speaker).connect(this.context.destination)
    this.source.connect(this.tap)
    this.context.resume()
  }

  get audioTracks() {
    return this.audio ? this.tap.stream.getAudioTracks() : []
  }

  set muted(muted: boolean) {
    this.speaker.gain.value = muted ? 0 : 1
  }

  feed(chunk: Uint8Array) {
    let data = this.pending.length ? join(this.pending, chunk) : chunk
    while (data.length >= 6) {
      const length = new DataView(data.buffer, data.byteOffset).getUint32(2)
      if (data.length < 6 + length) break
      this.handle(data[0], data[1], data.subarray(6, 6 + length))
      data = data.subarray(6 + length)
    }
    this.pending = data.slice()
  }

  close() {
    if (this.video?.state !== "closed") this.video?.close()
    if (this.audio?.state !== "closed") this.audio?.close()
    this.context.close()
  }

  private handle(type: number, flags: number, payload: Uint8Array) {
    if (type === VIDEO_CONFIG) this.configureVideo(payload.slice())
    else if (type === VIDEO) this.decodeVideo(payload, flags === 1)
    else if (type === AUDIO_CONFIG) this.configureAudio(payload.slice())
    else if (type === AUDIO && this.audio?.state === "configured") {
      this.audio.decode(new EncodedAudioChunk({ type: "key", timestamp: (this.audioTime += 20_000), data: payload.slice() }))
    } else if (type === NOTICE) this.events.onNotice(new TextDecoder().decode(payload))
    else if (type === SESSION) this.needKey = true
  }

  private configureVideo(config: Uint8Array) {
    this.config = config
    this.needKey = true
    if (!this.video || this.video.state === "closed") {
      this.video = new VideoDecoder({
        output: (frame) => { this.events.onFrame(frame); frame.close() },
        // Start over at the next key frame.
        error: () => { if (this.config) this.configureVideo(this.config) },
      })
    }
    this.video.configure({ codec: codecOf(config), optimizeForLatency: true })
  }

  private decodeVideo(payload: Uint8Array, key: boolean) {
    if (!this.video || this.video.state !== "configured" || !this.config || (this.needKey && !key)) return
    this.needKey = false
    this.video.decode(new EncodedVideoChunk({
      type: key ? "key" : "delta",
      timestamp: (this.frameTime += 16_667),
      data: key ? join(this.config, payload) : payload.slice(),
    }))
  }

  private configureAudio(head: Uint8Array) {
    if (!this.audio || this.audio.state === "closed") {
      this.audio = new AudioDecoder({ output: (data) => this.play(data), error: () => this.events.onNotice("The sound stopped. Press Restart.") })
    }
    this.audio.configure({ codec: "opus", sampleRate: 48000, numberOfChannels: 2, description: head })
  }

  private play(data: AudioData) {
    const buffer = this.context.createBuffer(data.numberOfChannels, data.numberOfFrames, data.sampleRate)
    for (let channel = 0; channel < data.numberOfChannels; channel++) {
      const samples = new Float32Array(data.numberOfFrames)
      data.copyTo(samples, { planeIndex: channel, format: "f32-planar" })
      buffer.copyToChannel(samples, channel)
    }
    data.close()
    const node = this.context.createBufferSource()
    node.buffer = buffer
    node.connect(this.source)
    // A small cushion absorbs Wi-Fi jitter. Resynchronize if it runs dry or grows too long.
    const now = this.context.currentTime
    if (this.playAt < now || this.playAt > now + 0.4) this.playAt = now + 0.08
    node.start(this.playAt)
    this.playAt += buffer.duration
  }
}
