/**
 * 100% local procedural Web Audio engine for 《末日孤村 · Doomsday Village》.
 * Zero external audio URLs -> works seamlessly offline and when packaged as .exe!
 *
 * Includes:
 * - Atmospheric procedural post-apocalyptic survival BGM (shifts darker at night)
 * - All 11 requested SFX:
 *   1. knife_swing (玩家挥刀)
 *   2. punch_swing (玩家挥拳)
 *   3. zombie_growl (丧尸低声嘶吼)
 *   4. hit_impact (攻击击中打击音效)
 *   5. armor_break (装备破损音效)
 *   6. weapon_break (武器断裂音效)
 *   7. bag_open / bag_close (拉开/合上背包拉链音效)
 *   8. sleep_blanket (睡觉盖被子音效)
 *   9. door_damage (门耐久降低音效)
 *  10. door_repair (修复门音效)
 *  11. footstep_wood / footstep_grass (玩家移动脚步声)
 */

export type SoundEvent =
  | 'knife_swing'
  | 'punch_swing'
  | 'zombie_growl'
  | 'hit_impact'
  | 'armor_break'
  | 'weapon_break'
  | 'bag_open'
  | 'bag_close'
  | 'sleep_blanket'
  | 'door_damage'
  | 'door_repair'
  | 'footstep_wood'
  | 'footstep_grass'
  | 'chop_wood'
  | 'mine_stone'
  | 'chest_open'
  | 'chest_close';

class Game2SoundEngine {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private sfxVolume = 20; // 1..100 (default 20)
  private bgmVolume = 20; // 1..100 (default 20)
  private sfxMuted = false;
  private bgmMuted = false;
  private isNight = false;

  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private bgmStarted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.sfxGain = this.ctx.createGain();
      this.bgmGain = this.ctx.createGain();
      this.sfxGain.connect(this.ctx.destination);
      this.bgmGain.connect(this.ctx.destination);
      this.applyGains();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 2.0);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private applyGains(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.sfxGain) {
      const targetSfx = this.sfxMuted ? 0 : Math.pow(Math.max(0, Math.min(100, this.sfxVolume)) / 100, 1.35) * 0.9;
      this.sfxGain.gain.setTargetAtTime(targetSfx, now, 0.04);
    }
    if (this.bgmGain) {
      const targetBgm = this.bgmMuted ? 0 : Math.pow(Math.max(0, Math.min(100, this.bgmVolume)) / 100, 1.4) * 0.55;
      this.bgmGain.gain.setTargetAtTime(targetBgm, now, 0.08);
    }
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && !this.bgmStarted) {
      this.startBgm();
    }
  }

  public setVolumes(sfxVolume: number, bgmVolume: number, sfxMuted = false, bgmMuted = false): void {
    this.sfxVolume = Math.max(1, Math.min(100, Math.round(sfxVolume)));
    this.bgmVolume = Math.max(1, Math.min(100, Math.round(bgmVolume)));
    this.sfxMuted = sfxMuted;
    this.bgmMuted = bgmMuted;
    this.applyGains();
  }

  public setNightMode(night: boolean): void {
    this.isNight = night;
  }

  // =========================================================================
  // Procedural Post-Apocalyptic Ambient Survival BGM
  // =========================================================================

  public startBgm(): void {
    if (this.bgmStarted || typeof window === 'undefined') return;
    this.bgmStarted = true;
    this.scheduleBgmBar();
    this.bgmTimer = window.setInterval(() => this.scheduleBgmBar(), 2400);
  }

  public stopBgm(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.bgmStarted = false;
  }

  private scheduleBgmBar(): void {
    if (!this.ctx || !this.bgmGain || this.ctx.state !== 'running' || this.bgmMuted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.03;

    // Melancholic D-minor progression: Dm -> Bb -> Gm -> A7 (shifts lower & tenser at night)
    const chordsDay: number[][] = [
      [146.83, 220.0, 261.63], // Dm7
      [116.54, 174.61, 220.0], // Bbmaj7
      [98.0, 146.83, 233.08],  // Gm
      [110.0, 164.81, 220.0],  // Asus
    ];
    const chordsNight: number[][] = [
      [73.42, 146.83, 174.61], // Deep Dm
      [69.3, 138.59, 164.81],  // Tense dim
      [65.41, 130.81, 155.56], // Cm
      [55.0, 110.0, 164.81],   // Low A drone
    ];

    const chords = this.isNight ? chordsNight : chordsDay;
    const chord = chords[this.bgmStep % chords.length];

    // 1. Warm filtered dark ambient pad
    for (const freq of chord) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();
      osc.type = this.isNight ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime((Math.random() - 0.5) * 6, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(this.isNight ? 360 : 560, now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(this.isNight ? 0.085 : 0.11, now + 0.75);
      env.gain.exponentialRampToValueAtTime(0.0008, now + 2.55);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this.bgmGain);
      osc.start(now);
      osc.stop(now + 2.6);
    }

    // 2. Lonely sparse acoustic/piano melody motif
    const melodyNotes = this.isNight
      ? [293.66, 311.13, 261.63, 220.0, 0, 293.66, 233.08, 0]
      : [440.0, 523.25, 440.0, 392.0, 349.23, 392.0, 329.63, 293.66];

    const n1 = melodyNotes[(this.bgmStep * 2) % melodyNotes.length];
    const n2 = melodyNotes[(this.bgmStep * 2 + 1) % melodyNotes.length];
    if (n1 > 0) this.playBgmPluck(ctx, n1, now + 0.25, 0.14);
    if (n2 > 0) this.playBgmPluck(ctx, n2, now + 1.35, 0.11);

    // 3. Subtle distant desolate wind texture
    if (this.noiseBuffer && this.bgmStep % 2 === 0) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(this.isNight ? 280 : 420, now);
      bp.frequency.linearRampToValueAtTime(this.isNight ? 190 : 320, now + 2.3);
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.045, now + 0.9);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 2.4);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.bgmGain);
      src.start(now);
      src.stop(now + 2.45);
    }

    this.bgmStep++;
  }

  private playBgmPluck(ctx: AudioContext, freq: number, startTime: number, peak: number): void {
    if (!this.bgmGain) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, startTime);
    filter.frequency.exponentialRampToValueAtTime(380, startTime + 1.1);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0006, startTime + 1.3);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.bgmGain);
    osc.start(startTime);
    osc.stop(startTime + 1.35);
  }

  // =========================================================================
  // 11 Synthesized Local Sound Effects
  // =========================================================================

  public play(event: SoundEvent): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || this.sfxMuted) return;
    const now = ctx.currentTime;

    switch (event) {
      case 'knife_swing':
        this.sfxKnifeSwing(ctx, now);
        break;
      case 'punch_swing':
        this.sfxPunchSwing(ctx, now);
        break;
      case 'zombie_growl':
        this.sfxZombieGrowl(ctx, now);
        break;
      case 'hit_impact':
        this.sfxHitImpact(ctx, now);
        break;
      case 'armor_break':
        this.sfxArmorBreak(ctx, now);
        break;
      case 'weapon_break':
        this.sfxWeaponBreak(ctx, now);
        break;
      case 'bag_open':
        this.sfxZipper(ctx, now, true);
        break;
      case 'bag_close':
        this.sfxZipper(ctx, now, false);
        break;
      case 'sleep_blanket':
        this.sfxBlanketRustle(ctx, now);
        break;
      case 'door_damage':
        this.sfxDoorDamage(ctx, now);
        break;
      case 'door_repair':
        this.sfxDoorRepair(ctx, now);
        break;
      case 'footstep_wood':
        this.sfxFootstep(ctx, now, true);
        break;
      case 'footstep_grass':
        this.sfxFootstep(ctx, now, false);
        break;
      case 'chop_wood':
        this.sfxChopWood(ctx, now);
        break;
      case 'mine_stone':
        this.sfxMineStone(ctx, now);
        break;
      case 'chest_open':
        this.sfxChestLid(ctx, now, true);
        break;
      case 'chest_close':
        this.sfxChestLid(ctx, now, false);
        break;
    }
  }

  private playNoise(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    gainPeak: number
  ): void {
    if (!this.noiseBuffer || !this.sfxGain) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freqStart, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startTime + duration);
    filter.Q.value = q;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainPeak, startTime + Math.min(0.025, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.sfxGain);
    src.start(startTime, Math.random() * 0.5, duration + 0.02);
  }

  /** 1. 玩家挥刀：锋利金属破风声 */
  private sfxKnifeSwing(ctx: AudioContext, now: number): void {
    this.playNoise(ctx, now, 0.14, 'bandpass', 2600, 820, 2.2, 0.48);
    if (!this.sfxGain) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.11);
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.14, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  /** 2. 玩家挥拳：沉闷拳风 */
  private sfxPunchSwing(ctx: AudioContext, now: number): void {
    this.playNoise(ctx, now, 0.13, 'lowpass', 680, 180, 1.0, 0.42);
    if (!this.sfxGain) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.11);
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.22, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  /** 3. 丧尸低声嘶吼：低沉喉音 + 颗粒颤振 */
  private sfxZombieGrowl(ctx: AudioContext, now: number): void {
    if (!this.sfxGain) return;
    const dur = 0.52 + Math.random() * 0.22;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const formant = ctx.createBiquadFilter();
    const env = ctx.createGain();

    const baseF = 72 + Math.random() * 22;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(baseF * 1.15, now);
    osc.frequency.linearRampToValueAtTime(baseF * 0.78, now + dur);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(22 + Math.random() * 8, now);
    lfoGain.gain.value = 14;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(340, now);
    formant.frequency.linearRampToValueAtTime(210, now + dur);
    formant.Q.value = 3.5;

    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.28, now + 0.1);
    env.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(formant);
    formant.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.02);
    lfo.stop(now + dur + 0.02);

    this.playNoise(ctx, now, dur * 0.85, 'bandpass', 580, 260, 2.5, 0.14);
  }

  /** 4. 攻击击中打击音效：厚重钝击 + 瞬间爆裂感 */
  private sfxHitImpact(ctx: AudioContext, now: number): void {
    if (!this.sfxGain) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.68, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);

    this.playNoise(ctx, now, 0.08, 'bandpass', 1200, 320, 1.4, 0.52);
  }

  /** 5. 装备破损音效：护甲撕裂 + 碎裂坠落 */
  private sfxArmorBreak(ctx: AudioContext, now: number): void {
    this.playNoise(ctx, now, 0.24, 'bandpass', 1400, 260, 1.5, 0.62);
    this.playNoise(ctx, now + 0.07, 0.22, 'highpass', 1900, 700, 1.2, 0.4);
    if (!this.sfxGain) return;
    [320, 210, 130].forEach((f, i) => {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.14);
      env.gain.setValueAtTime(0.24, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      osc.connect(env);
      env.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.16);
    });
  }

  /** 6. 武器断裂音效：清脆金属崩断声 */
  private sfxWeaponBreak(ctx: AudioContext, now: number): void {
    this.playNoise(ctx, now, 0.14, 'highpass', 3200, 1400, 2.0, 0.58);
    if (!this.sfxGain) return;
    [1680, 1180, 760].forEach((f, i) => {
      const t = now + i * 0.045;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.62, t + 0.16);
      env.gain.setValueAtTime(0.18, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
      osc.connect(env);
      env.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  /** 7. 打开/关闭背包：真实拉链齿连续“滋拉”声 */
  private sfxZipper(ctx: AudioContext, now: number, opening: boolean): void {
    const teeth = 11;
    const step = 0.017;
    for (let i = 0; i < teeth; i++) {
      const t = now + i * step;
      const frac = i / (teeth - 1);
      const freq = opening ? 1600 + frac * 1700 : 3200 - frac * 1600;
      this.playNoise(ctx, t, 0.016, 'bandpass', freq, freq * 0.9, 5.0, 0.22);
    }
  }

  /** 8. 睡觉音效：轻柔盖被子布料摩挲声 */
  private sfxBlanketRustle(ctx: AudioContext, now: number): void {
    this.playNoise(ctx, now, 0.36, 'lowpass', 620, 240, 0.9, 0.44);
    this.playNoise(ctx, now + 0.16, 0.34, 'bandpass', 480, 220, 1.3, 0.32);
  }

  /** 9. 门耐久降低音效：沉闷木门受撞击/吱呀声 */
  private sfxDoorDamage(ctx: AudioContext, now: number): void {
    if (!this.sfxGain) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.18);
    env.gain.setValueAtTime(0.45, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.21);
    this.playNoise(ctx, now, 0.16, 'bandpass', 420, 180, 1.8, 0.36);
  }

  /** 10. 修复门音效：两声清脆木锤敲钉 + 石料加固声 */
  private sfxDoorRepair(ctx: AudioContext, now: number): void {
    [0, 0.14].forEach((offset) => {
      const t = now + offset;
      this.playNoise(ctx, t, 0.075, 'bandpass', 1500, 620, 2.4, 0.48);
      if (!this.sfxGain) return;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(280 + offset * 200, t);
      osc.frequency.exponentialRampToValueAtTime(110, t + 0.09);
      env.gain.setValueAtTime(0.38, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.11);
    });
  }

  /** 11. 玩家移动脚步声（安全屋木地板 / 室外泥草地差异化） */
  private sfxFootstep(ctx: AudioContext, now: number, onWood: boolean): void {
    const pitchJitter = 0.9 + Math.random() * 0.22;
    if (onWood) {
      this.playNoise(ctx, now, 0.055, 'bandpass', 380 * pitchJitter, 160, 2.2, 0.22);
      if (!this.sfxGain) return;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(135 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.05);
      env.gain.setValueAtTime(0.18, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.06);
    } else {
      this.playNoise(ctx, now, 0.065, 'bandpass', 920 * pitchJitter, 340, 1.5, 0.18);
    }
  }

  /** 12. 木斧砍树：厚实木头劈砍声 */
  private sfxChopWood(ctx: AudioContext, now: number): void {
    this.playNoise(ctx, now, 0.09, 'bandpass', 950, 260, 1.8, 0.52);
    if (!this.sfxGain) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.1);
    env.gain.setValueAtTime(0.42, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** 13. 木镐敲石头：清脆石块崩裂声 */
  private sfxMineStone(ctx: AudioContext, now: number): void {
    this.playNoise(ctx, now, 0.075, 'highpass', 2400, 900, 2.2, 0.48);
    if (!this.sfxGain) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(980 + Math.random() * 180, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.085);
    env.gain.setValueAtTime(0.22, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /** 14. 安全屋木箱开关：木盖吱呀 + 锁扣轻响 */
  private sfxChestLid(ctx: AudioContext, now: number, opening: boolean): void {
    if (!this.sfxGain) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(opening ? 190 : 320, now);
    osc.frequency.exponentialRampToValueAtTime(opening ? 340 : 145, now + 0.18);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 540;
    filter.Q.value = 3.0;
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.2, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(filter);
    filter.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.21);
    this.playNoise(ctx, now + (opening ? 0.02 : 0.12), 0.06, 'bandpass', 620, 240, 2.0, 0.24);
  }
}

export const soundEngine = new Game2SoundEngine();
